/**
 * B06 run-store：按 scope 保存执行记录（按天 JSONL、30 天保留）。
 *
 * 设计见《存储模块设计.md》§4：
 * - `openScope(sessionId|null)`：建目录 + 清理 30 天窗口，不预读；
 * - `append`：per-scope Promise 队列串行，队列顺序 = 文件行顺序；
 * - `read`：最新日期文件 → 最旧，文件内最后一行 → 第一行（时间倒序）；
 * - `close`：等待所有队列 drain，之后 append reject、read 仍可用。
 *
 * 记录时间只由 store 用 `clock.now()` 填，调用方无法覆盖。
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { StoreError } from '../core/errors.js';
import { appendJsonLine, readJsonLines } from '../core/jsonl.js';
import { dayFileName, localDateString, runsDir } from '../core/paths.js';
import { logSafe } from './log.js';
import {
  buildRunRecord,
  freezeRecord,
  isPlainObject,
  isReadableRecord,
  normalizeAppendEntry,
  withRecordCompat,
} from './record.js';
import { matchesQuery, normalizeQuery, resolveDateRange } from './query.js';
import { pruneRunsDir } from './retention.js';

/**
 * 创建执行记录存储。
 *
 * @param {import('../contracts/index.js').StoreOptions} options
 * @returns {import('../contracts/index.js').RunStore}
 */
export function createRunStore(options = {}) {
  if (!isPlainObject(options)) {
    throw new StoreError('invalid-input', 'run-store: options 必须是 plain object');
  }

  const { root, clock, pluginVersion, logger } = options;
  if (typeof root !== 'string' || root.length === 0) {
    throw new StoreError('invalid-input', 'run-store: root 必须是非空字符串');
  }
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function') {
    throw new StoreError('invalid-input', 'run-store: clock 必须提供 now()');
  }
  if (typeof pluginVersion !== 'string' || pluginVersion.length === 0) {
    throw new StoreError('invalid-input', 'run-store: pluginVersion 必须是非空字符串');
  }
  if (
    logger !== undefined &&
    (logger === null || typeof logger !== 'object' || Array.isArray(logger))
  ) {
    throw new StoreError('invalid-input', 'run-store: logger 必须是对象');
  }

  return new RunStore({ root, clock, pluginVersion, logger });
}

class RunStore {
  #root;
  #clock;
  #pluginVersion;
  #logger;
  /** @type {Map<string, { promise: Promise<ScopeRuns> }>} */
  #scopes = new Map();
  #closed = false;

  constructor({ root, clock, pluginVersion, logger }) {
    this.#root = root;
    this.#clock = clock;
    this.#pluginVersion = pluginVersion;
    this.#logger = logger;
  }

  /**
   * 打开（或复用）一个作用域。失败不缓存，允许修复后重试。
   *
   * @param {string | null} sessionId
   * @returns {Promise<ScopeRuns>}
   */
  async openScope(sessionId) {
    if (this.#closed) {
      throw new StoreError('storage-error', 'run-store: 已关闭，不能打开新作用域');
    }
    if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
      throw new StoreError('invalid-input', 'run-store: sessionId 必须是 null 或非空字符串');
    }

    const key = sessionId === null ? 'global' : `session:${sessionId}`;
    const existing = this.#scopes.get(key);
    if (existing) {
      return existing.promise;
    }

    const entry = {
      promise: ScopeRuns.open({
        root: this.#root,
        sessionId,
        clock: this.#clock,
        pluginVersion: this.#pluginVersion,
        logger: this.#logger,
        isClosed: () => this.#closed,
      }),
    };
    // 调用方可能不 await open 的 rejection；这里兜底避免 unhandled rejection。
    entry.promise.catch(() => {});
    this.#scopes.set(key, entry);

    try {
      return await entry.promise;
    } catch (error) {
      if (this.#scopes.get(key) === entry) {
        this.#scopes.delete(key);
      }
      throw error;
    }
  }

  /**
   * 等待所有已打开 scope 的追加队列 drain（不关闭 store）。
   *
   * @returns {Promise<void>}
   */
  async flush() {
    const entries = [...this.#scopes.values()];
    const results = await Promise.allSettled(entries.map((entry) => entry.promise));
    const scopes = results
      .filter((result) => result.status === 'fulfilled')
      .map((result) => result.value);
    await Promise.allSettled(scopes.map((scope) => scope.flush()));
  }

  /**
   * 等待所有 scope 队列 drain；之后写操作 reject，读仍可用。幂等。
   *
   * @returns {Promise<void>}
   */
  async close() {
    this.#closed = true;
    const pendingOpens = [...this.#scopes.values()].map((entry) => entry.promise);
    const results = await Promise.allSettled(pendingOpens);
    const scopes = results
      .filter((result) => result.status === 'fulfilled')
      .map((result) => result.value);
    await Promise.allSettled(scopes.map((scope) => scope.flush()));
  }
}

class ScopeRuns {
  #clock;
  #pluginVersion;
  #logger;
  #dir;
  #today;
  #tail = Promise.resolve();
  #isClosed;

  /**
   * @param {{
   *   sessionId: string | null,
   *   dir: string,
   *   today: string,
   *   clock: import('../contracts/index.js').Clock,
   *   pluginVersion: string,
   *   logger?: import('../contracts/index.js').Logger,
   *   isClosed: () => boolean,
   * }} options
   */
  constructor(options) {
    this.sessionId = options.sessionId;
    this.#dir = options.dir;
    this.#today = options.today;
    this.#clock = options.clock;
    this.#pluginVersion = options.pluginVersion;
    this.#logger = options.logger;
    this.#isClosed = options.isClosed;
  }

  /**
   * 建目录 + 清理保留窗口（不预读历史记录）。
   *
   * @param {{
   *   root: string,
   *   sessionId: string | null,
   *   clock: import('../contracts/index.js').Clock,
   *   pluginVersion: string,
   *   logger?: import('../contracts/index.js').Logger,
   *   isClosed: () => boolean,
   * }} options
   * @returns {Promise<ScopeRuns>}
   */
  static async open(options) {
    const dir = runsDir(options.root, options.sessionId);
    try {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    } catch (error) {
      throw new StoreError('storage-error', `run-store: 无法创建执行记录目录 ${dir}`, {
        cause: error,
      });
    }

    const today = localDateString(options.clock.now());
    await pruneRunsDir(dir, today, options.logger);
    return new ScopeRuns({ ...options, dir, today });
  }

  /**
   * 追加一条执行记录。
   *
   * 入参校验/`detail` 快照在调用时完成；`time` 在执行时取 `clock.now()`，
   * 保证记录时间与所在日期文件一致。
   *
   * @param {{ taskId: string, result: string, detail?: object, simulated?: boolean }} entry
   * @returns {Promise<void>}
   */
  append(entry) {
    if (this.#isClosed()) {
      return Promise.reject(
        new StoreError('storage-error', 'run-store: 已关闭，不能追加执行记录'),
      );
    }

    let normalized;
    try {
      normalized = normalizeAppendEntry(entry);
    } catch (error) {
      return Promise.reject(error);
    }

    return this.#enqueue(async () => {
      const time = this.#clock.now();
      const date = localDateString(time);
      await this.#ensureToday(date);

      const file = path.join(this.#dir, dayFileName(date));
      const record = buildRunRecord(this.#pluginVersion, time, normalized);
      try {
        await appendJsonLine(file, record);
      } catch (error) {
        logSafe(this.#logger, 'error', 'run-store: 追加执行记录失败', file, error);
        throw new StoreError('storage-error', `run-store: 无法追加执行记录 ${file}`, {
          cause: error,
        });
      }
    });
  }

  /**
   * 时间倒序查询，支持分页与过滤。
   *
   * @param {import('../contracts/index.js').RunQuery} [options]
   * @returns {Promise<{
   *   records: ReadonlyArray<Readonly<import('../contracts/index.js').RunRecord>>,
   *   hasMore: boolean,
   * }>}
   */
  async read(options) {
    const query = normalizeQuery(options);
    if (query.empty) {
      return { records: Object.freeze([]), hasMore: false };
    }

    const today = localDateString(this.#clock.now());
    const dates = resolveDateRange(query, today);
    if (dates === null) {
      return { records: Object.freeze([]), hasMore: false };
    }

    /** @type {ReadonlyArray<Readonly<import('../contracts/index.js').RunRecord>>} */
    const records = [];
    let skipped = 0;

    for (const date of dates) {
      const file = path.join(this.#dir, dayFileName(date));
      /** @type {unknown[]} */
      let values;
      try {
        values = [];
        const onInvalid = (info) => {
          logSafe(
            this.#logger,
            'warn',
            'run-store: 跳过坏行',
            file,
            info.lineNumber,
            info.reason,
          );
        };
        for await (const value of readJsonLines(file, { onInvalid })) {
          values.push(value);
        }
      } catch (error) {
        // 整文件读取失败（EISDIR/EACCES/流中断等）：log 后跳过该文件
        logSafe(this.#logger, 'warn', 'run-store: 跳过无法读取的执行记录文件', file, error);
        continue;
      }

      for (let index = values.length - 1; index >= 0; index -= 1) {
        const raw = values[index];
        if (!isReadableRecord(raw)) {
          logSafe(this.#logger, 'warn', 'run-store: 跳过形状非法的执行记录', file, index);
          continue;
        }
        const value = withRecordCompat(raw);
        if (!matchesQuery(query, value)) {
          continue;
        }
        if (skipped < query.offset) {
          skipped += 1;
          continue;
        }
        if (records.length === query.limit) {
          return { records: Object.freeze(records), hasMore: true };
        }
        records.push(freezeRecord(value));
      }
    }

    return { records: Object.freeze(records), hasMore: false };
  }

  /**
   * 等待当前追加队列 drain。
   *
   * @returns {Promise<void>}
   */
  flush() {
    return this.#tail.then(() => undefined);
  }

  /**
   * 跨天：更新当前日期并清理保留窗口。
   *
   * @param {string} date
   * @returns {Promise<void>}
   */
  async #ensureToday(date) {
    if (date === this.#today) {
      return;
    }
    this.#today = date;
    await pruneRunsDir(this.#dir, date, this.#logger);
  }

  /**
   * per-scope 串行队列；失败 reject 给该次调用，但不阻断后续操作。
   *
   * @template T
   * @param {() => Promise<T>} operation
   * @returns {Promise<T>}
   */
  #enqueue(operation) {
    const run = this.#tail.then(operation);
    this.#tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
