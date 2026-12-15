/**
 * B12 入站 payload → 只读变量。
 *
 * 规则（《插件联动接口设计》§4.5）：
 * - plain object 的顶层标量 → `event.<key>`；
 * - 整个 payload → `event.json`（字符串）；
 * - 数组/嵌套值不展平，只保留在 JSON；
 * - 标量 → `event.value` + `event.json`；
 * - undefined → 无变量。
 *
 * 只做纯转换；不写 store、不投递触发消息。
 */

import {
  ERROR_CODE,
  INTEROP_EVENT_DATA_MAX_KEYS,
  INTEROP_EVENT_JSON_MAX_BYTES,
} from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import { isValidNameSegment } from '../core/scoped-ref.js';

export const EVENT_DATA_MAX_KEYS = INTEROP_EVENT_DATA_MAX_KEYS;
export const EVENT_JSON_MAX_BYTES = INTEROP_EVENT_JSON_MAX_BYTES;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isScalar(value) {
  if (value === null) {
    return true;
  }
  switch (typeof value) {
    case 'boolean':
    case 'string':
      return true;
    case 'number':
      return Number.isFinite(value);
    default:
      return false;
  }
}

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidPayload(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, `event-vars: ${message}`);
}

/**
 * @param {string} text
 * @returns {number}
 */
function byteLength(text) {
  return Buffer.byteLength(text, 'utf8');
}

/**
 * 把入站 payload 转成 `event.*` 变量。
 *
 * @param {unknown} data
 * @returns {Map<string, import('../contracts/index.js').VarValue> | null}
 */
export function eventVarsOf(data) {
  if (data === undefined) {
    return null;
  }

  let json;
  try {
    json = JSON.stringify(data);
  } catch (error) {
    throw invalidPayload(`payload 无法 JSON 序列化（${error instanceof Error ? error.message : String(error)}）`);
  }
  if (json === undefined) {
    throw invalidPayload('payload 无法 JSON 序列化（结果为 undefined）');
  }
  if (byteLength(json) > EVENT_JSON_MAX_BYTES) {
    throw invalidPayload(`payload JSON 超过 ${EVENT_JSON_MAX_BYTES} 字节`);
  }

  /** @type {Map<string, import('../contracts/index.js').VarValue>} */
  const vars = new Map();

  if (isPlainObject(data)) {
    let flattened = 0;
    for (const [key, value] of Object.entries(data)) {
      if (key === 'json') {
        // `event.json` 是保留字段，payload 里的 json 只留在 JSON 中。
        continue;
      }
      if (!isValidNameSegment(key)) {
        continue;
      }
      if (!isScalar(value)) {
        continue;
      }
      if (typeof value === 'string' && byteLength(value) > EVENT_JSON_MAX_BYTES) {
        throw invalidPayload(`event.${key} 字符串超过 ${EVENT_JSON_MAX_BYTES} 字节`);
      }
      flattened += 1;
      if (flattened > EVENT_DATA_MAX_KEYS) {
        throw invalidPayload(`可展平 key 超过 ${EVENT_DATA_MAX_KEYS} 个`);
      }
      vars.set(`event.${key}`, value);
    }
  } else if (isScalar(data)) {
    vars.set('event.value', data);
  }

  vars.set('event.json', json);
  return vars;
}
