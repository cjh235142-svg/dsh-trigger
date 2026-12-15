/**
 * B22 key-store 记录形状与校验。
 *
 * 一行一条：{ v:1, op:'set'|'del', key, value?, time }。
 * 坏记录不抛错，返回 `{ ok:false, reason }`，由回放侧跳过并 warn。
 */

import { StoreError } from '../core/errors.js';
import { assertScalarValue, isValidKeySegment } from './keys.js';

export const KEY_RECORD_VERSION = 1;

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError('invalid-input', message);
}

/**
 * 构造一条 set/del 记录。
 *
 * @param {'set'|'del'} op
 * @param {string} key
 * @param {import('../contracts/index.js').VarValue | null} value
 * @param {number} time
 * @returns {{ v: 1, op: 'set'|'del', key: string, value?: import('../contracts/index.js').VarValue, time: number }}
 */
export function buildKeyRecord(op, key, value, time) {
  if (!isValidKeySegment(key)) {
    throw invalidInput(`非法 key segment: ${String(key)}`);
  }
  if (typeof time !== 'number' || !Number.isFinite(time)) {
    throw invalidInput('key-store 记录 time 必须是有限数字');
  }
  if (op === 'del') {
    return { v: KEY_RECORD_VERSION, op, key, time };
  }
  if (op !== 'set') {
    throw invalidInput(`未知 key-store op: ${String(op)}`);
  }
  assertScalarValue(value);
  return { v: KEY_RECORD_VERSION, op, key, value, time };
}

/**
 * 校验回放记录；不抛错。
 *
 * @param {unknown} value
 * @returns {{ ok: true, record: { op: 'set'|'del', key: string, value?: import('../contracts/index.js').VarValue, time: number } } | { ok: false, reason: string }}
 */
export function validateKeyRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'record-not-object' };
  }
  const record = /** @type {Record<string, unknown>} */ (value);
  if (record.v !== KEY_RECORD_VERSION) {
    return { ok: false, reason: 'unsupported-version' };
  }
  if (record.op !== 'set' && record.op !== 'del') {
    return { ok: false, reason: 'op-invalid' };
  }
  if (!isValidKeySegment(record.key)) {
    return { ok: false, reason: 'key-invalid' };
  }
  if (typeof record.time !== 'number' || !Number.isFinite(record.time)) {
    return { ok: false, reason: 'time-invalid' };
  }
  if (record.op === 'set') {
    try {
      assertScalarValue(record.value);
    } catch {
      return { ok: false, reason: 'value-invalid' };
    }
    return {
      ok: true,
      record: {
        op: 'set',
        key: /** @type {string} */ (record.key),
        value: /** @type {import('../contracts/index.js').VarValue} */ (record.value),
        time: record.time,
      },
    };
  }
  return {
    ok: true,
    record: { op: 'del', key: /** @type {string} */ (record.key), time: record.time },
  };
}
