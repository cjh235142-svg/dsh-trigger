/**
 * B15 单任务执行：filter → 可选延时 → action → 副作用。
 *
 * 本文件只负责一个任务的一次尝试；轮次推进、事件去重、变量批量应用在 execute.js。
 */

import { ERROR_CODE, SLOT } from '../contracts/index.js'
import { cancelDelay, scheduleDelayWake } from './delay.js'
import { filterDecision } from './filter.js'
import { readDelayMs } from './config.js'

/**
 * @param {unknown} error
 * @returns {{ code: string, message: string }}
 */
function errorInfo(error) {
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
 * 记录 detail 的公共部分（§10）。
 *
 * @param {{
 *   round: number,
 *   trigger: object,
 * }} context
 * @returns {object}
 */
function baseDetail(context) {
  return {
    round: context.round,
    trigger: {
      kind: context.trigger.kind,
      taskId: context.trigger.taskId,
      eventName: context.trigger.eventName,
      triggerUtcTime: context.trigger.triggerUtcTime,
      isDelayWake: context.trigger.isDelayWake,
    },
    events: [],
    changes: [],
    prompts: 0,
  }
}

/**
 * @param {{ changes?: unknown }} run
 * @returns {string[]}
 */
function changedNames(run) {
  return run.changes instanceof Map ? [...run.changes.keys()] : []
}

/**
 * @param {unknown} value
 * @returns {unknown[]}
 */
function asArray(value) {
  return Array.isArray(value) ? value : []
}

/**
 * 执行一个任务并产生终态。
 *
 * @param {{
 *   actionExecutor: import('../contracts/index.js').ActionExecutor,
 *   timer: import('../contracts/index.js').Timer,
 *   clock: import('../contracts/index.js').Clock,
 *   sendTrigger: (message: import('../contracts/index.js').TriggerMessage) => void,
 *   logger: import('../contracts/index.js').Logger,
 *   effects: {
 *     writeState: (task: import('../contracts/index.js').Task) => Promise<void>,
 *     record: (task: import('../contracts/index.js').Task, result: string, detail: object) => Promise<void>,
 *     deliverPrompts: (task: import('../contracts/index.js').Task, prompts: unknown) => Promise<void>,
 *   },
 * }} deps
 * @param {import('../contracts/index.js').Task} task
 * @param {{
 *   snapshot: Readonly<import('../contracts/index.js').TimeSnapshot>,
 *   triggerEvent: string | null,
 *   probe: import('../contracts/index.js').ProbeInfo | null,
 *   isDelayWake: boolean,
 *   isSingleTask: boolean,
 *   round: number,
 *   trigger: object,
 *   changes: Map<string, import('../contracts/index.js').VarValue>,
 * }} context
 * @returns {Promise<{ status: 'ok' | 'skipped' | 'delayed' | 'error', events: string[] }>}
 */
export async function runTask(deps, task, context) {
  const { actionExecutor, timer, clock, sendTrigger, logger, effects } = deps

  try {
    if (context.isDelayWake) {
      // 定时器到期已移除条目，这里只兜底（例如测试直接以 isDelayWake 调 executeTask）。
      cancelDelay({ timer, logger }, task.taskId)
    }

    const decision = filterDecision(task, {
      actionExecutor,
      snapshot: context.snapshot,
      triggerEvent: context.triggerEvent,
      probe: context.probe,
    })
    if (!decision.passed) {
      const detail = { ...baseDetail(context), reason: decision.reason }
      await effects.record(task, 'skipped', detail)
      return { status: 'skipped', events: [] }
    }

    const delayMs = readDelayMs(task, logger)
    if (delayMs !== null && !context.isDelayWake) {
      let hasSlot = false
      try {
        hasSlot = timer.hasTask(task.taskId, SLOT.DELAY)
      } catch (error) {
        logger.error(`dispatch: 读取 delay 槽失败（taskId=${task.taskId}）`, error)
      }

      if (hasSlot) {
        // 已排在途：丢弃本次触发，不重复插槽、不重复写记录。
        return { status: 'delayed', events: [] }
      }

      scheduleDelayWake(
        { timer, clock, sendTrigger, logger },
        task,
        { delayMs, isSingleTask: context.isSingleTask },
      )
      const detail = { ...baseDetail(context), delayMs }
      await effects.record(task, 'delayed', detail)
      return { status: 'delayed', events: [] }
    }

    const compiledAction = task.compiled?.action
    const run =
      compiledAction === undefined || compiledAction === null
        ? { changes: new Map(), events: [], prompts: [] }
        : actionExecutor.runAction(compiledAction, {
            task,
            probe: context.probe ?? null,
            triggerEvent: context.triggerEvent ?? null,
            timeSnapshot: context.snapshot,
          })

    if (run.changes instanceof Map) {
      for (const [name, value] of run.changes) {
        context.changes.set(name, value)
      }
    }

    const events = asArray(run.events)
    const prompts = asArray(run.prompts)

    await effects.writeState(task)
    await effects.record(task, 'executed', {
      ...baseDetail(context),
      events,
      changes: changedNames(run),
      prompts: prompts.length,
    })
    await effects.deliverPrompts(task, prompts)

    return { status: 'ok', events }
  } catch (error) {
    const info = errorInfo(error)
    logger.error(
      `dispatch: 任务执行失败（taskId=${task.taskId}，round=${context.round}，code=${info.code}）`,
    )
    await effects.record(task, 'error', { ...baseDetail(context), error: info })
    return { status: 'error', events: [] }
  }
}
