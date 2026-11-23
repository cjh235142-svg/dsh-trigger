/**
 * B16 命令管线：create / update / delete / var.set（《生命周期设计》§5）。
 *
 * 顺序固定：形状 → scope → 翻译 → 全量校验 → delay 单例 → 落盘 → 内存 → 触发器。
 * 校验阶段失败不写任何 store；落盘后失败尽力回滚 B04，保证磁盘没有半条任务。
 *
 * 只通过构造参数依赖 B04/B09/B10/B14/B15；不 import 上层工具与装配模块。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { newTaskId } from '../core/id.js'
import { validateActionAst } from '../action-exec/index.js'
import { TriggerCoreError } from '../trigger-core/index.js'
import { normalizeTaskConfig } from '../task-model/index.js'
import { translateTaskSpec } from './translate.js'

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {StoreError}
 */
function invalidInput(message, options) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message, options)
}

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {StoreError}
 */
function invalidConfig(message, options) {
  return new StoreError(ERROR_CODE.INVALID_CONFIG, message, options)
}

/**
 * @param {string} message
 * @returns {StoreError}
 */
function notFound(message) {
  return new StoreError(ERROR_CODE.NOT_FOUND, message)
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
 * 统一错误出口：StoreError 原样传播，其他底层异常包成 storage-error。
 *
 * @param {unknown} error
 * @returns {StoreError}
 */
function toStoreError(error) {
  if (error instanceof StoreError) {
    return error
  }
  return new StoreError(ERROR_CODE.STORAGE, errorReason(error), { cause: error })
}

/**
 * B10 的 TriggerCoreError('invalid-config') 统一转 StoreError('invalid-config')。
 *
 * @param {unknown} error
 * @returns {never}
 */
function rethrowTriggerConfigError(error) {
  if (error instanceof StoreError) {
    throw error
  }
  if (error instanceof TriggerCoreError) {
    throw invalidConfig(error.message, { cause: error })
  }
  throw invalidConfig(errorReason(error), { cause: error })
}

/**
 * @param {unknown} sessionId
 * @returns {string | null}
 */
function assertSessionId(sessionId) {
  if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
    throw invalidInput('sessionId 必须是 null 或非空字符串')
  }
  return sessionId
}

/**
 * @param {unknown} taskId
 * @param {string} label
 * @returns {string}
 */
function assertTaskId(taskId, label) {
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw invalidInput(`${label} 必须是非空字符串`)
  }
  return taskId
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {Record<string, unknown>}
 */
function assertPlainSpec(value, label) {
  if (!isPlainObject(value)) {
    throw invalidInput(`${label} 必须是 plain object`)
  }
  return value
}

/**
 * 校验并编译一份 canonical TaskConfig（create/update 与启动 prepare 共用）。
 *
 * @param {Readonly<Record<string, any>>} config
 * @param {{
 *   sessionId: string | null,
 *   triggerManager: import('../contracts/index.js').TriggerManager,
 *   expressionEngine: { compile: (source: string, options?: object) => object },
 *   taskStorage: object | undefined,
 * }} options `taskStorage` 为 undefined = 启动期只做静态 AST 判定
 * @returns {{ filter: object | null, action: object | null }}
 */
export function prepareTaskConfig(config, options) {
  const { sessionId, triggerManager, expressionEngine, taskStorage } = options
  const trigger = triggerManager.getTriggerType(config.triggerType)
  if (trigger === undefined) {
    throw invalidConfig(`未知 triggerType: ${String(config.triggerType)}`)
  }
  try {
    trigger.validateConfig(config.triggerConfig)
  } catch (error) {
    rethrowTriggerConfigError(error)
  }

  const filterSource = config.filterConfig ?? null
  const actionSource = config.actionConfig ?? null
  const filter =
    filterSource === null
      ? null
      : expressionEngine.compile(filterSource, { mode: 'filter' })
  let action = null
  if (actionSource !== null) {
    action = expressionEngine.compile(actionSource, { mode: 'action' })
    validateActionAst(action, { sessionId, taskStorage })
  }
  return { filter, action }
}

/**
 * 任务只读视图（TaskView；读取不回译糖）。
 *
 * @param {Readonly<Record<string, any>>} task
 * @returns {import('../contracts/index.js').TaskView}
 */
export function toTaskView(task) {
  const config = task.config
  /** @type {Record<string, unknown>} */
  const view = {
    taskId: config.taskId,
    sessionId: task.sessionId,
    available: config.available !== false,
    version: task.version,
    triggerType: config.triggerType,
    triggerEvents: [...config.triggerEvents],
    filterConfig: config.filterConfig ?? null,
    actionConfig: config.actionConfig ?? null,
    delayConfig: config.delayConfig ?? null,
    limitConfig: config.limitConfig ?? null,
    // 无状态记录时用 null：TaskView 要可无损 JSON 化（工具返回值不能含 undefined）。
    state: task.state ?? null,
  }
  if (config.name !== undefined) {
    view.name = config.name
  }
  if (config.deliveryHint !== undefined) {
    view.deliveryHint = config.deliveryHint
  }
  return /** @type {import('../contracts/index.js').TaskView} */ (view)
}

/**
 * 创建命令管线。
 *
 * @param {{
 *   configStore: import('../contracts/index.js').ConfigStore,
 *   stateStore: import('../contracts/index.js').StateStore,
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   triggerManager: import('../contracts/index.js').TriggerManager,
 *   cancelDelay: (taskId: string) => void,
 *   expressionEngine: { compile: (source: string, options?: object) => object },
 *   clock: import('../contracts/index.js').Clock,
 *   timeZone: string | undefined,
 *   logger: import('../contracts/index.js').Logger,
 *   ensureScope: (sessionId: string | null) => Promise<import('../contracts/index.js').ConfigScope>,
 * }} options
 */
export function createCommandPipeline(options) {
  const {
    stateStore,
    taskStorage,
    triggerManager,
    cancelDelay,
    expressionEngine,
    clock,
    timeZone,
    logger,
    ensureScope,
  } = options

  /**
   * @param {Readonly<Record<string, any>>} config
   * @param {string | null} sessionId
   * @returns {{ filter: object | null, action: object | null }}
   */
  function prepare(config, sessionId) {
    return prepareTaskConfig(config, {
      sessionId,
      triggerManager,
      expressionEngine,
      taskStorage,
    })
  }

  /**
   * delay 单例：会话内至多一条 `after` 任务（排除自身）。
   *
   * @param {string | null} sessionId
   * @param {string} triggerType
   * @param {string} taskId
   * @returns {void}
   */
  function assertDelaySingleton(sessionId, triggerType, taskId) {
    if (sessionId === null || triggerType !== 'after') {
      return
    }
    for (const task of taskStorage.getTaskIterator(sessionId)) {
      if (task.taskId !== taskId && task.config.triggerType === 'after') {
        throw invalidInput(
          `该会话已存在延迟任务（taskId=${task.taskId}），每会话最多一条 after 任务`,
        )
      }
    }
  }

  /**
   * @param {string | null} sessionId
   * @param {string} taskId
   * @param {unknown} spec
   * @returns {Readonly<Record<string, any>>}
   */
  function translateAndValidate(sessionId, taskId, spec) {
    const config = translateTaskSpec(spec, { sessionId, taskId, clock, timeZone })
    let normalized
    try {
      normalized = normalizeTaskConfig(config)
    } catch (error) {
      throw toStoreError(error)
    }
    return normalized
  }

  /**
   * 落盘失败后的回滚：删 B04 配置；回滚自身失败只 log。
   *
   * @param {import('../contracts/index.js').ConfigScope} configScope
   * @param {string} taskId
   * @returns {Promise<void>}
   */
  async function rollbackConfig(configScope, taskId) {
    try {
      await configScope.deleteTask(taskId)
    } catch (error) {
      logger.error(`lifecycle: 回滚任务配置失败（taskId=${taskId}）`, error)
    }
  }

  /**
   * @param {import('../contracts/index.js').LifecycleCommand & Record<string, any>} command
   * @returns {Promise<{ task: import('../contracts/index.js').TaskView }>}
   */
  async function createTask(command) {
    const sessionId = assertSessionId(command.sessionId)
    const spec = assertPlainSpec(command.spec, 'task.create.spec')
    const taskId =
      spec.taskId === undefined ? newTaskId() : assertTaskId(spec.taskId, 'spec.taskId')

    const configScope = await ensureScope(sessionId)
    if (taskStorage.getTaskById(taskId) !== undefined) {
      throw invalidInput(`taskId 已存在: ${taskId}`)
    }

    const config = translateAndValidate(sessionId, taskId, spec)
    const compiled = prepare(config, sessionId)
    assertDelaySingleton(sessionId, config.triggerType, taskId)

    try {
      await configScope.insertTask(config)
    } catch (error) {
      throw toStoreError(error)
    }

    let task
    try {
      task = taskStorage.insertTask(sessionId, config, compiled)
    } catch (error) {
      // 理论上不可达（校验已覆盖）：落盘已成功，回滚配置，避免磁盘留下半条任务。
      await rollbackConfig(configScope, taskId)
      throw new StoreError(
        ERROR_CODE.STORAGE,
        `lifecycle: 写入内存任务失败（taskId=${taskId}，${errorReason(error)}）`,
        { cause: error },
      )
    }
    try {
      triggerManager.listenTask(task)
    } catch (error) {
      // manager 正常不抛错；真抛错时把内存与磁盘一起回滚，保持"命令失败 = 零变更"。
      await rollbackConfig(configScope, taskId)
      try {
        taskStorage.deleteTask(sessionId, taskId)
      } catch (rollbackError) {
        logger.error(`lifecycle: 回滚内存任务失败（taskId=${taskId}）`, rollbackError)
      }
      throw new StoreError(
        ERROR_CODE.STORAGE,
        `lifecycle: 任务排期失败（taskId=${taskId}，${errorReason(error)}）`,
        { cause: error },
      )
    }
    return { task: toTaskView(task) }
  }

  /**
   * @param {import('../contracts/index.js').LifecycleCommand & Record<string, any>} command
   * @returns {Promise<{ task: import('../contracts/index.js').TaskView }>}
   */
  async function updateTask(command) {
    const sessionId = assertSessionId(command.sessionId)
    const taskId = assertTaskId(command.taskId, 'task.update.taskId')
    const spec = assertPlainSpec(command.spec, 'task.update.spec')

    const existing = taskStorage.getTaskById(taskId)
    if (existing === undefined || existing.sessionId !== sessionId) {
      throw notFound(`任务不存在: ${taskId}`)
    }

    const configScope = await ensureScope(sessionId)
    const config = translateAndValidate(sessionId, taskId, spec)
    const compiled = prepare(config, sessionId)
    assertDelaySingleton(sessionId, config.triggerType, taskId)

    try {
      await configScope.updateTask(taskId, config)
    } catch (error) {
      throw toStoreError(error)
    }

    // 落盘成功但内存更新失败（理论上不可达）→ 尽力把磁盘回滚成旧配置，命令按失败返回。
    let task = existing
    try {
      task = taskStorage.updateTask(sessionId, taskId, config, compiled)
    } catch (error) {
      logger.error(`lifecycle: 更新内存任务失败，尝试回滚配置（taskId=${taskId}）`, error)
      try {
        await configScope.updateTask(taskId, existing.config)
      } catch (rollbackError) {
        logger.error(`lifecycle: 回滚任务配置失败（taskId=${taskId}）`, rollbackError)
      }
      throw new StoreError(
        ERROR_CODE.STORAGE,
        `lifecycle: 更新内存任务失败（taskId=${taskId}，${errorReason(error)}）`,
        { cause: error },
      )
    }
    try {
      cancelDelay(taskId)
    } catch (error) {
      logger.error(`lifecycle: 取消 delay 槽失败（taskId=${taskId}）`, error)
    }
    try {
      triggerManager.updateTask(taskId)
    } catch (error) {
      logger.error(`lifecycle: 重排 trigger 槽失败（taskId=${taskId}）`, error)
    }
    return { task: toTaskView(task) }
  }

  /**
   * 完整删除管线（手动删除与 B15 一次性收尾共用）。
   *
   * @param {string | null} sessionId
   * @param {string} taskId
   * @returns {Promise<{ taskId: string, deleted: true }>}
   */
  async function deleteTask(sessionId, taskId) {
    assertSessionId(sessionId)
    assertTaskId(taskId, 'taskId')

    const task = taskStorage.getTaskById(taskId)
    if (task === undefined || task.sessionId !== sessionId) {
      throw notFound(`任务不存在: ${taskId}`)
    }

    const configScope = await ensureScope(sessionId)
    // 磁盘是权威：先落盘，保证重启后不会复活。
    try {
      await configScope.deleteTask(taskId)
    } catch (error) {
      throw toStoreError(error)
    }
    taskStorage.deleteTask(sessionId, taskId)
    try {
      triggerManager.removeTask(task)
    } catch (error) {
      logger.error(`lifecycle: 删除 trigger 槽失败（taskId=${taskId}）`, error)
    }
    try {
      cancelDelay(taskId)
    } catch (error) {
      logger.error(`lifecycle: 取消 delay 槽失败（taskId=${taskId}）`, error)
    }
    // B05 追加 tombstone：fire-and-forget，不阻塞删除命令。
    try {
      stateStore
        .openScope(sessionId)
        .then((scope) => scope.deleteTask(taskId))
        .catch((error) => {
          logger.error(`lifecycle: 追加 tombstone 失败（taskId=${taskId}）`, error)
        })
    } catch (error) {
      logger.error(`lifecycle: 追加 tombstone 失败（taskId=${taskId}）`, error)
    }
    return { taskId, deleted: true }
  }

  /**
   * @param {unknown} command
   * @returns {Promise<{ taskId: string, deleted: true }>}
   */
  async function deleteTaskCommand(command) {
    const sessionId = assertSessionId(command.sessionId)
    const taskId = assertTaskId(command.taskId, 'task.delete.taskId')
    return deleteTask(sessionId, taskId)
  }

  /**
   * 变量写入：作用域/权限/只读名/删除全部由 B09 判定；B16 只保证目标 scope 已加载。
   *
   * @param {import('../contracts/index.js').LifecycleCommand & Record<string, any>} command
   * @returns {Promise<{ name: string, value: import('../contracts/index.js').VarValue | null }>}
   */
  async function setVar(command) {
    const sessionId = assertSessionId(command.sessionId)
    const taskId =
      command.taskId === undefined || command.taskId === null
        ? null
        : assertTaskId(command.taskId, 'var.set.taskId')
    const name = assertTaskId(command.name, 'var.set.name')
    if (!Object.hasOwn(command, 'value')) {
      throw invalidInput('var.set.value 必填（null 表示删除）')
    }
    const { value } = command
    const validValue =
      value === null
      || typeof value === 'boolean'
      || typeof value === 'string'
      || (typeof value === 'number' && Number.isFinite(value))
    if (!validValue) {
      throw invalidInput('var.set.value 只允许标量（null/boolean/number/string）')
    }

    // B09 的写目标解析同时做权限/保留名判定；返回完整名。
    let fullName
    try {
      fullName = taskStorage.getVarFullNameWr(sessionId, taskId, name)
    } catch (error) {
      throw toStoreError(error)
    }
    const slash = fullName.indexOf('/')
    const targetSessionId =
      slash === -1 || fullName.slice(0, slash) === 'global'
        ? null
        : fullName.slice(0, slash)
    await ensureScope(targetSessionId)

    try {
      taskStorage.setVar(sessionId, taskId, name, value)
    } catch (error) {
      throw toStoreError(error)
    }
    return { name: fullName, value }
  }

  return { createTask, updateTask, deleteTask, deleteTaskCommand, setVar, prepare }
}
