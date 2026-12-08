/**
 * B18 scope 解析与 ensureScope 封装（《工具层设计》§4.1）。
 *
 * 工具层对外统一用可读名：
 * - 省略 / null / 空串 → 当前会话（callerSessionId）；
 * - `"global"`          → 全局作用域（命令层用 `sessionId: null`）；
 * - 其它非空字符串       → 指定会话 id；
 * - 非法类型 / 空白串     → StoreError('invalid-input')。
 *
 * 写命令把结果直接放进 `LifecycleCommand.sessionId`；读操作先 `ensureScope`。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { assertSessionIdStorable } from '../core/paths.js'

/** 全局作用域的可读名。 */
export const GLOBAL_SCOPE = 'global'

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message)
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value !== ''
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
 * 从宿主工具执行上下文取调用会话 id（`exec.agent.session.id`）。
 *
 * 授权层已在 pre-execute 拦截缺失调用者的调用；这里防御性再校验一次。
 *
 * @param {object | undefined} exec
 * @returns {string}
 */
export function callerSessionIdOf(exec) {
  const sessionId = exec?.agent?.session?.id
  if (!isNonEmptyString(sessionId)) {
    throw invalidInput('无法识别调用会话（exec.agent.session.id）')
  }
  return sessionId
}

/**
 * 解析工具参数里的 `scope`，翻译成命令层 sessionId。
 *
 * @param {object} args 工具参数
 * @param {string | undefined} callerSessionId 调用者会话 id
 * @returns {string | null} null = 全局
 */
export function resolveScope(args, callerSessionId) {
  const scope = args !== null && typeof args === 'object' ? args.scope : undefined
  if (scope === undefined || scope === null || scope === '') {
    if (!isNonEmptyString(callerSessionId)) {
      throw invalidInput('scope 省略时必须有调用会话（exec.agent.session.id）')
    }
    return storableSessionId(callerSessionId)
  }
  if (typeof scope !== 'string') {
    throw invalidInput('scope 必须是字符串：省略=当前会话，global=全局，其它=会话 id')
  }
  if (scope.trim() === '') {
    throw invalidInput('scope 不能是空白字符串')
  }
  if (scope === GLOBAL_SCOPE) {
    return null
  }
  return storableSessionId(scope)
}

/**
 * 读操作前确保目标作用域已打开（B16 已做 B04→B05→B09 与复用）。
 *
 * @param {{ ensureScope: (sessionId: string | null) => Promise<void> }} lifecycle
 * @param {string | null} sessionId
 * @returns {Promise<void>}
 */
export async function ensureScope(lifecycle, sessionId) {
  await lifecycle.ensureScope(sessionId)
}
