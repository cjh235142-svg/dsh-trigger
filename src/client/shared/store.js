/**
 * Manager-page data store: one dashboard snapshot, refreshed on demand.
 *
 * The store is created once per plugin load and shared by the manager page and
 * the session decorations. It is deliberately framework-free; `hooks.catalog`
 * is a `useSyncExternalStore`-compatible pair.
 *
 * v1.2 refresh policy (user decision): the UI does **not** auto-refresh on
 * remote changes (model tool calls / task executions). It refreshes on plugin
 * start, on the manager page's first entry, after a UI-initiated write
 * (`refreshNow()`), and when the user presses the manual refresh button. The
 * optional 2s `changes` poller is therefore disabled by the app
 * (`polling: false`); the code keeps the poller for tests/other compositions.
 *
 * Snapshot contract (design §3.2 + P7 §1.1):
 * `{ status, scope, sessionId, from, to, limit, dashboard, revision, revisions,
 *    refreshEpoch, error, pollError, consecutiveErrors, lastUpdated, refreshing,
 *    sessions: { bySessionId, global, status, error } }`.
 *
 * `revision` is the Host's changes counter (only advanced when polling is
 * enabled), while `refreshEpoch` is the local "a refresh was requested" counter.
 * `refreshNow()` bumps it and publishes *before* re-reading, so list views that
 * depend on it (TasksTab catalog) reload immediately after a create/update.
 */

import { normalizeSessionCatalog } from '../decorations/model.js'
import { addDays, startOfDay } from './calendar.js'
import { createPoller } from './poll.js'
import { normalizeRemoteError } from './remote.js'

/** Default dashboard `limit` for Delay / next-run widgets. */
export const DEFAULT_DASHBOARD_LIMIT = 20

/** Host dashboard span cap (contract §4). */
export const MAX_RANGE_SPAN_MS = 62 * 24 * 60 * 60 * 1000

/**
 * @param {{ kind?: string, sessionId?: unknown } | string} scope
 * @returns {{ kind: 'session' | 'global', sessionId: string | null }}
 */
function normalizeScope(scope) {
  if (scope === null || typeof scope !== 'object') {
    throw new TypeError('scope must be an object with a kind')
  }
  if (scope.kind === 'global') return { kind: 'global', sessionId: null }
  if (scope.kind === 'session') {
    if (typeof scope.sessionId !== 'string' || scope.sessionId === '') {
      throw new TypeError('session scope requires a non-empty sessionId')
    }
    return { kind: 'session', sessionId: scope.sessionId }
  }
  throw new TypeError('scope.kind must be "session" or "global"')
}

/**
 * @param {{ from: unknown, to: unknown }} range
 * @returns {{ from: number, to: number }}
 */
function normalizeRange(range) {
  const from = range?.from
  const to = range?.to
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
    throw new RangeError('from and to must be safe integers')
  }
  if (from > to) throw new RangeError('from must be <= to')
  if (to - from > MAX_RANGE_SPAN_MS) {
    throw new RangeError('range cannot exceed 62 days')
  }
  return { from, to }
}

/**
 * @param {object} options
 * @param {object} options.remote - facade from `createTriggerRemote`.
 * @param {() => number} [options.now]
 * @param {number} [options.intervalMs]
 * @param {number} [options.limit]
 * @param {object | null} [options.visibility]
 * @param {object | null} [options.timers]
 * @param {{ kind: 'session' | 'global', sessionId?: string }} [options.initialScope]
 * @param {number} [options.from]
 * @param {number} [options.to]
 */
export function createTriggerStore(options) {
  const {
    remote,
    now = Date.now,
    intervalMs = 2000,
    limit = DEFAULT_DASHBOARD_LIMIT,
    visibility = null,
    timers = null,
    polling = true,
    initialScope = { kind: 'global' },
    from,
    to,
  } = options
  if (remote === null || typeof remote !== 'object' || typeof remote.dashboard !== 'function') {
    throw new TypeError('createTriggerStore requires a remote with dashboard()')
  }
  const scope = normalizeScope(initialScope)
  const initialFrom = typeof from === 'number' ? startOfDay(from).getTime() : startOfDay(now()).getTime()
  const initialTo = typeof to === 'number' ? to : addDays(startOfDay(now()), 7).getTime()
  const range = normalizeRange({ from: initialFrom, to: initialTo })
  const normalizedLimit = Number.isSafeInteger(limit) && limit >= 0 ? Math.min(limit, 200) : DEFAULT_DASHBOARD_LIMIT

  /** @type {any} */
  let snapshot = {
    status: 'idle',
    scope: scope.kind,
    sessionId: scope.sessionId,
    from: range.from,
    to: range.to,
    limit: normalizedLimit,
    dashboard: null,
    revision: 0,
    revisions: { changes: 0 },
    refreshEpoch: 0,
    error: null,
    pollError: null,
    consecutiveErrors: 0,
    lastUpdated: null,
    refreshing: false,
    // P7: one `catalogSessions()` read per refresh, shared by the session chip,
    // the sidebar row mark and the hover card (design §1.1).
    sessions: {
      bySessionId: {},
      global: { total: 0, active: 0, nextAt: null },
      status: 'idle',
      error: null,
    },
  }
  /** @type {Set<() => void>} */
  const listeners = new Set()
  let requestSeq = 0
  let started = false
  let disposed = false

  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // A broken subscriber must not break other subscribers.
      }
    }
  }

  /** @param {any} next */
  function publish(next) {
    if (disposed) return
    snapshot = next
    notify()
  }

  function readRequest() {
    const request = {
      scope: snapshot.scope,
      from: snapshot.from,
      to: snapshot.to,
      limit: snapshot.limit,
    }
    if (snapshot.scope === 'session') request.sessionId = snapshot.sessionId
    return request
  }

  async function refresh() {
    if (disposed) return
    const seq = ++requestSeq
    const request = readRequest()
    const sessionsAvailable = typeof remote.catalogSessions === 'function'
    publish({
      ...snapshot,
      status: snapshot.dashboard === null ? 'loading' : 'ready',
      refreshing: true,
      error: null,
      sessions: sessionsAvailable
        ? {
            ...snapshot.sessions,
            // Keep showing the previous counts while refreshing; only the very
            // first read (or a previous failure) shows the loading status.
            status: snapshot.sessions.status === 'ready' ? 'ready' : 'loading',
            error: null,
          }
        : snapshot.sessions,
    })
    // Start both reads before awaiting either. The dashboard publish below must
    // not wait for the session aggregate: `catalogSessions()` is
    // scope-independent but may be slow (or never settle) on a huge store.
    const dashboardTask = Promise.resolve().then(() => remote.dashboard(request)).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error }),
    )
    const sessionsTask = sessionsAvailable
      ? Promise.resolve().then(() => remote.catalogSessions({})).then(
          (value) => ({ ok: true, value }),
          (error) => ({ ok: false, error }),
        )
      : null

    const dashboardOutcome = await dashboardTask
    if (disposed || seq !== requestSeq) return

    if (!dashboardOutcome.ok) {
      publish({
        ...snapshot,
        status: 'error',
        refreshing: false,
        error: normalizeRemoteError(dashboardOutcome.error),
        lastUpdated: now(),
      })
    } else {
      publish({
        ...snapshot,
        status: 'ready',
        refreshing: false,
        dashboard: dashboardOutcome.value,
        error: null,
        lastUpdated: now(),
      })
    }

    if (sessionsTask === null) return
    // Merge the aggregate as a second, independent publish. A hanging sessions
    // read therefore cannot delay the dashboard *or* the poller (the poller
    // awaits `refresh()`), and a newer refresh/scope change discards it.
    void sessionsTask.then((sessionsOutcome) => {
      if (disposed || seq !== requestSeq) return
      const sessions = sessionsOutcome.ok
        ? {
            ...snapshot.sessions,
            ...normalizeSessionCatalog(sessionsOutcome.value),
            status: 'ready',
            error: null,
          }
        : {
            ...snapshot.sessions,
            status: 'error',
            error: normalizeRemoteError(sessionsOutcome.error),
          }
      publish({ ...snapshot, sessions })
    })
  }

  async function handleChanges(result) {
    if (disposed) return
    const raw = result !== null && typeof result === 'object' ? result : {}
    const revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0
      ? raw.revision
      : snapshot.revision
    const changed = typeof raw.changed === 'boolean'
      ? raw.changed
      : revision !== snapshot.revision
    const healthy = snapshot.consecutiveErrors === 0 && snapshot.pollError === null
    if (revision !== snapshot.revision || !healthy) {
      publish({
        ...snapshot,
        revision,
        revisions: { ...snapshot.revisions, changes: revision },
        consecutiveErrors: 0,
        pollError: null,
      })
    }
    if (changed) await refresh()
  }

  function handlePollError(error, failures) {
    if (disposed) return
    publish({
      ...snapshot,
      consecutiveErrors: failures,
      pollError: normalizeRemoteError(error),
    })
  }

  // Opt-in poller: the app disables it (v1.2 refresh policy), tests that cover
  // polling enable it explicitly.
  const poller = polling
    ? createPoller({
        poll: () => remote.changes({ since: snapshot.revision }),
        onChanged: handleChanges,
        onError: handlePollError,
        intervalMs,
        timers: timers ?? undefined,
        visibility,
      })
    : null

  function refreshNow() {
    if (disposed) return
    // Publish the epoch bump first: subscribers that key off `refreshEpoch`
    // (the tasks list) re-read on this synchronous notification, without
    // waiting for the dashboard/changes reads below or the next 2s poll.
    publish({ ...snapshot, refreshEpoch: snapshot.refreshEpoch + 1 })
    void refresh()
    if (started) poller?.pollNow()
  }

  /**
   * Replace the visible scope. A same-scope call is a no-op; switching while
   * started refreshes immediately (stale responses are discarded by requestSeq).
   *
   * @param {{ kind: 'session' | 'global', sessionId?: string }} next
   */
  function setScope(next) {
    const normalized = normalizeScope(next)
    if (normalized.kind === snapshot.scope && normalized.sessionId === snapshot.sessionId) return
    publish({
      ...snapshot,
      scope: normalized.kind,
      sessionId: normalized.sessionId,
    })
    if (started) refreshNow()
  }

  /**
   * @param {{ from: number, to: number }} next
   */
  function setRange(next) {
    const normalized = normalizeRange(next)
    if (normalized.from === snapshot.from && normalized.to === snapshot.to) return
    publish({ ...snapshot, from: normalized.from, to: normalized.to })
    if (started) refreshNow()
  }

  function start() {
    if (started || disposed) return
    started = true
    refreshNow()
    poller?.start()
  }

  function stop() {
    started = false
    poller?.stop()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    started = false
    poller?.dispose()
    listeners.clear()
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

  const hooks = {
    catalog: {
      getSnapshot: () => snapshot,
      subscribe,
    },
  }

  return {
    hooks,
    getSnapshot: () => snapshot,
    subscribe,
    setScope,
    setRange,
    refreshNow,
    start,
    stop,
    dispose,
    isActive: () => started && !disposed,
    isDisposed: () => disposed,
  }
}
