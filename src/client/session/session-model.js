/**
 * P9-B4 session panel model — pure logic behind `SessionTriggerPanel`.
 *
 * The panel is a pure wiring component (store + four pages); everything that
 * can be decided without React lives here:
 * - the four page ids and how entry navigation params / the `initialPage`
 *   prop resolve to the visible page;
 * - the focused task id (list page deep link);
 * - the session store options (fixed session scope, polling off);
 * - header statistics derived defensively from the dashboard snapshot;
 * - the "global variables are read-only and marked" row mode used by the
 *   shared VariablesTab on the session panel's variables page.
 *
 * No DOM, no Host packages.
 *
 * @module dsh-trigger/client/session/session-model
 */

/** Pages of the session panel, in segmented-control order (P9 §2.2). */
export const SESSION_PAGES = Object.freeze(['calendar', 'list', 'variables', 'kv', 'records'])

/** Pages that show the header's create button. */
const CREATE_PAGES = Object.freeze(['calendar', 'list'])

/**
 * Normalize one page id.
 *
 * @param {unknown} page - candidate page id.
 * @returns {'calendar' | 'list' | 'variables' | 'records' | null} the page or null.
 */
export function normalizeSessionPage(page) {
  return SESSION_PAGES.includes(page) ? page : null
}

/**
 * Resolve the visible page: the most recent navigation params already reflect
 * an entry request (chat marker → list, composer → calendar), so they win over
 * the mount-time default.
 *
 * @param {{ paramsPage?: unknown, initialPage?: unknown }} [target] - entry sources.
 * @returns {'calendar' | 'list' | 'variables' | 'records'} page to render.
 */
export function resolveSessionPage(target = {}) {
  return normalizeSessionPage(target?.paramsPage)
    ?? normalizeSessionPage(target?.initialPage)
    ?? 'calendar'
}

/**
 * Resolve the focused task id of the list page.
 *
 * @param {{ paramsTaskId?: unknown, focusTaskId?: unknown }} [target] - entry sources.
 * @returns {string | null} task id or null.
 */
export function resolveFocusTaskId(target = {}) {
  const paramsTaskId = target?.paramsTaskId
  if (typeof paramsTaskId === 'string' && paramsTaskId !== '') return paramsTaskId
  const focusTaskId = target?.focusTaskId
  if (typeof focusTaskId === 'string' && focusTaskId !== '') return focusTaskId
  return null
}

/**
 * Whether the header shows the create button on one page.
 *
 * @param {unknown} page - page id.
 * @returns {boolean} true on calendar/list.
 */
export function canCreateOnPage(page) {
  return CREATE_PAGES.includes(page)
}

/**
 * Fixed session scope of one panel.
 *
 * @param {unknown} sessionId - session id.
 * @returns {{ kind: 'session', sessionId: string } | null} scope or null.
 */
export function sessionScope(sessionId) {
  return typeof sessionId === 'string' && sessionId.trim() !== ''
    ? { kind: 'session', sessionId }
    : null
}

/**
 * `createTriggerStore` options of one session panel.
 *
 * @param {{ remote?: object | null, sessionId?: unknown, visibility?: object | null }} options
 * @returns {Record<string, any> | null} store options, or null for a missing remote/session.
 */
export function buildSessionStoreOptions(options = {}) {
  const remote = options.remote
  if (remote === null || typeof remote !== 'object') return null
  const scope = sessionScope(options.sessionId)
  if (scope === null) return null
  return {
    remote,
    initialScope: scope,
    polling: false,
    visibility: options.visibility === undefined ? null : options.visibility,
  }
}

/**
 * Header counters of one session dashboard snapshot.
 *
 * @param {unknown} snapshot - store snapshot.
 * @returns {{ total: number, active: number, paused: number }} counters.
 */
export function sessionStats(snapshot) {
  const stats = snapshot?.dashboard?.stats
  const read = (value) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0)
  return {
    total: read(stats?.total),
    active: read(stats?.active),
    paused: read(stats?.paused),
  }
}

/**
 * Presentation mode of one variables row inside a session panel.
 *
 * A session-scope variables read merges the global items (contract §4); the
 * session panel shows those read-only and marked ("Global" badge), while the
 * global page keeps today's editable behaviour. Defaults keep the global page
 * unchanged.
 *
 * @param {{ scope?: unknown } | null | undefined} item - variables row.
 * @param {{ markGlobalScope?: boolean, scopeKind?: 'session' | 'global' }} [options] - panel context.
 * @returns {{ marked: boolean, readonly: boolean, badgeKey: string | null }} row mode.
 */
export function variableRowMode(item, options = {}) {
  const unmarked = { marked: false, readonly: false, badgeKey: null }
  if (options.markGlobalScope !== true) return unmarked
  if (options.scopeKind !== undefined && options.scopeKind !== 'session') return unmarked
  if (item?.scope !== 'global') return unmarked
  return { marked: true, readonly: true, badgeKey: 'sessionPanel.globalVar' }
}
