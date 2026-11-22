/**
 * On-demand task-name cache for the sidebar hover card (P7 design D-P7-1).
 *
 * `catalogSessions()` gives counts for every row in one read; task names are
 * only fetched when a row is hovered. Entries are keyed by session id, stay
 * fresh for 60s, and every in-flight request is allowed to finish even if the
 * pointer leaves ("悬浮关闭不取消已发请求").
 */

import { normalizeRemoteError } from '../shared/remote.js'

/** Hover-card cache TTL (design §1.1). */
export const DEFAULT_SESSION_TASKS_TTL_MS = 60 * 1000

/** Stable empty entry: `useSyncExternalStore` needs an identity-stable value. */
const IDLE_ENTRY = Object.freeze({
  status: 'idle',
  items: Object.freeze([]),
  error: null,
  loadedAt: null,
})

/**
 * @param {string} sessionId
 * @returns {{ sessionId: string, includeGlobal: false }}
 */
export function sessionTasksRequest(sessionId) {
  return { sessionId, includeGlobal: false }
}

/**
 * @param {unknown} result
 * @returns {Array<Record<string, any>>}
 */
function itemsOf(result) {
  if (result === null || typeof result !== 'object') return []
  const items = /** @type {{ items?: unknown }} */ (result).items
  return Array.isArray(items) ? items.filter((item) => item !== null && typeof item === 'object') : []
}

/**
 * Create a session-keyed catalog cache.
 *
 * @param {{
 *   remote: Record<string, any> | null | undefined,
 *   now?: () => number,
 *   ttlMs?: number,
 * }} options
 */
export function createSessionTaskCache(options) {
  const {
    remote,
    now = Date.now,
    ttlMs = DEFAULT_SESSION_TASKS_TTL_MS,
  } = options
  /** @type {Map<string, { status: 'loading' | 'ready' | 'error', items: Array<Record<string, any>>, error: any, loadedAt: number | null }>} */
  const entries = new Map()
  /** @type {Set<() => void>} */
  const listeners = new Set()
  let disposed = false

  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // A broken subscriber must not break the others.
      }
    }
  }

  function publish(sessionId, entry) {
    if (disposed) return
    entries.set(sessionId, entry)
    notify()
  }

  /**
   * @param {string} sessionId
   * @returns {{ status: 'idle' | 'loading' | 'ready' | 'error', items: Array<Record<string, any>>, error: any, loadedAt: number | null }}
   */
  function get(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return IDLE_ENTRY
    return entries.get(sessionId) ?? IDLE_ENTRY
  }

  /**
   * @param {{ status: string, loadedAt: number | null } | undefined} entry
   * @returns {boolean}
   */
  function isFresh(entry) {
    if (entry === undefined) return false
    if (entry.loadedAt === null) return false
    return now() - entry.loadedAt < ttlMs
  }

  /**
   * Fetch one session's catalog (unconditionally starts a request).
   *
   * @param {string} sessionId
   */
  async function load(sessionId) {
    if (disposed) return
    if (typeof sessionId !== 'string' || sessionId === '') return
    const current = entries.get(sessionId)
    if (current?.status === 'loading') return
    publish(sessionId, {
      status: 'loading',
      items: current?.items ?? [],
      error: null,
      loadedAt: current?.loadedAt ?? null,
    })
    if (remote === null || typeof remote !== 'object' || typeof remote.catalog !== 'function') {
      publish(sessionId, {
        status: 'error',
        items: current?.items ?? [],
        error: { code: 'unavailable', message: 'catalog unavailable' },
        loadedAt: now(),
      })
      return
    }
    try {
      const result = await remote.catalog(sessionTasksRequest(sessionId))
      if (disposed) return
      publish(sessionId, {
        status: 'ready',
        items: itemsOf(result),
        error: null,
        loadedAt: now(),
      })
    } catch (error) {
      if (disposed) return
      publish(sessionId, {
        status: 'error',
        items: current?.items ?? [],
        error: normalizeRemoteError(error),
        loadedAt: now(),
      })
    }
  }

  /**
   * Load on demand unless this session was read (or failed) within the TTL.
   *
   * @param {string} sessionId
   */
  function ensure(sessionId) {
    if (disposed) return
    if (typeof sessionId !== 'string' || sessionId === '') return
    const entry = entries.get(sessionId)
    if (entry?.status === 'loading') return
    if ((entry?.status === 'ready' || entry?.status === 'error') && isFresh(entry)) return
    void load(sessionId)
  }

  /**
   * @param {() => void} listener
   * @returns {() => void}
   */
  function subscribe(listener) {
    if (disposed) return () => {}
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    entries.clear()
    listeners.clear()
  }

  return {
    get,
    ensure,
    load,
    subscribe,
    dispose,
    isDisposed: () => disposed,
  }
}
