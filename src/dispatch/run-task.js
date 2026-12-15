/**
 * B15 单任务执行：filter → 可选延时 → action → 副作用。
 *
 * 本文件只负责一个任务的一次尝试；轮次推进、事件去重、变量批量应用在 execute.js。
 */

import { SLOT } from '../contracts/index.js'
import { cancelDelay, scheduleDelayWake } from './delay.js'
import { filterDecision } from './filter.js'
import { readDelayMs } from './config.js'
import { errorInfo } from './log.js'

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

/** Prompt previews kept per record: enough to audit one delivery, bounded on disk. */
const PROMPT_PREVIEW_LIMIT = 5

/** Characters kept per prompt preview; longer prompts are cut with an ellipsis. */
const PROMPT_PREVIEW_CHARS = 200

/**
 * Bounded previews of the delivered prompt bodies (rendered text). Records are
 * the only plugin-owned audit trail that survives a Host context compaction,
 * so the preview makes "what did the task deliver" answerable afterwards.
 *
 * @param {unknown[]} prompts
 * @returns {string[]}
 */
function promptPreviews(prompts) {
  const previews = []
  for (const prompt of prompts) {
    if (typeof prompt !== 'string' || prompt === '') continue
    if (previews.length >= PROMPT_PREVIEW_LIMIT) break
    previews.push(
      prompt.length > PROMPT_PREVIEW_CHARS
        ? `${prompt.slice(0, PROMPT_PREVIEW_CHARS)}…`
        : prompt,
    )
  }
  return previews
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
 *   emitHostEvent?: (name: string, data: unknown) => unknown,
 *   logger: import('../contracts/index.js').Logger,
 *   effects: {
 *     writeState: (task: import('../contracts/index.js').Task) => Promise<void>,
 *     record: (task: import('../contracts/index.js').Task, result: string, detail: object) => Promise<void>,
 *     deliverPrompts: (task: import('../contracts/index.js').Task, prompts: unknown, trigger?: object) => Promise<void>,
 *   },
 * }} deps
 * @param {import('../contracts/index.js').Task} task
 * @param {{
 *   snapshot: Readonly<import('../contracts/index.js').TimeSnapshot>,
 *   triggerEvent: string | null,
 *   vars: ReadonlyMap<string, import('../contracts/index.js').VarValue> | null,
 *   isDelayWake: boolean,
 *   isSingleTask: boolean,
 *   filterPrechecked: boolean,
 *   round: number,
 *   trigger: object,
 *   changes: Map<string, import('../contracts/index.js').VarValue>,
 *   keyChanges: Map<string, import('../contracts/index.js').VarValue | null>,
 * }} context
 * @returns {Promise<{ status: 'ok' | 'skipped' | 'delayed' | 'error', events: string[] }>}
 */
export async function runTask(deps, task, context) {
  const { actionExecutor, timer, clock, sendTrigger, emitHostEvent, logger, effects } = deps

  try {
    if (context.isDelayWake) {
      // 定时器到期已移除条目，这里只兜底（例如测试直接以 isDelayWake 调 executeTask）。
      cancelDelay({ timer, logger }, task.taskId)
    }

    // delay 槽在途优先于 filter：已排在途的重复触发直接丢弃，不写记录、不求值 filter
    // （否则 filter 可能在两次触发之间变化，导致"在途却记 skipped"的错位；见 §7.3）。
    const delayMs = readDelayMs(task, logger)
    if (!context.isDelayWake && delayMs !== null) {
      let hasSlot = false
      try {
        hasSlot = timer.hasTask(task.taskId, SLOT.DELAY)
      } catch (error) {
        const info = errorInfo(error)
        logger.error(
          `dispatch: 读取 delay 槽失败（taskId=${task.taskId}，code=${info.code}）：${info.message}`,
        )
      }

      if (hasSlot) {
        // 已排在途：丢弃本次触发，不重复插槽、不重复写记录。
        return { status: 'delayed', events: [] }
      }
    }

    // 候选任务在事件反查后已预检查过 filter（execute.js 步骤④），这里不重复求值。
    if (context.filterPrechecked !== true) {
      const decision = filterDecision(task, {
        actionExecutor,
        snapshot: context.snapshot,
        triggerEvent: context.triggerEvent,
        vars: context.vars,
      })
      if (!decision.passed) {
        const detail = {
          ...baseDetail(context),
          reason: decision.reason,
          ...(decision.reason === 'filter' ? { filterValue: decision.filterValue ?? null } : {}),
        }
        await effects.record(task, 'skipped', detail)
        return { status: 'skipped', events: [] }
      }
    }

    if (delayMs !== null && !context.isDelayWake) {
      scheduleDelayWake({ timer, clock, sendTrigger, logger }, task, {
        delayMs,
        isSingleTask: context.isSingleTask,
        vars: context.vars,
      })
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
            vars: context.vars ?? null,
            triggerEvent: context.triggerEvent ?? null,
            timeSnapshot: context.snapshot,
          })

    if (run.changes instanceof Map) {
      for (const [name, value] of run.changes) {
        context.changes.set(name, value)
      }
    }
    if (run.keyChanges instanceof Map && context.keyChanges instanceof Map) {
      for (const [key, value] of run.keyChanges) {
        context.keyChanges.set(key, value)
      }
    }

    const events = asArray(run.events)
    const prompts = asArray(run.prompts)
    const hostEvents = asArray(run.hostEvents)
    const hostEventNames = hostEvents
      .map((event) => (event !== null && typeof event === 'object' && typeof event.name === 'string' ? event.name : null))
      .filter((name) => name !== null)

    const previews = promptPreviews(prompts)
    await effects.writeState(task)
    await effects.record(task, 'executed', {
      ...baseDetail(context),
      events,
      changes: changedNames(run),
      prompts: prompts.length,
      ...(previews.length === 0 ? {} : { promptPreviews: previews }),
      ...(hostEventNames.length === 0 ? {} : { hostEvents: hostEventNames }),
    })
    await effects.deliverPrompts(task, prompts, context.trigger)

    if (hostEvents.length > 0) {
      if (typeof emitHostEvent !== 'function') {
        logger.error(
          `dispatch: emitHostEvent 未装配，丢弃 ${hostEvents.length} 条宿主事件（taskId=${task.taskId}）`,
        )
      } else {
        for (const event of hostEvents) {
          if (event === null || typeof event !== 'object' || typeof event.name !== 'string') {
            continue
          }
          try {
            await emitHostEvent(event.name, event.data)
          } catch (error) {
            const info = errorInfo(error)
            logger.error(
              `dispatch: 发送宿主事件失败（taskId=${task.taskId}，event=${event.name}，code=${info.code}）：${info.message}`,
            )
          }
        }
      }
    }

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
