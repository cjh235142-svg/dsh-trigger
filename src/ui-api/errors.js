/**
 * B20 错误映射与参数校验工具（P2 §4.3 / §6.3）。
 *
 * - 业务错误一律映射成 `trigger/*` RemoteError（由 entry 注入的工厂构造）；
 * - 参数校验工具抛 StoreError('invalid-input')，由 `mapError` 统一翻译；
 * - 未识别异常 → `trigger/internal-error`，日志只允许打方法名与错误 name/code，
 *   绝不打印 request / spec / 变量值 / 提示词正文（P2 §7.4）。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { assertSessionIdStorable } from '../core/paths.js'

/** Remote 稳定错误码（P2 §1.3）。 */
export const REMOTE_ERROR = Object.freeze({
  INVALID_INPUT: 'trigger/invalid-input',
  INVALID_CONFIG: 'trigger/invalid-config',
  NOT_FOUND: 'trigger/not-found',
  CONFLICT: 'trigger/conflict',
  FORBIDDEN: 'trigger/forbidden',
  CONFIRM_REQUIRED: 'trigger/confirm-required',
  STORAGE: 'trigger/storage-error',
  INTERNAL: 'trigger/internal-error',
})

/** run-record 的稳定 result 值（P2 §5.4）。 */
export const RUN_RESULTS = Object.freeze(['executed', 'skipped', 'delayed', 'error'])

/**
 * 严格 plain object。
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * @param {string} message
 * @returns {StoreError}
 */
export function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message)
}

/**
 * 请求必须是 plain object 或省略（省略 = `{}`）。
 *
 * @param {unknown} request
 * @returns {Record<string, unknown>}
 */
export function requireRequest(request) {
  if (request === undefined || request === null) {
    return {}
  }
  if (!isPlainObject(request)) {
    throw invalidInput('request 必须是 plain object 或省略')
  }
  return request
}

/**
 * 非空字符串。
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
export function requireNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalidInput(`${label} 必须是非空字符串`)
  }
  return value
}

/**
 * 可选非空字符串（undefined/null 视为省略）。
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {string | null}
 */
export function optionalNonEmptyString(value, label) {
  if (value === undefined || value === null) {
    return null
  }
  return requireNonEmptyString(value, label)
}

/**
 * 布尔值。
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {boolean}
 */
export function requireBoolean(value, label) {
  if (typeof value !== 'boolean') {
    throw invalidInput(`${label} 必须是 boolean`)
  }
  return value
}

/**
 * 安全整数。
 *
 * @param {unknown} value
 * @param {string} label
 * @param {{ min?: number, max?: number }} [bounds]
 * @returns {number}
 */
export function requireSafeInteger(value, label, bounds = {}) {
  if (!Number.isSafeInteger(value)) {
    throw invalidInput(`${label} 必须是安全整数`)
  }
  const { min, max } = bounds
  if (min !== undefined && value < min) {
    throw invalidInput(`${label} 不能小于 ${min}`)
  }
  if (max !== undefined && value > max) {
    throw invalidInput(`${label} 不能大于 ${max}`)
  }
  return value
}

/**
 * 可选安全整数。
 *
 * @param {unknown} value
 * @param {string} label
 * @param {{ min?: number, max?: number }} [bounds]
 * @returns {number | undefined}
 */
export function optionalSafeInteger(value, label, bounds = {}) {
  if (value === undefined || value === null) {
    return undefined
  }
  return requireSafeInteger(value, label, bounds)
}

/**
 * 池类型：`prompt` | `event`。
 *
 * @param {unknown} value
 * @returns {'prompt' | 'event'}
 */
export function requirePoolKind(value) {
  if (value !== 'prompt' && value !== 'event') {
    throw invalidInput('kind 只允许 "prompt" | "event"')
  }
  return value
}

/**
 * 变量值：标量（null 表示删除）。
 *
 * @param {unknown} value
 * @returns {null | boolean | number | string}
 */
export function requireVarValue(value) {
  if (value === null) {
    return null
  }
  if (typeof value === 'boolean' || typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  throw invalidInput('value 只允许标量（null/boolean/number/string）')
}

/**
 * scope 翻译（P2 §4.1）：省略 = session（必须给非空 sessionId）；global 忽略 sessionId。
 *
 * @param {Record<string, unknown>} request
 * @returns {{ kind: 'session' | 'global', sessionId: string | null }}
 */
export function resolveScope(request) {
  const scope = request.scope
  if (scope === undefined || scope === null || scope === '') {
    return {
      kind: 'session',
      sessionId: storableSessionId(
        requireNonEmptyString(request.sessionId, 'sessionId（scope 省略时必填）'),
      ),
    }
  }
  if (scope === 'global') {
    return { kind: 'global', sessionId: null }
  }
  if (scope === 'session') {
    return {
      kind: 'session',
      sessionId: storableSessionId(
        requireNonEmptyString(request.sessionId, 'scope=session 时 sessionId 必填'),
      ),
    }
  }
  throw invalidInput('scope 只允许 "session" | "global"（省略 = session）')
}

/**
 * 会话 id 要能编码成目录名（长度上限由 B00 paths 决定）。
 *
 * @param {string} sessionId
 * @returns {string}
 */
function storableSessionId(sessionId) {
  try {
    assertSessionIdStorable(sessionId)
  } catch (error) {
    throw invalidInput(/** @type {Error} */ (error).message)
  }
  return sessionId
}

/**
 * 可选的调用方会话 id：只做形状校验（不参与安全判断，P2 §1.5）。
 *
 * @param {Record<string, unknown>} request
 * @returns {string | null}
 */
export function resolveCallerSessionId(request) {
  return optionalNonEmptyString(request.callerSessionId, 'callerSessionId')
}

/**
 * 判断是否为已带 `trigger/*` code 的 RemoteError（跨 realm 用结构标记）。
 *
 * @param {unknown} error
 * @returns {boolean}
 */
function isRemoteErrorLike(error) {
  if (error === null || typeof error !== 'object') {
    return false
  }
  const code = /** @type {Record<string, unknown>} */ (error).code
  if (typeof code !== 'string' || !code.startsWith('trigger/')) {
    return false
  }
  return (
    /** @type {Record<string, unknown>} */ (error).isDSHRemoteError === true
    || /** @type {Record<string, unknown>} */ (error).name === 'RemoteError'
  )
}

/**
 * 业务错误 message：只透传非空字符串；未知错误不暴露正文。
 *
 * @param {unknown} error
 * @returns {string}
 */
function businessMessage(error) {
  const message = /** @type {Record<string, unknown>} */ (error).message
  return typeof message === 'string' && message.trim() !== '' ? message : 'dsh-trigger-task 操作失败'
}

/**
 * StoreError → Remote 错误码（P2 §4.3）。
 *
 * @param {string | undefined} code
 * @returns {string}
 */
function remoteCodeOfStoreError(code) {
  switch (code) {
    case ERROR_CODE.INVALID_INPUT:
      return REMOTE_ERROR.INVALID_INPUT
    case ERROR_CODE.INVALID_CONFIG:
    case ERROR_CODE.FORMAT_VERSION:
      return REMOTE_ERROR.INVALID_CONFIG
    case ERROR_CODE.NOT_FOUND:
      return REMOTE_ERROR.NOT_FOUND
    case ERROR_CODE.VERSION_MISMATCH:
      return REMOTE_ERROR.CONFLICT
    case ERROR_CODE.STORAGE:
      return REMOTE_ERROR.STORAGE
    case ERROR_CODE.INTERNAL:
      return REMOTE_ERROR.INTERNAL
    default:
      return REMOTE_ERROR.STORAGE
  }
}

/**
 * 任意异常 → RemoteError 实例（绝不返回 undefined）。
 *
 * 已带 `trigger/*` code 的 RemoteError 原样透传（authz 的 confirm-required 等）。
 * 映射只读错误码/name；不得把 request、spec、变量值写进 message。
 *
 * @param {unknown} error
 * @param {{ method: string, createRemoteError: (code: string, message: string, details?: object) => Error }} options
 * @returns {Error}
 */
export function mapError(error, options) {
  const { method, createRemoteError } = options
  if (isRemoteErrorLike(error)) {
    return /** @type {Error} */ (error)
  }

  const record = error !== null && typeof error === 'object' ? /** @type {Record<string, unknown>} */ (error) : {}
  const name = typeof record.name === 'string' ? record.name : 'Error'
  const code = typeof record.code === 'string' ? record.code : undefined

  switch (name) {
    case 'StoreError':
      return createRemoteError(remoteCodeOfStoreError(code), businessMessage(error))
    case 'TriggerCoreError':
      if (code === ERROR_CODE.INVALID_CONFIG) {
        return createRemoteError(REMOTE_ERROR.INVALID_CONFIG, businessMessage(error))
      }
      if (code === ERROR_CODE.INVALID_INPUT) {
        return createRemoteError(REMOTE_ERROR.INVALID_INPUT, businessMessage(error))
      }
      return createRemoteError(REMOTE_ERROR.INTERNAL, 'dsh-trigger-task 触发器内部错误')
    case 'ExpressionError':
      return createRemoteError(REMOTE_ERROR.INVALID_CONFIG, businessMessage(error))
    case 'SecurityError':
      if (code === ERROR_CODE.INVALID_INPUT) {
        return createRemoteError(REMOTE_ERROR.INVALID_INPUT, businessMessage(error))
      }
      if (code === ERROR_CODE.STORAGE) {
        return createRemoteError(REMOTE_ERROR.STORAGE, businessMessage(error))
      }
      return createRemoteError(REMOTE_ERROR.FORBIDDEN, businessMessage(error))
    case 'InboxError':
      if (code === 'queue-full') {
        return createRemoteError(REMOTE_ERROR.CONFLICT, businessMessage(error))
      }
      if (code === 'closed') {
        return createRemoteError(REMOTE_ERROR.INTERNAL, 'dsh-trigger-task 消息队列已关闭')
      }
      return createRemoteError(REMOTE_ERROR.INVALID_INPUT, businessMessage(error))
    default:
      // 未知异常：不透传 message（可能含内部路径/正文），只给稳定文案。
      return createRemoteError(
        REMOTE_ERROR.INTERNAL,
        `dsh-trigger-task Remote 调用失败（method=${method}）`,
      )
  }
}

/**
 * 错误日志标签：只允许 name/code，不含 message（P2 §7.4）。
 *
 * @param {unknown} error
 * @returns {string}
 */
export function errorLabel(error) {
  if (error === null || typeof error !== 'object') {
    return typeof error
  }
  const record = /** @type {Record<string, unknown>} */ (error)
  const name = typeof record.name === 'string' ? record.name : 'Error'
  const code = typeof record.code === 'string' ? record.code : '-'
  return `${name}/${code}`
}

/**
 * 深拷贝并把 `-0` 归一为 `0`（其余值原样；D-P2-14）。
 *
 * JSON 线上 `-0` 会变 `0`：Remote 返回前先归一，既保持无损 JSON 契约，
 * 又不会把合法变量值 `-0` 报成 internal-error。循环引用会保留成循环结构，
 * 交给随后的 `assertLosslessJson` 统一拒绝。
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export function normalizeLossless(value) {
  /** @type {WeakMap<object, object>} */
  const seen = new WeakMap()

  /**
   * @param {unknown} node
   * @returns {unknown}
   */
  const clone = (node) => {
    if (typeof node === 'number') {
      return Object.is(node, -0) ? 0 : node
    }
    if (node === null || typeof node !== 'object') {
      return node
    }
    const cached = seen.get(node)
    if (cached !== undefined) {
      return cached
    }
    if (Array.isArray(node)) {
      /** @type {unknown[]} */
      const out = []
      seen.set(node, out)
      for (const child of node) {
        out.push(clone(child))
      }
      return out
    }
    // 非 plain object（Date/Map/类实例）保持原样：交给 assertLosslessJson 拒绝，
    // 不能在这里被"洗"成 plain object 而误通过校验。
    if (!isPlainObject(node)) {
      return node
    }
    /** @type {Record<string, unknown>} */
    const out = {}
    seen.set(node, out)
    for (const [key, child] of Object.entries(node)) {
      out[key] = clone(child)
    }
    return out
  }

  return clone(value)
}

/**
 * 校验返回值是无损 JSON（无 undefined / 函数 / NaN / 非 plain 对象 / 循环引用）。
 *
 * @param {unknown} value
 * @param {{ method: string }} options
 * @returns {void}
 */
export function assertLosslessJson(value, options) {
  const { method } = options
  /** @type {WeakSet<object>} */
  const seen = new WeakSet()

  /**
   * @param {unknown} node
   * @param {string} path
   * @returns {void}
   */
  const walk = (node, path) => {
    if (node === null || typeof node === 'string' || typeof node === 'boolean') {
      return
    }
    if (typeof node === 'number') {
      if (!Number.isFinite(node)) {
        fail(path, 'NaN/Infinity')
      }
      return
    }
    if (Array.isArray(node)) {
      for (let index = 0; index < node.length; index += 1) {
        if (node[index] === undefined) {
          fail(`${path}[${index}]`, 'undefined')
        }
        walk(node[index], `${path}[${index}]`)
      }
      return
    }
    if (typeof node === 'object') {
      if (!isPlainObject(node)) {
        fail(path, '非 plain object')
      }
      if (seen.has(node)) {
        fail(path, '循环引用')
      }
      seen.add(node)
      for (const [key, child] of Object.entries(node)) {
        if (child === undefined) {
          fail(`${path}.${key}`, 'undefined')
        }
        walk(child, `${path}.${key}`)
      }
      seen.delete(node)
      return
    }
    fail(path, `不允许的 ${typeof node}`)
  }

  /**
   * @param {string} path
   * @param {string} reason
   * @returns {never}
   */
  function fail(path, reason) {
    throw new StoreError(
      ERROR_CODE.INTERNAL,
      `ui-api: ${method} 返回值不是无损 JSON（${path}: ${reason}）`,
    )
  }

  walk(value, 'result')
}
