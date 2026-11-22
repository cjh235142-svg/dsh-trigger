/**
 * B15 配置解释：`delayConfig` / `limitConfig` 的规范化与运行期读取。
 *
 * 这两个子结构在 B09 里对任务模型不透明，形状由 B15 定义：
 *   delayConfig = { delayMs }                 正整数毫秒，clamp 到 [1s, 24h]
 *   limitConfig = { maxPerDay?, maxTotal? }   各自正整数（>=1）
 *
 * 规范化函数由 B16 在创建/修改任务时调用；运行期只做防御性容错，不再二次报错。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'

const DELAY_MIN_MS = 1000
const DELAY_MAX_MS = 86_400_000

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidConfig(message) {
  return new StoreError(ERROR_CODE.INVALID_CONFIG, message)
}

/**
 * 只接受 plain object（JSON 反序列化后的形状）。
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isPositiveInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

/**
 * 规范化 `delayConfig`：未配置 → null；非法 → StoreError('invalid-config')。
 *
 * @param {unknown} config
 * @returns {Readonly<{ delayMs: number }> | null}
 */
export function normalizeDelayConfig(config) {
  if (config === undefined || config === null) {
    return null
  }
  if (!isPlainObject(config)) {
    throw invalidConfig('delayConfig 必须是 plain object 或 null')
  }

  for (const key of Object.keys(config)) {
    if (key !== 'delayMs') {
      throw invalidConfig(`delayConfig 含未知字段: ${key}`)
    }
  }
  if (!Object.hasOwn(config, 'delayMs') || !isPositiveInteger(config.delayMs)) {
    throw invalidConfig('delayConfig.delayMs 必须是正整数毫秒')
  }

  const delayMs = Math.min(DELAY_MAX_MS, Math.max(DELAY_MIN_MS, config.delayMs))
  return Object.freeze({ delayMs })
}

/**
 * 规范化 `limitConfig`：仅 undefined/null → null；空对象返回冻结 {}（等价于不限制）。
 * 非法 → StoreError('invalid-config')。
 *
 * @param {unknown} config
 * @returns {Readonly<{ maxPerDay?: number, maxTotal?: number }> | null}
 */
export function normalizeLimitConfig(config) {
  if (config === undefined || config === null) {
    return null
  }
  if (!isPlainObject(config)) {
    throw invalidConfig('limitConfig 必须是 plain object 或 null')
  }

  for (const key of Object.keys(config)) {
    if (key !== 'maxPerDay' && key !== 'maxTotal') {
      throw invalidConfig(`limitConfig 含未知字段: ${key}`)
    }
  }

  /** @type {{ maxPerDay?: number, maxTotal?: number }} */
  const normalized = {}
  if (Object.hasOwn(config, 'maxPerDay')) {
    if (!isPositiveInteger(config.maxPerDay)) {
      throw invalidConfig('limitConfig.maxPerDay 必须是不小于 1 的整数')
    }
    normalized.maxPerDay = config.maxPerDay
  }
  if (Object.hasOwn(config, 'maxTotal')) {
    if (!isPositiveInteger(config.maxTotal)) {
      throw invalidConfig('limitConfig.maxTotal 必须是不小于 1 的整数')
    }
    normalized.maxTotal = config.maxTotal
  }

  return Object.freeze(normalized)
}

/**
 * 运行期读取延时（已由 B16 规范化；这里只做有限正数容错）。
 *
 * @param {import('../contracts/index.js').Task} task
 * @param {import('../contracts/index.js').Logger} logger
 * @returns {number | null}
 */
export function readDelayMs(task, logger) {
  const raw = task?.config?.delayConfig
  if (raw === undefined || raw === null) {
    return null
  }
  if (
    !isPlainObject(raw)
    || typeof raw.delayMs !== 'number'
    || !Number.isFinite(raw.delayMs)
    || raw.delayMs <= 0
  ) {
    logger.warn(`dispatch: 忽略非法 delayConfig（taskId=${task.taskId}）`)
    return null
  }
  return raw.delayMs
}

/**
 * 运行期读取限制条件：非正整数/非 plain object 的字段直接忽略。
 *
 * @param {import('../contracts/index.js').Task} task
 * @returns {Readonly<{ maxPerDay?: number, maxTotal?: number }> | null}
 */
export function readLimitConfig(task) {
  const raw = task?.config?.limitConfig
  if (!isPlainObject(raw)) {
    return null
  }

  /** @type {{ maxPerDay?: number, maxTotal?: number }} */
  const limits = {}
  if (isPositiveInteger(raw.maxPerDay)) {
    limits.maxPerDay = raw.maxPerDay
  }
  if (isPositiveInteger(raw.maxTotal)) {
    limits.maxTotal = raw.maxTotal
  }
  return Object.keys(limits).length === 0 ? null : limits
}
