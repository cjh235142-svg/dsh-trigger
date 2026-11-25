/**
 * P9-B3 config dialog model — pure logic behind `TriggerConfigDialog`.
 *
 * The dialog owns three visual modes (create / view read-only / view editing)
 * but the wire contract stays the frozen TaskSpec/buildPatch one from
 * `tasks/model.js`; this module only decides:
 * - which mode comes next and which buttons the chrome shows;
 * - how the delay value is edited in a unit (`ms`/`s`/`minute`/`hour`/`day`)
 *   while the request always carries milliseconds;
 * - how event trigger rows convert to/from the stored event list;
 * - the empty create form defaults from P9 §5 (at = now truncated to the
 *   minute, at-relative = 0, after = 60s);
 * - the create/update request builders and validation wrapper.
 *
 * No DOM, no Remote calls: the dialog component performs the writes.
 *
 * @module dsh-trigger/client/tasks/config-dialog-model
 */

import { buildPatch, buildSpec, emptyForm, serializeActions, validateAction, validateForm } from './model.js'

/** Displayed delay units; `ms` is the value each unit converts to. */
export const DELAY_UNITS = Object.freeze([
  Object.freeze({ value: 'ms', ms: 1, labelKey: 'config.unit.ms' }),
  Object.freeze({ value: 's', ms: 1_000, labelKey: 'config.unit.s' }),
  Object.freeze({ value: 'minute', ms: 60_000, labelKey: 'config.unit.minute' }),
  Object.freeze({ value: 'hour', ms: 3_600_000, labelKey: 'config.unit.hour' }),
  Object.freeze({ value: 'day', ms: 86_400_000, labelKey: 'config.unit.day' }),
])

/** Dialog modes accepted by `initialDialogState`. */
export const DIALOG_MODES = Object.freeze(['create', 'view'])

const DASH = '—'

/** @param {unknown} value @returns {number | null} */
function nonNegativeInteger(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : null
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!/^[0-9]+$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : null
}

/**
 * Split one delay in milliseconds into an editable `{value, unit}` pair.
 *
 * The largest unit that keeps the value an exact integer wins, with the two
 * documented display preferences: 60s stays "60 s" (P9 §5's default) while
 * 1h becomes "1 hour".
 *
 * @param {unknown} ms - delay in milliseconds.
 * @returns {{ value: string, unit: string }} editable pair; empty value for invalid input.
 */
export function delayPartsFromMs(ms) {
  const parsed = nonNegativeInteger(ms)
  if (parsed === null) return { value: '', unit: 'ms' }
  if (parsed === 0) return { value: '0', unit: 'ms' }
  const day = 86_400_000
  const hour = 3_600_000
  const minute = 60_000
  if (parsed % day === 0 && parsed >= day) return { value: String(parsed / day), unit: 'day' }
  if (parsed % hour === 0 && parsed >= hour) return { value: String(parsed / hour), unit: 'hour' }
  if (parsed % minute === 0 && parsed >= 2 * minute) return { value: String(parsed / minute), unit: 'minute' }
  if (parsed % 1_000 === 0) return { value: String(parsed / 1_000), unit: 's' }
  return { value: String(parsed), unit: 'ms' }
}

/**
 * Convert an edited `{value, unit}` pair back to milliseconds.
 *
 * @param {unknown} value - numeric text.
 * @param {unknown} unit - one of `DELAY_UNITS[].value`.
 * @returns {number | null} integer milliseconds, or null when invalid.
 */
export function delayPartsToMs(value, unit) {
  const factor = DELAY_UNITS.find((candidate) => candidate.value === unit)
  if (factor === undefined) return null
  const amount = nonNegativeInteger(value)
  if (amount === null) return null
  const ms = amount * factor.ms
  return Number.isSafeInteger(ms) ? ms : null
}

/** @param {Date | number | undefined} now @returns {string} local `YYYY-MM-DDTHH:mm:00`. */
function localAtTruncated(now) {
  const date = now instanceof Date ? now : new Date(typeof now === 'number' ? now : Date.now())
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`
}

/**
 * Blank create form with the P9 §5 defaults.
 *
 * @param {{ scope?: 'global' | 'session', sessionId?: string | null, now?: number | Date }} [options]
 * @returns {Record<string, any>} editable form (same shape as `tasks/model.emptyForm`).
 */
export function createEmptyForm(options = {}) {
  const form = emptyForm({ scope: options.scope, sessionId: options.sessionId })
  return {
    ...form,
    trigger: {
      ...form.trigger,
      at: localAtTruncated(options.now),
      // P9 §5: at-relative starts at 0 and after at 60s (the model default).
      relativeMs: '0',
      delayMs: '60000',
    },
  }
}

/**
 * Split stored event text into editable rows.
 *
 * @param {unknown} text - newline-separated event list.
 * @returns {string[]} rows; at least one (possibly empty) row for the UI.
 */
export function eventRowsFromText(text) {
  if (typeof text !== 'string' || text.trim() === '') return ['']
  const rows = text
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter((row) => row !== '')
  return rows.length === 0 ? [''] : rows
}

/**
 * Convert editable event rows to the stored event list.
 *
 * Empty rows are ignored; duplicates are dropped and reported so the dialog can
 * show a validation state.
 *
 * @param {unknown} rows - editable rows.
 * @returns {{ events: string[], duplicate: boolean }} events and duplicate flag.
 */
export function eventRowsToEvents(rows) {
  const list = Array.isArray(rows) ? rows : []
  /** @type {string[]} */
  const events = []
  /** @type {Set<string>} */
  const seen = new Set()
  let duplicate = false
  for (const row of list) {
    if (typeof row !== 'string') continue
    const event = row.trim()
    if (event === '') continue
    if (seen.has(event)) {
      duplicate = true
      continue
    }
    seen.add(event)
    events.push(event)
  }
  return { events, duplicate }
}

/**
 * Initial dialog state.
 *
 * @param {'create' | 'view' | undefined} mode - entry mode.
 * @returns {{ mode: 'create' | 'view', editing: boolean }} state.
 */
export function initialDialogState(mode) {
  return DIALOG_MODES.includes(mode)
    ? { mode, editing: mode === 'create' }
    : { mode: 'view', editing: false }
}

/**
 * Apply one dialog transition.
 *
 * @param {{ mode: 'create' | 'view', editing: boolean }} state - current state.
 * @param {'edit' | 'save'} action - transition.
 * @returns {{ mode: 'create' | 'view' | 'closed', editing: boolean }} next state.
 */
export function reduceDialogState(state, action) {
  const current = state !== null && typeof state === 'object' ? state : { mode: 'view', editing: false }
  if (action === 'edit') return { mode: current.mode, editing: true }
  if (action === 'save') {
    if (current.mode === 'create') return { mode: 'closed', editing: false }
    return { mode: 'view', editing: false }
  }
  return current
}

/**
 * Chrome (title + button visibility) of one dialog state.
 *
 * @param {{ mode: 'create' | 'view', editing: boolean }} state - dialog state.
 * @returns {{ titleKey: string, readonly: boolean, canEdit: boolean, canSave: boolean, canDelete: boolean }} chrome.
 */
export function dialogChrome(state) {
  const mode = state?.mode === 'create' ? 'create' : 'view'
  const editing = state?.editing === true
  return {
    titleKey: mode === 'create' ? 'config.createTitle' : 'config.viewTitle',
    readonly: mode === 'view' && !editing,
    canEdit: mode === 'view' && !editing,
    canSave: mode === 'create' || editing,
    canDelete: mode === 'view',
  }
}

/**
 * Human display name: the form name or the first 8 task-id characters.
 *
 * @param {Record<string, any> | null | undefined} form - form state.
 * @param {unknown} taskId - task id.
 * @returns {string} display name.
 */
export function displayName(form, taskId) {
  const name = typeof form?.name === 'string' ? form.name.trim() : ''
  if (name !== '') return name
  return typeof taskId === 'string' && taskId !== '' ? taskId.slice(0, 8) : DASH
}

/**
 * Client-side validation for the dialog.
 *
 * Reuses the model rules and adds the P4 rule that editing a named task may not
 * blank the name (the create form may stay empty thanks to `displayName`).
 *
 * @param {Record<string, any>} form - form state.
 * @param {{ editing?: boolean, initialName?: unknown }} [options] - mode extras.
 * @returns {{ ok: boolean, errors: Record<string, string> }} validation result.
 */
export function validateDialogForm(form, options = {}) {
  const result = validateForm(form)
  if (options.editing === true && typeof options.initialName === 'string' && options.initialName !== ''
    && String(form?.name ?? '').trim() === '') {
    result.ok = false
    result.errors.name = 'validation.nameRequired'
  }
  // The action box is free text; its parsed form is authoritative for what the
  // wire request will contain, so surface its specific error over the generic
  // "at least one action" from an empty parsed list.
  if (typeof options.actionText === 'string') {
    const parsed = parseActionsText(options.actionText)
    if (parsed.ok !== true) {
      result.ok = false
      result.errors.actions = parsed.errorKey
    }
  }
  return result
}

/**
 * Scope fields shared by both write requests.
 *
 * @param {'global' | 'session'} scope - target scope.
 * @param {string | null | undefined} sessionId - target session.
 * @returns {Record<string, unknown>} scope fields.
 */
function scopeFields(scope, sessionId) {
  return scope === 'session'
    ? { scope: 'session', sessionId }
    : { scope: 'global' }
}

/**
 * `createTask` request for one form.
 *
 * @param {{ form: Record<string, any>, scope: 'global' | 'session', sessionId?: string | null }} options
 * @returns {{ method: 'createTask', request: Record<string, any> }} Remote call.
 */
export function buildCreateRequest(options) {
  return {
    method: 'createTask',
    request: {
      ...scopeFields(options.scope, options.sessionId),
      spec: buildSpec(options.form),
    },
  }
}

/**
 * `updateTask` full-replacement request for one form.
 *
 * @param {{ form: Record<string, any>, scope: 'global' | 'session', sessionId?: string | null, taskId: string }} options
 * @returns {{ method: 'updateTask', request: Record<string, any> }} Remote call.
 */
export function buildUpdateRequest(options) {
  return {
    method: 'updateTask',
    request: {
      ...scopeFields(options.scope, options.sessionId),
      taskId: options.taskId,
      patch: buildPatch(options.form),
    },
  }
}

/** Bare identifier / literal: syntactically valid JS but has no action effect. */
const TRIVIAL_EXPRESSION = /^(?:[A-Za-z_$\u4e00-\u9fff][\w$\u4e00-\u9fff]*|[-+]?[0-9][0-9._]*|(['"`]).*\1)$/su

/**
 * Syntax-check one raw expression action source.
 *
 * The Host compiles the source with its own engine; the browser can only do a
 * JavaScript syntax check. A CSP that forbids `eval`/`new Function` is treated
 * as "cannot check" instead of rejecting every expression.
 *
 * @param {unknown} source
 * @returns {{ ok: true } | { ok: false, errorKey: string }}
 */
function checkExpressionAction(source) {
  const text = typeof source === 'string' ? source.trim() : ''
  if (text === '') return { ok: false, errorKey: 'validation.actionsRequired' }
  // A bare name/literal compiles fine but does nothing — the "typed anything
  // and it saved" case (#7). Require a call, an assignment or another side
  // effect instead of silently creating a no-op action.
  if (TRIVIAL_EXPRESSION.test(text)) return { ok: false, errorKey: 'validation.actionsTrivial' }
  try {
    // eslint-disable-next-line no-new-func
    new Function(text)
    return { ok: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (error instanceof EvalError || /Content Security Policy|unsafe-eval/i.test(message)) {
      return { ok: true }
    }
    return { ok: false, errorKey: 'validation.actionsExpr' }
  }
}

/**
 * Parse and validate the action-config box text.
 *
 * Accepted forms:
 * - an action-array JSON (`[{ kind: 'sendPrompt', template: '…' }]`);
 * - a raw expression source (`sendPrompt("…")`, `x = 1`) — advanced usage.
 *
 * JSON-looking text that fails to parse is an error, never a raw expression
 * (that used to make typos save silently as expression actions).
 *
 * @param {unknown} text
 * @returns {{ ok: true, actions: Array<Record<string, any>> } | { ok: false, errorKey: string }}
 */
export function parseActionsText(text) {
  const source = typeof text === 'string' ? text : ''
  if (source.trim() === '') return { ok: false, errorKey: 'validation.actionsRequired' }
  const trimmed = source.trim()
  if (trimmed.startsWith('[')) {
    let parsed
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return { ok: false, errorKey: 'validation.actionsJson' }
    }
    if (!Array.isArray(parsed)) return { ok: false, errorKey: 'validation.actionsJson' }
    if (parsed.length === 0) return { ok: false, errorKey: 'validation.actionsRequired' }
    for (const action of parsed) {
      if (!validateAction(action)) return { ok: false, errorKey: 'validation.actions' }
      if (action !== null && typeof action === 'object' && action.kind === 'expression') {
        const checked = checkExpressionAction(action.source)
        if (checked.ok !== true) return checked
      }
    }
    return { ok: true, actions: parsed }
  }
  const checked = checkExpressionAction(source)
  if (checked.ok !== true) return checked
  return { ok: true, actions: [{ kind: 'expression', source }] }
}

/**
 * Text shown in the dialog's action-expression box.
 *
 * A single `expression` action is shown verbatim (that is how the Host stores
 * it); any other action list is shown as the serialized JSON so the field is
 * never empty while the visual editor is still a placeholder (P9 §5).
 *
 * @param {unknown} actions - editable action list.
 * @returns {string} expression text.
 */
/**
 * 把一条动作糖渲染成 Host 生成的表达式语句（对齐 lifecycle/translate.js 的 renderAction）。
 * 只用于输入框展示；字段不完整时用 ""/<占位> 显示，保存前的校验仍以结构化 actions 为准。
 *
 * @param {Record<string, any>} action
 * @returns {string | null}
 */
function actionExpression(action) {
  if (action === null || typeof action !== 'object') return null
  /** @param {unknown} value */
  const quote = (value) => JSON.stringify(typeof value === 'string' ? value : '')
  switch (action.kind) {
    case 'sendPrompt':
      return `sendPrompt(${quote(action.template)})`
    case 'sendEvent':
      return `sendEvent(${quote(action.event)})`
    case 'sentEventPool': {
      const count = action.count
      const suffix = count === undefined || count === null || count === '' ? '' : `, ${count}`
      return `sentEventPool(${quote(action.pool)}${suffix})`
    }
    case 'setVar': {
      const name = typeof action.name === 'string' ? action.name.trim() : ''
      const expression = typeof action.expression === 'string' ? action.expression : ''
      const target = name === ''
        ? '<变量名>'
        : (name.includes('/') ? '${' + name + '}' : name)
      return `${target} = ${expression === '' ? '<表达式>' : expression}`
    }
    case 'expression':
      return typeof action.source === 'string' ? action.source : ''
    default:
      return null
  }
}

/**
 * 动作输入框的文本：把动作列表渲染成表达式语句（`sendEvent("x"); flag = 1`）。
 *
 * 用户也可以直接编辑这段语句；保存时由 `parseActionsText` 解析（表达式 → 单条
 * expression 动作；JSON 数组仍受支持）。可视化配置保存后会用本函数重新生成并覆盖输入框。
 *
 * @param {unknown} actions - editable action list.
 * @returns {string} expression text.
 */
export function actionsText(actions) {
  const list = Array.isArray(actions) ? actions : []
  const parts = []
  for (const action of list) {
    const expression = actionExpression(action)
    if (expression !== null && expression !== '') parts.push(expression)
  }
  return parts.join('; ')
}

/**
 * Parse the action-expression box back into the editable action list.
 *
 * A JSON array keeps the structured sugar; everything else becomes one
 * `expression` action (same fallback `formFromDetail` uses).
 *
 * @param {unknown} text - expression box text.
 * @returns {Array<Record<string, any>>} action list.
 */
export function actionsFromText(text) {
  const source = typeof text === 'string' ? text : ''
  if (source.trim() === '') return []
  const trimmed = source.trim()
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) return parsed
    } catch {
      // Fall through to the expression form.
    }
  }
  return [{ kind: 'expression', source }]
}
