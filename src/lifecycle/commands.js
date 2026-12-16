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
import { describeExpressionError } from '../expression/errors.js'
import { assertScalarValue, parseKeyRef, resolveKeyWriteTarget } from '../key-store/keys.js'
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
 * 编译表达式并把引擎错误翻成带位置/指针/语法提示的 `invalid-input`。
 *
 * 表达式不是 JavaScript：不支持 `obj.method()`、`a[i]`、模板字符串等。
 * 模型只看得到错误文案，因此这里把 position 和出错的源码片段一起返回，
 * 并补一句可用函数，避免"unexpected character"式黑盒。
 *
 * @param {{ compile: (source: string, options?: object) => object }} engine
 * @param {string} source
 * @param {'filter' | 'action'} mode
 * @param {string} label
 * @returns {object}
 */
function compileExpression(engine, source, mode, label) {
  try {
    return engine.compile(source, { mode })
  } catch (error) {
    const detail = describeExpressionError(error, source)
    if (detail !== null) {
      throw invalidInput(`${label} 表达式错误：${detail}`, { cause: error })
    }
    throw error
  }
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
      : compileExpression(expressionEngine, filterSource, 'filter', 'filter')
  let action = null
  if (actionSource !== null) {
    action = compileExpression(expressionEngine, actionSource, 'action', 'action')
    validateActionAst(action, { sessionId, taskStorage })
  }
  return { filter, action }
}

/**
 * 与"能否运行"相关的触发器输入：只有 shell 命令 / web URL 会受白名单与静态 SSRF 影响
 * （沙箱是全局状态、与配置无关）。用它而不是整份 `triggerConfig` 深比较来判断 update
 * 是否需要预检：客户端/工具重建 spec 时可能补/丢默认字段（如 `once:false`），整份比较会
 * 把"只改名"误判成"触发器变了"。
 *
 * @param {Readonly<Record<string, any>>} config
 * @returns {string | null} null = 非探针（没有可运行性输入）
 */
function runnabilityKey(config) {
  const triggerConfig = config?.triggerConfig ?? {}
  if (config?.triggerType === 'shell') {
    return `shell:${String(triggerConfig.command ?? '')}`
  }
  if (config?.triggerType === 'web') {
    return `web:${String(triggerConfig.url ?? '')}`
  }
  return null
}

/**
 * 探针可运行性预检（B13 `checkRunnable`）：返回 null = 当前安全策略下能跑。
 *
 * 只对实现了预检的触发器类型生效（当前 shell/web）。**启动恢复不调用**：
 * 安全策略可能在任务创建后才变化，历史任务应继续存活（运行期仍失败关闭）。
 *
 * @param {import('../contracts/index.js').TriggerManager} triggerManager
 * @param {Readonly<Record<string, any>>} config
 * @returns {null | { code: string, message: string, suggestion: string, sandboxUnavailable?: boolean, cause?: unknown }}
 */
function preflightTrigger(triggerManager, config) {
  const trigger = triggerManager.getTriggerType(config.triggerType)
  if (trigger === undefined || typeof trigger.checkRunnable !== 'function') {
    return null
  }
  return trigger.checkRunnable(config.triggerConfig) ?? null
}

/**
 * 把预检结果转成面向用户/agent 的失败说明：说清"哪条命令/URL、要加进哪个白名单、
 * 去哪加"，并区分"改白名单能救"与"改白名单也救不了"（SSRF/沙箱）两类原因。
 *
 * @param {Readonly<Record<string, any>>} config
 * @param {{
 *   code: string,
 *   message: string,
 *   suggestion: string,
 *   sandboxUnavailable?: boolean,
 *   code: 'not-whitelisted' | 'blocked-url' | 'sandbox-unavailable' | 'unsupported-platform' | string,
 * }} issue
 * @param {'create' | 'update'} mode
 * @returns {string}
 */
function runnableErrorMessage(config, issue, mode) {
  const action = mode === 'update'
    ? '保存任务修改（这次修改未生效，任务保持原样；原为草稿仍是草稿）'
    : '创建任务'
  const isShell = config.triggerType === 'shell'
  const isWeb = config.triggerType === 'web'
  const reason = typeof issue.message === 'string' && issue.message !== ''
    ? issue.message
    : '当前安全策略不允许它运行'
  const prefix = `无法${action}`

  if (issue.code === 'unsupported-platform') {
    return `${prefix}：${reason}。这是平台限制（Windows 没有 bwrap 沙箱），改白名单也放行不了；请改用 web 探针。`
  }
  if (issue.code === 'sandbox-unavailable') {
    return `${prefix}：${reason}。请先让宿主恢复 bwrap 沙箱后再试；web 探针不受影响。`
  }
  if (issue.code === 'blocked-url') {
    return `${prefix}：${reason}。这是 web 探针的 SSRF 静态拦截（内网/回环/保留地址与内网主机名一律拒绝），`
      + '加入 web 白名单也不能放行；请改用公网可访问的 URL。'
  }
  if (!isShell && !isWeb) {
    return `${prefix}：${reason}。请检查探针配置与安全白名单后再试。`
  }
  if (issue.code !== 'not-whitelisted') {
    return `${prefix}：${reason}。请检查探针命令/URL 配置后重试。`
  }

  const target = isShell ? 'shell 命令白名单' : 'web URL 白名单'
  const field = isShell ? 'shellWhitelist' : 'webWhitelist'
  const suggestion = typeof issue.suggestion === 'string' ? issue.suggestion : ''
  const example = suggestion === '' ? '' : `，例如 ${JSON.stringify(suggestion)}`
  const uiHint = isShell
    ? 'Web 端在「安全」页编辑「Shell 命令白名单」'
    : 'Web 端在「安全」页编辑「Web URL 白名单」'
  const toolHint = `模型端先 trigger_security {"op":"get"} 读出当前 ${field}，`
    + `再用 trigger_security {"op":"update"} 提交「原有项 + 该条目」的完整数组（整体替换，需用户确认）`
  const sandboxNote = issue.sandboxUnavailable === true
    ? '；另：bwrap 沙箱当前也不可用，需要一并恢复。'
    : ''
  return `${prefix}：${reason}。请先把它加入 ${target}${example}：${uiHint}；`
    + `${toolHint}，然后重试。若当前只想保存配置、不启用，可用 available:false 建停用草稿`
    + `（草稿不预检、不会执行，启用时才校验）；若本会话没有审批通道，请让用户在 Web 端处理。${sandboxNote}`
}

/**
 * 创建/修改任务前的可运行性校验：不可运行直接失败（不落盘、不排期）。
 *
 * 预检自身的内部异常（B13 兜底成 `preflight-error`）按 internal-error 处理并保留 cause，
 * 不伪装成"用户的配置错误"。
 *
 * @param {import('../contracts/index.js').TriggerManager} triggerManager
 * @param {Readonly<Record<string, any>>} config
 * @param {'create' | 'update'} mode
 * @returns {void}
 */
function assertTriggerRunnable(triggerManager, config, mode) {
  const issue = preflightTrigger(triggerManager, config)
  if (issue === null) {
    return
  }
  const message = runnableErrorMessage(config, issue, mode)
  if (issue.code === 'preflight-error') {
    throw new StoreError(
      ERROR_CODE.INTERNAL,
      message,
      issue.cause === undefined ? {} : { cause: issue.cause },
    )
  }
  throw invalidConfig(message)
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
 *   simulate?: (request: { sessionId: string | null, taskId: string, params: object }) => Promise<object>,
 * }} options
 */
export function createCommandPipeline(options) {
  const {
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
    simulate,
  } = options

  if (simulate !== undefined && typeof simulate !== 'function') {
    throw invalidInput('createCommandPipeline: simulate 必须是函数或省略')
  }
  if (keyStore !== undefined && keyStore !== null && typeof keyStore.commit !== 'function') {
    throw invalidInput('createCommandPipeline: keyStore.commit 必须是函数或省略')
  }
  const kvStore = keyStore ?? null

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
    // 创建期可运行性预检：探针命令/URL 不在白名单（或沙箱不可用/静态 SSRF 拦截）时
    // 直接拒绝，并在错误里告诉用户/agent 需要先配置白名单（而不是等运行期静默失败）。
    // 显式 available:false（草稿）不预检：任务本就不排期，启用时（update）还会再检。
    if (config.available !== false) {
      assertTriggerRunnable(triggerManager, config, 'create')
    }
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
    // 只在"与能否运行相关的触发器输入变了"（shell 命令 / web URL / 触发器类型）或
    // "从停用改成启用"时预检：白名单事后收窄不应阻塞改名/停用/改过滤等操作。
    const enabling = existing.available === false && config.available !== false
    if (enabling || runnabilityKey(existing.config) !== runnabilityKey(config)) {
      assertTriggerRunnable(triggerManager, config, 'update')
    }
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

  /**
   * KV 写入：作用域/权限/保留名/值校验由 B22 判定；B16 只保证目标 scope 已加载
   * 并把写入串行化（与任务/变量命令同一条 inbox 队列）。
   *
   * @param {import('../contracts/index.js').LifecycleCommand & Record<string, any>} command
   * @returns {Promise<{ key: string, fullKey: string, value: import('../contracts/index.js').VarValue }>}
   */
  async function setKV(command) {
    if (kvStore === null) {
      throw invalidInput('kv.set: keyStore 未装配，无法写 KV')
    }
    const sessionId = assertSessionId(command.sessionId)
    const key = command.key
    if (typeof key !== 'string' || key === '') {
      throw invalidInput('kv.set.key 必须是非空字符串')
    }
    if (!Object.hasOwn(command, 'value')) {
      throw invalidInput('kv.set.value 必填（null 表示删除）')
    }

    let ref
    let fullKey
    try {
      ref = parseKeyRef(key)
      assertScalarValue(command.value)
      fullKey = resolveKeyWriteTarget(sessionId, key)
    } catch (error) {
      throw toStoreError(error)
    }

    const slash = fullKey.indexOf('/')
    const targetSessionId = slash === -1 || fullKey.slice(0, slash) === 'global'
      ? null
      : fullKey.slice(0, slash)
    await ensureScope(targetSessionId)

    const { value } = command
    try {
      await kvStore.commit(new Map([[fullKey, value]]))
    } catch (error) {
      throw toStoreError(error)
    }
    return { key: ref.segment, fullKey, value }
  }

  /**
   * 模拟运行：只读（除 run-store 记录），由 B21 执行；本层只做作用域与参数校验。
   *
   * @param {import('../contracts/index.js').LifecycleCommand & Record<string, any>} command
   * @returns {Promise<object>}
   */
  async function simulateTask(command) {
    const sessionId = assertSessionId(command.sessionId)
    const taskId = assertTaskId(command.taskId, 'task.simulate.taskId')
    const params = command.params === undefined || command.params === null ? {} : command.params
    if (!isPlainObject(params)) {
      throw invalidInput('task.simulate.params 必须是 plain object')
    }
    if (typeof simulate !== 'function') {
      throw invalidInput('task.simulate: 模拟运行未装配')
    }
    await ensureScope(sessionId)
    try {
      return await simulate({ sessionId, taskId, params })
    } catch (error) {
      throw toStoreError(error)
    }
  }

  return {
    createTask,
    updateTask,
    deleteTask,
    deleteTaskCommand,
    setVar,
    setKV,
    simulateTask,
    prepare,
  }
}
