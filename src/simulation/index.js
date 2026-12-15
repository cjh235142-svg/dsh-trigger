/**
 * B21 模拟运行：复用 B15 分发链路，替换副作用端口。
 *
 * 入口（B16 命令 `task.simulate` 调用）：
 *   simulate({ sessionId, taskId, params })
 *
 * 设计见 docs/backend/模拟运行设计.md。
 */

import { randomUUID } from 'node:crypto'

import { createActionExecutor } from '../action-exec/index.js'
import { SLOT } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { createDispatcher } from '../dispatch/index.js'
import { createOverlay } from './overlay.js'

/** 模拟链路默认预算。 */
const DEFAULT_MAX_ROUNDS = 64
const DEFAULT_MAX_DELAY_WAKES = 16
const DEFAULT_MAX_VIRTUAL_MS = 7 * 24 * 60 * 60 * 1000

/** 报告里的提示词预览上限。 */
const PROMPT_PREVIEW_LIMIT = 10
const PROMPT_PREVIEW_CHARS = 300

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {StoreError}
 */
function invalidInput(message, options) {
  return new StoreError('invalid-input', message, options)
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * @param {unknown} value
 * @returns {value is import('../contracts/index.js').VarValue}
 */
function isScalar(value) {
  return (
    value === null
    || typeof value === 'boolean'
    || typeof value === 'string'
    || (typeof value === 'number' && Number.isFinite(value))
  )
}

/**
 * @param {unknown} value
 * @param {string} name
 * @param {number} fallback
 * @returns {number}
 */
function positiveIntegerOr(value, name, fallback) {
  if (value === undefined || value === null) {
    return fallback
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw invalidInput(`trigger_simulate: ${name} 必须是 >= 1 的整数`)
  }
  return value
}

/**
 * @param {unknown} params
 * @returns {Record<string, unknown>}
 */
function normalizeParams(params) {
  if (params === undefined || params === null) {
    return {}
  }
  if (!isPlainObject(params)) {
    throw invalidInput('task.simulate: params 必须是 plain object')
  }
  for (const key of ['probe', 'lastProbe', 'vars', 'state', 'variables']) {
    const value = params[key]
    if (value !== undefined && value !== null && !isPlainObject(value)) {
      throw invalidInput(`trigger_simulate: ${key} 必须是 plain object`)
    }
  }
  if (params.probe !== undefined && params.probe !== null) {
    // 探针结果必须有 ok 字段之外不强制；归一化阶段兜底。
  }
  if (params.event !== undefined && (typeof params.event !== 'string' || params.event.length === 0)) {
    throw invalidInput('trigger_simulate: event 必须是非空字符串')
  }
  if (params.text !== undefined && typeof params.text !== 'string') {
    throw invalidInput('trigger_simulate: text 必须是字符串')
  }
  if (params.variable !== undefined) {
    if (!isPlainObject(params.variable)) {
      throw invalidInput('trigger_simulate: variable 必须是 {name, value} 对象')
    }
    const { name, value } = params.variable
    if (typeof name !== 'string' || name.length === 0) {
      throw invalidInput('trigger_simulate: variable.name 必须是非空字符串')
    }
    if (value === undefined || !isScalar(value)) {
      throw invalidInput('trigger_simulate: variable.value 必须是标量（null/boolean/number/string）')
    }
  }
  if (params.now !== undefined && (typeof params.now !== 'number' || !Number.isFinite(params.now))) {
    throw invalidInput('trigger_simulate: now 必须是有限数字（epoch ms）')
  }
  return params
}

/**
 * @param {unknown} value
 * @returns {Map<string, import('../contracts/index.js').VarValue>}
 */
function toVarMap(value) {
  /** @type {Map<string, import('../contracts/index.js').VarValue>} */
  const map = new Map()
  if (!isPlainObject(value)) {
    return map
  }
  for (const [name, item] of Object.entries(value)) {
    if (!isScalar(item)) {
      throw invalidInput(`trigger_simulate: vars.${name} 必须是标量`)
    }
    map.set(name, item)
  }
  return map
}

/**
 * @param {unknown[]} records
 * @returns {{ events: string[], changes: string[] }}
 */
function collectEffects(records) {
  /** @type {Set<string>} */
  const events = new Set()
  /** @type {Set<string>} */
  const changes = new Set()
  for (const record of records) {
    const detail = record?.detail
    if (!isPlainObject(detail)) {
      continue
    }
    for (const name of Array.isArray(detail.events) ? detail.events : []) {
      if (typeof name === 'string') {
        events.add(name)
      }
    }
    for (const name of Array.isArray(detail.changes) ? detail.changes : []) {
      if (typeof name === 'string') {
        changes.add(name)
      }
    }
  }
  return { events: [...events], changes: [...changes] }
}

/**
 * @param {unknown[]} records
 * @returns {{ taskId: string, name: string | null, result: string, reason: string | null }[]}
 */
function summarizeTasks(records) {
  /** @type {Map<string, { taskId: string, name: string | null, result: string, reason: string | null }>} */
  const byTask = new Map()
  for (const record of records) {
    const taskId = typeof record?.taskId === 'string' ? record.taskId : null
    if (taskId === null) {
      continue
    }
    const detail = isPlainObject(record.detail) ? record.detail : {}
    byTask.set(taskId, {
      taskId,
      name: typeof detail.taskName === 'string' ? detail.taskName : null,
      result: typeof record.result === 'string' ? record.result : 'unknown',
      reason: typeof detail.reason === 'string' ? detail.reason : null,
    })
  }
  return [...byTask.values()]
}

/**
 * 创建模拟器。
 *
 * @param {{
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   stateStore: import('../contracts/index.js').StateStore,
 *   runStore: import('../contracts/index.js').RunStore,
 *   poolStore: import('../contracts/index.js').PoolStore,
 *   expressionEngine: object,
 *   triggerManager: import('../contracts/index.js').TriggerManager,
 *   clock: import('../contracts/index.js').Clock,
 *   timeZone?: string,
 *   logger: import('../contracts/index.js').Logger,
 *   maxRounds?: number,
 * }} options
 * @returns {{ simulate: (request: object) => Promise<object> }}
 */
export function createSimulator(options) {
  if (!isPlainObject(options)) {
    throw invalidInput('createSimulator: options 必须是 plain object')
  }
  const {
    taskStorage,
    stateStore,
    runStore,
    poolStore,
    expressionEngine,
    triggerManager,
    clock,
    timeZone,
    logger,
  } = /** @type {Record<string, any>} */ (options)

  for (const [name, value] of [
    ['taskStorage', taskStorage],
    ['stateStore', stateStore],
    ['runStore', runStore],
    ['triggerManager', triggerManager],
    ['clock', clock],
    ['expressionEngine', expressionEngine],
  ]) {
    if (value === null || typeof value !== 'object') {
      throw invalidInput(`createSimulator: ${name} 必须是对象`)
    }
  }
  if (poolStore === null || typeof poolStore !== 'object' || typeof poolStore.draw !== 'function') {
    throw invalidInput('createSimulator: poolStore.draw 必须是函数')
  }
  const defaultMaxRounds = positiveIntegerOr(options.maxRounds, 'maxRounds', DEFAULT_MAX_ROUNDS)

  /**
   * 模拟一次任务触发。
   *
   * @param {{ sessionId: string | null, taskId: string, params?: object }} request
   * @returns {Promise<object>}
   */
  async function simulate(request) {
    if (!isPlainObject(request)) {
      throw invalidInput('task.simulate: request 必须是 plain object')
    }
    const sessionId =
      request.sessionId === null || typeof request.sessionId === 'string'
        ? /** @type {string | null} */ (request.sessionId)
        : (() => {
            throw invalidInput('task.simulate: sessionId 必须是 null 或字符串')
          })()
    if (typeof request.taskId !== 'string' || request.taskId.length === 0) {
      throw invalidInput('task.simulate: taskId 必须是非空字符串')
    }
    const params = normalizeParams(request.params)

    const task = taskStorage.getTaskById(request.taskId)
    if (task === null || task === undefined) {
      throw new StoreError('not-found', `任务不存在: ${request.taskId}`)
    }
    if (task.sessionId !== sessionId) {
      throw invalidInput(
        `task.simulate: 任务不属于该作用域（task.sessionId=${String(task.sessionId)}）`,
      )
    }

    const now =
      typeof params.now === 'number' && Number.isFinite(params.now) ? params.now : clock.now()
    const maxRounds = positiveIntegerOr(params.maxRounds, 'maxRounds', defaultMaxRounds)
    const maxDelayWakes = positiveIntegerOr(params.maxDelayWakes, 'maxDelayWakes', DEFAULT_MAX_DELAY_WAKES)
    const maxVirtualMs = positiveIntegerOr(params.maxVirtualMs, 'maxVirtualMs', DEFAULT_MAX_VIRTUAL_MS)
    const includeRecords = params.includeRecords !== false
    const simulationId = `sim-${randomUUID()}`
    const simulationAt = clock.now()

    const triggerType = task.config?.triggerType
    const trigger = triggerManager.getTriggerType(triggerType)
    if (trigger === undefined || trigger === null) {
      throw invalidInput(`该触发器不支持模拟: ${String(triggerType)}`)
    }
    const warnings = []
    const baseVars = toVarMap(params.vars)

    /** @type {{ kind: 'task' | 'event' | 'none', fire?: boolean, rootEvent?: string,
     *   vars?: Map<string, import('../contracts/index.js').VarValue>,
     *   variables?: Record<string, import('../contracts/index.js').VarValue>,
     *   warnings?: string[], skippedReason?: string, recordTriggerKind?: string }} */
    let plan
    try {
      plan =
        typeof trigger.simulateTrigger === 'function'
          ? trigger.simulateTrigger({ task, params, vars: baseVars, now, timeZone, logger })
          : { kind: 'task', vars: baseVars }
    } catch (error) {
      if (error instanceof StoreError) {
        throw error
      }
      throw new StoreError('invalid-config', error instanceof Error ? error.message : String(error), {
        cause: error,
      })
    }
    if (
      !isPlainObject(plan) ||
      (plan.kind !== 'task' && plan.kind !== 'event' && plan.kind !== 'none')
    ) {
      throw invalidInput('trigger_simulate: 触发器的模拟钩子返回了非法结果')
    }
    for (const warning of Array.isArray(plan.warnings) ? plan.warnings : []) {
      if (typeof warning === 'string' && warning.length > 0) {
        warnings.push(warning)
      }
    }

    const planVariables = isPlainObject(plan.variables) ? plan.variables : null
    /** @type {Record<string, unknown> | null} */
    let variablesSeed = null
    if (planVariables !== null || isPlainObject(params.variables)) {
      variablesSeed = {
        ...(planVariables ?? {}),
        ...(isPlainObject(params.variables) ? params.variables : {}),
      }
    }

    if (plan.kind === 'none' || plan.fire === false) {
      const overlay0 = createOverlay({
        rootTask: task,
        taskStorage,
        stateStore,
        runStore,
        variables: variablesSeed,
        state: isPlainObject(params.state) ? params.state : null,
        simulationId,
        simulationAt,
        logger,
      })
      const skippedReason =
        typeof plan.skippedReason === 'string' && plan.skippedReason.length > 0
          ? plan.skippedReason
          : 'condition'
      const recordTriggerKind =
        plan.recordTriggerKind === 'event' || plan.recordTriggerKind === 'probe'
          ? plan.recordTriggerKind
          : 'task'
      await overlay0.appendRecord(task, 'skipped', {
        round: 0,
        trigger: {
          kind: recordTriggerKind,
          taskId: task.taskId,
          eventName: null,
          triggerUtcTime: now,
          isDelayWake: false,
        },
        reason: skippedReason,
        events: [],
        changes: [],
        prompts: 0,
      })
      return {
        ok: true,
        simulationId,
        taskId: task.taskId,
        taskName: task.config?.name ?? null,
        triggerType,
        fired: false,
        skippedReason,
        rounds: 0,
        delayWakes: 0,
        virtualEndTime: now,
        stats: { executed: 0, skipped: 1, delayed: 0, errors: 0 },
        tasks: summarizeTasks(overlay0.records),
        prompts: [],
        events: [],
        changes: [],
        wouldDeleteTasks: [],
        truncated: false,
        warnings,
        ...(includeRecords ? { records: overlay0.records } : {}),
      }
    }

    let triggerVars = plan.vars instanceof Map ? plan.vars : baseVars
    let rootEvent =
      typeof plan.rootEvent === 'string' && plan.rootEvent.length > 0 ? plan.rootEvent : null
    if (plan.kind === 'event') {
      if (triggerVars.size > 0) {
        warnings.push('event 触发不支持触发期 vars，已忽略')
      }
      triggerVars = new Map()
    }

    const overlay = createOverlay({
      rootTask: task,
      taskStorage,
      stateStore,
      runStore,
      variables: variablesSeed,
      state: isPlainObject(params.state) ? params.state : null,
      simulationId,
      simulationAt,
      logger,
    })
    if (rootEvent !== null) {
      overlay.setRootEvent(rootEvent)
    }

    // 虚拟时钟 + 虚拟延时定时器 + 唤醒队列。
    let virtualNow = now
    /** @type {Map<string, { at: number, callback: Function, seq: number }>} */
    const delayEntries = new Map()
    let delaySeq = 0
    const virtualClock = Object.freeze({ now: () => virtualNow })
    /** @type {object[]} */
    const wakeQueue = []
    const timer = {
      insert(taskId, slot, at, callback) {
        if (slot !== SLOT.DELAY) {
          throw new Error(`simulation: 只支持 DELAY 槽（收到 ${String(slot)}）`)
        }
        if (delayEntries.has(taskId)) {
          throw new Error(`simulation: delay 槽已存在（taskId=${taskId}）`)
        }
        delayEntries.set(taskId, { at, callback, seq: delaySeq++ })
      },
      delete(taskId, slot) {
        if (slot !== SLOT.DELAY || !delayEntries.has(taskId)) {
          throw new Error(`simulation: 要删除的 delay 槽不存在（taskId=${taskId}）`)
        }
        delayEntries.delete(taskId)
      },
      hasTask(taskId, slot) {
        return slot === SLOT.DELAY && delayEntries.has(taskId)
      },
      close() {
        delayEntries.clear()
      },
    }

    /**
     * 取出最早到期的延时条目。
     *
     * @returns {{ at: number, callback: Function } | null}
     */
    function popDue() {
      /** @type {{ at: number, callback: Function, seq: number } | null} */
      let best = null
      /** @type {string | null} */
      let bestKey = null
      for (const [key, entry] of delayEntries) {
        if (
          best === null ||
          entry.at < best.at ||
          (entry.at === best.at && entry.seq < best.seq)
        ) {
          best = entry
          bestKey = key
        }
      }
      if (bestKey === null || best === null) {
        return null
      }
      delayEntries.delete(bestKey)
      return { at: best.at, callback: best.callback }
    }

    const actionExecutor = createActionExecutor({
      taskStorage: overlay.taskStorage,
      poolStore,
      expressionEngine,
      clock: virtualClock,
      timeZone,
      logger,
    })

    /** @type {string[]} */
    const wouldDeleteTasks = []
    const delivery = {
      sendPrompt(sessionIdArg, prompt, meta) {
        // 只收集，不投递；记录里的 promptPreviews 由 B15 照常生成。
        void sessionIdArg
        void prompt
        void meta
        return Promise.resolve()
      },
    }

    const dispatcher = createDispatcher({
      taskStorage: overlay.taskStorage,
      actionExecutor,
      timer,
      stateStore: overlay.stateStore,
      runStore: overlay.runStore,
      clock: virtualClock,
      sendTrigger(message) {
        wakeQueue.push(message)
      },
      deleteTask(sessionIdArg, taskId) {
        void sessionIdArg
        overlay.markDeleted(taskId)
        if (!wouldDeleteTasks.includes(taskId)) {
          wouldDeleteTasks.push(taskId)
        }
        return Promise.resolve()
      },
      delivery,
      logger,
      maxRounds,
      onRecord: null,
    })

    const stats = { executed: 0, skipped: 0, delayed: 0, errors: 0 }
    let rounds = 0
    let delayWakes = 0
    let truncated = false

    /**
     * @param {object} taskOptions
     * @returns {Promise<void>}
     */
    async function runOnce(taskOptions) {
      const result = await dispatcher.executeTask(taskOptions)
      rounds += result.rounds
      stats.executed += result.stats.executed
      stats.skipped += result.stats.skipped
      stats.delayed += result.stats.delayed
      stats.errors += result.stats.errors
      if (result.truncated) {
        truncated = true
      }
    }

    if (rootEvent !== null) {
      await runOnce({ rootEvent, triggerUtcTime: now })
    } else {
      await runOnce({
        rootTask: overlay.rootTask,
        vars: triggerVars.size === 0 ? null : triggerVars,
        triggerUtcTime: now,
      })
    }

    while (true) {
      const due = popDue()
      if (due === null) {
        break
      }
      if (delayWakes >= maxDelayWakes || due.at - now > maxVirtualMs) {
        truncated = true
        break
      }
      virtualNow = Math.max(virtualNow, due.at)
      due.callback()
      let progressed = false
      while (wakeQueue.length > 0) {
        const message = wakeQueue.shift()
        if (!isPlainObject(message)) {
          continue
        }
        const taskId = typeof message.taskId === 'string' ? message.taskId : null
        if (taskId === null) {
          continue
        }
        const fresh = overlay.getTaskById(taskId)
        if (fresh === null) {
          continue
        }
        delayWakes += 1
        progressed = true
        if (delayWakes > maxDelayWakes) {
          truncated = true
          break
        }
        await runOnce({
          rootTask: fresh,
          isDelayWake: true,
          vars: message.vars ?? null,
          triggerUtcTime:
            typeof message.triggerUtcTime === 'number' ? message.triggerUtcTime : virtualNow,
        })
      }
      if (!progressed) {
        break
      }
      if (truncated) {
        break
      }
    }

    // 一次性任务：真实运行会在触发后删除；模拟只报告、不动真实任务。
    let singleShot = false
    if (rootEvent === null && typeof trigger.isSingleShot === 'function') {
      try {
        singleShot = trigger.isSingleShot(task) === true
      } catch (error) {
        warnings.push(`读取触发器的单次属性失败: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    const rootExecuted = overlay.records.some(
      (record) => record.taskId === task.taskId && record.result === 'executed',
    )
    if (singleShot && rootExecuted && !wouldDeleteTasks.includes(task.taskId)) {
      wouldDeleteTasks.push(task.taskId)
      overlay.markDeleted(task.taskId)
    }

    const { events, changes } = collectEffects(overlay.records)
    const fired = overlay.records.some(
      (record) => record.taskId === task.taskId && record.result === 'executed',
    )
    if (!fired && rootEvent !== null) {
      warnings.push('根任务未进入执行（filter/limit 未通过，真实行为同样不写记录）')
    }

    /** @type {{ taskId: string, preview: string }[]} */
    const prompts = []
    for (const record of overlay.records) {
      const detail = isPlainObject(record?.detail) ? record.detail : {}
      const previews = Array.isArray(detail.promptPreviews) ? detail.promptPreviews : []
      for (const preview of previews) {
        if (prompts.length >= PROMPT_PREVIEW_LIMIT) {
          break
        }
        if (typeof preview === 'string') {
          prompts.push({ taskId: record.taskId, preview })
        }
      }
    }

    dispatcher.close?.()

    return {
      ok: true,
      simulationId,
      taskId: task.taskId,
      taskName: task.config?.name ?? null,
      triggerType,
      fired,
      skippedReason: fired ? null : rootEvent !== null ? 'filter' : null,
      rounds,
      delayWakes,
      virtualEndTime: virtualNow,
      stats,
      tasks: summarizeTasks(overlay.records),
      prompts,
      events,
      changes,
      wouldDeleteTasks,
      truncated,
      warnings,
      ...(includeRecords
        ? { records: overlay.records.map((record) => ({ ...record })) }
        : {}),
    }
  }

  return { simulate }
}

export { PROMPT_PREVIEW_CHARS }
