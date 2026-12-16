/**
 * Shared Remote client wrapper for the `trigger` namespace.
 *
 * The 27 method names mirror the frozen contract (`docs/frontend/前后端接口契约.md`
 * §9) and the Host/Client-shared table in `src/ui-api/remote-spec.js`.
 * Forwarding is deliberately dumb: no renamed fields, no client-side defaults —
 * the Host owns scope defaults, limits and validation.
 */

import { INVOCATION_SPECS, REMOTE_NAMESPACE } from '../../ui-api/remote-spec.js'

/** Remote namespace managed by this plugin. */
export const REMOTE_NAMESPACE_KEY = REMOTE_NAMESPACE

/** Stable error code for the owner-confirmation flow (contract §6). */
export const CONFIRM_REQUIRED = 'trigger/confirm-required'

/** Error code used when the user declines a confirmation. */
export const UI_CANCELLED = 'ui/cancelled'

/**
 * The 27 Remote methods, in contract order (14 reads, then 13 writes).
 *
 * @type {ReadonlyArray<string>}
 */
export const REMOTE_METHODS = Object.freeze([
  'dashboard',
  'catalog',
  'catalogSessions',
  'task',
  'occurrences',
  'history',
  'variables',
  'kv',
  'pools',
  'poolView',
  'poolPreview',
  'security',
  'runtimeInfo',
  'changes',
  'createTask',
  'updateTask',
  'deleteTask',
  'setTaskAvailable',
  'runTaskNow',
  'setVariable',
  'kvSet',
  'kvDelete',
  'createPool',
  'deletePool',
  'poolEntrySet',
  'poolEntryDelete',
  'saveSecurity',
])

/**
 * Thrown by `withConfirm` when the user declines a dangerous operation.
 *
 * Callers should treat this as a normal cancellation (no error banner).
 */
export class UiCancelled extends Error {
  /**
   * @param {string | undefined} action - the Host action that needed confirmation.
   */
  constructor(action) {
    super(`cancelled:${action ?? ''}`)
    this.name = 'UiCancelled'
    this.code = UI_CANCELLED
    this.cancelled = true
    if (action !== undefined) this.action = action
  }
}

/**
 * Normalize any thrown value into the small shape the UI branches on.
 *
 * Only `code` is stable (contract §7); `message` is a human fallback and
 * `action` is only present for `trigger/confirm-required`.
 *
 * @param {unknown} error
 * @returns {{ code: string, message: string, action?: string }}
 */
export function normalizeRemoteError(error) {
  const code =
    error !== null
    && typeof error === 'object'
    && typeof (/** @type {{ code?: unknown }} */ (error).code) === 'string'
    && /** @type {{ code: string }} */ (error).code !== ''
      ? /** @type {{ code: string }} */ (error).code
      : 'unknown'
  const rawMessage =
    error !== null && typeof error === 'object'
      ? /** @type {{ message?: unknown }} */ (error).message
      : undefined
  const message = typeof rawMessage === 'string' ? rawMessage : ''
  const rawAction =
    error !== null && typeof error === 'object'
      ? /** @type {{ details?: { action?: unknown } }} */ (error).details?.action
      : undefined
  if (typeof rawAction === 'string' && rawAction !== '') {
    return { code, message, action: rawAction }
  }
  return { code, message }
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
export function isConfirmRequired(error) {
  return normalizeRemoteError(error).code === CONFIRM_REQUIRED
}

/**
 * Run a write call, ask the user when the Host demands confirmation, then retry
 * once with `{ confirmed: true }` (contract §6).
 *
 * `remoteCall` is called first without arguments and then with
 * `{ confirmed: true }`; put the request inside the closure and merge the
 * confirmation flag (e.g. `(extra) => remote.deleteTask({ ...request, ...extra })`).
 *
 * @template T
 * @param {(options?: { confirmed: true }) => Promise<T>} remoteCall
 * @param {(action: string | undefined, error: { code: string, message: string, action?: string }) => boolean | Promise<boolean>} confirmFn
 * @returns {Promise<T>}
 */
export async function withConfirm(remoteCall, confirmFn) {
  try {
    return await remoteCall()
  } catch (error) {
    const normalized = normalizeRemoteError(error)
    if (normalized.code !== CONFIRM_REQUIRED) throw error
    const approved = await confirmFn(normalized.action, normalized)
    if (!approved) throw new UiCancelled(normalized.action)
    return remoteCall({ confirmed: true })
  }
}

/**
 * Create the typed client facade used by the store and the pages.
 *
 * @param {{ ctx: { remote?: Record<string, any> }, namespace?: string }} options
 * @returns {Record<string, (request?: any) => Promise<any>>}
 */
export function createTriggerRemote({ ctx, namespace = REMOTE_NAMESPACE }) {
  const service = ctx?.remote?.[namespace]
  if (service === undefined || service === null || typeof service !== 'object') {
    throw new Error(`remote.${namespace} is not mounted`)
  }
  // Typert enforces exact argument counts: a descriptor with no parameters is
  // called with zero arguments (`trigger/pools expected 0 argument(s), got 1`).
  const zeroArg = new Set(
    INVOCATION_SPECS
      .filter((spec) => spec.parameters.length === 0)
      .map((spec) => spec.method),
  )
  /**
   * Call one mounted method. Typert's mounted client namespace returns a
   * `RemoteResult` wrapper (`{ok:true,value}` / `{ok:false,error}`), not the
   * business value: unwrap it here so the rest of the app (and the contract
   * facade) always sees plain values and thrown RemoteErrors. A plain return
   * (fake remote used by tests) is passed through unchanged.
   *
   * @param {string} method
   * @param {any[]} args
   * @returns {Promise<any>}
   */
  async function invoke(method, args) {
    const result = await service[method](...args)
    if (result !== null && typeof result === 'object'
      && typeof result.ok === 'boolean'
      && (Object.prototype.hasOwnProperty.call(result, 'value')
        || Object.prototype.hasOwnProperty.call(result, 'error'))) {
      if (result.ok === true) return result.value
      throw result.error
    }
    return result
  }

  /** @type {Record<string, (request?: any) => Promise<any>>} */
  const remote = {}
  for (const method of REMOTE_METHODS) {
    remote[method] = zeroArg.has(method)
      ? () => invoke(method, [])
      : (request) => invoke(method, [request])
  }
  return remote
}
