/**
 * B05 state-store：按 scope 的任务状态，按天 JSONL、内存先行、单写者队列。
 *
 * 设计见《存储模块设计.md》§3：
 * - `openScope` 回放 `<state>/YYYY-MM-DD.jsonl`（新日期 → 旧日期）+ 7 天保留清理；
 * - 读接口同步读冻结副本；写接口内存立即生效，落盘 promise 独立；
 * - 追加失败 fail-open（不回滚内存、队列继续），加载失败 reject；
 * - 跨天（host 本地时区）清零 `executedToday` 并把新记录写到新日期文件。
 *
 * 只通过 `core/paths.js` 拼路径与算日期，只追加（不重写文件）。
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { StoreError } from '../core/errors.js';
import { appendJsonLine } from '../core/jsonl.js';
import { dayFileName, localDateString, scopeDir, stateDir } from '../core/paths.js';
import {
  assertTaskId,
  buildStateRecord,
  buildTombstone,
  normalizeState,
} from './records.js';
import { loadStates, pruneDayFiles } from './replay.js';

const NOOP = () => {};

/**
 * 把同步异常统一成 StoreError：StoreError 原样保留，其余包成 storage-error（保留 cause）。
 *
 * @param {unknown} error
 * @returns {StoreError}
 */
function toWriteError(error) {
  if (error instanceof StoreError) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new StoreError('storage-error', `state-store: 写入失败（${message}）`, { cause: error });
}

const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/**
 * 规范化注入的 logger：缺失方法退化为 no-op，logger 本身非法则 invalid-input。
 *
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function resolveLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw new StoreError('invalid-input', 'logger 必须是对象或省略');
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? logger[level].bind(logger) : NOOP;
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  });
}

/**
 * 单个 scope 的状态视图。
 *
 * `setState` / `deleteTask` 同步改内存后把追加任务放进本 scope 的串行队列；
 * 返回的 promise 只表示「这次落盘」的成败，失败不回滚内存。
 */
class ScopeState {
  #store;
  #sessionId;
  #dir;
  #clock;
  #pluginVersion;
  #logger;
  #states;
  #today;
  #queue = Promise.resolve();

  /**
   * @param {object} options
   * @param {StateStore} options.store
   * @param {string | null} options.sessionId
   * @param {string} options.dir
   * @param {import('../contracts/index.js').Clock} options.clock
   * @param {string} options.pluginVersion
   * @param {import('../contracts/index.js').Logger} options.logger
   * @param {Map<string, Readonly<object>>} options.states
   * @param {string} options.today
   */
  constructor({ store, sessionId, dir, clock, pluginVersion, logger, states, today }) {
    this.#store = store;
    this.#sessionId = sessionId;
    this.#dir = dir;
    this.#clock = clock;
    this.#pluginVersion = pluginVersion;
    this.#logger = logger;
    this.#states = states;
    this.#today = today;
  }

  /** @returns {string | null} */
  get sessionId() {
    return this.#sessionId;
  }

  /**
   * 同步读冻结状态；无记录返回 undefined。
   *
   * @param {string} taskId
   * @returns {Readonly<object> | undefined}
   */
  getState(taskId) {
    assertTaskId(taskId);
    this.#ensureToday();
    return this.#states.get(taskId);
  }

  /**
   * 快照数组（新数组、冻结），顺序为任务首次出现顺序。
   *
   * @returns {ReadonlyArray<{ taskId: string, state: Readonly<object> }>}
   */
  listStates() {
    this.#ensureToday();
    const entries = [];
    for (const [taskId, state] of this.#states) {
      entries.push(Object.freeze({ taskId, state }));
    }
    return Object.freeze(entries);
  }

  /**
   * 校验后先同步更新内存，再串行追加到今天的文件。
   *
   * @param {string} taskId
   * @param {object} state
   * @returns {Promise<void>}
   */
  setState(taskId, state) {
    try {
      return this.#setState(taskId, state);
    } catch (error) {
      // 同步异常（例如坏时钟让日期计算抛 TypeError）也统一转成 rejected promise（§1.7/D12）。
      return Promise.reject(toWriteError(error));
    }
  }

  /**
   * @param {string} taskId
   * @param {import('../contracts/index.js').TaskState} state
   * @returns {Promise<void>}
   */
  #setState(taskId, state) {
    if (this.#store.closed) {
      return Promise.reject(new StoreError('storage-error', 'state-store 已关闭：拒绝写入'));
    }
    let normalized;
    try {
      assertTaskId(taskId);
      normalized = normalizeState(state);
    } catch (error) {
      return Promise.reject(error);
    }

    this.#ensureToday();
    this.#states.set(taskId, normalized);

    const time = this.#clock.now();
    const record = buildStateRecord({
      pluginVersion: this.#pluginVersion,
      time,
      taskId,
      state: normalized,
    });
    return this.#append(record, time);
  }

  /**
   * 内存立即删除 + 追加 tombstone；任务不在内存时幂等返回已 resolve 的 promise。
   *
   * @param {string} taskId
   * @returns {Promise<void>}
   */
  deleteTask(taskId) {
    try {
      return this.#deleteTask(taskId);
    } catch (error) {
      return Promise.reject(toWriteError(error));
    }
  }

  /**
   * @param {string} taskId
   * @returns {Promise<void>}
   */
  #deleteTask(taskId) {
    if (this.#store.closed) {
      return Promise.reject(new StoreError('storage-error', 'state-store 已关闭：拒绝写入'));
    }
    try {
      assertTaskId(taskId);
    } catch (error) {
      return Promise.reject(error);
    }

    this.#ensureToday();
    if (!this.#states.has(taskId)) {
      return Promise.resolve();
    }
    this.#states.delete(taskId);

    const time = this.#clock.now();
    const tombstone = buildTombstone({
      pluginVersion: this.#pluginVersion,
      time,
      taskId,
    });
    return this.#append(tombstone, time);
  }

  /**
   * 等待本 scope 当前队列 drain；历史失败不影响 flush 本身。
   *
   * @returns {Promise<void>}
   */
  flush() {
    return this.#queue.then(NOOP);
  }

  /**
   * @param {object} record
   * @param {number} time
   * @returns {Promise<void>}
   */
  #append(record, time) {
    const file = path.join(this.#dir, dayFileName(localDateString(time)));
    return this.#enqueue(async () => {
      try {
        await appendJsonLine(file, record);
      } catch (cause) {
        throw new StoreError('storage-error', `追加状态记录失败: ${file}`, { cause });
      }
    });
  }

  /**
   * 串行队列：一次失败只 reject 该次调用，链条吞掉错误后继续。
   *
   * @param {() => Promise<unknown>} operation
   * @returns {Promise<void>}
   */
  #enqueue(operation) {
    const run = this.#queue.then(operation).then(NOOP);
    this.#queue = run.then(NOOP, (error) => {
      this.#logger.error('state-store: 状态追加失败', error);
    });
    return run;
  }

  /**
   * 跨天入口：日期变化时清零所有任务的 `executedToday`，更新 #today，并入队保留清理。
   */
  #ensureToday() {
    const today = localDateString(this.#clock.now());
    if (today === this.#today) {
      return;
    }

    for (const [taskId, state] of this.#states) {
      if (state.executedToday === 0) {
        continue;
      }
      this.#states.set(taskId, Object.freeze({ ...state, executedToday: 0 }));
    }
    this.#today = today;

    // 读路径不能 await：清理作为队列任务执行，失败由 prune 自己 log。
    if (!this.#store.closed) {
      const dir = this.#dir;
      const logger = this.#logger;
      this.#enqueue(() => pruneDayFiles(dir, today, logger));
    }
  }
}

/** 任务状态存储（一个 root 一个实例，多 scope 并行、每 scope 串行）。 */
class StateStore {
  #root;
  #clock;
  #pluginVersion;
  #logger;
  /** @type {Map<string, Promise<ScopeState>>} */
  #scopes = new Map();
  #closed = false;
  /** @type {Promise<void> | null} */
  #closing = null;

  /**
   * @param {{ root: string, clock: import('../contracts/index.js').Clock, pluginVersion: string, logger: import('../contracts/index.js').Logger }} options
   */
  constructor({ root, clock, pluginVersion, logger }) {
    this.#root = root;
    this.#clock = clock;
    this.#pluginVersion = pluginVersion;
    this.#logger = logger;
  }

  /** @returns {boolean} 是否已关闭（只影响写） */
  get closed() {
    return this.#closed;
  }

  /**
   * 加载 + 回放 + 清理一个 scope；并发 open 同一 scope 共享同一个 promise。
   *
   * @param {string | null} sessionId
   * @returns {Promise<ScopeState>}
   */
  openScope(sessionId) {
    if (this.#closed) {
      return Promise.reject(new StoreError('storage-error', 'state-store 已关闭：不能打开 scope'));
    }
    try {
      this.#assertSessionId(sessionId);
    } catch (error) {
      return Promise.reject(error);
    }

    const key = scopeDir(this.#root, sessionId);
    const cached = this.#scopes.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const tracked = this.#loadScope(sessionId).catch((error) => {
      this.#scopes.delete(key);
      throw error;
    });
    this.#scopes.set(key, tracked);
    return tracked;
  }

  /**
   * 等待所有已打开 scope 的追加队列 drain。
   *
   * @returns {Promise<void>}
   */
  async flush() {
    for (const scope of await this.#settleScopes()) {
      await scope.flush();
    }
  }

  /**
   * 关闭：先拒绝新写，再 drain 所有已打开 scope 的队列。幂等。
   *
   * @returns {Promise<void>}
   */
  close() {
    if (this.#closing !== null) {
      return this.#closing;
    }
    this.#closed = true;
    this.#closing = (async () => {
      for (const scope of await this.#settleScopes()) {
        await scope.flush();
      }
    })();
    return this.#closing;
  }

  /**
   * @param {unknown} sessionId
   */
  #assertSessionId(sessionId) {
    if (sessionId === null) {
      return;
    }
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw new StoreError('invalid-input', 'sessionId 必须是 null 或非空字符串');
    }
  }

  /**
   * @returns {Promise<ScopeState[]>}
   */
  async #settleScopes() {
    const settled = await Promise.allSettled([...this.#scopes.values()]);
    const scopes = [];
    for (const result of settled) {
      if (result.status === 'fulfilled') {
        scopes.push(result.value);
      } else {
        this.#logger.warn('state-store: openScope 失败，关闭时跳过', result.reason);
      }
    }
    return scopes;
  }

  /**
   * @param {string | null} sessionId
   * @returns {Promise<ScopeState>}
   */
  async #loadScope(sessionId) {
    const dir = stateDir(this.#root, sessionId);
    try {
      await fs.mkdir(scopeDir(this.#root, sessionId), { recursive: true, mode: 0o700 });
      // 与 B06 一致：openScope 即建立 day-file 目录（保留清理按目录扫描，空目录也合法）。
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    } catch (cause) {
      throw new StoreError(
        'storage-error',
        `创建作用域目录失败: ${sessionId ?? 'global'}`,
        { cause },
      );
    }

    const today = localDateString(this.#clock.now());
    // 先清理保留窗口，再回放：窗口外的文件即使删除失败也不应进入内存。
    await pruneDayFiles(dir, today, this.#logger);
    const states = await loadStates(dir, today, this.#logger);

    return new ScopeState({
      store: this,
      sessionId,
      dir,
      clock: this.#clock,
      pluginVersion: this.#pluginVersion,
      logger: this.#logger,
      states,
      today,
    });
  }
}

/**
 * 创建任务状态存储。
 *
 * @param {import('../contracts/index.js').StoreOptions} options
 * @returns {import('../contracts/index.js').StateStore}
 */
export function createStateStore(options) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new StoreError('invalid-input', 'createStateStore 需要选项对象');
  }
  const { root, clock, pluginVersion, logger } = options;
  if (typeof root !== 'string' || root.length === 0) {
    throw new StoreError('invalid-input', 'root 必须是非空字符串');
  }
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function') {
    throw new StoreError('invalid-input', 'clock 必须是带 now() 的对象');
  }
  if (typeof pluginVersion !== 'string' || pluginVersion.length === 0) {
    throw new StoreError('invalid-input', 'pluginVersion 必须是非空字符串');
  }
  return new StateStore({ root, clock, pluginVersion, logger: resolveLogger(logger) });
}
