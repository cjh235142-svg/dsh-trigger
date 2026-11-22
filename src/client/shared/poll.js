/**
 * Changes-revision polling (contract §8).
 *
 * The Host cannot forward custom Remote events, so the client polls
 * `changes({ since })` every 2 seconds while the plugin is loaded and the page
 * is visible (the store is started by `apply`, not by the manager page):
 * - `changed` → refresh the visible data;
 * - `since` advances only after a successful response;
 * - failures back off 2s → 4s → 8s → 30s and reset on success;
 * - hidden pages pause polling; becoming visible polls immediately;
 * - focus / `connection/reset` force an immediate poll (backoff reset).
 *
 * Timers and the visibility source are injectable so this stays pure Node.
 */

const DEFAULT_TIMERS = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
}

/**
 * Backoff for the n-th consecutive failure: 2s, 4s, 8s, then the 30s cap.
 *
 * @param {number} failures - 1-based consecutive failure count.
 * @param {number} intervalMs - base poll interval (2000).
 * @param {number} maxBackoffMs - cap (30000).
 * @returns {number}
 */
export function backoffDelay(failures, intervalMs, maxBackoffMs) {
  if (failures <= 1) return Math.min(intervalMs, maxBackoffMs)
  if (failures === 2) return Math.min(intervalMs * 2, maxBackoffMs)
  if (failures === 3) return Math.min(intervalMs * 4, maxBackoffMs)
  return maxBackoffMs
}

/**
 * @param {object | null | undefined} visibility
 * @returns {boolean}
 */
function isHidden(visibility) {
  if (visibility === null || visibility === undefined) return false
  if (typeof visibility.hidden === 'boolean') return visibility.hidden
  if (typeof visibility.visibilityState === 'string') return visibility.visibilityState === 'hidden'
  return false
}

/**
 * Create a poller that repeatedly calls `poll()` and hands the result to
 * `onChanged`. It never overlaps polls: a `pollNow()` during an in-flight call
 * queues exactly one additional run.
 *
 * @param {{
 *   poll: () => Promise<unknown>,
 *   onChanged?: (result: unknown) => void | Promise<void>,
 *   onError?: (error: unknown, failures: number) => void,
 *   intervalMs?: number,
 *   maxBackoffMs?: number,
 *   timers?: { setTimeout: (fn: () => void, ms: number) => unknown, clearTimeout: (id: unknown) => void },
 *   visibility?: { hidden?: boolean, visibilityState?: string, addEventListener?: Function, removeEventListener?: Function } | null,
 * }} options
 */
export function createPoller(options) {
  const {
    poll,
    onChanged = async () => {},
    onError = () => {},
    intervalMs = 2000,
    maxBackoffMs = 30000,
    timers = DEFAULT_TIMERS,
    visibility = null,
  } = options

  let started = false
  let disposed = false
  let timer = null
  let failures = 0
  let inFlight = false
  let pendingImmediate = false
  let visibilityBound = false

  function clearTimer() {
    if (timer !== null) {
      timers.clearTimeout(timer)
      timer = null
    }
  }

  function schedule(delay) {
    if (!started || disposed) return
    if (isHidden(visibility)) return
    clearTimer()
    timer = timers.setTimeout(() => {
      timer = null
      void run()
    }, Math.max(0, delay))
  }

  async function run() {
    if (!started || disposed) return
    if (isHidden(visibility)) return
    if (inFlight) {
      pendingImmediate = true
      return
    }
    inFlight = true
    try {
      const result = await poll()
      if (disposed || !started) return
      failures = 0
      await onChanged(result)
      if (disposed || !started) return
      if (pendingImmediate) {
        pendingImmediate = false
        schedule(0)
      } else {
        schedule(intervalMs)
      }
    } catch (error) {
      if (disposed || !started) return
      failures += 1
      try {
        await onError(error, failures)
      } catch {
        // Reporting failures must never break the loop.
      }
      if (disposed || !started) return
      if (pendingImmediate) {
        pendingImmediate = false
        schedule(0)
      } else {
        schedule(backoffDelay(failures, intervalMs, maxBackoffMs))
      }
    } finally {
      inFlight = false
    }
  }

  function onVisibilityChange() {
    if (!started || disposed) return
    if (isHidden(visibility)) {
      clearTimer()
      pendingImmediate = false
      return
    }
    failures = 0
    void run()
  }

  function bindVisibility() {
    if (visibilityBound || visibility === null || visibility === undefined) return
    if (typeof visibility.addEventListener !== 'function') return
    visibility.addEventListener('visibilitychange', onVisibilityChange)
    visibilityBound = true
  }

  function unbindVisibility() {
    if (!visibilityBound || visibility === null || visibility === undefined) return
    if (typeof visibility.removeEventListener === 'function') {
      visibility.removeEventListener('visibilitychange', onVisibilityChange)
    }
    visibilityBound = false
  }

  function start() {
    if (started || disposed) return
    started = true
    bindVisibility()
    schedule(0)
  }

  function stop() {
    started = false
    pendingImmediate = false
    clearTimer()
    unbindVisibility()
  }

  return {
    /** Start polling immediately (and resubscribe to visibility). */
    start,
    /** Stop polling and detach listeners; safe to restart. */
    stop,
    /** Reset backoff and poll immediately (focus / connection reset / write). */
    pollNow() {
      failures = 0
      clearTimer()
      if (!started || disposed) return
      if (isHidden(visibility)) return
      void run()
    },
    /** Stop for good. */
    dispose() {
      stop()
      disposed = true
    },
    /** Consecutive failure count (0 when healthy). */
    failures: () => failures,
    /** Whether a poll is currently in flight. */
    isPolling: () => inFlight,
  }
}

/**
 * Wire "refresh immediately" signals: window focus and `connection/reset`.
 *
 * The callback is only fired while the store is active (started by the plugin
 * in `apply`), so a background tab does not refresh data on focus.
 *
 * @param {{
 *   store: { isActive: () => boolean, refreshNow: () => void },
 *   windowObject?: { addEventListener?: Function, removeEventListener?: Function } | null,
 *   context?: { on?: (event: string, listener: Function) => (() => void) | void } | null,
 * }} options
 * @returns {() => void}
 */
export function attachRefreshSignals({ store, windowObject = null, context = null }) {
  const disposers = []
  if (windowObject !== null && windowObject !== undefined && typeof windowObject.addEventListener === 'function') {
    const onFocus = () => {
      if (store.isActive()) store.refreshNow()
    }
    windowObject.addEventListener('focus', onFocus)
    disposers.push(() => windowObject.removeEventListener?.('focus', onFocus))
  }
  if (context !== null && context !== undefined && typeof context.on === 'function') {
    const onReset = () => {
      if (store.isActive()) store.refreshNow()
    }
    const dispose = context.on('connection/reset', onReset)
    if (typeof dispose === 'function') disposers.push(dispose)
  }
  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose()
      } catch {
        // Cleanup is best effort.
      }
    }
  }
}
