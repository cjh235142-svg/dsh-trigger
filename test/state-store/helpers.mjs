/**
 * B05 state-store 测试辅助：假时钟、临时存储根、日志收集器、JSONL 读写。
 *
 * 假时钟只满足 contracts 的 Clock 形状里 B05 实际用到的 `now()`；
 * setTimeout/clearTimeout 保留为显式失败的桩，避免误用后静默通过。
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { appendJsonLine } from '../../src/core/jsonl.js';
import { dayFileName, stateDir } from '../../src/core/paths.js';

export const PLUGIN_VERSION = '0.1.0';

/** 可控假时钟；now() 可设置 / 推进。 */
export class TestClock {
  #now;

  /**
   * @param {number} start 初始 UNIX 毫秒
   */
  constructor(start) {
    if (typeof start !== 'number' || !Number.isFinite(start)) {
      throw new TypeError('TestClock: start 必须是有限数字');
    }
    this.#now = start;
  }

  /** @returns {number} */
  now() {
    return this.#now;
  }

  /**
   * 直接设置当前时间（可前可后）。
   *
   * @param {number} timestamp
   * @returns {number}
   */
  set(timestamp) {
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
      throw new TypeError('TestClock.set: timestamp 必须是有限数字');
    }
    this.#now = timestamp;
    return this.#now;
  }

  /**
   * 向前推进。
   *
   * @param {number} ms
   * @returns {number}
   */
  advance(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
      throw new TypeError('TestClock.advance: ms 必须是非负有限数字');
    }
    this.#now += ms;
    return this.#now;
  }

  setTimeout() {
    throw new Error('B05 state-store 不应使用 setTimeout');
  }

  clearTimeout() {
    throw new Error('B05 state-store 不应使用 clearTimeout');
  }
}

/**
 * 用本地时区构造时间戳，保证与 `localDateString` 的天界一致。
 *
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day
 * @param {number} [hour]
 * @param {number} [minute]
 * @param {number} [second]
 * @param {number} [ms]
 * @returns {number}
 */
export function localTime(year, month, day, hour = 12, minute = 0, second = 0, ms = 0) {
  return new Date(year, month - 1, day, hour, minute, second, ms).getTime();
}

/**
 * 建临时存储根，并在测试结束后删除。
 *
 * @param {import('node:test').TestContext} t
 * @returns {Promise<string>}
 */
export async function makeTempRoot(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-trigger-b05-'));
  t.after(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });
  return root;
}

/**
 * 静默 logger（默认行为，不产生噪声）。
 *
 * @returns {import('../../src/contracts/index.js').Logger}
 */
export function silentLogger() {
  return { debug() {}, info() {}, warn() {}, error() {} };
}

/**
 * 记录型 logger，供断言 warn/error 调用。
 *
 * @returns {{ logger: object, entries: Array<{ level: string, args: unknown[] }>, warnings: () => Array<object>, errors: () => Array<object> }}
 */
export function recordingLogger() {
  /** @type {Array<{ level: string, args: unknown[] }>} */
  const entries = [];
  const make = (level) => (...args) => {
    entries.push({ level, args });
  };
  return {
    logger: {
      debug: make('debug'),
      info: make('info'),
      warn: make('warn'),
      error: make('error'),
    },
    entries,
    warnings: () => entries.filter((entry) => entry.level === 'warn'),
    errors: () => entries.filter((entry) => entry.level === 'error'),
  };
}

/**
 * 标准 state 的默认值。
 *
 * @param {object} [overrides]
 * @returns {object}
 */
export function makeState(overrides = {}) {
  return {
    executedToday: 0,
    executedTotal: 0,
    lastActionTime: null,
    ...overrides,
  };
}

/**
 * 构造合法状态记录（可覆盖任意字段，便于造坏记录）。
 *
 * @param {object} options
 * @param {number} options.time
 * @param {string} options.taskId
 * @param {object} [options.state]
 * @param {boolean} [options.deleted]
 * @param {string} [options.pluginVersion]
 * @param {number} [options.v]
 * @returns {object}
 */
export function makeRecord({
  time,
  taskId,
  state,
  deleted = false,
  pluginVersion = PLUGIN_VERSION,
  v = 1,
}) {
  /** @type {Record<string, unknown>} */
  const record = { v, pluginVersion, time, taskId, deleted };
  if (!deleted) {
    record.state = state ?? makeState();
  }
  return record;
}

/**
 * 向某天的状态文件追加一条记录（自动建目录）。
 *
 * @param {string} root
 * @param {string | null} sessionId
 * @param {string} date `YYYY-MM-DD`
 * @param {object} record
 * @returns {Promise<string>} 文件路径
 */
export async function appendRecord(root, sessionId, date, record) {
  const file = path.join(stateDir(root, sessionId), dayFileName(date));
  await appendJsonLine(file, record);
  return file;
}

/**
 * 用给定记录批量创建某天文件（每条都是一行）。
 *
 * @param {string} root
 * @param {string | null} sessionId
 * @param {string} date
 * @param {object[]} records
 * @returns {Promise<string>}
 */
export async function writeDayFile(root, sessionId, date, records) {
  const file = path.join(stateDir(root, sessionId), dayFileName(date));
  for (const record of records) {
    await appendJsonLine(file, record);
  }
  return file;
}

/**
 * 直接写原始文本（用于造坏 JSON 行）。
 *
 * @param {string} file
 * @param {string} text
 * @returns {Promise<void>}
 */
export async function writeRaw(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.writeFile(file, text);
}

/**
 * 读 JSONL 的原始非空行。
 *
 * @param {string} file
 * @returns {Promise<string[]>}
 */
export async function readLines(file) {
  const text = await fs.readFile(file, 'utf8');
  return text.split('\n').filter((line) => line !== '');
}

/**
 * 读 JSONL 并解析每一行。
 *
 * @param {string} file
 * @returns {Promise<object[]>}
 */
export async function readRecords(file) {
  return (await readLines(file)).map((line) => JSON.parse(line));
}

/**
 * 文件是否存在。
 *
 * @param {string} file
 * @returns {Promise<boolean>}
 */
export async function exists(file) {
  try {
    await fs.stat(file);
    return true;
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
