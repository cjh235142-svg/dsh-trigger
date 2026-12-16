/**
 * B20 ui-api 组装（P2 §6.4）。
 *
 * `createUiApi({ ctx, TypertRemoteService, createRemoteError, registerManifest, deps })`
 * 只做依赖校验、服务实例化与 manifest 注册；不 import 任何宿主包。
 *
 * 失败语义：registerManifest 抛错（重复 package 等）→ 释放已建资源后把原错误抛给
 * B19（装配失败），保证不会留下"服务已建但 manifest 半注册"的状态。
 */

import { StoreError } from '../core/errors.js'
import { TYPERT_MANIFEST } from './manifest.js'
import { registerActionRules } from './action-rules.js'
import { createTriggerServiceClass } from './service.js'

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError('invalid-input', message)
}

/**
 * 要求对象上有一组方法。
 *
 * @param {string} name
 * @param {unknown} value
 * @param {string[]} methods
 * @returns {void}
 */
function assertMethods(name, value, methods) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidInput(`createUiApi: deps.${name} 必须是对象`)
  }
  for (const method of methods) {
    if (typeof value[method] !== 'function') {
      throw invalidInput(`createUiApi: deps.${name}.${method} 必须是函数`)
    }
  }
}

/**
 * 校验 wire 注入的依赖（P2 §6.3）。
 *
 * @param {unknown} deps
 * @returns {Record<string, any>}
 */
function assertDeps(deps) {
  if (!isPlainObject(deps)) {
    throw invalidInput('createUiApi: deps 必须是对象')
  }
  // 写命令经 deps.inbox 的 postCommand 通道（不在 lifecycle 上直接调用）。
  assertMethods('lifecycle', deps.lifecycle, ['listTasks', 'taskDetail', 'occurrences'])
  assertMethods('taskStorage', deps.taskStorage, ['getTask', 'getVarIterator', 'listSessions'])
  assertMethods('keyStore', deps.keyStore, ['openScope', 'getScope', 'get'])
  assertMethods('runStore', deps.runStore, ['openScope'])
  assertMethods('poolStore', deps.poolStore, [
    'listPools',
    'getPool',
    'getRevision',
    'draw',
    'createPool',
    'deletePool',
    'upsertEntry',
    'updateEntry',
    'deleteEntry',
  ])
  assertMethods('security', deps.security, ['getPolicy', 'updatePolicy', 'getSandboxStatus'])
  assertMethods('inbox', deps.inbox, ['post'])
  assertMethods('authorizer', deps.authorizer, ['evaluateAction', 'registerActionRule'])
  assertMethods('taskSpec', deps.taskSpec, ['specFromTask', 'assertPatch', 'applyPatch'])
  if (deps.changes === null || typeof deps.changes !== 'object') {
    throw invalidInput('createUiApi: deps.changes 必须是对象（需暴露 revision）')
  }
  if (!isPlainObject(deps.config)) {
    throw invalidInput('createUiApi: deps.config 必须是对象')
  }
  if (typeof deps.pluginVersion !== 'string' || deps.pluginVersion.length === 0) {
    throw invalidInput('createUiApi: deps.pluginVersion 必须是非空字符串')
  }
  if (deps.clock === null || typeof deps.clock !== 'object' || typeof deps.clock.now !== 'function') {
    throw invalidInput('createUiApi: deps.clock.now 必须是函数')
  }
  if (deps.logger !== undefined && deps.logger !== null) {
    if (typeof deps.logger !== 'object' || Array.isArray(deps.logger)) {
      throw invalidInput('createUiApi: deps.logger 必须是对象或省略')
    }
  }
  return deps
}

/**
 * 创建 B20 ui-api。
 *
 * @param {{
 *   ctx: object,
 *   TypertRemoteService: Function,
 *   createRemoteError: (code: string, message: string, details?: object) => Error,
 *   registerManifest: (manifest: object) => (() => unknown) | undefined,
 *   deps: object,
 * }} options
 * @returns {{ service: object, close: () => Promise<void> }}
 */
export function createUiApi(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createUiApi: options 必须是对象')
  }
  const { ctx, TypertRemoteService, createRemoteError, registerManifest } = options
  if (ctx === null || typeof ctx !== 'object' || Array.isArray(ctx)) {
    throw invalidInput('createUiApi: ctx 必须是对象')
  }
  if (typeof TypertRemoteService !== 'function') {
    throw invalidInput('createUiApi: TypertRemoteService 必须是类')
  }
  if (typeof createRemoteError !== 'function') {
    throw invalidInput('createUiApi: createRemoteError 必须是函数')
  }
  if (typeof registerManifest !== 'function') {
    throw invalidInput('createUiApi: registerManifest 必须是函数')
  }
  const deps = assertDeps(options.deps)
  const logger = deps.logger ?? { debug() {}, info() {}, warn() {}, error() {} }

  /** @type {{ closed: boolean }} */
  const state = { closed: false }

  const ServiceClass = createTriggerServiceClass({ TypertRemoteService, createRemoteError })
  const disposeActionRules = registerActionRules(deps.authorizer)

  /** @type {(() => unknown) | null} */
  let disposeManifest = null
  /** @type {object} */
  let service

  try {
    service = new ServiceClass(ctx, {
      ...deps,
      logger,
      isClosed: () => state.closed,
    })
    const disposed = registerManifest(TYPERT_MANIFEST)
    if (typeof disposed === 'function') {
      disposeManifest = disposed
    } else if (disposed !== undefined && disposed !== null) {
      logger.warn('ui-api: registerManifest 未返回注销函数，close 时无法注销 manifest')
    }
  } catch (error) {
    // 装配失败：先标记关闭（服务方法一律拒绝），再释放已建资源，最后抛原错误。
    state.closed = true
    if (disposeManifest !== null) {
      try {
        awaitMaybe(disposeManifest)
      } catch {
        // 失败清理不掩盖原错误。
      }
      disposeManifest = null
    }
    try {
      disposeActionRules()
    } catch {
      // 同上。
    }
    throw error
  }

  /** @type {Promise<void> | null} */
  let closePromise = null

  /**
   * 关闭：先标记 closed（Remote 方法返回 trigger/forbidden），再注销 manifest 与动作规则。
   *
   * @returns {Promise<void>}
   */
  function close() {
    if (closePromise !== null) {
      return closePromise
    }
    closePromise = (async () => {
      state.closed = true
      const dispose = disposeManifest
      disposeManifest = null
      if (dispose !== null) {
        try {
          await awaitMaybe(dispose)
        } catch (error) {
          logger.warn('ui-api: 注销 Typert manifest 失败（已忽略）', error)
        }
      }
      try {
        disposeActionRules()
      } catch (error) {
        logger.warn('ui-api: 注销动作规则失败（已忽略）', error)
      }
    })()
    return closePromise
  }

  return { service, close }
}

/**
 * 兼容同步/异步 disposer。
 *
 * @param {() => unknown} dispose
 * @returns {Promise<void>}
 */
async function awaitMaybe(dispose) {
  await dispose()
}
