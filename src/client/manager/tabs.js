/**
 * P9 manager-page tab definitions (pure data; no React).
 *
 * Design §2.1: the global page is **fixed to the global scope** and its seven
 * tabs are Calendar (default), Tasks, Records, Variables, Sessions, Pools and
 * Security.
 * The old "dashboard" tab and the session/global scope switch are gone.
 *
 * @module dsh-trigger/client/manager/tabs
 */

/** Ordered tab definitions shown by the global page. */
export const TABS = Object.freeze([
  Object.freeze({ key: 'calendar', labelKey: 'tabs.calendar' }),
  Object.freeze({ key: 'tasks', labelKey: 'tabs.tasks' }),
  Object.freeze({ key: 'records', labelKey: 'tabs.records' }),
  Object.freeze({ key: 'variables', labelKey: 'tabs.variables' }),
  Object.freeze({ key: 'kv', labelKey: 'tabs.kv' }),
  Object.freeze({ key: 'sessions', labelKey: 'tabs.sessions' }),
  Object.freeze({ key: 'pools', labelKey: 'tabs.pools' }),
  Object.freeze({ key: 'security', labelKey: 'tabs.security' }),
])

/** Tab shown on first open (design §2.1). */
export const DEFAULT_TAB = 'calendar'

/**
 * @param {unknown} key
 * @returns {boolean} whether `key` names one of {@link TABS}.
 */
export function isTabKey(key) {
  return typeof key === 'string' && TABS.some((tab) => tab.key === key)
}

/**
 * @param {unknown} key
 * @returns {{ key: string, labelKey: string } | undefined} the tab definition.
 */
export function findTab(key) {
  if (typeof key !== 'string') return undefined
  return TABS.find((tab) => tab.key === key)
}

/**
 * Normalize a requested tab key.
 *
 * The navigation service carries the requested tab as a plain string (it cannot
 * import this module without creating a cycle), so an unknown/empty value must
 * degrade to the default tab instead of rendering nothing (design §3).
 *
 * @param {unknown} key
 * @param {string} [fallback]
 * @returns {string} a valid tab key.
 */
export function resolveTabKey(key, fallback = DEFAULT_TAB) {
  if (isTabKey(key)) return key
  return isTabKey(fallback) ? fallback : DEFAULT_TAB
}
