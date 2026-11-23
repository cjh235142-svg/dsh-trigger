/**
 * React hooks shared by the manager page and (later) the session decorations.
 *
 * `useCatalog` is the `useSyncExternalStore` bridge over the store's snapshot;
 * the store guarantees a stable reference until something actually changes.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { createRequestSequence } from './sequence.js'

/** Stable fallbacks for `useLocale` when no locale service is injected. */
const NOOP_SUBSCRIBE = () => () => {}
const ZH_SNAPSHOT = () => 'zh'

/**
 * @param {{ hooks: { catalog: { subscribe: Function, getSnapshot: Function } } } | { subscribe: Function, getSnapshot: Function }} storeOrHooks
 * @returns {any}
 */
export function useCatalog(storeOrHooks) {
  const hooks = storeOrHooks?.hooks?.catalog ?? storeOrHooks
  return useSyncExternalStore(hooks.subscribe, hooks.getSnapshot, hooks.getSnapshot)
}

/**
 * Resolve the active shell locale (`zh`/`en`), defaulting to zh.
 *
 * @param {{ subscribe: Function, getSnapshot: Function } | null | undefined} localeService
 * @returns {'zh' | 'en'}
 */
export function useLocale(localeService) {
  // `useSyncExternalStore` resubscribes whenever `subscribe` changes identity,
  // so both functions must stay stable across renders (and depend only on the
  // injected service). Otherwise every render unsubscribes and resubscribes.
  const subscribe = useMemo(
    () => (localeService === null || localeService === undefined
      ? NOOP_SUBSCRIBE
      : (listener) => localeService.subscribe(listener)),
    [localeService],
  )
  const getSnapshot = useMemo(
    () => (localeService === null || localeService === undefined
      ? ZH_SNAPSHOT
      : () => localeService.getSnapshot().active),
    [localeService],
  )
  const active = useSyncExternalStore(subscribe, getSnapshot, ZH_SNAPSHOT)
  return active === 'en' ? 'en' : 'zh'
}

/**
 * Subscribe to one session's hover-card task cache entry.
 *
 * @param {{ subscribe: Function, get: Function } | null | undefined} cache
 * @param {string | null | undefined} sessionId
 * @returns {{ status: string, items: Array<Record<string, any>>, error: any, loadedAt: number | null } | null}
 */
export function useSessionTasks(cache, sessionId) {
  const subscribe = useMemo(
    () => (cache === null || cache === undefined
      ? NOOP_SUBSCRIBE
      : (listener) => cache.subscribe(listener)),
    [cache],
  )
  const getSnapshot = useMemo(
    () => (cache === null || cache === undefined || typeof sessionId !== 'string' || sessionId === ''
      ? () => null
      : () => cache.get(sessionId)),
    [cache, sessionId],
  )
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * Subscribe to the shell's `sessions.list` snapshot.
 *
 * The header chip needs this to see the main-view session appear (page load,
 * newly created session) without waiting for an unrelated re-render.
 *
 * @param {{ list?: { subscribe?: Function, getSnapshot?: Function } } | null | undefined} sessionsService
 * @returns {any}
 */
export function useSessionsList(sessionsService) {
  const list = sessionsService?.list
  const subscribe = useMemo(
    () => (list === null || list === undefined || typeof list.subscribe !== 'function'
      ? NOOP_SUBSCRIBE
      : (listener) => list.subscribe(listener)),
    [list],
  )
  const getSnapshot = useMemo(
    () => (list === null || list === undefined || typeof list.getSnapshot !== 'function'
      ? () => null
      : () => list.getSnapshot()),
    [list],
  )
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * Re-render periodically so relative labels ("in 3m") stay fresh.
 *
 * @param {number} [intervalMs]
 * @returns {number}
 */
export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

/**
 * Minimal async-state helper for on-demand reads (detail/history tabs in P4/P5).
 *
 * Latest-run-wins: every invocation takes a monotonically increasing token and
 * only the response belonging to the newest token may update state. A slower
 * previous request (e.g. switching `taskId` quickly) is discarded instead of
 * publishing stale data or leaving the pane on a forever-loading combination.
 *
 * @template T
 * @param {() => Promise<T>} load
 * @param {ReadonlyArray<unknown>} deps
 * @param {{ initial?: T | null }} [options]
 */
export function useAsync(load, deps, options = {}) {
  const [state, setState] = useState({ status: 'idle', data: options.initial ?? null, error: null })
  const mounted = useRef(true)
  const sequence = useRef(null)
  if (sequence.current === null) sequence.current = createRequestSequence()
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      sequence.current?.cancel()
    }
  }, [])
  const run = useCallback(async () => {
    const token = sequence.current.next()
    setState((previous) => ({ ...previous, status: 'loading', error: null }))
    try {
      const data = await load()
      if (!mounted.current || !sequence.current.isCurrent(token)) return undefined
      setState({ status: 'ready', data, error: null })
      return data
    } catch (error) {
      if (mounted.current && sequence.current.isCurrent(token)) {
        setState((previous) => ({ ...previous, status: 'error', error }))
      }
      return undefined
    }
  }, deps)
  useEffect(() => {
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run])
  return { ...state, reload: run }
}

/**
 * Promise-based bridge between `withConfirm` and a rendered `ConfirmDialog`.
 *
 * `confirm(action, params)` resolves `true` when the user approves and `false`
 * when the dialog is cancelled/closed; `pending` carries the Host action and
 * the copy parameters while the dialog is open.
 *
 * @returns {{
 *   pending: { action?: string, params: Record<string, unknown> } | null,
 *   confirm: (action?: string, params?: Record<string, unknown>) => Promise<boolean>,
 *   resolve: (approved: boolean) => void,
 * }}
 */
export function useConfirm() {
  const [pending, setPending] = useState(null)
  const resolver = useRef(null)

  const confirm = useCallback((action = undefined, params = {}) => new Promise((resolve) => {
    // A newer prompt replaces an older one; the older promise is cancelled.
    if (resolver.current !== null) resolver.current(false)
    resolver.current = resolve
    setPending({ action, params: params ?? {} })
  }), [])

  const resolve = useCallback((approved) => {
    const finish = resolver.current
    resolver.current = null
    setPending(null)
    if (finish !== null) finish(approved === true)
  }, [])

  return { pending, confirm, resolve }
}
