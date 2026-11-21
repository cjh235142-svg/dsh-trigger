/**
 * B05 state-store 记录形状：校验、归一化、记录构造与冻结。
 *
 * 记录格式见《存储模块设计.md》§3.2：`v` 固定为 1，`state` 在非删除记录里必填。
 * 回放与写入共用同一套校验，保证「写进去的」和「读得回的」形状一致。
 */

import { StoreError } from '../core/errors.js';

const RECORD_VERSION = 1;

/**
 * 是否是 plain object（原型为 Object.prototype 或 null）。
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * taskId 必须是非空字符串。
 *
 * @param {unknown} taskId
 * @returns {asserts taskId is string}
 */
export function assertTaskId(taskId) {
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw new StoreError('invalid-input', 'taskId 必须是非空字符串');
  }
}

/**
 * @param {unknown} value
 * @param {string} field
 */
function assertNonNegativeInteger(value, field) {
  if (!Number.isInteger(value) || value < 0) {
    throw new StoreError('invalid-input', `state.${field} 必须是非负整数`);
  }
}

/**
 * 递归检查值是否可无损 JSON 往返（拒绝 undefined/function/symbol/bigint/NaN/循环）。
 *
 * @param {unknown} value
 * @param {string} label
 * @param {Set<object>} [seen]
 */
function assertJsonValue(value, label, seen = new Set()) {
  if (value === null) {
    return;
  }
  const type = typeof value;
  if (type === 'string' || type === 'boolean') {
    return;
  }
  if (type === 'number') {
    if (!Number.isFinite(value)) {
      throw new StoreError('invalid-input', `${label} 必须是有限数字`);
    }
    return;
  }
  if (type === 'object') {
    if (seen.has(value)) {
      throw new StoreError('invalid-input', `${label} 不能包含循环引用`);
    }
    seen.add(value);
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        assertJsonValue(value[index], `${label}[${index}]`, seen);
      }
    } else if (isPlainObject(value)) {
      for (const key of Object.keys(value)) {
        assertJsonValue(value[key], `${label}.${key}`, seen);
      }
    } else if (typeof value.toJSON !== 'function') {
      throw new StoreError('invalid-input', `${label} 含非 JSON 值`);
    }
    seen.delete(value);
    return;
  }
  throw new StoreError('invalid-input', `${label} 含非 JSON 值（${type}）`);
}

/**
 * 深冻结（state 只含 JSON 值，天然无环）。
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze(value[key]);
    }
  }
  return value;
}

/**
 * 校验并归一化调用方传入的 state。
 *
 * - 必填 `executedToday` / `executedTotal`（非负整数）、`lastActionTime`（number|null）；
 * - 额外字段必须 JSON 可序列化，原样保留；
 * - 返回深冻结的 JSON 归一化副本（与回放后的形状一致）。
 *
 * @param {unknown} state
 * @returns {Readonly<Record<string, unknown>>}
 */
export function normalizeState(state) {
  if (!isPlainObject(state)) {
    throw new StoreError('invalid-input', 'state 必须是 plain object');
  }
  assertNonNegativeInteger(state.executedToday, 'executedToday');
  assertNonNegativeInteger(state.executedTotal, 'executedTotal');
  if (
    state.lastActionTime !== null &&
    (typeof state.lastActionTime !== 'number' || !Number.isFinite(state.lastActionTime))
  ) {
    throw new StoreError('invalid-input', 'state.lastActionTime 必须是有限数字或 null');
  }
  assertJsonValue(state, 'state');

  let json;
  try {
    json = JSON.stringify(state);
  } catch (cause) {
    throw new StoreError('invalid-input', 'state 必须 JSON 可序列化', { cause });
  }
  if (typeof json !== 'string') {
    throw new StoreError('invalid-input', 'state 必须 JSON 可序列化');
  }
  return deepFreeze(JSON.parse(json));
}

/**
 * 校验回放时读到的一条记录。
 *
 * 不抛错：坏记录返回 `{ ok: false, reason }`，由调用方跳过并 log。
 *
 * @param {unknown} value
 * @returns {{ ok: true, record: { taskId: string, deleted: boolean, time: number, state?: object } } | { ok: false, reason: string }}
 */
export function validateRecord(value) {
  if (!isPlainObject(value)) {
    return { ok: false, reason: 'record-not-object' };
  }
  if (value.v !== RECORD_VERSION) {
    return { ok: false, reason: 'unsupported-version' };
  }
  if (typeof value.pluginVersion !== 'string') {
    return { ok: false, reason: 'pluginVersion-invalid' };
  }
  if (typeof value.time !== 'number' || !Number.isFinite(value.time)) {
    return { ok: false, reason: 'time-invalid' };
  }
  if (typeof value.taskId !== 'string' || value.taskId.length === 0) {
    return { ok: false, reason: 'taskId-invalid' };
  }
  if (typeof value.deleted !== 'boolean') {
    return { ok: false, reason: 'deleted-invalid' };
  }
  if (value.deleted) {
    return { ok: true, record: { taskId: value.taskId, deleted: true, time: value.time } };
  }
  if (!isPlainObject(value.state)) {
    return { ok: false, reason: 'state-missing' };
  }
  const state = value.state;
  if (!Number.isInteger(state.executedToday) || state.executedToday < 0) {
    return { ok: false, reason: 'executedToday-invalid' };
  }
  if (!Number.isInteger(state.executedTotal) || state.executedTotal < 0) {
    return { ok: false, reason: 'executedTotal-invalid' };
  }
  if (
    state.lastActionTime !== null &&
    (typeof state.lastActionTime !== 'number' || !Number.isFinite(state.lastActionTime))
  ) {
    return { ok: false, reason: 'lastActionTime-invalid' };
  }
  return {
    ok: true,
    record: { taskId: value.taskId, deleted: false, time: value.time, state },
  };
}

/**
 * 构造一条正常状态记录。
 *
 * @param {{ pluginVersion: string, time: number, taskId: string, state: object }} options
 * @returns {import('../contracts/index.js').StateRecord}
 */
export function buildStateRecord({ pluginVersion, time, taskId, state }) {
  return { v: RECORD_VERSION, pluginVersion, time, taskId, deleted: false, state };
}

/**
 * 构造一条 tombstone。
 *
 * @param {{ pluginVersion: string, time: number, taskId: string }} options
 * @returns {import('../contracts/index.js').StateRecord}
 */
export function buildTombstone({ pluginVersion, time, taskId }) {
  return { v: RECORD_VERSION, pluginVersion, time, taskId, deleted: true };
}
