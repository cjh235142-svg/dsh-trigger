/**
 * B18 tools：12 个模型可调用的 `trigger_*` 工具（《工具层设计》§9；`trigger_help` 见《工具帮助与描述优化计划》）。
 *
 * 职责：
 * - 依赖校验（注入对象缺失方法 → StoreError('invalid-input')）；
 * - `register()` 注册全部工具定义与 B17 授权规则，保存 disposer；
 * - `close()` 逐个调用 disposer（单个失败只记 log，不阻断其它），幂等；
 * - 注册中途失败回滚已注册的工具/规则，保持"要么全注册、要么不留残余"。
 *
 * 不 import 任何 B03/B04/B05/B06/B07/B09 实现；只使用注入接口与 B00 基础模块。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { createDefinitions } from './definitions.js'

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
 * @param {string} name
 * @param {unknown} value
 * @param {string[]} methods
 * @returns {void}
 */
function assertMethods(name, value, methods) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidInput(`createTools: ${name} 必须是对象`)
  }
  for (const method of methods) {
    if (typeof value[method] !== 'function') {
      throw invalidInput(`createTools: ${name}.${method} 必须是函数`)
    }
  }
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
    throw invalidInput('createTools: logger 必须是对象或省略')
  }
  const pick = (level) => (typeof logger[level] === 'function' ? logger[level].bind(logger) : NOOP)
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  })
}

/**
 * 创建 tools 模块。
 *
 * @param {object} options
 * @param {Function} options.defineTool 宿主 `defineTool`
 * @param {{ register: Function }} options.tools 宿主 tools 服务
 * @param {{ post: Function }} options.inbox B08
 * @param {{ ensureScope: Function }} options.lifecycle B16
 * @param {object} options.taskStorage B09 读接口
 * @param {{ get: Function, getScope: Function }} options.keyStore B22 读接口
 * @param {object} options.runStore B06 读接口
 * @param {object} options.poolStore B07
 * @param {object} options.security B03
 * @param {{ registerRule: Function }} options.authorizer B17
 * @param {{ now: Function }} options.clock B00
 * @param {import('../contracts/index.js').Logger} [options.logger]
 * @returns {{ register: () => void, close: () => void }}
 */
export function createTools(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createTools: options 必须是 plain object')
  }
  const { defineTool, tools, inbox, lifecycle, taskStorage, keyStore, runStore, poolStore, security, authorizer, clock } =
    /** @type {Record<string, any>} */ (options)

  if (typeof defineTool !== 'function') {
    throw invalidInput('createTools: defineTool 必须是函数')
  }
  assertMethods('tools', tools, ['register'])
  assertMethods('inbox', inbox, ['post'])
  assertMethods('lifecycle', lifecycle, ['ensureScope'])
  assertMethods('taskStorage', taskStorage, [
    'getTask',
    'getTaskIterator',
    'getVar',
    'getVarFullNameRd',
    'getVarIterator',
  ])
  assertMethods('runStore', runStore, ['openScope'])
  assertMethods('keyStore', keyStore, ['get', 'getScope'])
  assertMethods('poolStore', poolStore, [
    'listPools',
    'getPool',
    'createPool',
    'deletePool',
    'upsertEntry',
    'updateEntry',
    'deleteEntry',
    'draw',
  ])
  assertMethods('security', security, ['getPolicy', 'updatePolicy'])
  assertMethods('authorizer', authorizer, ['registerRule'])
  assertMethods('clock', clock, ['now'])

  const logger = resolveLogger(options.logger)
  const definitions = createDefinitions({
    defineTool,
    inbox,
    lifecycle,
    taskStorage,
    keyStore,
    runStore,
    poolStore,
    security,
    clock,
  })

  /** @type {{ name: string, disposeTool: (() => void) | null, disposeRule: (() => void) | null }[]} */
  let entries = []
  let registered = false
  let closed = false

  /**
   * 日志失败不影响工具注册/注销。
   *
   * @param {'debug' | 'info' | 'warn' | 'error'} level
   * @param {...unknown} args
   */
  function safeLog(level, ...args) {
    try {
      logger[level](...args)
    } catch {
      // 忽略日志实现自身的异常。
    }
  }

  /**
   * 注销单个工具条目：规则与工具分别 try/catch。
   *
   * @param {{ name: string, disposeTool: (() => void) | null, disposeRule: (() => void) | null }} entry
   */
  function disposeEntry(entry) {
    if (typeof entry.disposeRule === 'function') {
      try {
        entry.disposeRule()
      } catch (error) {
        safeLog('error', `tools: 注销工具 ${entry.name} 的授权规则失败`, error)
      }
    }
    if (typeof entry.disposeTool === 'function') {
      try {
        entry.disposeTool()
      } catch (error) {
        safeLog('error', `tools: 注销工具 ${entry.name} 失败`, error)
      }
    }
  }

  /**
   * 逆序注销一组条目。
   *
   * @param {object[]} list
   */
  function disposeAll(list) {
    for (let index = list.length - 1; index >= 0; index -= 1) {
      disposeEntry(list[index])
    }
  }

  /**
   * 注册全部工具与授权规则；幂等；已关闭 → invalid-input。
   *
   * @returns {void}
   */
  function register() {
    if (closed) {
      throw invalidInput('createTools: 已关闭，无法注册工具')
    }
    if (registered) {
      return
    }

    /** @type {object[]} */
    const pending = []
    for (const { definition, rule } of definitions) {
      const entry = { name: definition.name, disposeTool: null, disposeRule: null }
      // 先入列表再注册：工具注册成功、规则注册失败时也要能回滚这个工具。
      pending.push(entry)
      try {
        entry.disposeTool = tools.register(definition)
        entry.disposeRule = authorizer.registerRule(definition.name, rule)
      } catch (error) {
        disposeAll(pending)
        safeLog('error', `tools: 注册工具 ${definition.name} 失败`, error)
        throw error
      }
    }

    entries = pending
    registered = true
  }

  /**
   * 注销全部工具与授权规则；幂等。
   *
   * @returns {void}
   */
  function close() {
    if (closed) {
      return
    }
    closed = true
    registered = false
    const pending = entries
    entries = []
    disposeAll(pending)
  }

  return Object.freeze({ register, close })
}
