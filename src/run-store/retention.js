/**
 * B06 保留窗口（设计 §4.6）。
 *
 * 保留 30 天（含今天）：`today-29 .. today`。只删除 `parseDayFileName` 合法的
 * 普通文件；未来日期、非日期文件名、目录/符号链接一律不动。删除失败只 log。
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { epochDay, parseDayFileName } from '../core/paths.js';
import { logSafe } from './log.js';
import { unlinkWithRetry } from '../core/platform.js';

export const RETENTION_DAYS = 30;

/**
 * `YYYY-MM-DD` 加减天数（本地日历）。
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
 * 保留窗口起点（含）。
 *
 * @param {string} today
 * @returns {string}
 */
export function retentionStartDate(today) {
  return shiftDate(today, -(RETENTION_DAYS - 1));
}

/**
 * 清理一个 runs 目录里超出保留窗口的日期文件。
 *
 * 任何 I/O 失败都只写日志，不让 openScope / 跨天 append 失败。
 *
 * @param {string} dir
 * @param {string} today
 * @param {import('../contracts/index.js').Logger} [logger]
 * @returns {Promise<void>}
 */
export async function pruneRunsDir(dir, today, logger) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    logSafe(logger, 'warn', 'run-store: 无法列出执行记录目录，跳过保留清理', dir, error);
    return;
  }

  const cutoff = epochDay(retentionStartDate(today));
  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }
    const date = parseDayFileName(entry.name);
    if (date === null) {
      continue;
    }
    if (epochDay(date) >= cutoff) {
      continue; // 窗口内或未来日期：保留
    }
    try {
      await unlinkWithRetry(path.join(dir, entry.name));
    } catch (error) {
      logSafe(logger, 'warn', 'run-store: 删除过期执行记录失败', entry.name, error);
    }
  }
}
