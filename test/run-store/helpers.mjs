/**
 * B06 run-store 测试辅助：临时根目录、本地日期、构造历史 JSONL、捕获 logger。
 *
 * 日期/时间都用本地 Date 构造，保证 `localDateString()` 在任何 host 时区下
 * 都落在测试想要的日期上（取本地中午，避开夏令时边界）。
 */

import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { dayFileName, runsDir } from '../../src/core/paths.js';

export const PLUGIN_VERSION = '0.1.0-test';

/**
 * 本地时间 → UNIX 毫秒。
 *
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day
 * @param {number} [hour]
 * @param {number} [minute]
 * @returns {number}
 */
export function localTime(year, month, day, hour = 12, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

export const BASE_TIME = localTime(2026, 11, 21);

/**
 * `YYYY-MM-DD` 加减天数，返回本地日历日期字符串。
 *
 * @param {string} date
 * @param {number} days
 * @returns {string}
 */
export function shiftDate(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(year, month - 1, day + days);
  return [
    String(shifted.getFullYear()).padStart(4, '0'),
    String(shifted.getMonth() + 1).padStart(2, '0'),
    String(shifted.getDate()).padStart(2, '0'),
  ].join('-');
}

/**
 * 日期字符串 → 本地中午的 UNIX 毫秒。
 *
 * @param {string} date
 * @returns {number}
 */
export function dateNoon(date) {
  const [year, month, day] = date.split('-').map(Number);
  return localTime(year, month, day, 12);
}

/**
 * 每个测试一个临时 storage root，测试结束自动清理。
 *
 * @param {import('node:test').TestContext} t
 * @returns {Promise<string>}
 */
export async function makeRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-trigger-b06-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

/**
 * @param {string} root
 * @param {string} date
 * @param {string | null} [sessionId]
 * @returns {string}
 */
export function runFile(root, date, sessionId = null) {
  return path.join(runsDir(root, sessionId), dayFileName(date));
}

/**
 * 直接写历史 JSONL（测试“读取外部已有文件”的入口）。
 *
 * @param {string} root
 * @param {string} date
 * @param {Array<object | string>} lines 对象会被 JSON.stringify；字符串原样写入
 * @param {string | null} [sessionId]
 */
export async function writeRunLines(root, date, lines, sessionId = null) {
  const file = runFile(root, date, sessionId);
  await mkdir(path.dirname(file), { recursive: true });
  const text = lines
    .map((line) => (typeof line === 'string' ? line : JSON.stringify(line)))
    .join('\n');
  await writeFile(file, text.length === 0 ? '' : `${text}\n`, 'utf8');
}

/**
 * 读取一个日期文件的全部 JSON 行（测试断言落盘内容用）。
 *
 * @param {string} root
 * @param {string} date
 * @param {string | null} [sessionId]
 * @returns {Promise<object[]>}
 */
export async function readRunFile(root, date, sessionId = null) {
  const text = await readFile(runFile(root, date, sessionId), 'utf8');
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

/**
 * 构造一条完整的历史执行记录。
 *
 * @param {object} [overrides]
 * @returns {object}
 */
export function makeRecord(overrides = {}) {
  return {
    v: 1,
    pluginVersion: PLUGIN_VERSION,
    time: BASE_TIME,
    taskId: 'task-1',
    result: 'executed',
    detail: {},
    ...overrides,
  };
}

/**
 * runs 目录下的全部条目名（升序）。
 *
 * @param {string} root
 * @param {string | null} [sessionId]
 * @returns {Promise<string[]>}
 */
export async function listRunEntries(root, sessionId = null) {
  const { readdir } = await import('node:fs/promises');
  const entries = await readdir(runsDir(root, sessionId));
  return entries.sort();
}

/**
 * 只返回 runs 目录下的普通文件名。
 *
 * @param {string} root
 * @param {string | null} [sessionId]
 * @returns {Promise<string[]>}
 */
export async function listRunFiles(root, sessionId = null) {
  const { readdir } = await import('node:fs/promises');
  const entries = await readdir(runsDir(root, sessionId), { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

/**
 * @param {string} target
 * @returns {Promise<boolean>}
 */
export async function pathExists(target) {
  try {
    await stat(target);
    return true;
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/**
 * @param {string} target
 * @returns {Promise<boolean>}
 */
export async function isDirectory(target) {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 捕获 logger 调用，供“坏行/坏文件/追加失败要 log”的断言。
 *
 * @returns {{ entries: Array<[string, ...unknown[]]>, logger: object }}
 */
export function captureLogger() {
  const entries = [];
  const record = (level) => (...args) => {
    entries.push([level, ...args]);
  };
  return {
    entries,
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
  };
}

/**
 * @param {unknown} error
 * @param {string} [code]
 * @returns {boolean}
 */
export function isStoreError(error, code) {
  return (
    Boolean(error) &&
    error.name === 'StoreError' &&
    (code === undefined || error.code === code)
  );
}
