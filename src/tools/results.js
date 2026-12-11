/**
 * B18 结果渲染、分页与参数小工具（《工具层设计》§4.3 / §4.5）。
 *
 * - 输出统一 `{ ok:true, ...业务字段 }`；失败抛 StoreError（不返回半个成功）；
 * - `output.render` 统一 text JSON，模型可读、调试友好；
 * - 列表分页统一 limit（默认 50，clamp 1..200）/offset（默认 0，负数视为 0）。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'

export const DEFAULT_LIMIT = 50
export const MAX_LIMIT = 200

/** 批量 taskId 单次上限（避免一次调用输出/耗时过大）。 */
export const MAX_BATCH_TASK_IDS = 50

/**
 * @param {string} message
 * @returns {StoreError}
 */
export function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message)
}

/**
 * @param {string} message
 * @returns {StoreError}
 */
export function notFound(message) {
  return new StoreError(ERROR_CODE.NOT_FOUND, message)
}

/**
 * 把返回值规整成*无损 JSON*（宿主校验 canonical value 时必须能 JSON 化）：
 * - 丢弃对象里的 `undefined` 属性（等价 JSON.stringify 语义）；
 * - 数组里的 `undefined` → `null`；
 * - 遇到 BigInt/循环引用等不可序列化值 → `internal-error`。
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export function toLosslessJson(value) {
  if (value === undefined) {
    return null
  }
  let text
  try {
    text = JSON.stringify(value)
  } catch (error) {
    throw new StoreError(ERROR_CODE.INTERNAL, '工具返回值无法序列化为 JSON', { cause: error })
  }
  if (text === undefined) {
    return null
  }
  return JSON.parse(text)
}

/**
 * 成功返回：统一带 `ok: true`（《工具层设计》§4.3），并保证返回值是无损 JSON。
 *
 * @param {object} [fields]
 * @returns {{ ok: true } & object}
 */
export function success(fields = {}) {
  const sanitized = toLosslessJson(fields)
  return { ok: true, ...(isPlainObject(sanitized) ? sanitized : {}) }
}

/**
 * 统一 text JSON 渲染（宿主 output.render）。
 *
 * @param {object} _args
 * @param {unknown} value
 * @returns {{ type: 'text', text: string }[]}
 */
export function renderJson(_args, value) {
  const serialized = JSON.stringify(value === undefined ? null : value, null, 2)
  return [{ type: 'text', text: serialized === undefined ? 'null' : serialized }]
}

/** 9 个工具共用的输出声明。 */
export const JSON_OUTPUT = Object.freeze({
  schema: Object.freeze({ type: 'json' }),
  render: renderJson,
})

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * 必填非空字符串。
 *
 * @param {object} args
 * @param {string} name
 * @param {string} [label]
 * @returns {string}
 */
export function requireString(args, name, label) {
  const value = args?.[name]
  if (typeof value !== 'string' || value === '') {
    throw invalidInput(`${label ?? name} 必须是非空字符串`)
  }
  return value
}

/**
 * 可选非空字符串：缺省返回 undefined；提供时必须是非空字符串。
 *
 * @param {object} args
 * @param {string} name
 * @param {string} [label]
 * @returns {string | undefined}
 */
export function optionalNonEmptyString(args, name, label) {
  if (args?.[name] === undefined) {
    return undefined
  }
  return requireString(args, name, label)
}

/**
 * 批量 taskId：字符串或非空字符串数组。
 *
 * 数组规则（《工具层设计》§10 批量约定）：
 * - 空数组 / 超过 `MAX_BATCH_TASK_IDS` / 非字符串元素 → invalid-input；
 * - 去重且保持首次出现顺序；
 * - 作用域由调用方一次解析，数组元素一律是裸 taskId（不解析 `global/` 等前缀）。
 *
 * @param {unknown} value 原始 taskId 参数
 * @param {string} [label]
 * @returns {string | string[] | undefined}
 */
export function optionalTaskIds(value, label = 'taskId 必须是字符串或非空字符串数组') {
  if (value === undefined) {
    return undefined
  }
  if (typeof value === 'string') {
    if (value === '') {
      throw invalidInput(label)
    }
    return value
  }
  if (!Array.isArray(value)) {
    throw invalidInput(label)
  }
  if (value.length === 0) {
    throw invalidInput('taskId 数组不能为空')
  }
  if (value.length > MAX_BATCH_TASK_IDS) {
    throw invalidInput(`taskId 数组最多 ${MAX_BATCH_TASK_IDS} 个`)
  }
  /** @type {string[]} */
  const ids = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string' || item === '') {
      throw invalidInput('taskId 数组元素必须是非空字符串')
    }
    if (!seen.has(item)) {
      seen.add(item)
      ids.push(item)
    }
  }
  return ids
}

/**
 * 可选字符串（允许空串）。
 *
 * @param {object} args
 * @param {string} name
 * @param {string} [label]
 * @returns {string | undefined}
 */
export function optionalString(args, name, label) {
  const value = args?.[name]
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw invalidInput(`${label ?? name} 必须是字符串`)
  }
  return value
}

/**
 * 可选布尔。
 *
 * @param {object} args
 * @param {string} name
 * @param {string} [label]
 * @returns {boolean | undefined}
 */
export function optionalBoolean(args, name, label) {
  const value = args?.[name]
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'boolean') {
    throw invalidInput(`${label ?? name} 必须是布尔值`)
  }
  return value
}

/**
 * 可选有限数字（毫秒时间戳等）。
 *
 * @param {object} args
 * @param {string} name
 * @param {string} [label]
 * @returns {number | undefined}
 */
export function optionalFiniteNumber(args, name, label) {
  const value = args?.[name]
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalidInput(`${label ?? name} 必须是有限数字`)
  }
  return value
}

/**
 * 分页 limit：缺省 50，clamp 1..200。
 *
 * @param {unknown} value
 * @returns {number}
 */
export function clampLimit(value) {
  if (value === undefined) {
    return DEFAULT_LIMIT
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalidInput('limit 必须是有限数字')
  }
  const truncated = Math.trunc(value)
  return Math.min(MAX_LIMIT, Math.max(1, truncated))
}

/**
 * 分页 offset：缺省 0，负数视为 0。
 *
 * @param {unknown} value
 * @returns {number}
 */
export function clampOffset(value) {
  if (value === undefined) {
    return 0
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalidInput('offset 必须是有限数字')
  }
  return Math.max(0, Math.trunc(value))
}

/**
 * 列表分页：`{ items, total, hasMore }`。
 *
 * @param {unknown[]} list 已过滤、已排序的完整列表
 * @param {{ limit?: number, offset?: number }} [options] 已归一化的分页参数
 * @returns {{ items: unknown[], total: number, hasMore: boolean }}
 */
export function paginate(list, options = {}) {
  const items = Array.isArray(list) ? list : []
  const limit = clampLimit(options.limit)
  const offset = clampOffset(options.offset)
  const total = items.length
  return {
    items: items.slice(offset, offset + limit),
    total,
    hasMore: offset + limit < total,
  }
}
