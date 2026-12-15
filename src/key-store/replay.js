/**
 * B22 key-store：回放、compaction 判定与原子重写。
 *
 * 与 state-store 的 append-only 思路一致，但 KV 需要长期保留，因此用
 * “行数或文件体积超过上限后低频 compaction”控制增长，而不是按天轮转。
 */

import { promises as fs } from 'node:fs';

import { writeFileAtomic } from '../core/atomic.js';
import { readJsonLines } from '../core/jsonl.js';
import { StoreError } from '../core/errors.js';
import { buildKeyRecord, validateKeyRecord } from './records.js';

export const MAX_KEYS = 256;
export const MAX_COMPACTED_BYTES = MAX_KEYS * (512 + 8192 + 256);
export const COMPACT_BYTES = MAX_COMPACTED_BYTES * 4;
export const COMPACT_LINES = MAX_KEYS * 4;

/**
 * 加载并回放一个 scope 的 keys.jsonl。
 *
 * 文件不存在 → 空；读取失败 → 抛 storage-error（由调用方决定 fail-open）；
 * 坏行/坏记录跳过并 warn；返回最终内存 Map 及用于 compaction 的统计。
 *
 * @param {string} filename
 * @param {import('../contracts/index.js').Logger} logger
 * @returns {Promise<{ values: Map<string, import('../contracts/index.js').VarValue>, lineCount: number, bytes: number }>}
 */
export async function loadKeyScope(filename, logger) {
  let bytes = 0;
  try {
    const stat = await fs.stat(filename);
    bytes = stat.size;
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { values: new Map(), lineCount: 0, bytes: 0 };
    }
    throw new StoreError('storage-error', `读取 key-store 文件失败: ${filename}`, { cause: error });
  }

  /** @type {Map<string, import('../contracts/index.js').VarValue>} */
  const values = new Map();
  let lineCount = 0;

  const stream = readJsonLines(filename, {
    onInvalid: (info) => {
      lineCount += 1;
      logger.warn('key-store: 跳过坏 JSON 行', {
        file: filename,
        lineNumber: info.lineNumber,
        reason: info.reason,
      });
    },
  });
  for await (const raw of stream) {
    lineCount += 1;
    const result = validateKeyRecord(raw);
    if (!result.ok) {
      logger.warn('key-store: 跳过非法记录', { file: filename, reason: result.reason });
      continue;
    }
    if (result.record.op === 'del') {
      values.delete(result.record.key);
    } else {
      values.set(result.record.key, result.record.value);
    }
  }
  return { values, lineCount, bytes };
}

/**
 * @param {number} lineCount
 * @param {number} bytes
 * @returns {boolean}
 */
export function shouldCompact(lineCount, bytes) {
  return lineCount >= COMPACT_LINES || bytes >= COMPACT_BYTES;
}

/**
 * 把当前有效 Map 重写为 JSONL；失败抛错，由调用方 log 后继续。
 *
 * @param {string} filename
 * @param {Map<string, import('../contracts/index.js').VarValue>} values
 * @param {number} time
 * @returns {Promise<void>}
 */
export async function compactKeyFile(filename, values, time) {
  const keys = [...values.keys()].sort();
  const lines = keys.map((key) => JSON.stringify(buildKeyRecord('set', key, values.get(key), time)));
  const content = lines.length === 0 ? '' : `${lines.join('\n')}\n`;
  await writeFileAtomic(filename, content);
}
