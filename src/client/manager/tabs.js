/**
 * Manager-page tab definitions (pure data; no React).
 *
 * The first tab is the dashboard (design §4.1); the remaining five are
 * placeholders until P4–P6 fill them in.
 */

/** Placeholder batch for each still-empty tab. */
const PLACEHOLDER_BATCH = Object.freeze({
  tasks: 'P4',
  records: 'P5',
  variables: 'P6',
  pools: 'P6',
  security: 'P6',
})

/** @type {ReadonlyArray<{ key: string, labelKey: string }>} */
export const TABS = Object.freeze([
  Object.freeze({ key: 'dashboard', labelKey: 'tabs.dashboard' }),
  Object.freeze({ key: 'tasks', labelKey: 'tabs.tasks' }),
  Object.freeze({ key: 'records', labelKey: 'tabs.records' }),
  Object.freeze({ key: 'variables', labelKey: 'tabs.variables' }),
  Object.freeze({ key: 'pools', labelKey: 'tabs.pools' }),
  Object.freeze({ key: 'security', labelKey: 'tabs.security' }),
])

/** Tab shown on first open. */
export const DEFAULT_TAB = 'dashboard'

/**
 * @param {string} key
 * @returns {{ key: string, labelKey: string } | undefined}
 */
export function findTab(key) {
  return TABS.find((tab) => tab.key === key)
}

/**
 * @param {string} key
 * @returns {'P4' | 'P5' | 'P6' | null}
 */
export function placeholderBatchFor(key) {
  return PLACEHOLDER_BATCH[key] ?? null
}

/**
 * @param {string} key
 * @returns {string | null}
 */
export function placeholderKeyFor(key) {
  return placeholderBatchFor(key) === null ? null : `placeholder.${key}`
}
