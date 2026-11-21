/**
 * B06 记录形状校验、构造与读取校验。
 *
 * 记录格式见《存储模块设计.md》§4.2：
 *   { v:1, pluginVersion, time, taskId, result, detail }
 * `time` 只能由 store 用 clock.now() 填，调用方传入的同名字段一律忽略。
 */

import { StoreError } from '../core/errors.js';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {StoreError}
 */
function invalidInput(message, options = {}) {
  return new StoreError('invalid-input', message, options);
}

/**
 * 校验 append 入参，并把 `detail` 快照成可安全落盘的 JSON 值。
 *
 * 快照发生在调用时（入队前）：调用方之后修改原对象不会影响已入队的记录；
 * 同时用 JSON 往返提前暴露循环引用 / BigInt 等不可序列化内容。
 *
 * @param {unknown} entry
 * @returns {{ taskId: string, result: string, detail: Record<string, unknown> }}
 */
export function normalizeAppendEntry(entry) {
  if (!isPlainObject(entry)) {
    throw invalidInput('run-store: append 需要 plain object');
  }

  const { taskId, result } = entry;
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw invalidInput('run-store: taskId 必须是非空字符串');
  }
  if (typeof result !== 'string' || result.length === 0) {
    throw invalidInput('run-store: result 必须是非空字符串');
  }

  const rawDetail = entry.detail === undefined ? {} : entry.detail;
  if (!isPlainObject(rawDetail)) {
    throw invalidInput('run-store: detail 必须是 plain object');
  }

  let text;
  try {
    text = JSON.stringify(rawDetail);
  } catch (error) {
    throw invalidInput('run-store: detail 必须可 JSON 序列化', { cause: error });
  }
  if (typeof text !== 'string') {
    throw invalidInput('run-store: detail 必须可 JSON 序列化');
  }

  let detail;
  try {
    detail = JSON.parse(text);
  } catch (error) {
    throw invalidInput('run-store: detail 必须可 JSON 序列化', { cause: error });
  }
  if (!isPlainObject(detail)) {
    throw invalidInput('run-store: detail 必须可 JSON 序列化');
  }

  return { taskId, result, detail };
}

/**
 * @param {string} pluginVersion
 * @param {number} time
 * @param {{ taskId: string, result: string, detail: object }} parts
 * @returns {import('../contracts/index.js').RunRecord}
 */
export function buildRunRecord(pluginVersion, time, parts) {
  return {
    v: 1,
    pluginVersion,
    time,
    taskId: parts.taskId,
    result: parts.result,
    detail: parts.detail,
  };
}

/**
 * 读取侧的最小形状校验：坏行/坏形状不能污染查询结果。
 *
 * 只要求能安全参与过滤的字段；`detail`/`v` 等原样返回，不做语义改写。
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isReadableRecord(value) {
  return (
    isPlainObject(value) &&
    typeof value.time === 'number' &&
    Number.isFinite(value.time) &&
    typeof value.taskId === 'string' &&
    typeof value.result === 'string'
  );
}

/**
 * 深冻结的深拷贝：read 的调用方拿不到 store/文件里的共享对象。
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function freezeRecord(value) {
  return deepFreeze(structuredClone(value));
}

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze(value[key]);
    }
  }
  return value;
}
