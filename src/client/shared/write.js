/**
 * Generic confirmable write helper (contract §6).
 *
 * Mirrors the P4 task-write flow (`tasks/actions.js` `runTaskWrite`) without
 * the task-specific method union, so the P6 variable/pool/security tabs reuse
 * one implementation: call without `confirmed`, answer
 * `trigger/confirm-required` with the localized dialog, retry exactly once
 * with `confirmed: true`. A declined dialog is a normal cancellation, never an
 * error banner.
 */

import { normalizeRemoteError, UI_CANCELLED, withConfirm } from './remote.js'

/**
 * @typedef {{ ok: true, value: any } | { ok: false, cancelled: true } | { ok: false, cancelled: false, error: ReturnType<typeof normalizeRemoteError> }} WriteResult
 */

/**
 * @param {unknown} error
 * @returns {boolean}
 */
export function isWriteCancelled(error) {
  if (error === null || typeof error !== 'object') return false
  return /** @type {{ cancelled?: unknown }} */ (error).cancelled === true
    || /** @type {{ code?: unknown }} */ (error).code === UI_CANCELLED
}

/**
 * Run one confirmable write against the injected Remote table.
 *
 * @param {{
 *   remote: Record<string, (request?: any) => Promise<any>>,
 *   method: string,
 *   request: Record<string, unknown>,
 *   confirm: (action?: string, params?: Record<string, unknown>) => Promise<boolean>,
 *   confirmParams?: Record<string, unknown>,
 * }} options
 * @returns {Promise<WriteResult>}
 */
export async function runConfirmedWrite(options) {
  const { remote, method, request, confirm, confirmParams = {} } = options
  if (remote === null || typeof remote !== 'object' || typeof remote[method] !== 'function') {
    return {
      ok: false,
      cancelled: false,
      error: { code: 'trigger/forbidden', message: `remote.${method} is not available` },
    }
  }
  try {
    const value = await withConfirm(
      (extra) => remote[method](extra === undefined ? request : { ...request, ...extra }),
      (action) => confirm(action, confirmParams),
    )
    return { ok: true, value }
  } catch (error) {
    if (isWriteCancelled(error)) return { ok: false, cancelled: true }
    return { ok: false, cancelled: false, error: normalizeRemoteError(error) }
  }
}

/**
 * Run a write that always asks the client confirmation dialog first, then still
 * honours a Host `trigger/confirm-required` (design D-P6-11).
 *
 * Hosts allow session-scope writes without asking (`callerSessionId: null`
 * allows them), so the variable delete flow cannot rely on the Host to show a
 * confirmation. The client dialog is therefore mandatory; if the Host still
 * asks (e.g. a cross-scope write), `runConfirmedWrite` shows it again and
 * retries once with `confirmed: true`.
 *
 * @param {{
 *   remote: Record<string, (request?: any) => Promise<any>>,
 *   method: string,
 *   request: Record<string, unknown>,
 *   confirm: (action?: string, params?: Record<string, unknown>) => Promise<boolean>,
 *   confirmParams?: Record<string, unknown>,
 * }} options
 * @returns {Promise<WriteResult>}
 */
export async function runClientConfirmedWrite(options) {
  const { confirm, confirmParams = {}, ...writeOptions } = options
  if (typeof confirm !== 'function') {
    return { ok: false, cancelled: true }
  }
  if (await confirm(undefined, confirmParams) !== true) {
    return { ok: false, cancelled: true }
  }
  return runConfirmedWrite({ ...writeOptions, confirm, confirmParams })
}
