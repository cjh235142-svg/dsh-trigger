/**
 * B04 测试辅助：真实临时目录、假时钟、记录型 logger、配置文件读取。
 *
 * 只在测试里使用；不 import 被测模块的实现细节，路径一律用 core/paths.js。
 */

import { chmod, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { configFile } from '../../src/core/paths.js';

/**
 * 建一个真实临时 root，`t.after` 里递归删除（先把目录改回可写，容忍权限测试）。
 *
 * @param {import('node:test').TestContext} t
 * @returns {Promise<string>}
 */
export async function makeRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-trigger-b04-'));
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
 * @param {string} root
 * @param {string | null} [sessionId]
 */
export async function readConfigText(root, sessionId = null) {
  return readFile(configFile(root, sessionId), 'utf8');
}

/**
 * @param {string} root
 * @param {string | null} [sessionId]
 */
export async function readConfig(root, sessionId = null) {
  return JSON.parse(await readConfigText(root, sessionId));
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
    if (error && error.code === 'ENOENT') {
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
    return await readdir(dir);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

