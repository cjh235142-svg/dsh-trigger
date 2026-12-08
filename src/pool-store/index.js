/**
 * B07 pool-store：全局提示词池 / 事件池。
 *
 * 行为见《池存储设计.md》：
 * - 一个实例管理 `pools/prompts.json` 与 `pools/events.json`，接口用
 *   `kind: 'prompt' | 'event'` 区分；两个文件各自一个单写者队列，互不等待；
 * - 读路径同步读内存 COW 快照；写路径异步串行，原子整文件重写，
 *   写盘成功后才替换内存快照（失败时内存/磁盘停在旧版本）；
 * - 损坏文件隔离为 `<file>.corrupt-<clock.now()>`（重名追加序号）后用空池集继续；
 * - `formatVersion !== 1` 抛 `format-version`，不改动文件，不做版本迁移；
 * - `draw` 是纯同步读：加权不放回、可注入 random、空池/全零权重返回 `[]`；
 * - revision 是 store 级单调计数，任何一次成功写入 +1，供 B14 懒编译缓存失效；
 * - 只通过 core/paths.js 拼业务路径，只依赖 B00（contracts/core）。
 */

import { promises as fs } from 'node:fs';

import { ERROR_CODE } from '../contracts/index.js';
import { writeFileAtomic } from '../core/atomic.js';
import { renameWithRetry } from '../core/platform.js';
import { StoreError } from '../core/errors.js';
import { newId } from '../core/id.js';
import { eventPoolsFile, promptPoolsFile } from '../core/paths.js';

/** 当前唯一接受的池文件格式版本。 */
const POOL_FORMAT_VERSION = 1;

const INVALID_INPUT = ERROR_CODE.INVALID_INPUT;
const NOT_FOUND = ERROR_CODE.NOT_FOUND;
const STORAGE = ERROR_CODE.STORAGE;
const FORMAT_VERSION = ERROR_CODE.FORMAT_VERSION;

const KINDS = Object.freeze(['prompt', 'event']);
const KIND_SET = new Set(KINDS);

const NOOP = () => {};

const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/** 池名规则与变量名一致：首字符字母/下划线，其余 `[0-9A-Za-z._]`。 */
const POOL_NAME_PATTERN = /^[A-Za-z_][0-9A-Za-z._]*$/;

/** 空抽取结果的共享冻结数组。 */
const EMPTY_ENTRIES = Object.freeze([]);

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 */
function invalidInput(message, options) {
  return new StoreError(INVALID_INPUT, message, options);
}

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 */
function storageError(message, options) {
  return new StoreError(STORAGE, message, options);
}

function closedError() {
  return storageError('pool-store 已关闭：写操作不可用');
}

/**
 * 严格 plain object：拒绝数组、null、class 实例（prototype 不是 Object/null）。
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * 递归冻结；带 WeakSet 防止循环结构导致栈溢出。
 *
 * @template T
 * @param {T} value
 * @param {WeakSet<object>} [seen]
 * @returns {T}
 */
function deepFreeze(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);
  for (const key of Object.keys(value)) {
    deepFreeze(/** @type {Record<string, unknown>} */ (value)[key], seen);
  }
  Object.freeze(value);
  return value;
}

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function normalizeLogger(logger) {
  if (logger === null || logger === undefined) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw invalidInput('createPoolStore: logger 必须是对象');
  }
  /** @type {Record<string, (...args: unknown[]) => void>} */
  const normalized = {};
  for (const level of ['debug', 'info', 'warn', 'error']) {
    const method = /** @type {Record<string, unknown>} */ (logger)[level];
    normalized[level] =
      typeof method === 'function' ? (...args) => method.apply(logger, args) : NOOP;
  }
  return /** @type {import('../contracts/index.js').Logger} */ (normalized);
}

/**
 * 池名是否合法（与 B09 变量名规则一致，区分大小写）。
 *
 * @param {unknown} name
 * @returns {boolean}
 */
function isValidPoolName(name) {
  if (typeof name !== 'string' || name.length === 0) {
    return false;
  }
  if (!POOL_NAME_PATTERN.test(name)) {
    return false;
  }
  // 点分层次不允许空段：拒绝结尾点与连续点。
  return !name.endsWith('.') && !name.includes('..');
}

/**
 * @param {unknown} kind
 */
function assertKind(kind) {
  if (!KIND_SET.has(kind)) {
    throw invalidInput(`kind 必须是 ${KINDS.join(' 或 ')}: ${String(kind)}`);
  }
}

/**
 * @param {unknown} name
 * @returns {asserts name is string}
 */
function assertPoolName(name) {
  if (!isValidPoolName(name)) {
    throw invalidInput(`非法池名（首字符字母/下划线，其余 [0-9A-Za-z._]）: ${String(name)}`);
  }
}

/**
 * @param {unknown} weight
 * @param {string} label
 * @returns {asserts weight is number}
 */
function assertWeight(weight, label) {
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
    throw invalidInput(`${label} 必须是有限数且 >= 0: ${String(weight)}`);
  }
}

/**
 * @param {unknown} id
 * @param {string} label
 * @returns {asserts id is string}
 */
function assertEntryId(id, label) {
  if (typeof id !== 'string' || id.length === 0) {
    throw invalidInput(`${label} 必须是非空字符串`);
  }
}

/**
 * @param {string} id
 * @param {string} value
 * @param {number} weight
 * @returns {Readonly<import('../contracts/index.js').PoolEntry>}
 */
function makeEntry(id, value, weight) {
  // 归一化 -0：权重 0 统一为 +0，避免内存与 JSON 文本不一致。
  return deepFreeze({ id, value, weight: weight === 0 ? 0 : weight });
}

/**
 * 构造冻结池快照；weightSum 每次重新计算，保证与 entries 一致。
 *
 * @param {string} name
 * @param {readonly Readonly<import('../contracts/index.js').PoolEntry>[]} entries
 * @param {number} revision
 * @returns {Readonly<import('../contracts/index.js').Pool>}
 */
function makePool(name, entries, revision) {
  let weightSum = 0;
  for (const entry of entries) {
    weightSum += entry.weight;
  }
  return deepFreeze({
    name,
    entries: [...entries],
    revision,
    weightSum,
  });
}

/**
 * 解析池文件文本。返回 ok / corrupt / version 三种结果，不抛解析错误。
 *
 * 顺序：JSON → 顶层对象 → formatVersion 字段存在 → 版本 → pools 形状。
 * 缺 formatVersion 视为形状非法（损坏隔离）；存在但不是 1 视为版本不匹配（拒绝加载）。
 *
 * @param {string} text
 * @returns {{ kind: 'ok', pools: Map<string, Readonly<import('../contracts/index.js').Pool>> }
 *   | { kind: 'corrupt', reason: string }
 *   | { kind: 'version' }}
 */
function parsePoolsText(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { kind: 'corrupt', reason: `JSON 解析失败: ${/** @type {Error} */ (error).message}` };
  }
  if (!isPlainObject(data)) {
    return { kind: 'corrupt', reason: '顶层不是 plain object' };
  }
  if (!Object.prototype.hasOwnProperty.call(data, 'formatVersion')) {
    return { kind: 'corrupt', reason: '缺少 formatVersion' };
  }
  if (data.formatVersion !== POOL_FORMAT_VERSION) {
    return { kind: 'version' };
  }
  if (!Array.isArray(data.pools)) {
    return { kind: 'corrupt', reason: 'pools 不是数组' };
  }

  /** @type {Map<string, Readonly<import('../contracts/index.js').Pool>>} */
  const pools = new Map();
  /** 条目 id 在文件内全局唯一（B14 缓存键包含池名，但从宽校验更安全）。 */
  const seenIds = new Set();

  for (const [poolIndex, rawPool] of data.pools.entries()) {
    if (!isPlainObject(rawPool)) {
      return { kind: 'corrupt', reason: `pools[${poolIndex}] 不是 plain object` };
    }
    const name = rawPool.name;
    if (!isValidPoolName(name)) {
      return { kind: 'corrupt', reason: `pools[${poolIndex}].name 非法: ${String(name)}` };
    }
    if (pools.has(name)) {
      return { kind: 'corrupt', reason: `池名重复: ${name}` };
    }
    if (!Array.isArray(rawPool.entries)) {
      return { kind: 'corrupt', reason: `pools[${poolIndex}].entries 不是数组` };
    }

    /** @type {Readonly<import('../contracts/index.js').PoolEntry>[]} */
    const entries = [];
    for (const [entryIndex, rawEntry] of rawPool.entries.entries()) {
      if (!isPlainObject(rawEntry)) {
        return {
          kind: 'corrupt',
          reason: `pools[${poolIndex}].entries[${entryIndex}] 不是 plain object`,
        };
      }
      const id = rawEntry.id;
      if (typeof id !== 'string' || id.length === 0) {
        return {
          kind: 'corrupt',
          reason: `pools[${poolIndex}].entries[${entryIndex}].id 不是非空字符串`,
        };
      }
      if (seenIds.has(id)) {
        return { kind: 'corrupt', reason: `条目 id 重复: ${id}` };
      }
      seenIds.add(id);
      if (typeof rawEntry.value !== 'string') {
        return {
          kind: 'corrupt',
          reason: `pools[${poolIndex}].entries[${entryIndex}].value 不是字符串`,
        };
      }
      const weight = rawEntry.weight;
      if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
        return {
          kind: 'corrupt',
          reason: `pools[${poolIndex}].entries[${entryIndex}].weight 非法: ${String(weight)}`,
        };
      }
      entries.push(makeEntry(id, rawEntry.value, weight));
    }

    pools.set(name, makePool(name, entries, 0));
  }

  return { kind: 'ok', pools };
}

/**
 * @param {string} target
 * @returns {Promise<boolean>}
 */
async function pathExists(target) {
  try {
    await fs.stat(target);
    return true;
  } catch (error) {
    if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/**
 * 创建 pool store。
 *
 * @param {{ root?: unknown, clock?: unknown, logger?: unknown, random?: unknown }} [options]
 * @returns {import('../contracts/index.js').PoolStore}
 */
export function createPoolStore(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw invalidInput('createPoolStore: options 必须是对象');
  }
  const { root, clock } = /** @type {Record<string, any>} */ (options);
  if (typeof root !== 'string' || root.length === 0) {
    throw invalidInput('createPoolStore: root 必须是非空字符串');
  }
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function') {
    throw invalidInput('createPoolStore: clock.now 必须是函数');
  }
  const random = /** @type {Record<string, any>} */ (options).random ?? Math.random;
  if (typeof random !== 'function') {
    throw invalidInput('createPoolStore: random 必须是函数');
  }
  const logger = normalizeLogger(/** @type {Record<string, any>} */ (options).logger);

  /** 每个 kind 的独立快照 + 单写者队列。 */
  const states = {
    prompt: {
      file: promptPoolsFile(root),
      pools: new Map(),
      queue: Promise.resolve(),
    },
    event: {
      file: eventPoolsFile(root),
      pools: new Map(),
      queue: Promise.resolve(),
    },
  };

  /** store 级单调 revision：任一 kind 成功写入都 +1。 */
  let revision = 0;
  let opened = false;
  let closed = false;
  /** @type {Promise<void> | undefined} */
  let openPromise;
  /** @type {Promise<void> | undefined} */
  let closePromise;

  function assertWritable() {
    if (closed) {
      throw closedError();
    }
  }

  /**
   * 写入口的前置检查：先 open()。避免"先写后 open"把磁盘旧池覆盖掉。
   */
  function assertReady() {
    assertWritable();
    if (!opened) {
      throw storageError('pool-store: 必须先 open() 才能写入');
    }
  }

  /**
   * 把损坏文件改名隔离；重名时追加 -1、-2…
   *
   * @param {string} file
   * @param {string} reason
   */
  async function quarantine(file, reason) {
    const suffix = String(clock.now());
    let target = `${file}.corrupt-${suffix}`;
    let index = 1;
    try {
      while (await pathExists(target)) {
        target = `${file}.corrupt-${suffix}-${index}`;
        index += 1;
      }
      await renameWithRetry(file, target);
    } catch (error) {
      logger.error(`pool-store: 隔离损坏池文件失败 ${file}`, error);
      throw storageError(`隔离损坏池文件失败: ${file}`, { cause: error });
    }
    logger.error(`pool-store: 池文件损坏，已隔离到 ${target}（${reason}）`);
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @returns {Promise<Map<string, Readonly<import('../contracts/index.js').Pool>>>}
   */
  async function loadKind(kind) {
    const state = states[kind];
    let text;
    try {
      text = await fs.readFile(state.file, 'utf8');
    } catch (error) {
      if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
        return new Map();
      }
      throw storageError(`读取池文件失败: ${state.file}`, { cause: error });
    }

    const parsed = parsePoolsText(text);
    if (parsed.kind === 'version') {
      throw new StoreError(
        FORMAT_VERSION,
        `不支持的池文件格式版本（只接受 ${POOL_FORMAT_VERSION}）: ${state.file}`,
      );
    }
    if (parsed.kind === 'corrupt') {
      await quarantine(state.file, parsed.reason);
      return new Map();
    }
    return parsed.pools;
  }

  /** @returns {Promise<void>} */
  function open() {
    if (closed) {
      return Promise.reject(closedError());
    }
    if (opened) {
      return Promise.resolve();
    }
    if (openPromise) {
      return openPromise;
    }
    // 两个文件都加载成功后才一起提交，失败的 open 不留下部分加载状态。
    openPromise = Promise.all([loadKind('prompt'), loadKind('event')])
      .then(([promptPools, eventPools]) => {
        // close 可能在加载期间发生：此时不再提交内存，避免"已关闭的 store 又活了"。
        if (closed) {
          throw closedError();
        }
        states.prompt.pools = promptPools;
        states.event.pools = eventPools;
        revision = 0;
        opened = true;
      })
      .finally(() => {
        openPromise = undefined;
      });
    return openPromise;
  }

  /**
   * 原子写入指定 kind 的完整文件。
   *
   * @param {{ file: string }} state
   * @param {Map<string, Readonly<import('../contracts/index.js').Pool>>} pools
   * @param {number} updatedAt
   * @returns {Promise<void>}
   */
  async function persist(state, pools, updatedAt) {
    /** @type {string} */
    let payload;
    try {
      payload = `${JSON.stringify(
        {
          formatVersion: POOL_FORMAT_VERSION,
          updatedAt,
          pools: [...pools.values()].map((pool) => ({
            name: pool.name,
            entries: pool.entries.map((entry) => ({
              id: entry.id,
              value: entry.value,
              weight: entry.weight,
            })),
          })),
        },
        null,
        2,
      )}\n`;
    } catch (error) {
      throw storageError(`序列化池文件失败: ${state.file}`, { cause: error });
    }
    try {
      await writeFileAtomic(state.file, payload);
    } catch (error) {
      throw storageError(`写池文件失败: ${state.file}`, { cause: error });
    }
  }

  /**
   * 单写者队列：同队列串行；失败不阻断后续（链上 catch）。
   *
   * @template T
   * @param {{ queue: Promise<void> }} state
   * @param {() => Promise<T>} operation
   * @returns {Promise<T>}
   */
  function enqueue(state, operation) {
    const run = state.queue.then(operation);
    state.queue = run.then(NOOP, NOOP);
    return run;
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @returns {Promise<void>}
   */
  async function createPool(kind, name) {
    assertReady();
    assertKind(kind);
    assertPoolName(name);
    const state = states[kind];
    return enqueue(state, async () => {
      if (state.pools.has(name)) {
        throw invalidInput(`池已存在: ${kind}/${name}`);
      }
      const updatedAt = clock.now();
      const nextPools = new Map(state.pools);
      nextPools.set(name, makePool(name, [], revision + 1));
      await persist(state, nextPools, updatedAt);
      revision += 1;
      // 跨 kind 并发写可能在本队列 persist 期间提交，池快照的 revision
      // 必须取实际提交后的 store revision。
      const committedPool = makePool(name, [], revision);
      nextPools.set(name, committedPool);
      state.pools = nextPools;
      return committedPool;
    });
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @param {string} name
   * @returns {Promise<void>}
   */
  async function deletePool(kind, name) {
    assertReady();
    assertKind(kind);
    assertPoolName(name);
    const state = states[kind];
    await enqueue(state, async () => {
      if (!state.pools.has(name)) {
        throw new StoreError(NOT_FOUND, `池不存在: ${kind}/${name}`);
      }
      const updatedAt = clock.now();
      const nextPools = new Map(state.pools);
      nextPools.delete(name);
      await persist(state, nextPools, updatedAt);
      revision += 1;
      state.pools = nextPools;
    });
  }

  /**
   * @param {{ pools: Map<string, Readonly<import('../contracts/index.js').Pool>> }} state
   * @returns {string}
   */
  function generateEntryId(state) {
    const existing = new Set();
    for (const pool of state.pools.values()) {
      for (const entry of pool.entries) {
        existing.add(entry.id);
      }
    }
    let id = newId();
    while (existing.has(id)) {
      id = newId();
    }
    return id;
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @param {string} name
   * @param {object} entry
   * @returns {Promise<Readonly<import('../contracts/index.js').PoolEntry>>}
   */
  async function upsertEntry(kind, name, entry) {
    assertReady();
    assertKind(kind);
    assertPoolName(name);
    if (!isPlainObject(entry)) {
      throw invalidInput('upsertEntry: entry 必须是 plain object');
    }
    const inlineId = entry.id;
    const hasId = inlineId !== undefined && inlineId !== null;
    if (hasId) {
      assertEntryId(inlineId, 'upsertEntry: entry.id');
    }
    if (typeof entry.value !== 'string') {
      throw invalidInput('upsertEntry: entry.value 必须是字符串');
    }
    assertWeight(entry.weight, 'upsertEntry: entry.weight');
    const value = entry.value;
    const weight = entry.weight;
    const providedId = hasId ? /** @type {string} */ (inlineId) : undefined;

    const state = states[kind];
    return enqueue(state, async () => {
      const pool = state.pools.get(name);
      if (!pool) {
        throw new StoreError(NOT_FOUND, `池不存在: ${kind}/${name}`);
      }
      const index =
        providedId === undefined
          ? -1
          : pool.entries.findIndex((existing) => existing.id === providedId);
      if (providedId !== undefined && index === -1) {
        throw new StoreError(NOT_FOUND, `条目不存在: ${kind}/${name}/${providedId}`);
      }

      const nextEntry =
        index === -1
          ? makeEntry(generateEntryId(state), value, weight)
          : makeEntry(providedId, value, weight);
      const nextEntries =
        index === -1
          ? [...pool.entries, nextEntry]
          : pool.entries.map((existing, position) => (position === index ? nextEntry : existing));

      const updatedAt = clock.now();
      const nextPools = new Map(state.pools);
      nextPools.set(name, makePool(name, nextEntries, revision + 1));
      await persist(state, nextPools, updatedAt);
      revision += 1;
      nextPools.set(name, makePool(name, nextEntries, revision));
      state.pools = nextPools;
      return nextEntry;
    });
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @param {string} name
   * @param {string} entryId
   * @param {object} patch
   * @returns {Promise<Readonly<import('../contracts/index.js').PoolEntry>>}
   */
  async function updateEntry(kind, name, entryId, patch) {
    assertReady();
    assertKind(kind);
    assertPoolName(name);
    assertEntryId(entryId, 'updateEntry: entryId');
    if (!isPlainObject(patch)) {
      throw invalidInput('updateEntry: patch 必须是 plain object');
    }
    const hasValue = Object.prototype.hasOwnProperty.call(patch, 'value');
    const hasWeight = Object.prototype.hasOwnProperty.call(patch, 'weight');
    if (!hasValue && !hasWeight) {
      throw invalidInput('updateEntry: patch 至少需要 value 或 weight');
    }
    if (hasValue && typeof patch.value !== 'string') {
      throw invalidInput('updateEntry: patch.value 必须是字符串');
    }
    if (hasWeight) {
      assertWeight(patch.weight, 'updateEntry: patch.weight');
    }

    const state = states[kind];
    return enqueue(state, async () => {
      const pool = state.pools.get(name);
      if (!pool) {
        throw new StoreError(NOT_FOUND, `池不存在: ${kind}/${name}`);
      }
      const index = pool.entries.findIndex((existing) => existing.id === entryId);
      if (index === -1) {
        throw new StoreError(NOT_FOUND, `条目不存在: ${kind}/${name}/${entryId}`);
      }
      const previous = pool.entries[index];
      const nextEntry = makeEntry(
        entryId,
        hasValue ? /** @type {string} */ (patch.value) : previous.value,
        hasWeight ? /** @type {number} */ (patch.weight) : previous.weight,
      );
      const nextEntries = pool.entries.map((existing, position) =>
        position === index ? nextEntry : existing,
      );

      const updatedAt = clock.now();
      const nextPools = new Map(state.pools);
      nextPools.set(name, makePool(name, nextEntries, revision + 1));
      await persist(state, nextPools, updatedAt);
      revision += 1;
      nextPools.set(name, makePool(name, nextEntries, revision));
      state.pools = nextPools;
      return nextEntry;
    });
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @param {string} name
   * @param {string} entryId
   * @returns {Promise<void>}
   */
  async function deleteEntry(kind, name, entryId) {
    assertReady();
    assertKind(kind);
    assertPoolName(name);
    assertEntryId(entryId, 'deleteEntry: entryId');
    const state = states[kind];
    await enqueue(state, async () => {
      const pool = state.pools.get(name);
      if (!pool) {
        throw new StoreError(NOT_FOUND, `池不存在: ${kind}/${name}`);
      }
      if (!pool.entries.some((existing) => existing.id === entryId)) {
        throw new StoreError(NOT_FOUND, `条目不存在: ${kind}/${name}/${entryId}`);
      }
      const nextEntries = pool.entries.filter((existing) => existing.id !== entryId);
      const updatedAt = clock.now();
      const nextPools = new Map(state.pools);
      nextPools.set(name, makePool(name, nextEntries, revision + 1));
      await persist(state, nextPools, updatedAt);
      revision += 1;
      nextPools.set(name, makePool(name, nextEntries, revision));
      state.pools = nextPools;
    });
  }

  /**
   * 加权不放回抽取（纯同步读）。空池 / 全零权重 / 不存在的池 → []。
   *
   * @param {'prompt' | 'event'} kind
   * @param {string} name
   * @param {number} [count]
   * @returns {ReadonlyArray<Readonly<import('../contracts/index.js').PoolEntry>>}
   */
  function draw(kind, name, count) {
    assertKind(kind);
    assertPoolName(name);
    const normalized = count === undefined ? 1 : count;
    if (!Number.isInteger(normalized) || normalized < 1) {
      throw invalidInput(`draw: count 必须是 >= 1 的整数: ${String(count)}`);
    }

    const pool = states[kind].pools.get(name);
    if (!pool) {
      return EMPTY_ENTRIES;
    }
    const candidates = pool.entries.filter((entry) => entry.weight > 0);
    if (candidates.length === 0) {
      return EMPTY_ENTRIES;
    }

    const remaining = [...candidates];
    /** @type {Readonly<import('../contracts/index.js').PoolEntry>[]} */
    const picked = [];
    const rounds = Math.min(normalized, remaining.length);

    for (let round = 0; round < rounds; round += 1) {
      let total = 0;
      for (const entry of remaining) {
        total += entry.weight;
      }

      let threshold = random() * total;
      // 注入的 random 约定返回 [0,1)；超出范围/NaN 时收敛到合法区间，
      // 保证 random=0 选中第一条、random→1 选中最后一条。
      if (!Number.isFinite(threshold) || threshold < 0) {
        threshold = 0;
      } else if (threshold >= total) {
        threshold = total;
      }

      let index = remaining.length - 1;
      let cumulative = 0;
      for (let position = 0; position < remaining.length; position += 1) {
        cumulative += remaining[position].weight;
        if (threshold < cumulative) {
          index = position;
          break;
        }
      }

      picked.push(remaining[index]);
      remaining.splice(index, 1);
    }

    return Object.freeze(picked);
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @returns {ReadonlyArray<string>}
   */
  function listPools(kind) {
    assertKind(kind);
    return Object.freeze([...states[kind].pools.keys()].sort());
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @param {string} name
   * @returns {Readonly<import('../contracts/index.js').Pool> | undefined}
   */
  function getPool(kind, name) {
    assertKind(kind);
    assertPoolName(name);
    return states[kind].pools.get(name);
  }

  /**
   * @param {'prompt' | 'event'} kind
   * @returns {number}
   */
  function getRevision(kind) {
    assertKind(kind);
    return revision;
  }

  /** @returns {Promise<void>} */
  function flush() {
    return Promise.all([states.prompt.queue, states.event.queue]).then(NOOP);
  }

  /** @returns {Promise<void>} */
  function close() {
    if (closePromise) {
      return closePromise;
    }
    closed = true;
    closePromise = (async () => {
      // 等待进行中的 open 落定（失败也算落定），再 drain 两个写队列。
      if (openPromise) {
        await openPromise.catch(NOOP);
      }
      await Promise.all([states.prompt.queue, states.event.queue]);
    })();
    return closePromise;
  }

  return /** @type {import('../contracts/index.js').PoolStore} */ (
    Object.freeze({
      open,
      listPools,
      getPool,
      createPool,
      deletePool,
      upsertEntry,
      updateEntry,
      deleteEntry,
      draw,
      getRevision,
      flush,
      close,
    })
  );
}
