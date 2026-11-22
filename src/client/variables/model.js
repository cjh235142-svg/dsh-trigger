/**
 * P6 variables model — pure, React-free logic for the variable tab.
 *
 * Variable items and values follow contract §3.4 (`VarItem`): `name` is the
 * bare name, the value is one of `null | boolean | number | string`. The Host
 * owns scope merging, the read-only name rules and every validation error;
 * this module only mirrors the client-side minimum (value parsing for the
 * inline editor, the read-only hint and the refresh reducer).
 *
 * Everything user-visible is returned as a locale key; the component owns
 * translation.
 */

/** Local search debounce (design §1). */
export const VARIABLES_DEBOUNCE_MS = 250

/** Value types the inline editor can switch between. */
export const VAR_VALUE_TYPES = Object.freeze(['string', 'number', 'boolean', 'null'])

/**
 * Bare names the Host rejects as read-only task state (B09
 * `TASK_STATE_VAR_NAMES`). Kept as a client copy for an early hint only — the
 * Host message stays authoritative.
 */
export const RESERVED_VAR_NAMES = Object.freeze(['executedToday', 'executedTotal', 'lastActionTime'])

/** Longest value text kept in the table cell. */
export const VAR_VALUE_LIMIT = 80

const ELLIPSIS = '…'
const RESERVED_NAME_SET = new Set(RESERVED_VAR_NAMES)
const VALUE_TYPE_SET = new Set(VAR_VALUE_TYPES)

/**
 * Locale keys selected with computed keys at runtime (single source of truth
 * for the i18n coverage test).
 */
export const VARIABLE_I18N_KEYS = Object.freeze([...new Set([
  'variables.scope.session',
  'variables.scope.global',
  'variables.type.string',
  'variables.type.number',
  'variables.type.boolean',
  'variables.type.null',
  'variables.nullValue',
  'variables.valueTrue',
  'variables.valueFalse',
  'variables.invalidType',
  'variables.invalidNumber',
  'variables.invalidName',
  'variables.invalidBoolean',
  'variables.readOnlyHint',
  'confirm.variableWrite',
  'confirm.variableDelete',
])])

/**
 * Scalar type of a variable value.
 *
 * @param {unknown} value
 * @returns {'null' | 'boolean' | 'number' | 'string' | 'invalid'}
 */
export function valueTypeOf(value) {
  if (value === null) return 'null'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return Number.isFinite(value) ? 'number' : 'invalid'
  if (typeof value === 'string') return 'string'
  return 'invalid'
}

/**
 * Parse the inline editor input for a chosen value type.
 *
 * A blank input maps to `null` (the contract's delete/clear value) for every
 * type; numbers must be finite; booleans accept `true`/`false` text only.
 *
 * @param {string} type
 * @param {unknown} input
 * @returns {{ ok: true, value: null | boolean | number | string } | { ok: false, error: string }}
 */
export function parseVarValue(type, input) {
  if (!VALUE_TYPE_SET.has(type)) return { ok: false, error: 'variables.invalidType' }
  if (type === 'null') return { ok: true, value: null }

  if (typeof input === 'boolean') {
    return type === 'boolean'
      ? { ok: true, value: input }
      : { ok: true, value: String(input) }
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return { ok: false, error: 'variables.invalidNumber' }
    if (type === 'number') return { ok: true, value: input }
    return { ok: true, value: String(input) }
  }

  const text = typeof input === 'string' ? input : ''
  if (text.trim() === '') return { ok: true, value: null }
  if (type === 'string') return { ok: true, value: text }
  if (type === 'number') {
    const value = Number(text.trim())
    return Number.isFinite(value)
      ? { ok: true, value }
      : { ok: false, error: 'variables.invalidNumber' }
  }
  const lower = text.trim().toLowerCase()
  if (lower === 'true') return { ok: true, value: true }
  if (lower === 'false') return { ok: true, value: false }
  return { ok: false, error: 'variables.invalidBoolean' }
}

/**
 * Display text for a variable value.
 *
 * @param {unknown} value
 * @param {(key: string, params?: Record<string, unknown>) => string} [t]
 * @returns {string}
 */
export function formatVarValue(value, t = undefined) {
  const translate = typeof t === 'function' ? t : (key) => key
  if (value === null || value === undefined) return translate('variables.nullValue')
  if (typeof value === 'boolean') {
    return translate(value ? 'variables.valueTrue' : 'variables.valueFalse')
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : translate('variables.nullValue')
  }
  if (typeof value === 'string') return value
  try {
    const text = JSON.stringify(value)
    return typeof text === 'string' ? text : translate('variables.nullValue')
  } catch {
    return translate('variables.nullValue')
  }
}

/**
 * Shorten a value for the table cell without splitting a surrogate pair.
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export function truncateVarValue(value, max = VAR_VALUE_LIMIT) {
  if (typeof value !== 'string') return ''
  const limit = typeof max === 'number' && Number.isFinite(max) && max >= 2 ? Math.trunc(max) : 2
  if (value.length <= limit) return value
  let head = value.slice(0, limit - 1)
  const lastCode = head.charCodeAt(head.length - 1)
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) head = head.slice(0, -1)
  return `${head}${ELLIPSIS}`
}

/**
 * Whether the client expects the Host to refuse this variable name.
 *
 * Mirrors B09 `parseScopedName` + `resolveWriteTarget`: only the `sys/` scope
 * prefix and the bare task-state names are read-only. A bare `sys` is an
 * ordinary variable name (design D-P6-10); the Host stays authoritative.
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isReadOnlyName(name) {
  if (typeof name !== 'string') return false
  const trimmed = name.trim()
  if (trimmed === '') return false
  if (trimmed.startsWith('sys/')) return true
  return RESERVED_NAME_SET.has(trimmed)
}

/**
 * Inline hint key for a read-only name (never a hard block).
 *
 * @param {unknown} name
 * @returns {string | null}
 */
export function readOnlyHintKey(name) {
  return isReadOnlyName(name) ? 'variables.readOnlyHint' : null
}

/**
 * Scope chip metadata for a `VarItem`.
 *
 * @param {unknown} scope
 * @returns {{ key: string, tone: 'accent' | 'muted' }}
 */
export function varScopeMeta(scope) {
  return scope === 'global'
    ? { key: 'variables.scope.global', tone: 'muted' }
    : { key: 'variables.scope.session', tone: 'accent' }
}

/**
 * Local search over the bare name (case-insensitive substring).
 *
 * @param {unknown} items
 * @param {unknown} query
 * @returns {Array<{ name: string, value: unknown, scope: 'session' | 'global' }>}
 */
export function filterVars(items, query) {
  const list = Array.isArray(items)
    ? items.filter((item) => item !== null && typeof item === 'object' && typeof item.name === 'string')
    : []
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (needle === '') return list
  return list.filter((item) => item.name.toLowerCase().includes(needle))
}

/**
 * The scope a row write must target (design D-P6-11 / contract §4).
 *
 * A session-scope `variables()` read already merges the global items, and each
 * `VarItem` carries its own `scope`. Writing every row with the dashboard's
 * scope would edit a session shadow of a merged global row (or silently do
 * nothing), so the row's own scope wins. Rows without a usable scope (e.g. the
 * inline create row) follow the dashboard scope.
 *
 * A `session` row can only be addressed while the dashboard knows its session
 * id; otherwise the safe fallback is global rather than an unscoped write.
 *
 * @param {{ kind: 'session' | 'global', sessionId: string | null } | null | undefined} scopeInfo
 * @param {{ scope?: unknown, sessionId?: unknown } | null | undefined} item
 * @returns {{ kind: 'session' | 'global', sessionId: string | null }}
 */
export function writeScopeForItem(scopeInfo, item) {
  const sessionId = typeof scopeInfo?.sessionId === 'string' && scopeInfo.sessionId !== ''
    ? scopeInfo.sessionId
    : null
  const dashboard = scopeInfo?.kind === 'session' && sessionId !== null
    ? { kind: 'session', sessionId }
    : { kind: 'global', sessionId: null }
  if (item === null || typeof item !== 'object') return dashboard
  if (item.scope === 'global') return { kind: 'global', sessionId: null }
  if (item.scope === 'session') {
    const itemSession = typeof item.sessionId === 'string' && item.sessionId !== ''
      ? item.sessionId
      : sessionId
    return itemSession === null
      ? { kind: 'global', sessionId: null }
      : { kind: 'session', sessionId: itemSession }
  }
  return dashboard
}

/**
 * `setVariable` request for a resolved write scope (no client-side defaults).
 *
 * @param {{ kind: 'session' | 'global', sessionId: string | null }} scopeInfo
 * @param {string} name
 * @param {null | boolean | number | string} value
 * @returns {Record<string, unknown>}
 */
export function variableWriteRequest(scopeInfo, name, value) {
  const request = { scope: scopeInfo?.kind === 'session' ? 'session' : 'global' }
  if (request.scope === 'session' && typeof scopeInfo?.sessionId === 'string' && scopeInfo.sessionId !== '') {
    request.sessionId = scopeInfo.sessionId
  }
  request.name = name
  request.value = value
  return request
}

/**
 * Switch the editor's value type, resetting the input.
 *
 * String → boolean must not keep the old text: `"hello"` would then fail the
 * boolean parse with `variables.invalidBoolean` even though the user only
 * changed the type (audit P2-9).
 *
 * @param {{ type: string, input: string }} draft
 * @param {unknown} type
 * @returns {{ type: string, input: string }}
 */
export function withValueType(draft, type) {
  if (!VALUE_TYPE_SET.has(type)) return draft
  return { type, input: '' }
}

/**
 * Confirmation copy key for a variable write.
 *
 * @param {'write' | 'delete' | undefined} op
 * @returns {string}
 */
export function varConfirmKey(op) {
  return op === 'delete' ? 'confirm.variableDelete' : 'confirm.variableWrite'
}

/* -------------------------------------------------------------- refresh */

/**
 * State for the variables read (design §1: writes refetch immediately).
 *
 * @returns {{ token: number, status: 'idle' | 'loading' | 'ready' | 'error', items: any[], sessionId: string | null, error: any }}
 */
export function createVariablesState() {
  return { token: 0, status: 'idle', items: [], sessionId: null, error: null }
}

/**
 * @typedef {{ type: 'load', token: number }
 *   | { type: 'success', token: number, items: any[], sessionId?: string | null }
 *   | { type: 'error', token: number, error: any }} VariablesAction
 */

/**
 * Latest-token-wins reducer: a stale response (older token) never overwrites a
 * newer read, which is what makes "write → refetch" safe against an in-flight
 * pre-write request.
 *
 * @param {ReturnType<typeof createVariablesState>} state
 * @param {VariablesAction} action
 * @returns {ReturnType<typeof createVariablesState>}
 */
export function reduceVariables(state, action) {
  if (action === null || typeof action !== 'object') return state
  if (action.type === 'load') {
    return { ...state, token: action.token, status: 'loading', error: null }
  }
  if (action.token !== state.token) return state
  if (action.type === 'success') {
    return {
      token: state.token,
      status: 'ready',
      items: Array.isArray(action.items) ? action.items : [],
      sessionId: typeof action.sessionId === 'string' ? action.sessionId : null,
      error: null,
    }
  }
  if (action.type === 'error') {
    return { ...state, status: 'error', error: action.error ?? null }
  }
  return state
}
