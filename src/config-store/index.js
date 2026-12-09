/**
 * B04 config-store：每个作用域一个 `tasks.json`。
 *
 * 行为见《存储模块设计.md》§2：
 * - 读路径同步读内存 COW 快照；写路径每作用域一个 Promise 队列串行执行；
 * - 原子整文件重写，写盘成功后才替换内存快照（失败时内存/磁盘同时停在旧版本）；
 * - 损坏文件隔离为 `<file>.corrupt-<clock.now()>` 后用空快照继续；
 * - `formatVersion !== 1` 直接拒绝，不改动文件，不做版本迁移；
 * - 只通过 core/paths.js 拼业务路径。目录/文件权限由 paths 上游的 mkdir 与
 *   writeFileAtomic 默认值保证（0700 / 0600）。
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { ERROR_CODE } from '../contracts/index.js';
import { writeFileAtomic } from '../core/atomic.js';
import { removeWithRetry, renameWithRetry } from '../core/platform.js';
import { StoreError } from '../core/errors.js';
import { configFile, decodeSessionId, encodeSessionId, scopeDir } from '../core/paths.js';

/** 当前唯一接受的配置文件格式版本。 */
const CONFIG_FORMAT_VERSION = 1;

const INVALID_INPUT = ERROR_CODE.INVALID_INPUT;
const NOT_FOUND = ERROR_CODE.NOT_FOUND;
const STORAGE = ERROR_CODE.STORAGE;
const FORMAT_VERSION = ERROR_CODE.FORMAT_VERSION;

const NOOP = () => {};

const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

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
  return storageError('config-store 已关闭：写操作不可用');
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
    throw invalidInput('createConfigStore: logger 必须是对象');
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
 * 校验并冻结调用方传入的任务配置。
 *
 * 先做 plain-object / taskId 校验，再按 JSON 语义深拷贝并冻结，确保：
 * - 调用方之后修改原对象不会影响已落盘/内存中的快照；
 * - 内存快照与文件内容一致（JSON 无法表示的 undefined 字段不会残留在内存）；
 * - 不可序列化值（循环引用、BigInt、函数等）在入队前就以 invalid-input 拒绝。
 *
 * @param {unknown} config
 * @param {string} [expectedTaskId]
 * @returns {Readonly<Record<string, unknown>>}
 */
function prepareConfig(config, expectedTaskId) {
  if (!isPlainObject(config)) {
    throw invalidInput('config 必须是 plain object');
  }
  const taskId = config.taskId;
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw invalidInput('config.taskId 必须是非空字符串');
  }
  if (expectedTaskId !== undefined && taskId !== expectedTaskId) {
    throw invalidInput(`config.taskId 与目标 taskId 不一致: ${String(taskId)} !== ${expectedTaskId}`);
  }

  let clone;
  try {
    clone = JSON.parse(JSON.stringify(config));
  } catch (error) {
    throw invalidInput('config 必须可 JSON 序列化', { cause: error });
  }
  return deepFreeze(clone);
}

/**
 * 解析 tasks.json 文本。返回 ok / corrupt / version 三种结果，不抛解析错误。
 *
 * 顺序：JSON → 顶层对象 → formatVersion 字段存在 → 版本 → tasks 形状。
 * 缺 formatVersion 视为形状非法（损坏隔离）；存在但不是 1 视为版本不匹配（拒绝加载）。
 *
 * @param {string} text
 * @returns {{ kind: 'ok', tasks: Record<string, unknown>[], updatedAt: number }
 *   | { kind: 'corrupt', reason: string }
 *   | { kind: 'version' }}
 */
function parseConfigText(text) {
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
  if (data.formatVersion !== CONFIG_FORMAT_VERSION) {
    return { kind: 'version' };
  }
  if (!Array.isArray(data.tasks)) {
    return { kind: 'corrupt', reason: 'tasks 不是数组' };
  }

  /** @type {Record<string, unknown>[]} */
  const tasks = [];
  const seen = new Set();
  for (const [index, task] of data.tasks.entries()) {
    if (!isPlainObject(task)) {
      return { kind: 'corrupt', reason: `tasks[${index}] 不是 plain object` };
    }
    const taskId = task.taskId;
    if (typeof taskId !== 'string' || taskId.length === 0) {
      return { kind: 'corrupt', reason: `tasks[${index}].taskId 不是非空字符串` };
    }
    if (seen.has(taskId)) {
      return { kind: 'corrupt', reason: `taskId 重复: ${taskId}` };
    }
    seen.add(taskId);
    tasks.push(task);
  }

  const updatedAt =
    typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : 0;
  return { kind: 'ok', tasks, updatedAt };
}

/**
 * 创建 config store。
 *
 * @param {import('../contracts/index.js').StoreOptions} options
 * @returns {import('../contracts/index.js').ConfigStore}
 */
export function createConfigStore(options = {}) {
  if (options === null || typeof options !== 'object') {
    throw invalidInput('createConfigStore: options 必须是对象');
  }
  const { root, clock } = options;
  if (typeof root !== 'string' || root.length === 0) {
    throw invalidInput('createConfigStore: root 必须是非空字符串');
  }
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function') {
    throw invalidInput('createConfigStore: clock.now 必须是函数');
  }
  const logger = normalizeLogger(options.logger);

  /** @type {Map<string, import('../contracts/index.js').ConfigScope>} 已打开的 scope 实例 */
  const scopes = new Map();
  /** @type {Map<string, Promise<import('../contracts/index.js').ConfigScope>>} 进行中的 open */
  const openings = new Map();
  let closed = false;
  /** @type {Promise<void> | undefined} */
  let closePromise;

  /**
   * scope 去重键：global 与 session 编码空间分开，避免某个 sessionId 恰好编码成 "global"。
   *
   * @param {string | null} sessionId
   */
  function scopeKey(sessionId) {
    return sessionId === null ? 'global' : `s:${encodeSessionId(sessionId)}`;
  }

  /**
   * @param {unknown} sessionId
   */
  function assertScopeSessionId(sessionId) {
    if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
      throw invalidInput('sessionId 必须是 null 或非空字符串');
    }
  }

  /**
   * sessions 根目录：paths 只暴露 scopeDir，任意 session scope 的父目录就是它。
   *
   * @returns {string}
   */
  function sessionsRoot() {
    return path.dirname(scopeDir(root, 'x'));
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
      logger.error(`config-store: 隔离损坏配置失败 ${file}`, error);
      throw storageError(`隔离损坏配置失败: ${file}`, { cause: error });
    }
    logger.error(`config-store: 配置文件损坏，已隔离到 ${target}（${reason}）`);
  }

  /**
   * @param {string | null} sessionId
   * @param {Record<string, unknown>[]} rawTasks
   * @param {number} initialUpdatedAt
   * @returns {import('../contracts/index.js').ConfigScope}
   */
  function buildScope(sessionId, rawTasks, initialUpdatedAt) {
    /**
     * 冻结快照：tasks + byId 一起换，保证读永远看到同一版本。
     *
     * @typedef {object} Snapshot
     * @property {number} formatVersion
     * @property {number} updatedAt
     * @property {ReadonlyArray<Readonly<Record<string, unknown>>>} tasks
     * @property {Map<string, Readonly<Record<string, unknown>>>} byId
     */

    /**
     * @param {readonly Readonly<Record<string, unknown>>[]} tasks
     * @param {number} updatedAt
     * @returns {Snapshot}
     */
    function makeSnapshot(tasks, updatedAt) {
      const frozenTasks = /** @type {ReadonlyArray<Readonly<Record<string, unknown>>>} */ (
        Object.freeze([...tasks])
      );
      /** @type {Map<string, Readonly<Record<string, unknown>>>} */
      const byId = new Map();
      for (const task of frozenTasks) {
        byId.set(/** @type {string} */ (task.taskId), task);
      }
      // byId 只读服务；Map 无法真正冻结，但不对外暴露。
      return Object.freeze({
        formatVersion: CONFIG_FORMAT_VERSION,
        updatedAt,
        tasks: frozenTasks,
        byId,
      });
    }

    /** @type {Snapshot} */
    let current = makeSnapshot(
      rawTasks.map((task) => deepFreeze(task)),
      initialUpdatedAt,
    );
    /** @type {Promise<void>} */
    let queue = Promise.resolve();

    /**
     * 写盘成功后才换内存快照。
     *
     * @param {readonly Readonly<Record<string, unknown>>[]} nextTasks
     * @param {number} updatedAt
     */
    function swap(nextTasks, updatedAt) {
      current = makeSnapshot(nextTasks, updatedAt);
    }

    /**
     * @param {readonly Readonly<Record<string, unknown>>[]} nextTasks
     * @param {number} updatedAt
     */
    async function persist(nextTasks, updatedAt) {
      const file = configFile(root, sessionId);
      let payload;
      try {
        payload = `${JSON.stringify(
          {
            formatVersion: CONFIG_FORMAT_VERSION,
            updatedAt,
            tasks: nextTasks,
          },
          null,
          2,
        )}\n`;
      } catch (error) {
        // 理论上 prepareConfig 已经挡住不可序列化值；这里仍给出 storage-error。
        throw storageError(`序列化配置失败: ${file}`, { cause: error });
      }
      try {
        await writeFileAtomic(file, payload);
      } catch (error) {
        throw storageError(`写配置文件失败: ${file}`, { cause: error });
      }
    }

    /**
     * 单写者队列：同队列串行；失败不阻断后续（链上 catch）。
     *
     * @param {() => Promise<void>} operation
     * @returns {Promise<void>}
     */
    function enqueue(operation) {
      if (closed) {
        return Promise.reject(closedError());
      }
      const run = queue.then(operation);
      queue = run.catch(NOOP);
      return run;
    }

    /** @param {string} taskId */
    function getTask(taskId) {
      if (typeof taskId !== 'string' || taskId.length === 0) {
        throw invalidInput('getTask: taskId 必须是非空字符串');
      }
      return current.byId.get(taskId);
    }

    /** @returns {ReadonlyArray<Readonly<Record<string, unknown>>>} */
    function listTasks() {
      return current.tasks;
    }

    /**
     * @param {object} config
     * @returns {Promise<void>}
     */
    function insertTask(config) {
      if (closed) {
        return Promise.reject(closedError());
      }
      let prepared;
      try {
        prepared = prepareConfig(config);
      } catch (error) {
        return Promise.reject(error);
      }
      return enqueue(async () => {
        if (current.byId.has(/** @type {string} */ (prepared.taskId))) {
          throw invalidInput(`taskId 已存在: ${String(prepared.taskId)}`);
        }
        const updatedAt = clock.now();
        const nextTasks = [...current.tasks, prepared];
        await persist(nextTasks, updatedAt);
        swap(nextTasks, updatedAt);
      });
    }

    /**
     * @param {string} taskId
     * @param {object} config
     * @returns {Promise<void>}
     */
    function updateTask(taskId, config) {
      if (closed) {
        return Promise.reject(closedError());
      }
      let prepared;
      try {
        if (typeof taskId !== 'string' || taskId.length === 0) {
          throw invalidInput('updateTask: taskId 必须是非空字符串');
        }
        prepared = prepareConfig(config, taskId);
      } catch (error) {
        return Promise.reject(error);
      }
      return enqueue(async () => {
        const index = current.tasks.findIndex((task) => task.taskId === taskId);
        if (index === -1) {
          throw new StoreError(NOT_FOUND, `任务配置不存在: ${taskId}`);
        }
        const updatedAt = clock.now();
        const nextTasks = [...current.tasks];
        nextTasks[index] = prepared;
        await persist(nextTasks, updatedAt);
        swap(nextTasks, updatedAt);
      });
    }

    /**
     * @param {string} taskId
     * @returns {Promise<void>}
     */
    function deleteTask(taskId) {
      if (closed) {
        return Promise.reject(closedError());
      }
      if (typeof taskId !== 'string' || taskId.length === 0) {
        return Promise.reject(invalidInput('deleteTask: taskId 必须是非空字符串'));
      }
      return enqueue(async () => {
        if (!current.byId.has(taskId)) {
          throw new StoreError(NOT_FOUND, `任务配置不存在: ${taskId}`);
        }
        const updatedAt = clock.now();
        const nextTasks = current.tasks.filter((task) => task.taskId !== taskId);
        await persist(nextTasks, updatedAt);
        swap(nextTasks, updatedAt);
      });
    }

    /** @returns {Promise<void>} */
    function flush() {
      return queue;
    }

    const scope = {
      get sessionId() {
        return sessionId;
      },
      get size() {
        return current.tasks.length;
      },
      getTask,
      listTasks,
      insertTask,
      updateTask,
      deleteTask,
      flush,
    };
    return /** @type {import('../contracts/index.js').ConfigScope} */ (Object.freeze(scope));
  }

  /**
   * mkdir + 读取/解析/隔离/建快照。任何失败都让 openScope reject；调用方重建可重试。
   *
   * @param {string | null} sessionId
   * @returns {Promise<import('../contracts/index.js').ConfigScope>}
   */
  async function loadScope(sessionId) {
    const dir = scopeDir(root, sessionId);
    try {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    } catch (error) {
      throw storageError(`创建 scope 目录失败: ${dir}`, { cause: error });
    }

    const file = configFile(root, sessionId);
    let text;
    try {
      text = await fs.readFile(file, 'utf8');
    } catch (error) {
      if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
        return buildScope(sessionId, [], 0);
      }
      throw storageError(`读取配置文件失败: ${file}`, { cause: error });
    }

    const parsed = parseConfigText(text);
    if (parsed.kind === 'version') {
      throw new StoreError(
        FORMAT_VERSION,
        `不支持的 tasks.json 格式版本（只接受 ${CONFIG_FORMAT_VERSION}）: ${file}`,
      );
    }
    if (parsed.kind === 'corrupt') {
      await quarantine(file, parsed.reason);
      return buildScope(sessionId, [], 0);
    }
    return buildScope(sessionId, parsed.tasks, parsed.updatedAt);
  }

  /**
   * @param {string | null} sessionId
   * @returns {Promise<import('../contracts/index.js').ConfigScope>}
   */
  async function openScope(sessionId) {
    if (closed) {
      throw closedError();
    }
    assertScopeSessionId(sessionId);

    const key = scopeKey(sessionId);
    const existing = scopes.get(key);
    if (existing) {
      return existing;
    }
    const pending = openings.get(key);
    if (pending) {
      return pending;
    }

    const opening = loadScope(sessionId)
      .then((scope) => {
        scopes.set(key, scope);
        return scope;
      })
      .finally(() => {
        openings.delete(key);
      });
    openings.set(key, opening);
    return opening;
  }

  /** @returns {Promise<string[]>} */
  async function listSessionIds() {
    const dir = sessionsRoot();
    // 先确认 root 是目录：Windows 上"路径里有文件"会返回 ENOENT（而不是 POSIX 的
    // ENOTDIR），直接按"没有 sessions/"处理会掩盖配置错误。
    let rootInfo;
    try {
      rootInfo = await fs.stat(root);
    } catch (error) {
      if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
        return [];
      }
      throw storageError(`读取 storages 根目录失败: ${root}`, { cause: error });
    }
    if (!rootInfo.isDirectory()) {
      const cause = Object.assign(new Error(`ENOTDIR: 不是目录: ${root}`), { code: 'ENOTDIR' });
      throw storageError(`storages 根路径不是目录: ${root}`, { cause });
    }
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
        return [];
      }
      throw storageError(`读取 sessions 目录失败: ${dir}`, { cause: error });
    }

    /** @type {string[]} */
    const sessionIds = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const sessionId = decodeSessionId(entry.name);
      if (sessionId === null) {
        logger.warn(`config-store: 跳过非法会话目录名: ${entry.name}`);
        continue;
      }
      sessionIds.push(sessionId);
    }
    sessionIds.sort();
    return sessionIds;
  }

  /**
   * @param {string} sessionId
   * @returns {Promise<void>}
   */
  async function deleteSession(sessionId) {
    if (closed) {
      throw closedError();
    }
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw invalidInput('deleteSession: sessionId 必须是非空字符串');
    }

    const key = scopeKey(sessionId);
    const dir = scopeDir(root, sessionId);
    // 先 drain 该 scope 的在途写，避免 rm 与队列里的 persist 竞争。
    const opened = scopes.get(key);
    if (opened) {
      await opened.flush();
    }
    try {
      // global 永不进入 sessions/；force 让不存在时静默成功。
      await removeWithRetry(dir);
    } catch (error) {
      logger.error(`config-store: 删除会话目录失败: ${dir}`, error);
      throw storageError(`删除会话目录失败: ${dir}`, { cause: error });
    }
    // 删除后让下一次 openScope 重新从（不存在的）磁盘加载空作用域。
    scopes.delete(key);
  }

  /** @returns {Promise<void>} */
  function close() {
    if (closePromise) {
      return closePromise;
    }
    closed = true;
    closePromise = (async () => {
      // 等待进行中的 open 落定（失败也算落定），再把所有已建 scope 的队列 drain。
      await Promise.allSettled([...openings.values()]);
      await Promise.all([...scopes.values()].map((scope) => scope.flush()));
    })();
    return closePromise;
  }

  const store = { openScope, listSessionIds, deleteSession, close };
  return /** @type {import('../contracts/index.js').ConfigStore} */ (Object.freeze(store));
}
