/**
 * B07 测试辅助：真实临时目录、假时钟、记录型 logger、固定随机序列。
 *
 * 只使用 core/paths.js 拼路径，不 import 被测模块的实现细节。
 */

import { chmod, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { eventPoolsFile, poolsDir, promptPoolsFile } from '../../src/core/paths.js';
import { createPoolStore } from '../../src/pool-store/index.js';

/**
 * 建一个 store，`t.after` 里 close（重复 close 安全）。
 *
 * @param {import('node:test').TestContext} t
 * @param {{ root: string, clock?: object, logger?: object, random?: () => number }} options
 */
export function makeStore(t, options) {
  const store = createPoolStore({
    root: options.root,
    clock: options.clock ?? makeClock(),
    logger: options.logger,
    random: options.random,
  });
  t.after(async () => {
    await store.close().catch(() => {});
  });
  return store;
}

/**
 * 建一个真实临时 root，`t.after` 里递归删除（先改回可写，容忍权限测试）。
 *
 * @param {import('node:test').TestContext} t
 * @returns {Promise<string>}
 */
export async function makeRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-trigger-b07-'));
  t.after(async () => {
    await makeTreeWritable(root);
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

async function makeTreeWritable(dir) {
  await chmod(dir, 0o700).catch(() => {});
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory()) {
      await makeTreeWritable(path.join(dir, entry.name));
    }
  }
}

/**
 * 可推进的假时钟，只需 now()。
 *
 * @param {number} [start]
 */
export function makeClock(start = 1_763_730_000_000) {
  let now = start;
  return {
    now: () => now,
    set(value) {
      now = value;
    },
    advance(ms) {
      now += ms;
      return now;
    },
    get value() {
      return now;
    },
  };
}

/**
 * 记录所有日志调用的 logger。
 */
export function makeLogger() {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = [];
  const record = (level) => (...args) => entries.push({ level, args });
  const logger = {
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  };
  return {
    logger,
    entries,
    errors: () => entries.filter((entry) => entry.level === 'error'),
    warnings: () => entries.filter((entry) => entry.level === 'warn'),
  };
}

/**
 * 按给定序列返回 random()；序列耗尽后重复最后一个值。
 *
 * @param {number[]} values
 */
export function makeRandom(values) {
  let index = 0;
  const random = () => {
    const value = values[Math.min(index, values.length - 1)];
    index += 1;
    return value;
  };
  return { random, calls: () => index };
}

/** @param {'prompt' | 'event'} kind */
export function poolsFile(kind) {
  return kind === 'prompt' ? promptPoolsFile : eventPoolsFile;
}

/**
 * @param {'prompt' | 'event'} kind
 * @param {string} root
 */
export async function readPoolsText(kind, root) {
  return readFile(poolsFile(kind)(root), 'utf8');
}

/**
 * @param {'prompt' | 'event'} kind
 * @param {string} root
 */
export async function readPools(kind, root) {
  return JSON.parse(await readPoolsText(kind, root));
}

/**
 * @param {string} target
 * @returns {Promise<boolean>}
 */
export async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch (error) {
    if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/**
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function listNames(dir) {
  try {
    const names = await readdir(dir);
    return names.sort();
  } catch (error) {
    if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

/**
 * @param {string} target
 * @returns {Promise<number>}
 */
export async function modeOf(target) {
  return (await stat(target)).mode & 0o777;
}

/** 方便断言 pools 目录存在。 */
export function poolsDirOf(root) {
  return poolsDir(root);
}

/** 判断两个条目数组的 value 顺序。 */
export function valuesOf(entries) {
  return entries.map((entry) => entry.value);
}
