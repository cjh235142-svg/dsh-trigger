/**
 * P7 settings model — read-only `runtimeInfo()` diagnostic rows.
 *
 * The settings section never writes configuration (design D-P7-4); it only
 * projects the frozen `RuntimeInfo` shape (contract §3.4) onto display rows.
 */

import { formatCount } from '../shared/format.js'

/** Missing/unknown values render as an em dash. */
export const DASH = '—'

/** Repository-relative documentation path (plain text, not an external link). */
export const SETTINGS_DOC_PATH = 'docs/frontend/P7-入口装饰与设置页详细设计.md'

/** Contract `RuntimeInfo` fields, in display order. */
export const RUNTIME_FIELDS = Object.freeze([
  { key: 'version', labelKey: 'settings.version' },
  { key: 'storageRoot', labelKey: 'settings.storageRoot' },
  { key: 'timeZone', labelKey: 'settings.timeZone' },
  { key: 'maxRounds', labelKey: 'settings.maxRounds' },
  { key: 'inboxQueueSize', labelKey: 'settings.inboxQueueSize' },
  { key: 'sandbox', labelKey: 'settings.sandbox' },
])

/** Keys selected with computed access (`settings.*`) — exported for i18n tests. */
export const SETTINGS_I18N_KEYS = Object.freeze([
  'settings.title',
  'settings.subtitle',
  'settings.version',
  'settings.storageRoot',
  'settings.timeZone',
  'settings.maxRounds',
  'settings.inboxQueueSize',
  'settings.sandbox',
  'settings.sandbox.bwrap',
  'settings.sandbox.unavailable',
  'settings.sandboxWarning',
  'settings.refresh',
  'settings.loading',
  'settings.error',
  'settings.retry',
  'settings.docs',
  'settings.readOnly',
])

/**
 * Normalize the sandbox enum and expose its localized key/tone.
 *
 * @param {{ sandbox?: unknown } | string | null | undefined} info
 * @returns {{ code: 'bwrap' | 'unavailable', key: 'settings.sandbox.bwrap' | 'settings.sandbox.unavailable', tone: 'success' | 'warning', warning: boolean }}
 */
export function sandboxMeta(info) {
  const status = typeof info === 'string' ? info : info?.sandbox
  return status === 'bwrap'
    ? { code: 'bwrap', key: 'settings.sandbox.bwrap', tone: 'success', warning: false }
    : { code: 'unavailable', key: 'settings.sandbox.unavailable', tone: 'warning', warning: true }
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function textValue(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : DASH
}

/**
 * Format one `RuntimeInfo` field; missing/invalid values become the em dash.
 *
 * @param {string} key
 * @param {unknown} value
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @param {'zh' | 'en'} [locale]
 * @returns {string}
 */
export function runtimeValue(key, value, t, locale = 'zh') {
  switch (key) {
    case 'version':
    case 'storageRoot':
    case 'timeZone':
      return textValue(value)
    case 'maxRounds':
    case 'inboxQueueSize':
      return typeof value === 'number' && Number.isFinite(value)
        ? formatCount(value, locale)
        : DASH
    case 'sandbox':
      return typeof value === 'string' ? t(sandboxMeta({ sandbox: value }).key) : DASH
    default:
      return DASH
  }
}

/**
 * Project `runtimeInfo()` onto ordered `{ key, label, value, tone }` rows.
 *
 * Unknown fields in the payload are ignored; missing ones render `—`.
 *
 * @param {unknown} runtimeInfo
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @param {'zh' | 'en'} [locale]
 * @returns {Array<{ key: string, label: string, value: string, tone: 'default' | 'success' | 'warning' }>}
 */
export function runtimeRows(runtimeInfo, t, locale = 'zh') {
  const info = runtimeInfo !== null && typeof runtimeInfo === 'object'
    ? /** @type {Record<string, unknown>} */ (runtimeInfo)
    : {}
  return RUNTIME_FIELDS.map((field) => {
    const sandbox = field.key === 'sandbox' && typeof info.sandbox === 'string'
      ? sandboxMeta(info)
      : null
    return {
      key: field.key,
      label: t(field.labelKey),
      value: runtimeValue(field.key, info[field.key], t, locale),
      tone: sandbox === null ? 'default' : sandbox.tone,
    }
  })
}
