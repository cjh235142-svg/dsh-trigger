/**
 * Shared write-operation helpers for the task list and the detail tab.
 *
 * Every dangerous/unconfirmed call goes through `withConfirm` (contract §6):
 * the Host answers with `trigger/confirm-required`, the UI shows the localized
 * dialog and retries exactly once with `confirmed: true`. A declined dialog is
 * a normal cancellation, never an error banner.
 */

import { normalizeRemoteError, UI_CANCELLED, withConfirm } from '../shared/remote.js'

/**
 * @typedef {{ ok: true, value: any } | { ok: false, cancelled: true } | { ok: false, cancelled: false, error: ReturnType<typeof normalizeRemoteError> }} WriteResult
 */

/**
 * @param {unknown} error
 * @returns {boolean}
 */
export function isUiCancelled(error) {
  if (error === null || typeof error !== 'object') return false
  return /** @type {{ cancelled?: unknown, code?: unknown }} */ (error).cancelled === true
    || /** @type {{ code?: unknown }} */ (error).code === UI_CANCELLED
}

/**
 * Whether the injected Remote table exposes a callable method.
 *
 * `remote` is optional on the manager page (preview/test rendering); callers use
 * this guard to render a placeholder instead of throwing on `undefined.catalog`.
 *
 * @param {unknown} remote
 * @param {string} method
 * @returns {boolean}
 */
export function hasRemoteMethod(remote, method) {
  return remote !== null
    && typeof remote === 'object'
    && typeof (/** @type {Record<string, unknown>} */ (remote))[method] === 'function'
}

/**
 * Run one confirmable task write and refresh the shared store on success.
 *
 * @param {{
 *   remote: Record<string, (request?: any) => Promise<any>>,
 *   store?: { refreshNow?: () => void } | null,
 *   confirm: (action?: string, params?: Record<string, unknown>) => Promise<boolean>,
 *   method: 'updateTask' | 'deleteTask' | 'setTaskAvailable' | 'runTaskNow',
 *   request: Record<string, unknown>,
 *   confirmParams?: Record<string, unknown>,
 * }} options
 * @returns {Promise<WriteResult>}
 */
export async function runTaskWrite(options) {
  const { remote, store = null, confirm, method, request, confirmParams = {} } = options
  try {
    const value = await withConfirm(
      (extra) => remote[method](extra === undefined ? request : { ...request, ...extra }),
      (action) => confirm(action, confirmParams),
    )
    store?.refreshNow?.()
    return { ok: true, value }
  } catch (error) {
    if (isUiCancelled(error)) return { ok: false, cancelled: true }
    const normalized = normalizeRemoteError(error)
    // Contract §7: conflict/not-found mean our view is stale; re-read now.
    if (normalized.code === 'trigger/conflict' || normalized.code === 'trigger/not-found') {
      store?.refreshNow?.()
    }
    return { ok: false, cancelled: false, error: normalized }
  }
}

/**
 * Create a task (never asks for confirmation) and refresh the store.
 *
 * @param {{
 *   remote: Record<string, (request?: any) => Promise<any>>,
 *   store?: { refreshNow?: () => void } | null,
 *   request: Record<string, unknown>,
 * }} options
 * @returns {Promise<WriteResult>}
 */
export async function runTaskCreate(options) {
  const { remote, store = null, request } = options
  try {
    const value = await remote.createTask(request)
    store?.refreshNow?.()
    return { ok: true, value }
  } catch (error) {
    return { ok: false, cancelled: false, error: normalizeRemoteError(error) }
  }
}
