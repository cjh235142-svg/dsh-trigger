/**
 * B05 state-store 的加载回放与保留清理。
 *
 * 回放规则见《存储模块设计.md》§3.3：
 * - 日期文件按日期降序（新 → 旧）；
 * - 同一文件内后写覆盖前写（行序 = 追加序）；
 * - 先到先占位：新日期已经决定的任务，旧日期不能再覆盖；
 * - tombstone 占位后，更早日期里的状态不能复活任务；
 * - 记录时间早于今天 → 仅把 `executedToday` 清零。
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { StoreError } from '../core/errors.js';
import { readJsonLines } from '../core/jsonl.js';
import { epochDay, localDateString, parseDayFileName } from '../core/paths.js';
import { unlinkWithRetry } from '../core/platform.js';
import { deepFreeze, validateRecord } from './records.js';

/** 保留窗口（含今天）。 */
export const RETENTION_DAYS = 7;

/**
 * 列出 state 目录里的日期文件，按日期降序。
 *
 * @param {string} dir
 * @returns {Promise<Array<{ name: string, date: string }>>}
 */
async function listDayFiles(dir) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch (cause) {
    if (cause && cause.code === 'ENOENT') {
      return [];
    }
    throw new StoreError('storage-error', `读取状态目录失败: ${dir}`, { cause });
  }

  const files = [];
  for (const name of names) {
    const date = parseDayFileName(name);
    if (date !== null) {
      files.push({ name, date });
    }
  }
  files.sort((left, right) => (left.date < right.date ? 1 : left.date > right.date ? -1 : 0));
  return files;
}

/**
 * 加载并回放一个 scope 的所有按天状态文件。
 *
 * 目录不存在视为空；目录/文件读取失败抛 `StoreError('storage-error')`，
 * 坏行与坏记录跳过并 log，不影响同一文件其他记录。
 *
 * @param {string} dir
 * @param {string} today
 * @param {import('../contracts/index.js').Logger} logger
 * @returns {Promise<Map<string, Readonly<object>>>}
 */
export async function loadStates(dir, today, logger) {
  const cutoff = epochDay(today) - (RETENTION_DAYS - 1);
  const files = (await listDayFiles(dir)).filter((file) => epochDay(file.date) >= cutoff);
  /** @type {Map<string, { deleted: true } | { state: object, time: number }>} */
  const merged = new Map();

  for (const file of files) {
    /** @type {Map<string, { taskId: string, deleted: boolean, time: number, state?: object }>} */
    const local = new Map();

    let stream;
    try {
      stream = readJsonLines(path.join(dir, file.name), {
        onInvalid: (info) => {
          logger.warn('state-store: 跳过坏 JSON 行', {
            file: file.name,
            lineNumber: info.lineNumber,
            reason: info.reason,
          });
        },
      });
      for await (const value of stream) {
        const result = validateRecord(value);
        if (!result.ok) {
          logger.warn('state-store: 跳过非法状态记录', {
            file: file.name,
            reason: result.reason,
          });
          continue;
        }
        local.set(result.record.taskId, result.record);
      }
    } catch (cause) {
      if (cause instanceof StoreError) {
        throw cause;
      }
      throw new StoreError('storage-error', `读取状态文件失败: ${file.name}`, { cause });
    }

    for (const [taskId, record] of local) {
      if (merged.has(taskId)) {
        continue; // 更新的日期已经决定该任务
      }
      merged.set(
        taskId,
        record.deleted ? { deleted: true } : { state: record.state, time: record.time },
      );
    }
  }

  /** @type {Map<string, Readonly<object>>} */
  const states = new Map();
  for (const [taskId, record] of merged) {
    if ('deleted' in record) {
      continue; // 已删除：不复活
    }
    let state = record.state;
    if (localDateString(record.time) < today) {
      state = { ...state, executedToday: 0 };
    }
    states.set(taskId, deepFreeze(state));
  }
  return states;
}

/**
 * 删除保留窗口外的日期文件；非日期文件名一律不碰。
 *
 * 任何删除/读取失败只 log，不阻塞调用方。
 *
 * @param {string} dir
 * @param {string} today
 * @param {import('../contracts/index.js').Logger} logger
 * @returns {Promise<number>} 删除的文件数
 */
export async function pruneDayFiles(dir, today, logger) {
  const cutoff = epochDay(today) - (RETENTION_DAYS - 1);

  let names;
  try {
    names = await fs.readdir(dir);
  } catch (cause) {
    if (cause && cause.code === 'ENOENT') {
      return 0;
    }
    logger.warn('state-store: 清理时读取状态目录失败', { dir, error: cause });
    return 0;
  }

  let removed = 0;
  for (const name of names) {
    const date = parseDayFileName(name);
    if (date === null) {
      continue;
    }
    if (epochDay(date) >= cutoff) {
      continue;
    }
    try {
      await unlinkWithRetry(path.join(dir, name));
      removed += 1;
    } catch (error) {
      logger.warn('state-store: 删除过期状态文件失败', { file: name, error });
    }
  }
  return removed;
}
