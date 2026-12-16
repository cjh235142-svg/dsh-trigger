/**
 * P11 KV model — pure, React-free logic for the key-value tab.
 *
 * KV items follow the ui-api `kv()` view: `key` is the bare key, `value` is a
 * scalar, `updatedAt` is epoch ms or null. The Host owns scope merging, key
 * grammar and limits; this module only mirrors the client-side minimum (key
 * hint, value parsing for the dialog, local search and the refresh reducer).
 *
 * Everything user-visible is returned as a locale key; the component owns
 * translation.
 */

/** Local search debounce (same as the variables tab). */
export const KV_DEBOUNCE_MS = 250

/** Value types the dialog can switch between. */
export const KV_VALUE_TYPES = Object.freeze(['string', 'number', 'boolean'])

/** Longest value text kept in the table cell. */
export const KV_VALUE_LIMIT = 80

/** Host limits (B22 §7); used for early hints only. */
export const KV_KEY_MAX_BYTES = 128
export const KV_VALUE_MAX_BYTES = 8192
export const KV_MAX_KEYS = 256

const ELLIPSIS = '…'
const NAME_PATTERN = /^[A-Za-z_][0-9A-Za-z._]*$/
const VALUE_TYPE_SET = new Set(KV_VALUE_TYPES)

/**
 * Locale keys selected with computed keys at runtime (single source of truth
 * for the i18n coverage test).
 */
export const KV_I18N_KEYS = Object.freeze([...new Set([
  'kv.scope.session',
  'kv.scope.global',
  'kv.type.string',
  'kv.type.number',
  'kv.type.boolean',
  'kv.valueTrue',
  'kv.valueFalse',
  'kv.updatedNever',
  'kv.invalidKey',
  'kv.invalidKeyTooLong',
  'kv.invalidType',
  'kv.invalidNumber',
  'kv.invalidBoolean',
  'kv.valueTooLong',
  'confirm.kvWrite',
  'confirm.kvDelete',
])])

/**
 * UTF-8 byte length without allocating a Buffer (browser + node).
 *
 * @param {string} text
 * @returns {number}
 */
export function utf8Bytes(text) {
  if (typeof text !== 'string') return 0
  if (typeof TextEncoder === 'function') {
    return new TextEncoder().encode(text).length
  }
  return text.length
}

/**
 * Scalar type of a KV value.
 *
 * @param {unknown} value
 * @returns {'string' | 'number' | 'boolean' | 'invalid'}
 */
export function valueTypeOf(value) {
  if (typeof value === 'string') return 'string'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return Number.isFinite(value) ? 'number' : 'invalid'
  return 'invalid'
}

/**
 * Client-side key hint (the Host stays authoritative).
 *
 * @param {unknown} key
 * @returns {string | null} locale key, or null when the shape looks valid.
 */
export function validateKvKey(key) {
  const text = typeof key === 'string' ? key.trim() : ''
  if (text === '') return 'kv.invalidKey'
  if (!NAME_PATTERN.test(text) || text.endsWith('.') || text.includes('..')) {
    return 'kv.invalidKey'
  }
  if (utf8Bytes(text) > KV_KEY_MAX_BYTES) return 'kv.invalidKeyTooLong'
  return null
}

/**
 * Parse the dialog input for a chosen value type.
 *
 * An empty string is a valid string value; numbers must be finite and booleans
 * accept `true`/`false` text only.
 *
 * @param {string} type
 * @param {unknown} input
 * @returns {{ ok: true, value: string | number | boolean } | { ok: false, error: string }}
 */
export function parseKvValue(type, input) {
  if (!VALUE_TYPE_SET.has(type)) return { ok: false, error: 'kv.invalidType' }
  const text = typeof input === 'string' ? input : input === null || input === undefined ? '' : String(input)

  if (type === 'string') {
    if (utf8Bytes(text) > KV_VALUE_MAX_BYTES) return { ok: false, error: 'kv.valueTooLong' }
    return { ok: true, value: text }
  }
  if (type === 'number') {
    if (text.trim() === '') return { ok: false, error: 'kv.invalidNumber' }
    const value = Number(text.trim())
    return Number.isFinite(value)
      ? { ok: true, value }
      : { ok: false, error: 'kv.invalidNumber' }
  }
  const lower = text.trim().toLowerCase()
  if (lower === 'true') return { ok: true, value: true }
  if (lower === 'false') return { ok: true, value: false }
  return { ok: false, error: 'kv.invalidBoolean' }
}

/**
 * Display text for a KV value.
 *
 * @param {unknown} value
 * @param {(key: string, params?: Record<string, unknown>) => string} [t]
 * @returns {string}
 */
export function formatKvValue(value, t = undefined) {
  const translate = typeof t === 'function' ? t : (key) => key
  if (typeof value === 'boolean') {
    return translate(value ? 'kv.valueTrue' : 'kv.valueFalse')
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : ''
  }
  if (typeof value === 'string') return value
  return ''
}

/**
 * Shorten a value for the table cell without splitting a surrogate pair.
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export function truncateKvValue(value, max = KV_VALUE_LIMIT) {
  if (typeof value !== 'string') return ''
  const limit = typeof max === 'number' && Number.isFinite(max) && max >= 2 ? Math.trunc(max) : 2
  if (value.length <= limit) return value
  let head = value.slice(0, limit - 1)
  const lastCode = head.charCodeAt(head.length - 1)
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) head = head.slice(0, -1)
  return `${head}${ELLIPSIS}`
}

/**
 * Scope chip metadata for a KV row.
 *
 * @param {unknown} scope
 * @returns {{ key: string, tone: 'accent' | 'muted' }}
 */
export function kvScopeMeta(scope) {
  return scope === 'global'
    ? { key: 'kv.scope.global', tone: 'muted' }
    : { key: 'kv.scope.session', tone: 'accent' }
}

/**
 * Local search over the bare key (case-insensitive substring).
 *
 * @param {unknown} items
 * @param {unknown} query
 * @returns {Array<{ key: string, value: unknown, scope: 'session' | 'global', updatedAt: number | null }>}
 */
export function filterKv(items, query) {
  const list = Array.isArray(items)
    ? items.filter((item) => item !== null && typeof item === 'object' && typeof item.key === 'string')
    : []
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (needle === '') return list
  return list.filter((item) => item.key.toLowerCase().includes(needle))
}

/**
 * The scope a row write must target (a session view merges global rows).
 *
 * @param {{ kind: 'session' | 'global', sessionId: string | null } | null | undefined} scopeInfo
 * @param {{ scope?: unknown } | null | undefined} item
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
    return sessionId === null
      ? { kind: 'global', sessionId: null }
      : { kind: 'session', sessionId }
  }
  return dashboard
}

/**
 * `kvSet` request for a resolved write scope.
 *
 * @param {{ kind: 'session' | 'global', sessionId: string | null }} scopeInfo
 * @param {string} key
 * @param {string | number | boolean} value
 * @returns {Record<string, unknown>}
 */
export function kvWriteRequest(scopeInfo, key, value) {
  const request = { scope: scopeInfo?.kind === 'session' ? 'session' : 'global' }
  if (request.scope === 'session' && typeof scopeInfo?.sessionId === 'string' && scopeInfo.sessionId !== '') {
    request.sessionId = scopeInfo.sessionId
  }
  request.key = key
  request.value = value
  return request
}

/**
 * `kvDelete` request for a resolved write scope.
 *
 * @param {{ kind: 'session' | 'global', sessionId: string | null }} scopeInfo
 * @param {string} key
 * @returns {Record<string, unknown>}
 */
export function kvDeleteRequest(scopeInfo, key) {
  const request = { scope: scopeInfo?.kind === 'session' ? 'session' : 'global' }
  if (request.scope === 'session' && typeof scopeInfo?.sessionId === 'string' && scopeInfo.sessionId !== '') {
    request.sessionId = scopeInfo.sessionId
  }
  request.key = key
  return request
}

/**
 * Confirmation copy key for a KV write.
 *
 * @param {'write' | 'delete' | undefined} op
 * @returns {string}
 */
export function kvConfirmKey(op) {
  return op === 'delete' ? 'confirm.kvDelete' : 'confirm.kvWrite'
}

/* -------------------------------------------------------------- refresh */

/**
 * State for the KV read (writes refetch immediately).
 *
 * @returns {{ token: number, status: 'idle' | 'loading' | 'ready' | 'error', items: any[], sessionId: string | null, error: any }}
 */
export function createKvState() {
  return { token: 0, status: 'idle', items: [], sessionId: null, error: null }
}

/**
 * @typedef {{ type: 'load', token: number }
 *   | { type: 'success', token: number, items: any[], sessionId?: string | null }
 *   | { type: 'error', token: number, error: any }} KvAction
 */

/**
 * Latest-token-wins reducer (same as the variables tab).
 *
 * @param {ReturnType<typeof createKvState>} state
 * @param {KvAction} action
 * @returns {ReturnType<typeof createKvState>}
 */
export function reduceKv(state, action) {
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
