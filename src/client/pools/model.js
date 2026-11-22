/**
 * P6 pools model — pure, React-free logic for the prompt/event pool tab.
 *
 * Shapes follow contract §3.4 (`PoolSummary`, `PoolView`, `PoolEntry`) and the
 * `poolStore` semantics: `weight` is a finite number ≥ 0, `0` means "not drawn",
 * `weightSum` is the per-pool sum. Read-only summaries are sorted locally;
 * preview counts use the contract's 1..20 clamp with fixed 1/3/5 choices
 * (design D-P6-2).
 *
 * Everything user-visible is returned as a locale key; the component owns
 * translation.
 */

/** Pool kinds in UI order. */
export const POOL_KINDS = Object.freeze(['prompt', 'event'])

/** Locale key for each kind (also exported for i18n checks). */
export const POOL_KIND_KEYS = Object.freeze({
  prompt: 'pools.kind.prompt',
  event: 'pools.kind.event',
})

/** `pools()` response key for each kind. */
const POOL_LIST_KEYS = Object.freeze({ prompt: 'prompts', event: 'events' })

/** Fixed preview choices (design D-P6-2). */
export const PREVIEW_COUNTS = Object.freeze([1, 3, 5])

/** Contract `poolPreview.count` upper bound. */
export const PREVIEW_MAX = 20

/** Short id length shown in the entry table. */
export const ENTRY_ID_LENGTH = 8

/**
 * Locale keys selected with computed keys at runtime (single source of truth
 * for the i18n coverage test).
 */
export const POOL_I18N_KEYS = Object.freeze([...new Set([
  'pools.kind.prompt',
  'pools.kind.event',
  'pools.invalidWeight',
  'pools.valueRequired',
  'confirm.poolWrite',
  'confirm.poolCreate',
  'confirm.poolDelete',
  'confirm.poolEntrySet',
  'confirm.poolEntryDelete',
])])

/**
 * @param {unknown} value
 * @returns {number}
 */
function nonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/**
 * Normalize and sort one kind's summaries.
 *
 * @param {unknown} pools - `pools()` response.
 * @param {'prompt' | 'event'} kind
 * @returns {Array<{ name: string, entries: number, weightSum: number, revision: number }>}
 */
function poolSummaries(pools, kind) {
  const listKey = POOL_LIST_KEYS[kind]
  const source = pools !== null && typeof pools === 'object' ? pools[listKey] : null
  if (!Array.isArray(source) || listKey === undefined) return []
  const items = []
  for (const raw of source) {
    if (raw === null || typeof raw !== 'object') continue
    if (typeof raw.name !== 'string' || raw.name === '') continue
    items.push({
      name: raw.name,
      entries: nonNegativeNumber(raw.entries),
      weightSum: nonNegativeNumber(raw.weightSum),
      revision: nonNegativeNumber(raw.revision),
    })
  }
  items.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  return items
}

/**
 * Summaries plus totals for one kind ("empty" is a normal state).
 *
 * @param {unknown} pools
 * @param {'prompt' | 'event'} kind
 * @returns {{ items: Array<{ name: string, entries: number, weightSum: number, revision: number }>, count: number, entries: number, weightSum: number }}
 */
export function summarizePools(pools, kind) {
  const items = poolSummaries(pools, kind)
  let entries = 0
  let weightSum = 0
  for (const item of items) {
    entries += item.entries
    weightSum += item.weightSum
  }
  return { items, count: items.length, entries, weightSum }
}

/**
 * Clamp a preview count into the contract's 1..20 range.
 *
 * @param {unknown} count
 * @returns {number}
 */
export function clampPreviewCount(count) {
  if (typeof count !== 'number' || !Number.isFinite(count)) return 1
  const value = Math.trunc(count)
  if (value < 1) return 1
  return Math.min(PREVIEW_MAX, value)
}

/**
 * Parse a weight input: finite number ≥ 0 (fractions allowed).
 *
 * @param {unknown} input
 * @returns {{ ok: true, value: number } | { ok: false, error: string }}
 */
export function parseWeight(input) {
  const invalid = { ok: false, error: 'pools.invalidWeight' }
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? { ok: true, value: input } : invalid
  }
  if (typeof input !== 'string') return invalid
  const text = input.trim()
  if (text === '') return invalid
  const value = Number(text)
  return Number.isFinite(value) && value >= 0 ? { ok: true, value } : invalid
}

/**
 * Editable draft for one entry (`weight` stays text while editing).
 *
 * @param {{ id?: unknown, value?: unknown, weight?: unknown } | null} [entry]
 * @returns {{ id: string | null, value: string, weight: string }}
 */
export function entryDraft(entry = undefined) {
  const source = entry !== null && typeof entry === 'object' ? entry : {}
  const id = typeof source.id === 'string' && source.id !== '' ? source.id : null
  const value = typeof source.value === 'string' ? source.value : ''
  const weight = typeof source.weight === 'number'
    && Number.isFinite(source.weight)
    && source.weight >= 0
    ? String(source.weight)
    : '1'
  return { id, value, weight }
}

/**
 * Client-side minimum validation for a draft (the Host stays authoritative).
 *
 * Weight is checked first so a negative weight is reported before a blank value.
 *
 * @param {{ value?: unknown, weight?: unknown } | null} draft
 * @returns {string | null} locale key or null when the draft can be submitted.
 */
export function entryError(draft) {
  const source = draft !== null && typeof draft === 'object' ? draft : {}
  const weight = parseWeight(source.weight)
  if (!weight.ok) return weight.error
  const value = typeof source.value === 'string' ? source.value : ''
  return value.trim() === '' ? 'pools.valueRequired' : null
}

/**
 * `poolEntrySet` request for a draft, or null when it does not validate.
 *
 * @param {'prompt' | 'event'} kind
 * @param {string} name
 * @param {{ id?: string | null, value?: unknown, weight?: unknown } | null} draft
 * @returns {Record<string, unknown> | null}
 */
export function entrySetRequest(kind, name, draft) {
  if (entryError(draft) !== null) return null
  const weight = parseWeight(draft.weight)
  const request = {
    kind,
    name,
    value: draft.value,
    weight: weight.value,
  }
  if (typeof draft.id === 'string' && draft.id !== '') request.id = draft.id
  return request
}

/**
 * One-line label for an entry (confirm copy / preview list).
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export function entryLabel(value, max = 40) {
  const text = typeof value === 'string' ? value : String(value ?? '')
  const limit = typeof max === 'number' && Number.isFinite(max) && max >= 2 ? Math.trunc(max) : 2
  if (text.length <= limit) return text
  let head = text.slice(0, limit - 1)
  const lastCode = head.charCodeAt(head.length - 1)
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) head = head.slice(0, -1)
  return `${head}…`
}

/**
 * @param {unknown} id
 * @returns {string}
 */
export function shortEntryId(id) {
  return typeof id === 'string' ? id.slice(0, ENTRY_ID_LENGTH) : ''
}

/**
 * @param {'prompt' | 'event'} kind
 * @param {string} name
 * @returns {{ kind: string, name: string }}
 */
export function poolViewRequest(kind, name) {
  return { kind, name }
}

/**
 * @param {'prompt' | 'event'} kind
 * @param {string} name
 * @param {unknown} count
 * @returns {{ kind: string, name: string, count: number }}
 */
export function poolPreviewRequest(kind, name, count) {
  return { kind, name, count: clampPreviewCount(count) }
}

/** Host confirmation action → locale key for pool operations (contract §6). */
const POOL_CONFIRM_KEYS = Object.freeze({
  create: 'confirm.poolCreate',
  delete: 'confirm.poolDelete',
  entrySet: 'confirm.poolEntrySet',
  entryDelete: 'confirm.poolEntryDelete',
})

/**
 * @param {'create' | 'delete' | 'entrySet' | 'entryDelete' | string} op
 * @returns {string}
 */
export function poolConfirmKey(op) {
  return POOL_CONFIRM_KEYS[op] ?? 'confirm.poolWrite'
}

/**
 * The pool payload that may be rendered for `(kind, name)`.
 *
 * The view state keeps the last ready payload while a refresh is in flight, so
 * the rendered pool must be validated against *both* the current kind and name.
 * A prompt pool and an event pool can share a name; only matching the name
 * would show the other kind's entries during a kind switch (audit P2-9).
 *
 * @param {{ status?: string, kind?: string | null, name?: string | null, pool?: any } | null} viewState
 * @param {'prompt' | 'event'} kind
 * @param {string | null} name
 * @returns {any | null}
 */
export function activePoolView(viewState, kind, name) {
  if (viewState === null || typeof viewState !== 'object') return null
  if (name === null || viewState.name !== name || viewState.kind !== kind) return null
  return viewState.pool ?? null
}

/**
 * Stable element ids for the create-pool / entry dialogs so their `Field`
 * labels can use `htmlFor` (design §P2-4; mirrors the P4 task form).
 *
 * @param {string} uid - a React `useId()` value.
 * @returns {{ poolName: string, entryValue: string, entryWeight: string }}
 */
export function poolDialogIds(uid) {
  const prefix = typeof uid === 'string' && uid !== '' ? uid : 'pool'
  return {
    poolName: `${prefix}-pool-name`,
    entryValue: `${prefix}-entry-value`,
    entryWeight: `${prefix}-entry-weight`,
  }
}

/* --------------------------------------------------------------- refresh */

/**
 * State for the `pools()` read.
 *
 * @returns {{ token: number, status: 'idle' | 'loading' | 'ready' | 'error', data: any, error: any }}
 */
export function createPoolListState() {
  return { token: 0, status: 'idle', data: null, error: null }
}

/**
 * @typedef {{ type: 'load', token: number }
 *   | { type: 'success', token: number, data: any }
 *   | { type: 'error', token: number, error: any }} PoolListAction
 */

/**
 * @param {ReturnType<typeof createPoolListState>} state
 * @param {PoolListAction} action
 * @returns {ReturnType<typeof createPoolListState>}
 */
export function reducePoolList(state, action) {
  if (action === null || typeof action !== 'object') return state
  if (action.type === 'load') {
    return { ...state, token: action.token, status: 'loading', error: null }
  }
  if (action.token !== state.token) return state
  if (action.type === 'success') {
    return { token: state.token, status: 'ready', data: action.data ?? null, error: null }
  }
  if (action.type === 'error') {
    return { ...state, status: 'error', error: action.error ?? null }
  }
  return state
}

/**
 * State for the per-pool `poolView` read (`pool` keeps the last ready payload
 * so a background refresh does not blank the table).
 *
 * @returns {{ token: number, status: 'idle' | 'loading' | 'ready' | 'error', kind: 'prompt' | 'event' | null, name: string | null, pool: any, error: any }}
 */
export function createPoolViewState() {
  return { token: 0, status: 'idle', kind: null, name: null, pool: null, error: null }
}

/**
 * @typedef {{ type: 'open', token: number, kind: 'prompt' | 'event', name: string }
 *   | { type: 'success', token: number, pool: any }
 *   | { type: 'error', token: number, error: any }} PoolViewAction
 */

/**
 * @param {ReturnType<typeof createPoolViewState>} state
 * @param {PoolViewAction} action
 * @returns {ReturnType<typeof createPoolViewState>}
 */
export function reducePoolView(state, action) {
  if (action === null || typeof action !== 'object') return state
  if (action.type === 'open') {
    return {
      token: action.token,
      status: 'loading',
      kind: action.kind,
      name: action.name,
      pool: null,
      error: null,
    }
  }
  if (action.token !== state.token) return state
  if (action.type === 'success') {
    return { ...state, status: 'ready', pool: action.pool ?? null, error: null }
  }
  if (action.type === 'error') {
    return { ...state, status: 'error', error: action.error ?? null }
  }
  return state
}
