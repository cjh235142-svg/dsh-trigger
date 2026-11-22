/**
 * P6 security model — pure, React-free logic for the whitelist tab.
 *
 * `SecurityView` follows contract §3.4. Editing uses "one entry per line"
 * textareas (design D-P6-5): each field is normalized (trim, drop blanks,
 * de-duplicate, keep order) before it is compared and saved, and only changed
 * fields are sent in the `saveSecurity` patch.
 *
 * Everything user-visible is returned as a locale key; the component owns
 * translation.
 */

/** The three editable lists, in display order (contract `SecurityView`). */
export const SECURITY_FIELDS = Object.freeze([
  'shellWhitelist',
  'webWhitelist',
  'fakeIpCidrs',
])

/** Textarea sections: field, label key, hint key and initial row count. */
export const SECURITY_SECTIONS = Object.freeze([
  Object.freeze({
    field: 'shellWhitelist',
    titleKey: 'security.shellTitle',
    hintKey: 'security.shellHint',
    rows: 6,
  }),
  Object.freeze({
    field: 'webWhitelist',
    titleKey: 'security.webTitle',
    hintKey: 'security.webHint',
    rows: 5,
  }),
  Object.freeze({
    field: 'fakeIpCidrs',
    titleKey: 'security.fakeIpTitle',
    hintKey: 'security.fakeIpHint',
    rows: 4,
  }),
])

/**
 * Locale keys selected with computed keys at runtime (single source of truth
 * for the i18n coverage test).
 */
export const SECURITY_I18N_KEYS = Object.freeze([...new Set([
  'security.sandbox.bwrap',
  'security.sandbox.unavailable',
  'security.shellTitle',
  'security.shellHint',
  'security.webTitle',
  'security.webHint',
  'security.fakeIpTitle',
  'security.fakeIpHint',
  'confirm.securityWrite',
])])

/**
 * Normalize a list of entries: strings only, trimmed, blanks and duplicates
 * dropped, first occurrence kept.
 *
 * @param {unknown} list
 * @returns {string[]}
 */
function normalizeEntries(list) {
  if (!Array.isArray(list)) return []
  const result = []
  const seen = new Set()
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const text = raw.trim()
    if (text === '' || seen.has(text)) continue
    seen.add(text)
    result.push(text)
  }
  return result
}

/**
 * Split a textarea value into entries (accepts an already-normalized list too).
 *
 * @param {unknown} text
 * @returns {string[]}
 */
export function linesToList(text) {
  if (Array.isArray(text)) return normalizeEntries(text)
  if (typeof text !== 'string') return []
  return normalizeEntries(text.split(/\r?\n/))
}

/**
 * Render entries as one-per-line textarea text.
 *
 * @param {unknown} list
 * @returns {string}
 */
export function listToLines(list) {
  return normalizeEntries(list).join('\n')
}

/**
 * Order-insensitive comparison of two entry lists (after normalization).
 *
 * @param {unknown} left
 * @param {unknown} right
 * @returns {boolean}
 */
export function sameLines(left, right) {
  const a = new Set(linesToList(left))
  const b = new Set(linesToList(right))
  if (a.size !== b.size) return false
  for (const entry of a) {
    if (!b.has(entry)) return false
  }
  return true
}

/**
 * Entry-level diff of two lists.
 *
 * @param {unknown} before
 * @param {unknown} after
 * @returns {{ added: string[], removed: string[], unchanged: number }}
 */
export function diffSummary(before, after) {
  const previous = linesToList(before)
  const next = linesToList(after)
  const previousSet = new Set(previous)
  const nextSet = new Set(next)
  const added = next.filter((entry) => !previousSet.has(entry))
  const removed = previous.filter((entry) => !nextSet.has(entry))
  const unchanged = next.filter((entry) => previousSet.has(entry)).length
  return { added, removed, unchanged }
}

/**
 * Editable drafts for all three lists.
 *
 * @param {{ shellWhitelist?: unknown, webWhitelist?: unknown, fakeIpCidrs?: unknown } | null} view
 * @returns {{ shellWhitelist: string, webWhitelist: string, fakeIpCidrs: string }}
 */
export function securityDraft(view) {
  const source = view !== null && typeof view === 'object' ? view : {}
  /** @type {{ shellWhitelist: string, webWhitelist: string, fakeIpCidrs: string }} */
  const draft = { shellWhitelist: '', webWhitelist: '', fakeIpCidrs: '' }
  for (const field of SECURITY_FIELDS) {
    draft[field] = listToLines(source[field])
  }
  return draft
}

/**
 * Build the `saveSecurity` patch plus the summary the confirm dialog shows.
 *
 * Only fields whose normalized lists differ are included; a no-op edit returns
 * `{ patch: null }` so the UI can disable saving.
 *
 * @param {{ shellWhitelist?: unknown, webWhitelist?: unknown, fakeIpCidrs?: unknown } | null} draft
 * @param {{ shellWhitelist?: unknown, webWhitelist?: unknown, fakeIpCidrs?: unknown } | null} original
 * @returns {{
 *   patch: Record<string, string[]> | null,
 *   changed: boolean,
 *   changedFields: string[],
 *   summary: {
 *     counts: Record<string, number>,
 *     added: string[],
 *     removed: string[],
 *     unchanged: number,
 *     addedCount: number,
 *     removedCount: number,
 *   },
 * }}
 */
export function securityPatch(draft, original) {
  const source = draft !== null && typeof draft === 'object' ? draft : {}
  const base = original !== null && typeof original === 'object' ? original : {}
  /** @type {Record<string, string[]>} */
  const patch = {}
  /** @type {Record<string, number>} */
  const counts = {}
  const changedFields = []
  const added = []
  const removed = []
  let unchanged = 0

  for (const field of SECURITY_FIELDS) {
    const next = linesToList(source[field])
    const previous = linesToList(base[field])
    counts[field] = next.length
    const diff = diffSummary(previous, next)
    added.push(...diff.added)
    removed.push(...diff.removed)
    unchanged += diff.unchanged
    if (!sameLines(previous, next)) {
      patch[field] = next
      changedFields.push(field)
    }
  }

  const changed = changedFields.length > 0
  return {
    patch: changed ? patch : null,
    changed,
    changedFields,
    summary: {
      counts,
      added,
      removed,
      unchanged,
      addedCount: added.length,
      removedCount: removed.length,
    },
  }
}

/**
 * Sandbox status banner metadata (`sandbox: 'bwrap' | 'unavailable'`).
 *
 * @param {unknown} status
 * @returns {{ key: string, tone: 'success' | 'warning' }}
 */
export function sandboxMeta(status) {
  return status === 'bwrap'
    ? { key: 'security.sandbox.bwrap', tone: 'success' }
    : { key: 'security.sandbox.unavailable', tone: 'warning' }
}

/**
 * Map a Host `trigger/invalid-input` message to the field it came from.
 *
 * Best-effort only: the contract treats `message` as display text, not a stable
 * interface (only `code` is), so this depends on the Host's Chinese validation
 * copy. The keywords below mirror the B03 errors ("命令包含未闭合的引号",
 * "URL 缺少 host", "web.fakeIpCidrs 项不是合法 CIDR", "shell 白名单…“).
 * An unrecognized message stays at the top-level error bar (`null`); never push
 * an unknown error onto an arbitrary field.
 *
 * @param {unknown} message
 * @returns {'shellWhitelist' | 'webWhitelist' | 'fakeIpCidrs' | null}
 */
export function fieldForSecurityMessage(message) {
  if (typeof message !== 'string' || message.trim() === '') return null
  // A patch-shape error mentions all three field names; it is not field-level.
  if (/^\s*patch\b/i.test(message)) return null
  // fake-ip / CIDR / IP first: "web.fakeIpCidrs" also contains "web".
  if (/fake-?ip|\bcidr\b|\bip(v[46])?\b/i.test(message)) return 'fakeIpCidrs'
  if (/shell|命令|引号/i.test(message)) return 'shellWhitelist'
  if (/\burl\b|\bhost\b|协议|web/i.test(message)) return 'webWhitelist'
  return null
}

/**
 * Whether two drafts normalize to the same three lists (order/whitespace
 * insensitive, per `sameLines`).
 *
 * @param {{ shellWhitelist?: unknown, webWhitelist?: unknown, fakeIpCidrs?: unknown } | null} left
 * @param {{ shellWhitelist?: unknown, webWhitelist?: unknown, fakeIpCidrs?: unknown } | null} right
 * @returns {boolean}
 */
export function sameDraft(left, right) {
  for (const field of SECURITY_FIELDS) {
    if (!sameLines(left?.[field], right?.[field])) return false
  }
  return true
}

/**
 * Decide the draft to show when the Host `security` view (re)arrives.
 *
 * - The initial read and an explicit "reload" always rebuild from the Host.
 * - A successful save rebuilds only when the draft still equals the snapshot
 *   that was saved; a concurrent edit is preserved instead of clobbered.
 * - Any other automatic refresh (e.g. after a failed write) keeps the user's
 *   draft, so only the explicit reload button discards input (design D-P6-12).
 *
 * @param {{ shellWhitelist: string, webWhitelist: string, fakeIpCidrs: string }} current
 * @param {{ shellWhitelist?: unknown, webWhitelist?: unknown, fakeIpCidrs?: unknown } | null} view
 * @param {{
 *   force?: boolean,
 *   initialized?: boolean,
 *   savedSnapshot?: { shellWhitelist: string, webWhitelist: string, fakeIpCidrs: string } | null,
 * }} [options]
 * @returns {{ shellWhitelist: string, webWhitelist: string, fakeIpCidrs: string }}
 */
export function nextSecurityDraft(current, view, options = {}) {
  if (options.force === true) return securityDraft(view)
  if (options.savedSnapshot !== undefined && options.savedSnapshot !== null) {
    return sameDraft(current, options.savedSnapshot) ? securityDraft(view) : current
  }
  if (options.initialized === true) return current
  return securityDraft(view)
}
