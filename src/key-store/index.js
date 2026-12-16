/**
 * B22 key-store：显式键值持久化。
 *
 * 与变量表完全独立的 KV；每个 scope 一个 append-only JSONL，
 * 内存先行、串行 append、低频 compaction。读接口同步读内存。
 */

import { appendJsonLine } from '../core/jsonl.js';
import { keysFile } from '../core/paths.js';
import { StoreError } from '../core/errors.js';
import {
  assertScalarValue,
  isValidKeySegment,
  parseKeyRef,
} from './keys.js';
import {
  MAX_KEYS,
  MAX_COMPACTED_BYTES,
  compactKeyFile,
  loadKeyScope,
  shouldCompact,
  COMPACT_LINES,
  COMPACT_BYTES,
} from './replay.js';
import { buildKeyRecord } from './records.js';

const NOOP = () => {};
const NOOP_LOGGER = Object.freeze({ debug: NOOP, info: NOOP, warn: NOOP, error: NOOP });

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function normalizeLogger(logger) {
  if (logger === undefined || logger === null) return NOOP_LOGGER;
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw new StoreError('invalid-input', 'key-store: logger 必须是对象或省略');
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? (...args) => logger[level](...args) : NOOP;
  return { debug: pick('debug'), info: pick('info'), warn: pick('warn'), error: pick('error') };
}

/**
 * @param {string} sessionId
 * @param {string} message
 * @returns {StoreError}
 */
function storageError(message, cause) {
  return new StoreError('storage-error', message, cause === undefined ? {} : { cause });
}

/**
 * 单个 KV scope。
 */
class KeyScope {
  #sessionId;
  #file;
  #values;
  #times;
  #clock;
  #logger;
  #closed = false;
  #queue = Promise.resolve();

  /**
   * @param {object} options
   * @param {string | null} options.sessionId
   * @param {string} options.file
   * @param {Map<string, import('../contracts/index.js').VarValue>} options.values
   * @param {Map<string, number>} [options.times] key → 最后写入时间（epoch ms）
   * @param {{ now: () => number }} options.clock
   * @param {import('../contracts/index.js').Logger} options.logger
   */
  constructor({ sessionId, file, values, times, clock, logger }) {
    this.#sessionId = sessionId;
    this.#file = file;
    this.#values = values;
    this.#times = times instanceof Map ? times : new Map();
    this.#clock = clock;
    this.#logger = logger;
  }

  get sessionId() {
    return this.#sessionId;
  }

  /**
   * @param {string} segment
   * @returns {import('../contracts/index.js').VarValue | undefined}
   */
  get(segment) {
    return this.#values.get(segment);
  }

  /**
   * @param {string} segment
   * @returns {boolean}
   */
  has(segment) {
    return this.#values.has(segment);
  }

  count() {
    return this.#values.size;
  }

  /**
   * @returns {Array<{ key: string, value: import('../contracts/index.js').VarValue, updatedAt: number | null }>}
   */
  list() {
    return [...this.#values]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, value]) => ({
        key,
        value,
        updatedAt: this.#times.get(key) ?? null,
      }));
  }

  /**
   * 提交一批 segment 变更；内存同步生效，append 进串行队列。
   *
   * @param {Map<string, import('../contracts/index.js').VarValue | null>} changes
   * @returns {Promise<void>}
   */
  commit(changes) {
    if (this.#closed) {
      return Promise.reject(storageError('key-store scope 已关闭：拒绝写入'));
    }
    if (!(changes instanceof Map)) {
      return Promise.reject(new StoreError('invalid-input', 'key-store commit 需要 Map'));
    }

    /** @type {Array<{ key: string, value: import('../contracts/index.js').VarValue | null }>} */
    const entries = [];
    /** @type {Set<string>} */
    const seen = new Set();
    let added = 0;
    for (const [key, value] of changes) {
      if (!isValidKeySegment(key)) {
        return Promise.reject(new StoreError('invalid-input', `非法 key segment: ${String(key)}`));
      }
      if (seen.has(key)) {
        return Promise.reject(new StoreError('invalid-input', `同批 key 重复: ${key}`));
      }
      seen.add(key);
      try {
        assertScalarValue(value);
      } catch (error) {
        return Promise.reject(error);
      }
      const isNew = value !== null && !this.#values.has(key);
      if (isNew && this.#values.size + added >= MAX_KEYS) {
        return Promise.reject(
          new StoreError('invalid-input', `每个作用域最多 ${MAX_KEYS} 个 key（${this.#sessionId ?? 'global'}）`),
        );
      }
      if (isNew) added += 1;
      entries.push({ key, value });
    }

    const time = this.#clock.now();
    for (const { key, value } of entries) {
      if (value === null) {
        this.#values.delete(key);
        this.#times.delete(key);
      } else {
        this.#values.set(key, value);
        this.#times.set(key, time);
      }
    }

    const lines = entries.map(({ key, value }) =>
      JSON.stringify(value === null ? buildKeyRecord('del', key, null, time) : buildKeyRecord('set', key, value, time)),
    );

    this.#queue = this.#queue
      .then(async () => {
        try {
          for (const line of lines) {
            await appendJsonLine(this.#file, JSON.parse(line));
          }
        } catch (error) {
          // fail-open：内存已生效，不回滚；队列继续。
          this.#logger.error(
            `key-store: append 失败（sessionId=${this.#sessionId ?? 'global'}，${error instanceof Error ? error.message : String(error)}）`,
          );
        }
      })
      .catch((error) => {
        this.#logger.error(
          `key-store: 队列异常（sessionId=${this.#sessionId ?? 'global'}，${error instanceof Error ? error.message : String(error)}）`,
        );
      });
    return this.#queue;
  }

  flush() {
    return this.#queue;
  }

  async close() {
    await this.flush();
    this.#closed = true;
  }
}

/**
 * @param {{
 *   root: string,
 *   clock?: { now: () => number },
 *   logger?: import('../contracts/index.js').Logger,
 *   pluginVersion?: string,
 * }} options
 */
export function createKeyStore(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new StoreError('invalid-input', 'createKeyStore: options 必须是对象');
  }
  const { root, clock = { now: () => Date.now() }, logger: rawLogger, pluginVersion: _pluginVersion } = options;
  if (typeof root !== 'string' || root.length === 0) {
    throw new StoreError('invalid-input', 'createKeyStore: root 必须是非空字符串');
  }
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function') {
    throw new StoreError('invalid-input', 'createKeyStore: clock.now 必须是函数');
  }
  const logger = normalizeLogger(rawLogger);
  /** @type {Map<string, Promise<KeyScope>>} */
  const scopes = new Map();
  /** @type {boolean} */
  let closed = false;

  /**
   * @param {string | null} sessionId
   * @returns {string}
   */
  function cacheKey(sessionId) {
    return sessionId === null ? 'global' : `session:${sessionId}`;
  }

  /**
   * @param {string | null} sessionId
   * @returns {Promise<KeyScope>}
   */
  async function openScope(sessionId) {
    if (closed) {
      throw storageError('key-store 已关闭：openScope 不可用');
    }
    if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
      throw new StoreError('invalid-input', 'key-store: sessionId 必须是 null 或非空字符串');
    }
    const key = cacheKey(sessionId);
    const cached = scopes.get(key);
    if (cached !== undefined) return cached;

    const promise = (async () => {
      const file = keysFile(root, sessionId);
      let loaded;
      try {
        loaded = await loadKeyScope(file, logger);
      } catch (error) {
        // fail-open：KV 坏文件不能阻止任务/插件启动。
        logger.error(
          `key-store: 加载失败，按空 scope 继续（sessionId=${sessionId ?? 'global'}，${error instanceof Error ? error.message : String(error)}）`,
        );
        loaded = { values: new Map(), times: new Map(), lineCount: 0, bytes: 0 };
      }
      if (loaded.values.size > MAX_KEYS) {
        logger.warn(
          `key-store: 回放出 ${loaded.values.size} 个 key，超过上限 ${MAX_KEYS}（sessionId=${sessionId ?? 'global'}）；保留现有数据，但拒绝新增`,
        );
      }
      if (shouldCompact(loaded.lineCount, loaded.bytes)) {
        try {
          await compactKeyFile(file, loaded.values, loaded.times, clock.now());
          loaded = { values: loaded.values, times: loaded.times, lineCount: loaded.values.size, bytes: 0 };
        } catch (error) {
          logger.error(
            `key-store: compaction 失败，保留原日志（sessionId=${sessionId ?? 'global'}，${error instanceof Error ? error.message : String(error)}）`,
          );
        }
      }
      return new KeyScope({
        sessionId,
        file,
        values: loaded.values,
        times: loaded.times,
        clock,
        logger,
      });
    })();

    scopes.set(key, promise);
    try {
      const scope = await promise;
      scopes.set(key, scope);
      return scope;
    } catch (error) {
      scopes.delete(key);
      throw error;
    }
  }

  /**
   * @param {string | null} sessionId
   * @returns {KeyScope | undefined}
   */
  function getScope(sessionId) {
    // 只能同步返回已经打开的 scope；异步 open 由调用方 await。
    const value = scopes.get(cacheKey(sessionId));
    if (value === undefined) return undefined;
    return value instanceof Promise ? undefined : value;
  }

  function hasScope(sessionId) {
    return getScope(sessionId) !== undefined;
  }

  /**
   * @param {string} fullKey
   * @returns {import('../contracts/index.js').VarValue | undefined}
   */
  function get(fullKey) {
    const ref = parseKeyRef(fullKey);
    if (ref.kind === 'bare') {
      throw new StoreError('invalid-input', `key-store.get 需要完整 key: ${fullKey}`);
    }
    const scope = getScope(ref.sessionId);
    return scope === undefined ? undefined : scope.get(ref.segment);
  }

  /**
   * @param {string} sessionId
   * @returns {KeyScope | undefined}
   */
  function list(sessionId) {
    return getScope(sessionId);
  }

  /**
   * @param {Map<string, import('../contracts/index.js').VarValue | null>} changes
   * @returns {Promise<void>}
   */
  async function commit(changes) {
    if (!(changes instanceof Map)) {
      throw new StoreError('invalid-input', 'key-store.commit 需要 Map<fullKey, value|null>');
    }
    /** @type {Map<string, Map<string, import('../contracts/index.js').VarValue | null>>} */
    const grouped = new Map();
    for (const [fullKey, value] of changes) {
      const ref = parseKeyRef(fullKey);
      if (ref.kind === 'bare') {
        throw new StoreError('invalid-input', `commit 需要完整 key: ${fullKey}`);
      }
      const scopeKey = cacheKey(ref.sessionId);
      const bucket = grouped.get(scopeKey) ?? new Map();
      bucket.set(ref.segment, value);
      grouped.set(scopeKey, bucket);
    }

    const pending = [];
    for (const [scopeKey, bucket] of grouped) {
      const scope = getScope(scopeKey === 'global' ? null : scopeKey.slice('session:'.length));
      if (scope === undefined) {
        logger.error(`key-store: commit 目标作用域未加载: ${scopeKey}`);
        continue;
      }
      pending.push(scope.commit(bucket));
    }
    await Promise.all(pending);
  }

  /**
   * @param {string | null} sessionId
   * @returns {Promise<void>}
   */
  async function closeScope(sessionId) {
    const key = cacheKey(sessionId);
    const entry = scopes.get(key);
    if (entry === undefined) return;
    scopes.delete(key);
    try {
      const scope = await entry;
      await scope.close();
    } catch (error) {
      logger.error(
        `key-store: 关闭 scope 失败（sessionId=${sessionId ?? 'global'}，${error instanceof Error ? error.message : String(error)}）`,
      );
    }
  }

  function dropScope(sessionId) {
    scopes.delete(cacheKey(sessionId));
  }

  async function flush() {
    const entries = [...scopes.values()];
    await Promise.all(entries.map(async (entry) => {
      try {
        const scope = await entry;
        await scope.flush();
      } catch {
        // 已有日志；flush 不抛。
      }
    }));
  }

  async function close() {
    closed = true;
    await flush();
    await Promise.all([...scopes.values()].map(async (entry) => {
      try {
        const scope = await entry;
        await scope.close();
      } catch {
        // 关闭失败只记录过；继续。
      }
    }));
    scopes.clear();
  }

  return {
    openScope,
    getScope,
    hasScope,
    get,
    list,
    commit,
    closeScope,
    dropScope,
    flush,
    close,
  };
}

export { KeyScope };
export { COMPACT_BYTES, COMPACT_LINES, MAX_KEYS, MAX_COMPACTED_BYTES };
