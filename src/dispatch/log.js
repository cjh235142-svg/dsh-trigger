/**
 * B15 日志安全封装。
 *
 * 两条硬约束（§9/§12）：
 *   1. logger 方法本身抛错不能影响分发（`handleTrigger` 不得 reject）；
 *   2. 错误只提取 `code`/`message`，**不打印 error 对象本身**（可能含表达式/提示词原文）。
 */

import { ERROR_CODE } from '../contracts/index.js'

const LEVELS = ['debug', 'info', 'warn', 'error']

/**
 * 从任意错误中提取稳定字段；不泄漏错误对象（及其附加字段）。
 *
 * @param {unknown} error
 * @returns {{ code: string, message: string }}
 */
export function errorInfo(error) {
  const code =
    error !== null
    && typeof error === 'object'
    && typeof (/** @type {Record<string, unknown>} */ (error).code) === 'string'
      ? /** @type {Record<string, unknown>} */ (error).code
      : ERROR_CODE.INTERNAL
  const message = error instanceof Error ? error.message : String(error)
  return { code: /** @type {string} */ (code), message }
}

/**
 * 包装 logger：每个级别单独 try/catch，logger 抛错静默吞掉（此时也没有可信的日志出口）。
 *
 * 缺失/非法级别退化为 no-op；返回值冻结，可安全注入 deps/effects。
 *
 * @param {import('../contracts/index.js').Logger | null | undefined} logger
 * @returns {import('../contracts/index.js').Logger}
 */
export function createSafeLogger(logger) {
  const source = logger !== null && typeof logger === 'object' ? logger : null
  /** @type {Record<string, (...args: unknown[]) => void>} */
  const safe = {}

  for (const level of LEVELS) {
    const method = source?.[level]
    if (typeof method !== 'function') {
      safe[level] = () => {}
      continue
    }
    safe[level] = (...args) => {
      try {
        method.apply(source, args)
      } catch {
        // logger 不可用时没有可信的兜底日志出口；保持静默是唯一安全选择。
      }
    }
  }

  return Object.freeze(safe)
}
