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
 * `simulated` 是记录**来源**（provenance）而非业务明细：由模拟运行写
 * `true`，真实记录不写（缺省即真实）。它和 `taskId`/`result` 同级，
 * 这样 GUI/工具/裸 JSONL 都能直接区分，不必解析 `detail`。
 *
 * @param {unknown} entry
 * @returns {{ taskId: string, result: string, detail: Record<string, unknown>, simulated?: boolean }}
 */
export function normalizeAppendEntry(entry) {
  if (!isPlainObject(entry)) {
    throw invalidInput('run-store: append 需要 plain object');
  }

  const { taskId, result, simulated } = entry;
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw invalidInput('run-store: taskId 必须是非空字符串');
  }
  if (typeof result !== 'string' || result.length === 0) {
    throw invalidInput('run-store: result 必须是非空字符串');
  }
  if (simulated !== undefined && typeof simulated !== 'boolean') {
    throw invalidInput('run-store: simulated 必须是布尔值');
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

  return simulated === undefined
    ? { taskId, result, detail }
    : { taskId, result, detail, simulated };
}

/**
 * @param {string} pluginVersion
 * @param {number} time
 * @param {{ taskId: string, result: string, detail: object, simulated?: boolean }} parts
 * @returns {import('../contracts/index.js').RunRecord}
 */
export function buildRunRecord(pluginVersion, time, parts) {
  const record = {
    v: 1,
    pluginVersion,
    time,
    taskId: parts.taskId,
    result: parts.result,
    detail: parts.detail,
  };
  if (parts.simulated !== undefined) {
    record.simulated = parts.simulated;
  }
  return record;
}

/**
 * 读取侧的来源字段兼容：0.2.0 的模拟记录只有 `detail.simulated`，没有顶层字段。
 * 这里在**内存里**补出 `simulated: true`（不改磁盘），让过滤、工具输出和 GUI 看到
 * 与 0.2.1+ 记录一致的形状；已经是新形状的记录原样返回。
 *
 * @param {Record<string, unknown>} record
 * @returns {Record<string, unknown>}
 */
export function withRecordCompat(record) {
  if (record.simulated !== undefined) {
    return record;
  }
  if (
    isPlainObject(record.detail)
    && record.detail.simulated === true
  ) {
    return { ...record, simulated: true };
  }
  return record;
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
