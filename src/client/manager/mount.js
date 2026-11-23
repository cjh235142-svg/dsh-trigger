/**
 * Manager-page mount policy (pure, React-free so it can be unit tested).
 *
 * Design §2.1/§3/§7:
 * - the global page is fixed to the global scope and starts/completes the
 *   reader-store work itself (`store.start()` is idempotent; `refreshNow()`
 *   loads fresh data on entry);
 * - entering the global page hides the plugin's session right-sidebar panels so
 *   the global page and a session panel can never be visible together;
 * - the tab requested by the navigation service (`pageNav.requestGlobalTab`) is
 *   consumed exactly once on mount; anything unknown degrades to the default.
 *
 * @module dsh-trigger/client/manager/mount
 */

import { DEFAULT_TAB, resolveTabKey } from './tabs.js'

/**
 * Consume the pending global tab without letting a broken navigation service
 * crash the page.
 *
 * @param {{ takeGlobalTab?: () => unknown } | null | undefined} pageNav
 * @returns {string | null} requested tab key, or null when none was requested.
 */
export function takePendingTab(pageNav) {
  try {
    const tab = pageNav?.takeGlobalTab?.()
    return typeof tab === 'string' && tab !== '' ? tab : null
  } catch {
    return null
  }
}

/**
 * Resolve the tab a freshly mounted global page should show.
 *
 * Consumes the navigation request (if any) and falls back to the default tab for
 * an unknown key, so a stale request can never blank the page.
 *
 * @param {{ takeGlobalTab?: () => unknown } | null | undefined} pageNav
 * @param {string} [fallback]
 * @returns {string} valid tab key.
 */
export function resolveInitialTab(pageNav, fallback = DEFAULT_TAB) {
  return resolveTabKey(takePendingTab(pageNav), fallback)
}

/**
 * Everything the page must do once on mount.
 *
 * @param {{
 *   store?: any,
 *   pageNav?: { takeGlobalTab?: () => unknown, hideSessionPanels?: () => unknown } | null,
 *   onHideSessionPanels?: (() => unknown) | undefined,
 * }} input
 * @returns {{ tab: string, requestedTab: string | null, steps: string[] }} initial tab and the actions attempted.
 */
export function mountManagerPage({ store, pageNav = null, onHideSessionPanels = undefined }) {
  /** @type {string[]} */
  const steps = []
  // Hide the plugin's session panels first: the global page must never coexist
  // with a session panel (design §0/§2.1).
  const hide = typeof onHideSessionPanels === 'function'
    ? onHideSessionPanels
    : typeof pageNav?.hideSessionPanels === 'function'
      ? () => pageNav.hideSessionPanels()
      : null
  if (hide !== null) {
    try {
      hide()
      steps.push('hideSessionPanels')
    } catch {
      // A missing sidebar must not prevent the page from rendering.
    }
  }
  if (typeof store?.start === 'function') {
    try {
      store.start()
      steps.push('start')
    } catch {
      // The store is also started by the plugin entry; a failure is not fatal.
    }
  }
  if (typeof store?.refreshNow === 'function') {
    try {
      store.refreshNow()
      steps.push('refreshNow')
    } catch {
      // The reader surfaces the failure through its own error banner.
    }
  }
  const requestedTab = takePendingTab(pageNav)
  if (requestedTab !== null) steps.push('takeGlobalTab')
  return { tab: resolveTabKey(requestedTab), requestedTab, steps }
}
