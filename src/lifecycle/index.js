/**
 * B16 lifecycle：任务写操作的唯一入口（《生命周期设计》）。
 *
 * 装配 B04/B09/B10/B15 的写路径：
 * - 注册 inbox 的两个 handler：`trigger`（转 B15）与 `command`（本模块处理）；
 * - `handleCommand` 按 kind 分发到 create/update/delete/var.set/session.cleanup；
 * - `start()` 做启动恢复；`close()` 退订宿主事件并拒绝后续命令；
 * - 向 B15 提供 `deleteTask(sessionId, taskId)` 一次性收尾回调。
 *
 * 构造顺序环的处理：dispatcher 需要本模块的 deleteTask，本模块需要 dispatcher 的
 * cancelDelay。B19 先建 lifecycle（`cancelDelay` 用闭包引用后赋值的 dispatcher），
 * 再建 dispatcher；trigger handler 通过 `getDispatcher()` 在消息到达时才取 dispatcher。
 */

import { ERROR_CODE, OPT } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { createCommandPipeline, prepareTaskConfig } from './commands.js'
import { createChangeBus } from './events.js'
import { createTaskQueries } from './query.js'
import { startLifecycle } from './startup.js'
import { createSessionManager } from './session.js'

const NOOP = () => {}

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
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorReason(error) {
  if (error instanceof Error) {
    return error.message || error.name || 'unknown error'
  }
  const text = String(error)
  return text.length > 0 ? text : 'unknown error'
}

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function normalizeLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw invalidInput('createLifecycle: logger 必须是对象或省略')
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? (...args) => logger[level](...args) : NOOP
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  })
}

/**
 * @param {string} name
 * @param {unknown} value
 * @param {string[]} methods
 * @returns {void}
 */
function assertMethods(name, value, methods) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidInput(`createLifecycle: ${name} 必须是对象`)
  }
  for (const method of methods) {
    if (typeof value[method] !== 'function') {
      throw invalidInput(`createLifecycle: ${name}.${method} 必须是函数`)
    }
  }
}

/**
 * 创建 lifecycle。
 *
 * @param {{
 *   inbox: import('../contracts/index.js').Inbox,
 *   configStore: import('../contracts/index.js').ConfigStore,
 *   stateStore: import('../contracts/index.js').StateStore,
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   keyStore: { commit: (changes: Map<string, unknown>) => Promise<void> },
 *   triggerManager: import('../contracts/index.js').TriggerManager,
 *   cancelDelay: (taskId: string) => void,
 *   expressionEngine: { compile: (source: string, options?: object) => object },
 *   clock: import('../contracts/index.js').Clock,
 *   timeZone?: string,
 *   logger?: import('../contracts/index.js').Logger,
 *   hostEvents?: { subscribe: (hostName: string, handler: (payload: object) => void) => unknown } | null,
 *   listHostSessions?: (() => string[] | Promise<string[]>) | null,
 *   getDispatcher?: (() => { handleTrigger: (message: object) => unknown }) | null,
 *   simulate?: ((request: object) => Promise<object>) | null,
 * }} [options]
 * @returns {import('../contracts/index.js').Lifecycle}
 */
export function createLifecycle(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createLifecycle: options 必须是 plain object')
  }
  const {
    inbox,
    configStore,
    stateStore,
    taskStorage,
    keyStore,
    triggerManager,
    cancelDelay,
    expressionEngine,
    clock,
    timeZone,
    hostEvents,
    listHostSessions,
    getDispatcher,
    simulate,
  } = /** @type {Record<string, any>} */ (options)

  assertMethods('inbox', inbox, ['register'])
  assertMethods('configStore', configStore, ['openScope', 'listSessionIds', 'deleteSession'])
  assertMethods('stateStore', stateStore, ['openScope'])
  assertMethods('keyStore', keyStore, ['commit'])
  assertMethods('taskStorage', taskStorage, [
    'openScope',
    'getTaskById',
    'getTaskIterator',
    'insertTask',
    'updateTask',
    'deleteTask',
    'setVar',
    'getVarFullNameWr',
    'removeScope',
  ])
  assertMethods('triggerManager', triggerManager, [
    'getTriggerType',
    'listenTask',
    'removeTask',
    'updateTask',
    'listenAll',
    'getNextAt',
  ])
  if (typeof cancelDelay !== 'function') {
    throw invalidInput('createLifecycle: cancelDelay 必须是函数')
  }
  assertMethods('expressionEngine', expressionEngine, ['compile'])
  assertMethods('clock', clock, ['now'])
  if (timeZone !== undefined) {
    if (typeof timeZone !== 'string' || timeZone.length === 0) {
      throw invalidInput('createLifecycle: timeZone 必须是非空字符串或省略')
    }
    try {
      new Intl.DateTimeFormat('en-US', { timeZone })
    } catch (error) {
      throw new StoreError(
        ERROR_CODE.INVALID_INPUT,
        `createLifecycle: timeZone 不是合法 IANA 时区: ${timeZone}`,
        { cause: error },
      )
    }
  }
  if (
    hostEvents !== undefined
    && hostEvents !== null
    && (typeof hostEvents !== 'object' || typeof hostEvents.subscribe !== 'function')
  ) {
    throw invalidInput('createLifecycle: hostEvents.subscribe 必须是函数或省略')
  }
  if (
    listHostSessions !== undefined
    && listHostSessions !== null
    && typeof listHostSessions !== 'function'
  ) {
    throw invalidInput('createLifecycle: listHostSessions 必须是函数或省略')
  }
  if (
    getDispatcher !== undefined
    && getDispatcher !== null
    && typeof getDispatcher !== 'function'
  ) {
    throw invalidInput('createLifecycle: getDispatcher 必须是函数或省略')
  }
  if (simulate !== undefined && simulate !== null && typeof simulate !== 'function') {
    throw invalidInput('createLifecycle: simulate 必须是函数或省略')
  }

  const logger = normalizeLogger(options.logger)

  const bus = createChangeBus({ logger })
  const queries = createTaskQueries({ taskStorage, triggerManager, clock, timeZone, logger })

  /** @type {null | (() => object) | undefined} */
  const dispatcherProvider =
    typeof getDispatcher === 'function' ? getDispatcher : undefined

  /** 启动期 prepare：只做静态 AST 判定（taskStorage: undefined）。 */
  const prepareStatic = (config, sessionId) =>
    prepareTaskConfig(config, {
      sessionId,
      triggerManager,
      expressionEngine,
      taskStorage: undefined,
    })

  /**
   * 打开（或复用）一个作用域：B04 → B05 → B09（带 prepare）。
   *
   * @param {string | null} sessionId
   * @returns {Promise<import('../contracts/index.js').ConfigScope>}
   */
  async function ensureScope(sessionId) {
    const configScope = await configStore.openScope(sessionId)
    await stateStore.openScope(sessionId)
    await taskStorage.openScope(sessionId, (config) => prepareStatic(config, sessionId))
    return configScope
  }

  const commands = createCommandPipeline({
    configStore,
    stateStore,
    taskStorage,
    keyStore,
    triggerManager,
    cancelDelay,
    expressionEngine,
    clock,
    timeZone,
    logger,
    ensureScope,
    simulate: simulate ?? undefined,
  })

  const sessionManager = createSessionManager({
    inbox,
    configStore,
    taskStorage,
    triggerManager,
    cancelDelay,
    logger,
    hostEvents,
  })

  let closed = false
  /** @type {Promise<void> | null} */
  let startPromise = null

  /**
   * 命令入口：按 kind 分发；未知 kind/形状非法 → invalid-input。
   *
   * @param {unknown} command
   * @param {{ internal?: boolean }} [options] `internal:true` 仅 inbox 内部命令使用
   * @returns {Promise<unknown>}
   */
  async function handleCommand(command, options) {
    if (closed) {
      throw invalidInput('lifecycle 已关闭，拒绝命令')
    }
    if (!isPlainObject(command)) {
      throw invalidInput('command 必须是 plain object')
    }
    switch (command.kind) {
      case 'task.create': {
        const result = await commands.createTask(command)
        bus.emit({
          sessionId: command.sessionId ?? null,
          taskId: result.task.taskId,
          reason: 'created',
          version: result.task.version,
        })
        return result
      }
      case 'task.update': {
        const result = await commands.updateTask(command)
        bus.emit({
          sessionId: command.sessionId ?? null,
          taskId: result.task.taskId,
          reason: 'updated',
          version: result.task.version,
        })
        return result
      }
      case 'task.delete': {
        const result = await commands.deleteTaskCommand(command)
        bus.emit({
          sessionId: command.sessionId ?? null,
          taskId: result.taskId,
          reason: 'deleted',
        })
        return result
      }
      case 'var.set': {
        const result = await commands.setVar(command)
        bus.emit({
          sessionId: command.sessionId ?? null,
          taskId: null,
          reason: 'var',
        })
        return result
      }
      case 'kv.set': {
        // KV 不属于 dashboard/catalog 快照；不向共享 store 广播变更事件。
        return commands.setKV(command)
      }
      case 'task.simulate': {
        // 只读模拟：不产生任务变更事件，不写 bus。
        return commands.simulateTask(command)
      }
      case 'session.cleanup': {
        // 内部命令：只允许 B16 从宿主事件经 inbox 投递，不暴露给工具层。
        if (!isPlainObject(options) || options.internal !== true) {
          throw invalidInput('session.cleanup 是内部命令，不接受外部调用')
        }
        const result = await sessionManager.cleanupSession(command.sessionId)
        bus.emit({
          sessionId: command.sessionId ?? null,
          taskId: null,
          reason: 'session',
        })
        return result
      }
      default:
        throw invalidInput(`未知命令 kind: ${String(command.kind)}`)
    }
  }

  /**
   * B15 一次性收尾回调：走完整删除管线（含 tombstone）。
   *
   * @param {string | null} sessionId
   * @param {string} taskId
   * @returns {Promise<void>}
   */
  async function deleteTask(sessionId, taskId) {
    if (closed) {
      throw invalidInput('lifecycle 已关闭，拒绝删除任务')
    }
    await commands.deleteTask(sessionId, taskId)
    bus.emit({ sessionId: sessionId ?? null, taskId, reason: 'deleted' })
  }

  /**
   * 启动恢复；重复调用返回同一 Promise。
   *
   * @returns {Promise<void>}
   */
  function start() {
    if (closed) {
      return Promise.reject(invalidInput('lifecycle 已关闭，无法启动'))
    }
    if (startPromise === null) {
      startPromise = startLifecycle({
        configStore,
        taskStorage,
        triggerManager,
        clock,
        timeZone,
        logger,
        ensureScope,
        listHostSessions,
      })
        .then(() => {
          sessionManager.subscribe()
          // 启动恢复完成：只通知一次（重复 start 复用同一 Promise）。
          bus.emit({ sessionId: null, taskId: null, reason: 'restored' })
        })
        .catch((error) => {
          startPromise = null
          throw error
        })
    }
    return startPromise
  }

  /**
   * 关闭：退订宿主事件、标记关闭；不 flush store（B19 负责）。
   *
   * `sessionManager.close()` 目前自身吞掉退订异常，但这里仍用 try/finally 兜底：
   * 即使将来它改为抛错，`bus.close()`（幂等）也必须执行，否则变更订阅会泄漏。
   * 异常继续向上抛，由 B19 的关闭步骤记录。
   *
   * @returns {Promise<void>}
   */
  async function close() {
    if (closed) {
      return
    }
    closed = true
    try {
      sessionManager.close()
    } finally {
      bus.close()
    }
  }

  // trigger handler：消息到达时才取 dispatcher（构造顺序环）。
  inbox.register(OPT.TRIGGER, (message) => {
    if (closed) {
      logger.warn('lifecycle: 已关闭，丢弃触发消息')
      return undefined
    }
    if (dispatcherProvider === undefined) {
      logger.error('lifecycle: 未注入 getDispatcher，丢弃触发消息')
      return undefined
    }
    let dispatcher
    try {
      dispatcher = dispatcherProvider()
    } catch (error) {
      logger.error(`lifecycle: 获取 dispatcher 失败（${errorReason(error)}）`)
      return undefined
    }
    if (!dispatcher || typeof dispatcher.handleTrigger !== 'function') {
      logger.error('lifecycle: dispatcher.handleTrigger 不可用，丢弃触发消息')
      return undefined
    }
    return dispatcher.handleTrigger(message)
  })

  // command handler：命令失败抛 StoreError，由 B08 转 cb(error)。
  inbox.register(OPT.COMMAND, (message) => {
    if (!isPlainObject(message)) {
      throw invalidInput('command 消息必须是 plain object')
    }
    return handleCommand(message.command, { internal: true })
  })

  return {
    start,
    close,
    handleCommand,
    ensureScope,
    deleteTask,
    listTasks: (listOptions) => queries.listTasks(listOptions),
    taskDetail: (detailOptions) => queries.taskDetail(detailOptions),
    nextAt: (taskId) => queries.nextAt(taskId),
    occurrences: (occurrenceOptions) => queries.occurrences(occurrenceOptions),
    onChanged: (listener) => bus.on(listener),
  }
}
