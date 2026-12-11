/**
 * B15 过滤判定：内部 limit（硬条件）→ 用户 filter。
 *
 * `checkFilter` 给主循环的候选预检查用（只关心布尔）；
 * `filterDecision` 额外返回 `reason`，给 `runTask` 写 skipped 记录用。
 */

import { readLimitConfig } from './config.js'

/**
 * @param {unknown} value
 * @returns {number}
 */
function countOf(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

/**
 * 内部执行次数限制（需求“内置条件”）。不通过时返回原因，否则 null。
 *
 * @param {import('../contracts/index.js').Task} task
 * @returns {'limit-daily' | 'limit-total' | null}
 */
export function limitReason(task) {
  const limits = readLimitConfig(task)
  if (limits === null) {
    return null
  }

  const state = task.state
  const executedToday = countOf(state?.executedToday)
  const executedTotal = countOf(state?.executedTotal)

  if (limits.maxPerDay !== undefined && executedToday >= limits.maxPerDay) {
    return 'limit-daily'
  }
  if (limits.maxTotal !== undefined && executedTotal >= limits.maxTotal) {
    return 'limit-total'
  }
  return null
}

/**
 * 完整过滤判定：limit 先判，未配置用户 filter 视为通过。
 *
 * @param {import('../contracts/index.js').Task} task
 * @param {{
 *   actionExecutor: import('../contracts/index.js').ActionExecutor,
 *   snapshot: Readonly<import('../contracts/index.js').TimeSnapshot>,
 *   triggerEvent: string | null,
 *   vars: ReadonlyMap<string, import('../contracts/index.js').VarValue> | null,
 * }} context
 * @returns {{ passed: boolean, reason: 'filter' | 'limit-daily' | 'limit-total' | null, filterValue?: unknown }}
 */
export function filterDecision(task, { actionExecutor, snapshot, triggerEvent, vars }) {
  const reason = limitReason(task)
  if (reason !== null) {
    return { passed: false, reason }
  }

  const compiledFilter = task.compiled?.filter
  if (compiledFilter === undefined || compiledFilter === null) {
    return { passed: true, reason: null }
  }

  const filterValue = actionExecutor.evaluateFilter(compiledFilter, {
    task,
    vars: vars ?? null,
    triggerEvent: triggerEvent ?? null,
    timeSnapshot: snapshot,
  })

  return filterValue === true
    ? { passed: true, reason: null }
    : { passed: false, reason: 'filter', filterValue }
}

/**
 * 布尔版本（主循环候选预检查；不关心 reason）。
 *
 * @param {import('../contracts/index.js').Task} task
 * @param {Parameters<typeof filterDecision>[1]} context
 * @returns {boolean}
 */
export function checkFilter(task, context) {
  return filterDecision(task, context).passed
}
