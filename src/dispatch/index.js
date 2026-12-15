/**
 * B15 dispatch-engine 公共入口。
 *
 * 所有触发信号（定时/事件/探针/延时唤醒）都汇聚到 `handleTrigger`：
 * 校验 → 版本/存在性 → 分发主循环 → 一次性收尾 → 稳定结果码。
 *
 * 只通过构造参数依赖 B01/B02/B05/B06/B09/B14 的接口，不 import 上层实现。
 */

import { ERROR_CODE, OPT, RESULT } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import {
  normalizeDelayConfig,
  normalizeLimitConfig,
} from './config.js'
import { cancelDelay as cancelDelaySlot } from './delay.js'
import { createEffects } from './effects.js'
import { executeTask as runDispatch } from './execute.js'
import { createSafeLogger, errorInfo } from './log.js'

/**
 * 单次分发轮次上限的当前默认值。
 *
 * TODO: 插件配置存储就绪后从插件配置读取（当前默认 64）。
 */
const DEFAULT_MAX_ROUNDS = 64

const NOOP = () => {}

/** @type {import('../contracts/index.js').Logger} */
const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
})

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message)
}

/**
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
function isFunction(value) {
  return typeof value === 'function'
}

/**
 * 规范化注入的 logger：缺失方法退化为 no-op；logger 本身非法 → invalid-input。
 *
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function resolveLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw invalidInput('createDispatcher: logger 必须是对象或省略')
  }
  const source = /** @type {Record<string, unknown>} */ (logger)
  const pick = (level) => (isFunction(source[level]) ? source[level].bind(logger) : NOOP)
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  })
}

/**
 * @param {unknown} value
 * @param {string} name
 * @param {string[]} methods
 * @returns {void}
 */
function assertMethods(value, name, methods) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidInput(`createDispatcher: ${name} 必须是对象`)
  }
  const source = /** @type {Record<string, unknown>} */ (value)
  for (const method of methods) {
    if (!isFunction(source[method])) {
      throw invalidInput(`createDispatcher: ${name}.${method} 必须是函数`)
    }
  }
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function resolveMaxRounds(value) {
  if (value === undefined) {
    return DEFAULT_MAX_ROUNDS
  }
  const numeric = /** @type {number} */ (value)
  if (!Number.isInteger(numeric) || numeric < 1) {
    throw invalidInput('createDispatcher: maxRounds 必须是 >= 1 的整数')
  }
  return numeric
}

/**
 * @param {unknown} value
 * @param {{ now: () => number }} clock
 * @returns {number}
 */
function resolveTriggerTime(value, clock) {
  return typeof value === 'number' && Number.isFinite(value) ? value : clock.now()
}

/**
 * 校验触发消息形状：opt 必须是 trigger，taskId 与 eventName 恰好一个非空。
 *
 * @param {unknown} message
 * @returns {{ taskId: string | null, eventName: string | null, vars: Map<string, import('../contracts/index.js').VarValue> | null } | null}
 */
function parseMessage(message) {
  if (!isPlainObject(message) || message.opt !== OPT.TRIGGER) {
    return null
  }
  const taskId =
    typeof message.taskId === 'string' && message.taskId.length > 0 ? message.taskId : null
  const eventName =
    typeof message.eventName === 'string' && message.eventName.length > 0
      ? message.eventName
      : null

  if ((taskId === null) === (eventName === null)) {
    return null
  }
  const vars = message.vars instanceof Map ? message.vars : null
  return { taskId, eventName, vars }
}

/**
 * 创建分发引擎。
 *
 * @param {{
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   actionExecutor: import('../contracts/index.js').ActionExecutor,
 *   timer: import('../contracts/index.js').Timer,
 *   stateStore: import('../contracts/index.js').StateStore,
 *   runStore: import('../contracts/index.js').RunStore,
 *   clock: import('../contracts/index.js').Clock,
 *   sendTrigger: (message: import('../contracts/index.js').TriggerMessage) => void,
 *   deleteTask: (sessionId: string | null, taskId: string) => Promise<void>,
 *   emitHostEvent?: ((name: string, data: unknown) => unknown) | null,
 *   delivery: import('../contracts/index.js').SessionDelivery,
 *   logger?: import('../contracts/index.js').Logger,
 *   maxRounds?: number,
 *   onRecord?: ((info: import('../contracts/index.js').RecordEvent) => void) | null,
 * }} options
 * @returns {import('../contracts/index.js').Dispatcher}
 */
export function createDispatcher(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createDispatcher: options 必须是 plain object')
  }

  const {
    taskStorage,
    actionExecutor,
    timer,
    stateStore,
    runStore,
    clock,
    sendTrigger,
    deleteTask,
    emitHostEvent,
    delivery,
    keyStore,
  } = /** @type {Record<string, any>} */ (options)

  assertMethods(taskStorage, 'taskStorage', [
    'getTaskById',
    'findTaskByEvent',
    'updateVars',
    'getVarEventFullName',
  ])
  assertMethods(actionExecutor, 'actionExecutor', [
    'createTimeSnapshot',
    'runFilter',
    'runAction',
  ])
  assertMethods(timer, 'timer', ['insert', 'delete', 'hasTask'])
  assertMethods(stateStore, 'stateStore', ['openScope'])
  assertMethods(runStore, 'runStore', ['openScope'])
  assertMethods(clock, 'clock', ['now'])
  assertMethods(delivery, 'delivery', ['sendPrompt'])
  if (
    keyStore !== undefined
    && keyStore !== null
    && (
      typeof keyStore !== 'object'
      || !isFunction(keyStore.commit)
      || !isFunction(keyStore.get)
    )
  ) {
    throw invalidInput('createDispatcher: keyStore.commit/get 必须是函数')
  }
  if (!isFunction(sendTrigger)) {
    throw invalidInput('createDispatcher: sendTrigger 必须是函数')
  }
  if (emitHostEvent !== undefined && emitHostEvent !== null && !isFunction(emitHostEvent)) {
    throw invalidInput('createDispatcher: emitHostEvent 必须是函数或省略')
  }
  if (!isFunction(deleteTask)) {
    throw invalidInput('createDispatcher: deleteTask 必须是函数')
  }

  const logger = createSafeLogger(resolveLogger(options.logger))
  const maxRounds = resolveMaxRounds(options.maxRounds)
  const { onRecord } = /** @type {Record<string, any>} */ (options)
  if (onRecord !== undefined && onRecord !== null && !isFunction(onRecord)) {
    throw invalidInput('createDispatcher: onRecord 必须是函数或省略')
  }
  const effects = createEffects({ stateStore, runStore, delivery, clock, logger, onRecord })

  const deps = {
    taskStorage,
    actionExecutor,
    timer,
    stateStore,
    runStore,
    clock,
    sendTrigger,
    deleteTask,
    emitHostEvent: emitHostEvent ?? null,
    delivery,
    keyStore: keyStore ?? null,
    logger,
    maxRounds,
    effects,
  }

  let closed = false

  /**
   * 一次性任务收尾：B15 只发请求，落盘/删 trigger 槽由 B16 注入的回调完成。
   *
   * @param {import('../contracts/index.js').Task} task
   * @returns {Promise<void>}
   */
  async function finalizeSingleTask(task) {
    try {
      await deleteTask(task.sessionId, task.taskId)
    } catch (error) {
      logger.error(
        `dispatch: 一次性任务收尾失败（taskId=${task.taskId}，${error instanceof Error ? error.message : String(error)}）`,
      )
    }
  }

  /**
   * `available=false` 的根任务：不进入分发，但照常写 skipped(unavailable) 记录并收尾。
   *
   * @param {import('../contracts/index.js').Task} task
   * @param {number} triggerUtcTime
   * @param {boolean} isDelayWake
   * @returns {Promise<void>}
   */
  async function recordUnavailable(task, triggerUtcTime, isDelayWake) {
    await effects.record(task, 'skipped', {
      round: 0,
      trigger: {
        kind: 'task',
        taskId: task.taskId,
        eventName: null,
        triggerUtcTime,
        isDelayWake,
      },
      reason: 'unavailable',
      events: [],
      changes: [],
      prompts: 0,
    })
  }

  /**
   * 探针失败的可见性记录（E2E D-11）：B13 对同一失败连续段只上报一次。
   *
   * 只写一条 `skipped(reason=probe-error)` 记录，不执行任务、不写状态、不收尾；
   * 记录写入失败也只 log（诊断用途，不影响轮询）。
   *
   * @param {import('../contracts/index.js').Task} task
   * @param {unknown} error
   * @param {number} triggerUtcTime
   * @returns {Promise<void>}
   */
  async function recordProbeFailure(task, error, triggerUtcTime, reason = 'probe-error') {
    try {
      const info = errorInfo(error)
      const message = typeof info.message === 'string' ? info.message.slice(0, 500) : ''
      await effects.record(task, 'skipped', {
        round: 0,
        trigger: {
          kind: 'probe',
          taskId: task.taskId,
          eventName: null,
          triggerUtcTime,
          isDelayWake: false,
        },
        reason,
        error: { code: info.code, message },
        events: [],
        changes: [],
        prompts: 0,
      })
    } catch (recordError) {
      logger.error(
        `dispatch: 探针失败记录写入异常（taskId=${task.taskId}，code=${errorInfo(recordError).code}）`,
      )
    }
  }

  /**
   * inbox 的 trigger handler 入口；绝不向 inbox 抛错，结果用 RESULT.* 字符串表达。
   *
   * @param {import('../contracts/index.js').TriggerMessage} message
   * @returns {Promise<string>}
   */
  async function handleTrigger(message) {
    try {
      const parsed = parseMessage(message)
      if (parsed === null) {
        logger.warn('dispatch: 忽略非法触发消息')
        return RESULT.INVALID
      }

      if (closed) {
        return RESULT.ERROR
      }

      if (parsed.eventName !== null) {
        // 事件名合法性交给 B09 的真实校验（不在这里重写名字规则）：
        // 反查会先解析完整名，裸名/非法名直接抛 invalid-input。
        try {
          taskStorage.findTaskByEvent([parsed.eventName])
        } catch (error) {
          logger.warn(
            `dispatch: 忽略非法事件名（eventName=${parsed.eventName}，code=${errorInfo(error).code}）`,
          )
          return RESULT.INVALID
        }
        await runDispatch(deps, {
          rootEvent: parsed.eventName,
          triggerUtcTime: resolveTriggerTime(message.triggerUtcTime, clock),
          vars: parsed.vars,
        })
        return RESULT.OK
      }

      const task = taskStorage.getTaskById(parsed.taskId)
      if (task === null || task === undefined) {
        return RESULT.NOT_FOUND
      }
      if (task.version !== message.taskVersion) {
        return RESULT.VERSION_MISMATCH
      }

      const triggerUtcTime = resolveTriggerTime(message.triggerUtcTime, clock)
      const isDelayWake = message.isDelayWake === true
      const isSingleTask = message.isSingleTask === true

      if (task.available === false) {
        await recordUnavailable(task, triggerUtcTime, isDelayWake)
        if (isSingleTask) {
          await finalizeSingleTask(task)
        }
        return RESULT.SKIPPED
      }

      const result = await runDispatch(deps, {
        rootTask: task,
        isDelayWake,
        isSingleTask,
        triggerUtcTime,
        vars: message.vars ?? null,
      })

      if (result.status === 'delayed') {
        // 延时期间任务仍需存在，收尾延后到唤醒的那次消息。
        return RESULT.DELAYED
      }
      if (isSingleTask) {
        await finalizeSingleTask(task)
      }
      return result.status === 'skipped' ? RESULT.SKIPPED : RESULT.OK
    } catch (error) {
      // 只打 code/message：错误对象可能携带表达式/提示词原文（§12）。
      const info = errorInfo(error)
      logger.error(
        `dispatch: 处理触发消息失败（code=${info.code}，message=${info.message}）`,
      )
      return RESULT.ERROR
    }
  }

  /**
   * 取消任务的 delay 槽（B16 修改/删除任务时调用）；不抛错。
   *
   * @param {string} taskId
   * @returns {void}
   */
  function cancelDelay(taskId) {
    cancelDelaySlot({ timer, logger }, taskId)
  }

  /**
   * 关闭入口：之后的触发消息一律返回 ERROR。delay 槽由 B19 通过 timer.close 清理。
   *
   * @returns {void}
   */
  function close() {
    closed = true
  }

  /**
   * 分发主循环入口（测试/内部）；关闭后同样拒绝并返回空结果的 error 终态。
   *
   * @param {import('../contracts/index.js').ExecuteTaskOptions} [taskOptions]
   * @returns {Promise<import('../contracts/index.js').DispatchResult>}
   */
  async function executeTask(taskOptions = {}) {
    if (closed) {
      logger.error('dispatch: 已关闭，忽略 executeTask')
      return {
        status: 'error',
        stats: { executed: 0, skipped: 0, delayed: 0, errors: 0 },
        rounds: 0,
        truncated: false,
      }
    }
    return runDispatch(deps, taskOptions)
  }

  return {
    handleTrigger,
    executeTask,
    recordProbeFailure,
    cancelDelay,
    close,
  }
}

export { normalizeDelayConfig, normalizeLimitConfig }
