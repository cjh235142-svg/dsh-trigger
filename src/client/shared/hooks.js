/**
 * React hooks shared by the manager page and (later) the session decorations.
 *
 * `useCatalog` is the `useSyncExternalStore` bridge over the store's snapshot;
 * the store guarantees a stable reference until something actually changes.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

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
 * @template T
 * @param {() => Promise<T>} load
 * @param {ReadonlyArray<unknown>} deps
 * @param {{ initial?: T | null }} [options]
 */
export function useAsync(load, deps, options = {}) {
  const [state, setState] = useState({ status: 'idle', data: options.initial ?? null, error: null })
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const run = useCallback(async () => {
    setState((previous) => ({ ...previous, status: 'loading', error: null }))
    try {
      const data = await load()
      if (mounted.current) setState({ status: 'ready', data, error: null })
      return data
    } catch (error) {
      if (mounted.current) setState((previous) => ({ ...previous, status: 'error', error }))
      return undefined
    }
  }, deps)
  useEffect(() => {
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run])
  return { ...state, reload: run }
}
