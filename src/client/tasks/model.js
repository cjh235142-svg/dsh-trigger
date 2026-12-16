/**
 * P4 task form model — pure conversions between `TaskDetailView`, the local
 * `FormState`, `TaskSpec` (create) and `TaskPatch` (update).
 *
 * Everything here is framework-free and side-effect-free so the trigger
 * kinds and five action kinds can be unit-tested without React or a DOM. The
 * shapes follow `docs/frontend/前后端接口契约.md` §3.6 exactly; unknown or
 * UI-only fields never reach the Remote call.
 *
 * FormState (all numeric inputs are strings so `<input type="number">` keeps
 * the "empty means unset" distinction):
 *
 * ```js
 * {
 *   scope, sessionId, taskId?,
 *   triggerType, atMode: 'absolute' | 'relative',
 *   trigger: {
 *     at, relativeMs, delayMs, intervalMs, jitterMs, expression,
 *     eventsText, name, command, cwd, url, timeoutMs, maxBytes, condition,
 *     once, burstEnabled, burstIntervalMs, burstWindowMs,
 *     randomKind, randomMinMs, randomMaxMs, randomMeanMs, randomStddevMs,
 *   },
 *   name, available, eventsText, filter, actions,
 *   delayMs, maxPerDay, maxTotal, moreOpen,
 * }
 * ```
 */

import { formatDuration, taskLabel } from '../shared/format.js'

const MIN_TRIGGER_MS = 1000
const MIN_TASK_DELAY_MS = 1000
const MIN_RELATIVE_MS = 1
const MAX_INTERVAL_MS = 24 * 60 * 60 * 1000
const MAX_AFTER_MS = 365 * 24 * 60 * 60 * 1000
// 与 src/trigger-keyword/config.js 的 KEYWORD_MAX_COUNT/KEYWORD_MAX_LENGTH 保持一致。
const KEYWORD_MAX_COUNT = 32
const KEYWORD_MAX_LENGTH = 128
const KEYWORD_MAX_COOLDOWN_TURNS = 1000

/** Trigger kinds accepted by the frozen contract (§3.6). */
export const TRIGGER_TYPES = Object.freeze([
  'at',
  'after',
  'periodic',
  'cron',
  'event',
  'variable',
  'keyword',
  'shell',
  'web',
])

/**
 * Action-sugar kinds offered by the client visual editor.
 *
 * `storeKey` is client-side sugar: it serializes to an `expression` action
 * (`storeKey("key", value)`) before it reaches the Host contract (§3.6).
 */
export const ACTION_KINDS = Object.freeze([
  'sendPrompt',
  'sendEvent',
  'sentEventPool',
  'setVar',
  'storeKey',
  'expression',
])

/** Sort keys offered by the task list. */
export const SORT_KEYS = Object.freeze(['nextAt', 'name', 'type'])

/** Status filter values offered by the task list. */
export const STATUS_VALUES = Object.freeze(['all', 'available', 'paused'])

/** Summary truncation for shell commands / web URLs. */
const SUMMARY_LIMIT = 80

/** Action source truncation in the detail pane. */
const ACTION_LIMIT = 120

/* ------------------------------------------------------------- utilities */

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Preserve the exact input string (no trim). Used for fields whose surrounding
 * whitespace is user data (`name`, shell `command`): emptiness is still decided
 * with `.trim()`, but a non-empty value is submitted verbatim (P4 audit fix).
 *
 * @param {unknown} value
 * @returns {string}
 */
function rawText(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function inputText(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

/**
 * Integer input → number; empty/NaN/fractional values are omitted (`undefined`).
 *
 * @param {unknown} value
 * @returns {number | undefined}
 */
function optionalInteger(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const source = value.trim()
  if (source === '' || !/^[+-]?\d+$/.test(source)) return undefined
  const number = Number(source)
  return Number.isSafeInteger(number) ? number : undefined
}

/**
 * Parse one numeric input for validation.
 *
 * @param {unknown} value
 * @param {{ min?: number, max?: number }} [bounds]
 * @returns {{ status: 'empty' | 'number' | 'integer' | 'range' | 'ok', value?: number }}
 */
function parseInteger(value, bounds = {}) {
  if (value === undefined || value === null) return { status: 'empty' }
  const source = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (source === '') return { status: 'empty' }
  if (!/^[+-]?(?:\d+|\d*\.\d+)$/.test(source)) return { status: 'number' }
  const number = Number(source)
  if (!Number.isFinite(number)) return { status: 'number' }
  if (!Number.isInteger(number)) return { status: 'integer' }
  if (bounds.min !== undefined && number < bounds.min) return { status: 'range' }
  if (bounds.max !== undefined && number > bounds.max) return { status: 'range' }
  return { status: 'ok', value: number }
}

/**
 * Split a textarea into trimmed, non-empty lines.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function lines(value) {
  if (typeof value !== 'string') return []
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

/**
 * @param {string} source
 * @param {number} limit
 * @returns {string}
 */
function truncate(source, limit) {
  if (source.length <= limit) return source
  return `${source.slice(0, Math.max(0, limit - 1))}…`
}

/**
 * `YYYY-MM-DDTHH:mm` → `YYYY-MM-DDTHH:mm:ss` (the Host's local wall-clock).
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeLocalAt(value) {
  const source = text(value)
  if (source === '') return ''
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(source)
  if (match === null) return source
  return `${match[1]}T${match[2]}:${match[3]}:${match[4] ?? '00'}`
}

/**
 * Local epoch ms → `YYYY-MM-DDTHH:mm:ss` (used only when a detail lacks a
 * canonical `at` but still has a next run).
 *
 * @param {number} ms
 * @returns {string}
 */
function localAtFromMs(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return ''
  const date = new Date(ms)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * @param {string} value
 * @returns {boolean}
 */
function isValidVarName(value) {
  if (typeof value !== 'string' || value === '') return false
  if (!/^[A-Za-z_][0-9A-Za-z._]*$/.test(value)) return false
  return !value.endsWith('.') && !value.includes('..')
}

/**
 * KV key segment (B22): same grammar as a bare variable name, no scope prefix
 * (the UI writes to the task's own scope), ≤128 UTF-8 bytes.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isValidKvKey(value) {
  if (typeof value !== 'string' || value === '' || value.length > 128) return false
  if (value.includes('/')) return false
  return isValidVarName(value)
}

/**
 * Assignment targets accept a bare variable name or `<scope>/<name>` (B01
 * renders the scoped form as `${scope/name}`); `:` is rejected.
 *
 * @param {string} value
 * @returns {boolean}
 */
function isValidAssignTarget(value) {
  if (!value.includes('/')) return isValidVarName(value)
  if (value.includes(':')) return false
  const slash = value.indexOf('/')
  const scope = value.slice(0, slash)
  const name = value.slice(slash + 1)
  return /^[A-Za-z0-9_][0-9A-Za-z_.-]*$/.test(scope) && isValidVarName(name)
}

/**
 * Mirror of the Host's trigger-event-name rules (bare name, bare `var:name`,
 * or `<scope>/<name>`; `sys/var:` is rejected).
 *
 * @param {string} value
 * @returns {boolean}
 */
function isValidEventName(value) {
  if (typeof value !== 'string' || value === '' || /\s/.test(value)) return false
  if (!value.includes('/')) {
    if (value.startsWith('var:')) return isValidVarName(value.slice(4))
    return isValidVarName(value)
  }
  const slash = value.indexOf('/')
  const scope = value.slice(0, slash)
  const remainder = value.slice(slash + 1)
  if (remainder.includes('/')) return false
  if (!/^[A-Za-z0-9_][0-9A-Za-z_.-]*$/.test(scope)) return false
  if (remainder.startsWith('var:')) return scope !== 'sys' && isValidVarName(remainder.slice(4))
  return isValidVarName(remainder)
}

/**
 * @param {string} value
 * @returns {boolean}
 */
function isValidLocalAt(value) {
  // unix 秒时间戳（纯数字）由 Host 解析；客户端只做形状放行。
  if (/^\d+$/.test(value)) {
    const seconds = Number(value)
    return Number.isSafeInteger(seconds) && seconds > 0
  }
  let source = value.trim()
  // 可选时区后缀（Z / ±HH[:MM]）
  const offset = /(Z|z|[+-]\d{2}(?::?\d{2})?)$/.exec(source)
  if (offset !== null && /[T ]|\d{2}:\d{2}/.test(source.slice(0, -offset[0].length).trim())) {
    source = source.slice(0, -offset[0].length).trim()
  }
  const sep = source.search(/[Tt ]/)
  let datePart = source
  let timePart = ''
  if (sep !== -1) {
    datePart = source.slice(0, sep).trim()
    timePart = source.slice(sep + 1).trim()
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) && /^\d{2}/.test(datePart)) {
    timePart = datePart
    datePart = ''
  }
  if (datePart === '' && timePart === '') return false
  if (datePart !== '') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart)
    if (match === null) return false
    const [, year, month, day] = match.map(Number)
    if (month < 1 || month > 12 || day < 1 || day > 31) return false
    const probe = new Date(year, month - 1, day, 12, 0, 0, 0)
    if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) return false
  }
  if (timePart !== '') {
    const match = /^(\d{2})(?::(\d{2}))?(?::(\d{2}))?$/.exec(timePart)
    if (match === null) return false
    const [, hour, minute, second] = match.map(Number)
    const mm = match[2] === undefined ? 0 : minute
    const ss = match[3] === undefined ? 0 : second
    if (hour > 23 || mm > 59 || ss > 59) return false
    return true
  }
  return true
}

/**
 * @param {string} value
 * @returns {boolean}
 */
function isValidHttpUrl(value) {
  if (!/^https?:\/\//i.test(value)) return false
  try {
    const url = new URL(value)
    return url.hostname !== ''
  } catch {
    return false
  }
}

/* -------------------------------------------------------------- actions */

/**
 * Editable default for one action kind (numeric fields stay strings).
 *
 * @param {string} kind
 * @returns {Record<string, any>}
 */
export function defaultAction(kind) {
  switch (kind) {
    case 'sendEvent':
      return { kind: 'sendEvent', event: '' }
    case 'sentEventPool':
      return { kind: 'sentEventPool', pool: '', count: '' }
    case 'setVar':
      return { kind: 'setVar', name: '', expression: '' }
    case 'storeKey':
      return { kind: 'storeKey', key: '', expression: '' }
    case 'expression':
      return { kind: 'expression', source: '' }
    case 'sendPrompt':
    default:
      return { kind: 'sendPrompt', prompt: '' }
  }
}

/**
 * @param {unknown} actions
 * @param {string} [kind]
 * @returns {Array<Record<string, any>>}
 */
export function addAction(actions, kind = 'sendPrompt') {
  const base = Array.isArray(actions) ? actions : []
  return [...base, defaultAction(kind)]
}

/**
 * @param {unknown} actions
 * @param {number} index
 * @returns {Array<Record<string, any>>}
 */
export function removeAction(actions, index) {
  const base = Array.isArray(actions) ? actions : []
  if (!Number.isInteger(index) || index < 0 || index >= base.length) return [...base]
  return base.filter((_, position) => position !== index)
}

/**
 * Move one action by `delta` positions (clamped); never mutates the input.
 *
 * @param {unknown} actions
 * @param {number} index
 * @param {number} delta
 * @returns {Array<Record<string, any>>}
 */
export function moveAction(actions, index, delta) {
  const base = Array.isArray(actions) ? actions : []
  if (!Number.isInteger(index) || index < 0 || index >= base.length) return [...base]
  const target = Math.max(0, Math.min(base.length - 1, index + (Number.isInteger(delta) ? delta : 0)))
  if (target === index) return [...base]
  const next = [...base]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)
  return next
}

/**
 * @param {unknown} actions
 * @param {number} index
 * @param {Record<string, any>} patch
 * @returns {Array<Record<string, any>>}
 */
export function updateAction(actions, index, patch) {
  const base = Array.isArray(actions) ? actions : []
  if (!Number.isInteger(index) || index < 0 || index >= base.length || !isPlainObject(patch)) {
    return [...base]
  }
  return base.map((action, position) => (
    position === index ? { ...action, ...patch } : action
  ))
}

/**
 * Serialize an editable action list into contract `ActionSpec[]`.
 *
 * Empty templates/identifiers are dropped instead of being sent as invalid
 * actions; the client validation surfaces them to the user first.
 *
 * @param {unknown} actions
 * @returns {Array<Record<string, any>>}
 */
export function serializeActions(actions) {
  if (!Array.isArray(actions)) return []
  /** @type {Array<Record<string, any>>} */
  const result = []
  for (const action of actions) {
    if (!isPlainObject(action)) continue
    switch (action.kind) {
      case 'sendPrompt': {
        if (text(action.prompt ?? action.template) === '') break
        result.push({ kind: 'sendPrompt', prompt: action.prompt ?? action.template })
        break
      }
      case 'sendEvent': {
        const event = text(action.event)
        if (event === '') break
        result.push({ kind: 'sendEvent', event })
        break
      }
      case 'sentEventPool': {
        const pool = text(action.pool)
        if (pool === '') break
        const count = optionalInteger(action.count)
        if (count !== undefined && count > 0) {
          result.push({ kind: 'sentEventPool', pool, count })
        } else {
          result.push({ kind: 'sentEventPool', pool })
        }
        break
      }
      case 'setVar': {
        const name = text(action.name)
        if (!isValidAssignTarget(name)) break
        if (typeof action.expression !== 'string' || text(action.expression) === '') break
        result.push({ kind: 'setVar', name, expression: action.expression })
        break
      }
      case 'storeKey': {
        // 客户端糖：Host 契约没有 storeKey kind，保存前展开成表达式动作。
        const key = text(action.key)
        if (!isValidKvKey(key)) break
        if (typeof action.expression !== 'string' || text(action.expression) === '') break
        result.push({
          kind: 'expression',
          source: `storeKey(${JSON.stringify(key)}, ${action.expression})`,
        })
        break
      }
      case 'expression': {
        if (typeof action.source !== 'string' || text(action.source) === '') break
        result.push({ kind: 'expression', source: action.source })
        break
      }
      default:
        break
    }
  }
  return result
}

/* ------------------------------------------------------------ form state */

/**
 * @returns {Record<string, any>}
 */
function emptyTrigger() {
  return {
    at: '',
    relativeMs: '',
    delayMs: '',
    intervalMs: '',
    jitterMs: '',
    expression: '',
    eventsText: '',
    name: '',
    keywordsText: '',
    keywordSource: 'both',
    caseSensitive: false,
    cooldownTurns: '',
    command: '',
    cwd: '',
    url: '',
    timeoutMs: '',
    maxBytes: '',
    condition: '',
    once: false,
    burstEnabled: false,
    burstIntervalMs: '',
    burstWindowMs: '',
    randomKind: '',
    randomMinMs: '',
    randomMaxMs: '',
    randomMeanMs: '',
    randomStddevMs: '',
  }
}

/**
 * A blank create form for the given scope.
 *
 * @param {{ scope?: 'session' | 'global', sessionId?: string | null }} [options]
 * @returns {Record<string, any>}
 */
export function emptyForm(options = {}) {
  const sessionId = typeof options.sessionId === 'string' && options.sessionId !== ''
    ? options.sessionId
    : null
  const scope = options.scope === 'session' && sessionId !== null ? 'session' : 'global'
  return {
    scope,
    sessionId: scope === 'session' ? sessionId : null,
    triggerType: 'after',
    atMode: 'absolute',
    trigger: { ...emptyTrigger(), delayMs: '60000' },
    name: '',
    available: true,
    deliveryHint: true,
    eventsText: '',
    filter: '',
    actions: [],
    delayMs: '',
    maxPerDay: '',
    maxTotal: '',
    moreOpen: false,
  }
}

/**
 * Rebuild the edit form from a `TaskDetailView`.
 *
 * Action configuration is intentionally read-only here: the Host stores an
 * expression source and never translates it back into sugar (contract §3.6), so
 * the form keeps the whole source as a single `expression` action (D-P4-2).
 *
 * @param {Record<string, any> | null | undefined} detail
 * @returns {Record<string, any>}
 */
export function formFromDetail(detail) {
  const source = isPlainObject(detail) ? detail : {}
  const sessionId = typeof source.sessionId === 'string' && source.sessionId !== ''
    ? source.sessionId
    : null
  const scope = sessionId === null ? 'global' : 'session'
  const triggerType = TRIGGER_TYPES.includes(source.triggerType) ? source.triggerType : 'after'
  const config = isPlainObject(source.triggerConfig) ? source.triggerConfig : {}
  const trigger = emptyTrigger()

  switch (triggerType) {
    case 'at':
      trigger.at = typeof config.at === 'string' && config.at !== ''
        ? config.at
        : localAtFromMs(source.nextAt)
      break
    case 'after':
      trigger.delayMs = inputText(config.delayMs ?? source.delayConfig?.delayMs)
      break
    case 'periodic': {
      trigger.intervalMs = inputText(config.intervalMs)
      if (config.jitterMs !== undefined && config.jitterMs !== null) {
        trigger.jitterMs = inputText(config.jitterMs)
      }
      const random = isPlainObject(config.random) ? config.random : null
      if (random !== null && typeof random.kind === 'string') {
        trigger.randomKind = random.kind
        trigger.randomMinMs = inputText(random.minMs)
        trigger.randomMaxMs = inputText(random.maxMs)
        trigger.randomMeanMs = inputText(random.meanMs)
        trigger.randomStddevMs = inputText(random.stddevMs)
      }
      break
    }
    case 'cron':
      trigger.expression = typeof config.expression === 'string' ? config.expression : ''
      break
    case 'event': {
      const events = Array.isArray(config.events)
        ? config.events
        : Array.isArray(source.triggerEvents) ? source.triggerEvents : []
      trigger.eventsText = events.filter((event) => typeof event === 'string').join('\n')
      break
    }
    case 'variable':
      trigger.name = typeof config.name === 'string' ? config.name : ''
      break
    case 'keyword': {
      const keywords = Array.isArray(config.keywords) ? config.keywords : []
      trigger.keywordsText = keywords
        .filter((keyword) => typeof keyword === 'string')
        .join('\n')
      trigger.keywordSource =
        config.source === 'user' || config.source === 'assistant' || config.source === 'both'
          ? config.source
          : 'both'
      trigger.caseSensitive = config.caseSensitive === true
      trigger.cooldownTurns = inputText(config.cooldownTurns)
      break
    }
    case 'shell':
    case 'web': {
      trigger.command = typeof config.command === 'string' ? config.command : ''
      trigger.cwd = typeof config.cwd === 'string' ? config.cwd : ''
      trigger.url = typeof config.url === 'string' ? config.url : ''
      trigger.intervalMs = inputText(config.intervalMs)
      trigger.timeoutMs = inputText(config.timeoutMs)
      trigger.maxBytes = inputText(config.maxBytes)
      trigger.condition = typeof config.condition === 'string' ? config.condition : ''
      trigger.once = config.once === true
      const burst = isPlainObject(config.burst) ? config.burst : null
      trigger.burstEnabled = burst !== null
      if (burst !== null) {
        trigger.burstIntervalMs = inputText(burst.intervalMs)
        trigger.burstWindowMs = inputText(burst.windowMs)
      }
      break
    }
    default:
      break
  }

  const actionConfig = source.actionConfig
  const eventText = Array.isArray(source.triggerEvents)
    ? source.triggerEvents.filter((event) => typeof event === 'string').join('\n')
    : ''

  return {
    scope,
    sessionId,
    taskId: typeof source.taskId === 'string' ? source.taskId : undefined,
    triggerType,
    atMode: 'absolute',
    trigger,
    name: typeof source.name === 'string' ? source.name : '',
    available: source.available !== false,
    deliveryHint: source.deliveryHint !== false,
    eventsText: eventText,
    filter: typeof source.filterConfig === 'string' ? source.filterConfig : '',
    actions: typeof actionConfig === 'string' && actionConfig.trim() !== ''
      ? [{ kind: 'expression', source: actionConfig }]
      : [],
    delayMs: inputText(source.delayConfig?.delayMs),
    maxPerDay: inputText(source.limitConfig?.maxPerDay),
    maxTotal: inputText(source.limitConfig?.maxTotal),
    moreOpen: false,
  }
}

/* ------------------------------------------------------------- spec build */

/**
 * @param {Record<string, any>} trigger
 * @returns {Record<string, any> | undefined}
 */
function buildRandomSpec(trigger) {
  switch (trigger.randomKind) {
    case 'uniform': {
      const minMs = optionalInteger(trigger.randomMinMs)
      const maxMs = optionalInteger(trigger.randomMaxMs)
      if (minMs === undefined || maxMs === undefined) return undefined
      return { kind: 'uniform', minMs, maxMs }
    }
    case 'normal': {
      const meanMs = optionalInteger(trigger.randomMeanMs)
      const stddevMs = optionalInteger(trigger.randomStddevMs)
      if (meanMs === undefined || stddevMs === undefined) return undefined
      return { kind: 'normal', meanMs, stddevMs }
    }
    case 'exponential': {
      const meanMs = optionalInteger(trigger.randomMeanMs)
      if (meanMs === undefined) return undefined
      return { kind: 'exponential', meanMs }
    }
    default:
      return undefined
  }
}

/**
 * @param {Record<string, any>} trigger
 * @returns {Record<string, any> | undefined}
 */
function buildBurst(trigger) {
  if (trigger.burstEnabled !== true) return undefined
  const intervalMs = optionalInteger(trigger.burstIntervalMs)
  const windowMs = optionalInteger(trigger.burstWindowMs)
  if (intervalMs === undefined && windowMs === undefined) return undefined
  /** @type {Record<string, number>} */
  const burst = {}
  if (intervalMs !== undefined) burst.intervalMs = intervalMs
  if (windowMs !== undefined) burst.windowMs = windowMs
  return burst
}

/**
 * Build the contract `TriggerSpec` for the selected type.
 *
 * Empty numeric inputs are omitted; validation reports the required ones.
 *
 * @param {Record<string, any>} form
 * @returns {Record<string, any>}
 */
function buildTrigger(form) {
  const type = form.triggerType
  const trigger = isPlainObject(form.trigger) ? form.trigger : {}
  switch (type) {
    case 'at': {
      if (form.atMode === 'relative') {
        const relativeMs = optionalInteger(trigger.relativeMs)
        return relativeMs === undefined ? { type: 'at' } : { type: 'at', relativeMs }
      }
      const at = normalizeLocalAt(trigger.at)
      return at === '' ? { type: 'at' } : { type: 'at', at }
    }
    case 'after': {
      const delayMs = optionalInteger(trigger.delayMs)
      return delayMs === undefined ? { type: 'after' } : { type: 'after', delayMs }
    }
    case 'periodic': {
      /** @type {Record<string, any>} */
      const spec = { type }
      const intervalMs = optionalInteger(trigger.intervalMs)
      if (intervalMs !== undefined) spec.intervalMs = intervalMs
      const jitterMs = optionalInteger(trigger.jitterMs)
      if (jitterMs !== undefined) spec.jitterMs = jitterMs
      const random = buildRandomSpec(trigger)
      if (random !== undefined) spec.random = random
      return spec
    }
    case 'cron':
      return { type: 'cron', expression: text(trigger.expression) }
    case 'event':
      return { type: 'event', events: lines(trigger.eventsText) }
    case 'variable':
      return { type: 'variable', name: text(trigger.name) }
    case 'keyword':
      return {
        type: 'keyword',
        keywords: lines(trigger.keywordsText),
        source: trigger.keywordSource === 'user' || trigger.keywordSource === 'assistant'
          ? trigger.keywordSource
          : 'both',
        caseSensitive: trigger.caseSensitive === true,
        ...(optionalInteger(trigger.cooldownTurns) === undefined
          ? {}
          : { cooldownTurns: optionalInteger(trigger.cooldownTurns) }),
      }
    case 'shell':
    case 'web': {
      /** @type {Record<string, any>} */
      const spec = { type }
      if (type === 'shell') {
        // Keep the command byte-for-byte: the Host runs it as-is and trimming
        // would silently change the user's input (P4 audit fix).
        const command = rawText(trigger.command)
        spec.command = command.trim() === '' ? '' : command
        const cwd = text(trigger.cwd)
        if (cwd !== '') spec.cwd = cwd
      } else {
        spec.url = text(trigger.url)
      }
      const intervalMs = optionalInteger(trigger.intervalMs)
      if (intervalMs !== undefined) spec.intervalMs = intervalMs
      const timeoutMs = optionalInteger(trigger.timeoutMs)
      if (timeoutMs !== undefined) spec.timeoutMs = timeoutMs
      if (type === 'web') {
        const maxBytes = optionalInteger(trigger.maxBytes)
        if (maxBytes !== undefined) spec.maxBytes = maxBytes
      }
      const condition = text(trigger.condition)
      if (condition !== '') spec.condition = condition
      if (trigger.once === true) spec.once = true
      const burst = buildBurst(trigger)
      if (burst !== undefined) spec.burst = burst
      return spec
    }
    default:
      return { type }
  }
}

/**
 * Build the create/update `TaskSpec` from the form.
 *
 * @param {Record<string, any>} form
 * @returns {Record<string, any>}
 */
export function buildSpec(form) {
  const source = isPlainObject(form) ? form : {}
  /** @type {Record<string, any>} */
  const spec = { trigger: buildTrigger(source) }

  spec.available = source.available !== false
  spec.deliveryHint = source.deliveryHint !== false
  // Preserve the user's name verbatim (including leading/trailing spaces); only
  // the emptiness check uses `.trim()`, so an all-whitespace name is omitted.
  const name = rawText(source.name)
  if (name.trim() !== '') spec.name = name
  const events = lines(source.eventsText)
  if (events.length > 0) spec.events = events
  spec.filter = text(source.filter) === '' ? null : text(source.filter)
  spec.actions = serializeActions(source.actions)
  const delayMs = optionalInteger(source.delayMs)
  if (delayMs !== undefined) spec.delayMs = delayMs
  const maxPerDay = optionalInteger(source.maxPerDay)
  if (maxPerDay !== undefined) spec.maxPerDay = maxPerDay
  const maxTotal = optionalInteger(source.maxTotal)
  if (maxTotal !== undefined) spec.maxTotal = maxTotal
  return spec
}

/**
 * Full-replacement patch for `updateTask` (contract §3.6, D-P4-3).
 *
 * Unlike `buildSpec`, clearable fields are always present: `null` clears
 * filter/delay/limits and `[]` clears actions/events. An empty name is omitted
 * because the Host rejects `name: null` and omitting it preserves the old one.
 *
 * @param {Record<string, any>} form
 * @param {Record<string, any>} [_original]
 * @returns {Record<string, any>}
 */
export function buildPatch(form, _original = undefined) {
  const source = isPlainObject(form) ? form : {}
  const spec = buildSpec(source)
  /** @type {Record<string, any>} */
  const patch = {
    available: spec.available,
    trigger: spec.trigger,
    events: lines(source.eventsText),
    filter: text(source.filter) === '' ? null : text(source.filter),
    actions: spec.actions,
    delayMs: optionalInteger(source.delayMs) ?? null,
    maxPerDay: optionalInteger(source.maxPerDay) ?? null,
    maxTotal: optionalInteger(source.maxTotal) ?? null,
    deliveryHint: source.deliveryHint !== false,
  }
  if (typeof spec.name === 'string') patch.name = spec.name
  return patch
}

/* ----------------------------------------------------------------- dirty */

/** Form fields compared by `isFormDirty` (UI-only `moreOpen` is excluded). */
const DIRTY_FORM_FIELDS = Object.freeze([
  'scope',
  'sessionId',
  'triggerType',
  'atMode',
  'name',
  'available',
  'deliveryHint',
  'eventsText',
  'filter',
  'delayMs',
  'maxPerDay',
  'maxTotal',
])

/** Trigger fields compared by `isFormDirty` (covers all trigger branches). */
const DIRTY_TRIGGER_FIELDS = Object.freeze([
  'at',
  'relativeMs',
  'delayMs',
  'intervalMs',
  'jitterMs',
  'expression',
  'eventsText',
  'name',
  'keywordsText',
  'keywordSource',
  'caseSensitive',
  'cooldownTurns',
  'command',
  'cwd',
  'url',
  'timeoutMs',
  'maxBytes',
  'condition',
  'burstEnabled',
  'burstIntervalMs',
  'burstWindowMs',
  'randomKind',
  'randomMinMs',
  'randomMaxMs',
  'randomMeanMs',
  'randomStddevMs',
  'once',
])

/**
 * @param {unknown} value
 * @returns {string | number | boolean}
 */
function comparableScalar(value) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  return JSON.stringify(value)
}

/**
 * Canonical, JSON-serializable projection of the editable form state. Two forms
 * are "the same" when this projection matches, so reverting a field to its
 * initial value clears the dirty flag again (P4 audit fix).
 *
 * @param {unknown} form
 * @returns {Record<string, any>}
 */
function comparableForm(form) {
  const source = isPlainObject(form) ? form : {}
  const trigger = isPlainObject(source.trigger) ? source.trigger : {}
  /** @type {Record<string, any>} */
  const comparableTrigger = {}
  for (const key of DIRTY_TRIGGER_FIELDS) {
    comparableTrigger[key] = key === 'burstEnabled' || key === 'once'
      ? trigger[key] === true
      : comparableScalar(trigger[key])
  }
  /** @type {Record<string, any>} */
  const comparable = {
    trigger: comparableTrigger,
    actions: Array.isArray(source.actions)
      ? source.actions.map((action) => {
          if (!isPlainObject(action)) return action
          /** @type {Record<string, any>} */
          const copy = {}
          for (const key of Object.keys(action)) copy[key] = comparableScalar(action[key])
          return copy
        })
      : [],
  }
  for (const key of DIRTY_FORM_FIELDS) {
    comparable[key] = key === 'available'
      ? source.available !== false
      : comparableScalar(source[key])
  }
  return comparable
}

/**
 * Whether the form differs from its initial value. `moreOpen` (an expand/collapse
 * UI toggle) never counts as an edit.
 *
 * @param {unknown} form
 * @param {unknown} initial
 * @returns {boolean}
 */
export function isFormDirty(form, initial) {
  return JSON.stringify(comparableForm(form)) !== JSON.stringify(comparableForm(initial))
}

/**
 * Locale key for a failed `openTaskDetail` call: `false` means the Shell had no
 * on-screen session or no right sidebar to open the tab in.
 *
 * @param {unknown} opened
 * @returns {string | null}
 */
export function openFailureKey(opened) {
  return opened === false ? 'tasks.openFailed' : null
}

/* -------------------------------------------------------------- validate */

/**
 * @param {Record<string, string>} errors
 * @param {string} field
 * @param {string} key
 */
function fail(errors, field, key) {
  if (!Object.prototype.hasOwnProperty.call(errors, field)) errors[field] = key
}

/**
 * Validate one optional positive integer form field.
 *
 * @param {Record<string, string>} errors
 * @param {unknown} value
 * @param {string} field
 * @param {{ min?: number, max?: number }} [bounds]
 */
function validateOptionalInteger(errors, value, field, bounds = {}) {
  const parsed = parseInteger(value, bounds)
  if (parsed.status === 'empty') return
  if (parsed.status === 'number') fail(errors, field, 'validation.number')
  else if (parsed.status === 'integer') fail(errors, field, 'validation.integer')
  else if (parsed.status === 'range') fail(errors, field, 'validation.range')
}

/**
 * Required integer with the same range reporting.
 *
 * @param {Record<string, string>} errors
 * @param {unknown} value
 * @param {string} field
 * @param {{ min?: number, max?: number }} [bounds]
 */
function validateRequiredInteger(errors, value, field, bounds = {}) {
  const parsed = parseInteger(value, bounds)
  if (parsed.status === 'empty') fail(errors, field, 'validation.required')
  else if (parsed.status === 'number') fail(errors, field, 'validation.number')
  else if (parsed.status === 'integer') fail(errors, field, 'validation.integer')
  else if (parsed.status === 'range') fail(errors, field, 'validation.range')
}

/**
 * Client-side minimum validation (D-P4-5: "obvious" errors only; the Host
 * remains authoritative).
 *
 * @param {Record<string, any>} form
 * @returns {{ ok: boolean, errors: Record<string, string> }}
 */
export function validateForm(form) {
  const source = isPlainObject(form) ? form : {}
  const trigger = isPlainObject(source.trigger) ? source.trigger : {}
  /** @type {Record<string, string>} */
  const errors = {}

  if (!TRIGGER_TYPES.includes(source.triggerType)) fail(errors, 'triggerType', 'validation.triggerType')
  if (source.scope === 'global' && source.triggerType === 'keyword') {
    fail(errors, 'triggerType', 'validation.keywordGlobal')
  }
  if (source.filter !== undefined && source.filter !== null && typeof source.filter !== 'string') {
    fail(errors, 'filter', 'validation.filter')
  }
  // Task-level delay: contract §3.6 says 1s–24h and B15 clamps to ≥1000ms.
  validateOptionalInteger(errors, source.delayMs, 'delayMs', { min: MIN_TASK_DELAY_MS, max: MAX_INTERVAL_MS })
  validateOptionalInteger(errors, source.maxPerDay, 'maxPerDay', { min: 1 })
  validateOptionalInteger(errors, source.maxTotal, 'maxTotal', { min: 1 })

  // The Host ignores task-level events for event/variable triggers (they own
  // their event list), so do not surface an unreachable field error.
  if (source.triggerType !== 'event' && source.triggerType !== 'variable') {
    for (const event of lines(source.eventsText)) {
      if (!isValidEventName(event)) fail(errors, 'events', 'validation.events')
    }
  }

  if (!Array.isArray(source.actions)) {
    fail(errors, 'actions', 'validation.actions')
  } else {
    for (const action of source.actions) {
      if (!validateAction(action)) {
        fail(errors, 'actions', 'validation.actions')
        break
      }
      if (source.scope === 'global' && action.kind === 'sendPrompt') {
        fail(errors, 'actions', 'validation.globalSendPrompt')
        break
      }
    }
    // A task with no action does nothing when it triggers, so the form requires
    // at least one *serializable* action (empty drafts do not count). This is a
    // pure UI constraint: the Host still accepts an empty `actions` array
    // (contract §3.6) and model tools are unaffected.
    if (serializeActions(source.actions).length === 0) {
      fail(errors, 'actions', 'validation.actionsRequired')
    }
  }

  switch (source.triggerType) {
    case 'at': {
      if (source.atMode === 'relative') {
        // Contract §3.6 accepts any positive-integer number of milliseconds;
        // B16/B11 round up to the next whole second.
        const parsed = parseInteger(trigger.relativeMs, { min: MIN_RELATIVE_MS })
        if (parsed.status === 'empty') fail(errors, 'trigger.relativeMs', 'validation.required')
        else if (parsed.status === 'number') fail(errors, 'trigger.relativeMs', 'validation.number')
        else if (parsed.status === 'integer') fail(errors, 'trigger.relativeMs', 'validation.integer')
        else if (parsed.status === 'range') fail(errors, 'trigger.relativeMs', 'validation.relativeRange')
      } else {
        const at = normalizeLocalAt(trigger.at)
        if (at === '') fail(errors, 'trigger.at', 'validation.required')
        else if (!isValidLocalAt(at)) fail(errors, 'trigger.at', 'validation.at')
      }
      break
    }
    case 'after':
      validateRequiredInteger(errors, trigger.delayMs, 'trigger.delayMs', { min: MIN_TRIGGER_MS, max: MAX_AFTER_MS })
      break
    case 'periodic':
    case 'random': {
      validateRequiredInteger(errors, trigger.intervalMs, 'trigger.intervalMs', {
        min: MIN_TRIGGER_MS,
        max: MAX_INTERVAL_MS,
      })
      const interval = parseInteger(trigger.intervalMs)
      const jitter = parseInteger(trigger.jitterMs, { min: 0 })
      if (jitter.status === 'number' || jitter.status === 'integer' || jitter.status === 'range') {
        fail(errors, 'trigger.jitterMs', 'validation.jitter')
      } else if (jitter.status === 'ok' && interval.status === 'ok' && jitter.value > interval.value) {
        fail(errors, 'trigger.jitterMs', 'validation.jitter')
      }
      if (source.triggerType === 'random' || (typeof trigger.randomKind === 'string' && trigger.randomKind !== '')) {
        validateRandom(trigger, errors)
      }
      break
    }
    case 'cron': {
      const expression = text(trigger.expression)
      if (expression === '') fail(errors, 'trigger.expression', 'validation.required')
      else if (expression.split(/\s+/).length !== 5) fail(errors, 'trigger.expression', 'validation.cron')
      break
    }
    case 'event': {
      const events = lines(trigger.eventsText)
      if (events.length === 0) fail(errors, 'trigger.events', 'validation.events')
      else if (events.some((event) => !isValidEventName(event))) {
        fail(errors, 'trigger.events', 'validation.events')
      }
      break
    }
    case 'variable':
      if (!isValidVarName(text(trigger.name))) fail(errors, 'trigger.name', 'validation.varName')
      break
    case 'keyword': {
      const keywords = lines(trigger.keywordsText)
      if (keywords.length === 0) {
        fail(errors, 'trigger.keywords', 'validation.keywords')
      } else if (keywords.length > KEYWORD_MAX_COUNT) {
        fail(errors, 'trigger.keywords', 'validation.keywordsCount')
      } else if (keywords.some((keyword) => keyword.length > KEYWORD_MAX_LENGTH)) {
        fail(errors, 'trigger.keywords', 'validation.keywordLength')
      }
      if (
        trigger.keywordSource !== undefined
        && trigger.keywordSource !== 'both'
        && trigger.keywordSource !== 'user'
        && trigger.keywordSource !== 'assistant'
      ) {
        fail(errors, 'trigger.keywordSource', 'validation.keywordSource')
      }
      validateOptionalInteger(errors, trigger.cooldownTurns, 'trigger.cooldownTurns', {
        min: 0,
        max: KEYWORD_MAX_COOLDOWN_TURNS,
      })
      break
    }
    case 'shell':
      if (text(trigger.command) === '') fail(errors, 'trigger.command', 'validation.command')
      validateProbe(trigger, errors, 'shell')
      break
    case 'web':
      if (text(trigger.url) === '') fail(errors, 'trigger.url', 'validation.required')
      else if (!isValidHttpUrl(text(trigger.url))) fail(errors, 'trigger.url', 'validation.url')
      validateProbe(trigger, errors, 'web')
      break
    default:
      break
  }

  return { ok: Object.keys(errors).length === 0, errors }
}

/**
 * @param {Record<string, any>} trigger
 * @param {Record<string, string>} errors
 */
function validateRandom(trigger, errors) {
  const kind = trigger.randomKind
  if (kind !== 'uniform' && kind !== 'normal' && kind !== 'exponential') {
    fail(errors, 'trigger.randomKind', 'validation.randomKind')
    return
  }
  if (kind === 'uniform') {
    const min = parseInteger(trigger.randomMinMs, { min: 1 })
    const max = parseInteger(trigger.randomMaxMs, { min: 1 })
    if (min.status === 'empty') fail(errors, 'trigger.randomMinMs', 'validation.required')
    else if (min.status !== 'ok') fail(errors, 'trigger.randomMinMs', 'validation.randomRange')
    if (max.status === 'empty') fail(errors, 'trigger.randomMaxMs', 'validation.required')
    else if (max.status !== 'ok') fail(errors, 'trigger.randomMaxMs', 'validation.randomRange')
    if (min.status === 'ok' && max.status === 'ok' && min.value > max.value) {
      fail(errors, 'trigger.randomMinMs', 'validation.randomRange')
    }
  } else if (kind === 'normal') {
    const mean = parseInteger(trigger.randomMeanMs, { min: 1 })
    const stddev = parseInteger(trigger.randomStddevMs, { min: 0 })
    if (mean.status === 'empty') fail(errors, 'trigger.randomMeanMs', 'validation.required')
    else if (mean.status !== 'ok') fail(errors, 'trigger.randomMeanMs', 'validation.randomRange')
    if (stddev.status === 'empty') fail(errors, 'trigger.randomStddevMs', 'validation.required')
    else if (stddev.status !== 'ok') fail(errors, 'trigger.randomStddevMs', 'validation.randomRange')
  } else {
    const mean = parseInteger(trigger.randomMeanMs, { min: 1 })
    if (mean.status === 'empty') fail(errors, 'trigger.randomMeanMs', 'validation.required')
    else if (mean.status !== 'ok') fail(errors, 'trigger.randomMeanMs', 'validation.randomRange')
  }
}

/**
 * Probe fields shared by `shell`/`web`, plus the web-only `maxBytes`.
 *
 * `maxBytes` is only rendered (and therefore only correctable) in the web
 * branch; validating it unconditionally used to leave a hidden error behind
 * after switching web → shell (P4 audit fix).
 *
 * @param {Record<string, any>} trigger
 * @param {Record<string, string>} errors
 * @param {'shell' | 'web'} type
 */
function validateProbe(trigger, errors, type) {
  validateRequiredInteger(errors, trigger.intervalMs, 'trigger.intervalMs', {
    min: MIN_TRIGGER_MS,
    max: MAX_INTERVAL_MS,
  })
  validateOptionalInteger(errors, trigger.timeoutMs, 'trigger.timeoutMs', { min: 1 })
  if (type === 'web') {
    validateOptionalInteger(errors, trigger.maxBytes, 'trigger.maxBytes', { min: 1 })
  }
  if (trigger.burstEnabled === true) {
    const interval = parseInteger(trigger.burstIntervalMs, { min: 1 })
    const window = parseInteger(trigger.burstWindowMs, { min: 1 })
    if (interval.status !== 'empty' && interval.status !== 'ok') {
      fail(errors, 'trigger.burstIntervalMs', 'validation.burst')
    }
    if (window.status !== 'empty' && window.status !== 'ok') {
      fail(errors, 'trigger.burstWindowMs', 'validation.burst')
    }
  }
}

/**
 * @param {unknown} action
 * @returns {boolean}
 */
export function validateAction(action) {
  if (!isPlainObject(action)) return false
  switch (action.kind) {
    case 'sendPrompt':
      return typeof (action.prompt ?? action.template) === 'string' && (action.prompt ?? action.template).trim() !== ''
    case 'sendEvent':
      return typeof action.event === 'string' && action.event.trim() !== ''
    case 'sentEventPool': {
      if (typeof action.pool !== 'string' || action.pool.trim() === '') return false
      if (action.count === undefined || action.count === null || action.count === '') return true
      const parsed = parseInteger(action.count, { min: 1 })
      return parsed.status === 'ok'
    }
    case 'setVar':
      return isValidAssignTarget(text(action.name))
        && typeof action.expression === 'string'
        && action.expression.trim() !== ''
    case 'storeKey':
      return isValidKvKey(text(action.key))
        && typeof action.expression === 'string'
        && action.expression.trim() !== ''
    case 'expression':
      return typeof action.source === 'string' && action.source.trim() !== ''
    default:
      return false
  }
}

/* -------------------------------------------------------- filter and sort */

/**
 * Local-only filtering and stable sorting (D-P4-4). Never mutates `tasks`.
 *
 * @param {unknown} tasks
 * @param {{ types?: string[], status?: string, query?: string, sort?: string }} [filters]
 * @returns {Array<Record<string, any>>}
 */
export function filterSortTasks(tasks, filters = {}) {
  const list = Array.isArray(tasks) ? tasks : []
  const types = Array.isArray(filters.types) ? filters.types : []
  const status = STATUS_VALUES.includes(filters.status) ? filters.status : 'all'
  const query = typeof filters.query === 'string' ? filters.query.trim().toLowerCase() : ''
  const sort = SORT_KEYS.includes(filters.sort) ? filters.sort : 'nextAt'

  const filtered = list.filter((task) => {
    if (!isPlainObject(task)) return false
    if (types.length > 0 && !types.includes(task.triggerType)) return false
    if (status === 'available' && task.available !== true) return false
    if (status === 'paused' && task.available === true) return false
    if (query !== '') {
      const haystack = `${typeof task.name === 'string' ? task.name : ''} ${typeof task.taskId === 'string' ? task.taskId : ''}`.toLowerCase()
      if (!haystack.includes(query)) return false
    }
    return true
  })

  const decorated = filtered.map((task, index) => ({ task, index }))
  decorated.sort((left, right) => {
    const compared = compareTasks(left.task, right.task, sort)
    return compared !== 0 ? compared : left.index - right.index
  })
  return decorated.map((entry) => entry.task)
}

/**
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @param {string} sort
 * @returns {number}
 */
function compareTasks(a, b, sort) {
  if (sort === 'name') {
    const left = taskLabel(a).toLowerCase()
    const right = taskLabel(b).toLowerCase()
    if (left !== right) return left < right ? -1 : 1
    return 0
  }
  if (sort === 'type') {
    const left = typeof a.triggerType === 'string' ? a.triggerType : ''
    const right = typeof b.triggerType === 'string' ? b.triggerType : ''
    if (left !== right) return left < right ? -1 : 1
    return 0
  }
  const left = typeof a.nextAt === 'number' && Number.isFinite(a.nextAt) ? a.nextAt : null
  const right = typeof b.nextAt === 'number' && Number.isFinite(b.nextAt) ? b.nextAt : null
  if (left === null && right === null) return 0
  if (left === null) return 1
  if (right === null) return -1
  return left - right
}

/* ------------------------------------------------------------- summaries */

/**
 * Human-readable trigger description (one i18n key per trigger kind).
 *
 * @param {Record<string, any> | null | undefined} detail
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {string}
 */
export function triggerSummary(detail, t) {
  const source = isPlainObject(detail) ? detail : {}
  const config = isPlainObject(source.triggerConfig) ? source.triggerConfig : {}
  const translate = typeof t === 'function' ? t : (key) => key
  const type = source.triggerType

  switch (type) {
    case 'at': {
      const at = typeof config.at === 'string' && config.at !== ''
        ? config.at
        : localAtFromMs(source.nextAt)
      return translate('summary.at', { at: at === '' ? translate('common.none') : at.replace('T', ' ') })
    }
    case 'after': {
      const delayMs = typeof config.delayMs === 'number'
        ? config.delayMs
        : source.delayConfig?.delayMs
      return translate('summary.after', { duration: formatDuration(delayMs) })
    }
    case 'periodic': {
      const interval = formatDuration(config.intervalMs)
      const random = isPlainObject(config.random) ? config.random : null
      if (random !== null && typeof random.kind === 'string') {
        const kind = translate(`summary.randomKind.${random.kind}`)
        return translate('summary.random', { interval, kind })
      }
      if (typeof config.jitterMs === 'number' && config.jitterMs > 0) {
        return translate('summary.periodicJitter', {
          interval,
          jitter: formatDuration(config.jitterMs),
        })
      }
      return translate('summary.periodic', { interval })
    }
    case 'cron':
      return translate('summary.cron', { expression: typeof config.expression === 'string' ? config.expression : '' })
    case 'event': {
      const events = Array.isArray(config.events)
        ? config.events
        : Array.isArray(source.triggerEvents) ? source.triggerEvents : []
      return translate('summary.event', { events: events.join(', ') })
    }
    case 'variable':
      return translate('summary.variable', { name: typeof config.name === 'string' ? config.name : '' })
    case 'keyword': {
      const keywords = Array.isArray(config.keywords)
        ? config.keywords.filter((keyword) => typeof keyword === 'string')
        : []
      const cooldown = config.cooldownTurns
      if (cooldown === 0) {
        return translate('summary.keywordNoCooldown', {
          keywords: truncate(keywords.join(', '), SUMMARY_LIMIT),
        })
      }
      if (Number.isInteger(cooldown) && cooldown > 0) {
        return translate('summary.keywordCooldown', {
          keywords: truncate(keywords.join(', '), SUMMARY_LIMIT),
          turns: cooldown,
        })
      }
      return translate('summary.keyword', {
        keywords: truncate(keywords.join(', '), SUMMARY_LIMIT),
      })
    }
    case 'shell':
      return translate('summary.shell', { command: truncate(String(config.command ?? ''), SUMMARY_LIMIT) })
    case 'web':
      return translate('summary.web', { url: truncate(String(config.url ?? ''), SUMMARY_LIMIT) })
    default:
      return translate('summary.unknown', { type: String(type ?? '') })
  }
}

/**
 * Compact read-only action source (`actionConfig`), never parsed back into sugar.
 *
 * @param {unknown} actionConfig
 * @returns {string}
 */
export function actionSummary(actionConfig) {
  if (typeof actionConfig !== 'string') return ''
  const compact = actionConfig.replace(/\s+/g, ' ').trim()
  if (compact === '') return ''
  return truncate(compact, ACTION_LIMIT)
}

/**
 * Normalize a `TaskState` for display (missing state → zeroes).
 *
 * @param {unknown} state
 * @returns {{ executedToday: number, executedTotal: number, lastActionTime: number | null }}
 */
export function stateCounts(state) {
  const source = isPlainObject(state) ? state : {}
  return {
    executedToday: typeof source.executedToday === 'number' && Number.isFinite(source.executedToday)
      ? source.executedToday
      : 0,
    executedTotal: typeof source.executedTotal === 'number' && Number.isFinite(source.executedTotal)
      ? source.executedTotal
      : 0,
    lastActionTime: typeof source.lastActionTime === 'number' && Number.isFinite(source.lastActionTime)
      ? source.lastActionTime
      : null,
  }
}

/* --------------------------------------------------------------- confirm */

/** Host confirmation actions → locale keys (contract §6). */
const CONFIRM_KEYS = Object.freeze({
  'task.delete': 'confirm.taskDelete',
  'task.update': 'confirm.taskUpdate',
  'task.toggle': 'confirm.taskToggle',
  'variable.write': 'confirm.variableWrite',
  'pool.write': 'confirm.poolWrite',
  'security.write': 'confirm.securityWrite',
})

/**
 * @param {string | null | undefined} action
 * @returns {string}
 */
export function confirmKeyForAction(action) {
  if (typeof action !== 'string') return 'confirm.generic'
  return CONFIRM_KEYS[action] ?? 'confirm.generic'
}

/**
 * Short session id for UI copy: drop the `session-` prefix first, otherwise
 * `slice(0, 8)` renders a useless `session-` for real ids (bug #8).
 *
 * @param {string} sessionId
 * @returns {string}
 */
function shortSessionId(sessionId) {
  const bare = sessionId.startsWith('session-') ? sessionId.slice('session-'.length) : sessionId
  return (bare !== '' ? bare : sessionId).slice(0, 8)
}

/**
 * Localized target ("全局" / "会话 abcd1234" / readable session title).
 *
 * @param {string | null | undefined} scope
 * @param {string | null | undefined} sessionId
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @param {string | null | undefined} [sessionLabel] - readable session title.
 * @returns {string}
 */
export function confirmTarget(scope, sessionId, t, sessionLabel = null) {
  const translate = typeof t === 'function' ? t : (key) => key
  if (scope !== 'session' || typeof sessionId !== 'string' || sessionId === '') {
    return translate('confirm.targetGlobal')
  }
  const label = typeof sessionLabel === 'string' ? sessionLabel.trim() : ''
  if (label !== '') return translate('confirm.targetSessionLabel', { label })
  return translate('confirm.targetSession', { id: shortSessionId(sessionId) })
}

/* ---------------------------------------------------------- error fields */

/**
 * Map a Host error message to the form field it most likely came from.
 *
 * Best-effort only: this depends on the Host's Chinese validation copy, and the
 * contract explicitly treats `message` as a display string, not a stable
 * interface (only `code` is stable). An unrecognized message therefore stays at
 * the top-level error bar (`null`); do not turn this into business logic.
 *
 * @param {unknown} message
 * @returns {string | null}
 */
export function fieldForServerMessage(message) {
  if (typeof message !== 'string' || message.trim() === '') return null
  const source = message

  const rules = [
    [/random\.minMs/, 'trigger.randomMinMs'],
    [/random\.maxMs/, 'trigger.randomMaxMs'],
    [/random\.meanMs/, 'trigger.randomMeanMs'],
    [/random\.stddevMs/, 'trigger.randomStddevMs'],
    [/random\.kind|random 必须|random[^.]*未知/, 'trigger.randomKind'],
    [/trigger\.relativeMs/, 'trigger.relativeMs'],
    [/trigger\.at/, 'trigger.at'],
    [/trigger\.cron|expression 必须是 5 段|cron\.expression/, 'trigger.expression'],
    [/burst\.intervalMs/, 'trigger.burstIntervalMs'],
    [/burst\.windowMs/, 'trigger.burstWindowMs'],
    [/jitterMs/, 'trigger.jitterMs'],
    [/trigger\.delayMs|after\.delayMs/, 'trigger.delayMs'],
    [/timeoutMs/, 'trigger.timeoutMs'],
    [/maxBytes/, 'trigger.maxBytes'],
    [/intervalMs/, 'trigger.intervalMs'],
    [/trigger\.command|shell\.command/, 'trigger.command'],
    [/trigger\.url|web\.url/, 'trigger.url'],
    [/spec\.name/, 'name'],
    [/trigger\.name|variable\.name/, 'trigger.name'],
    [/trigger\.events|event\.events/, 'trigger.events'],
    [/spec\.events|triggerEvents/, 'events'],
    [/spec\.filter|filterConfig/, 'filter'],
    [/actions\[|spec\.actions/, 'actions'],
    [/maxPerDay/, 'maxPerDay'],
    [/maxTotal/, 'maxTotal'],
    [/delayMs/, 'delayMs'],
    [/trigger\.type|triggerType/, 'triggerType'],
  ]

  for (const [pattern, field] of rules) {
    if (pattern.test(source)) return field
  }
  return null
}
