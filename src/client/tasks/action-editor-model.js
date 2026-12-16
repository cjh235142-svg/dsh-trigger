/**
 * Visual action editor model (P10c) — pure draft/validation/summary helpers.
 *
 * 设计见《P9-全局与会话分离重构详细设计》§18：动作配置改成可视化弹窗——
 * 列表（对齐）+「选择一个动作」+ 按动作类型显示字段 + 添加；保存回写
 * `form.actions`，由 `serializeActions` 负责最终的 wire 形状。
 *
 * `expression` 作为高级动作保留在列表里：Host 侧 `actionConfig` 是表达式源码，
 * 读取不回译糖，旧任务的表达式动作必须以“表达式源码”行继续可编辑/删除。
 *
 * 本模块不依赖 DOM / React / Remote。
 *
 * @module dsh-trigger/client/tasks/action-editor-model
 */

import { parseActionsText } from './config-dialog-model.js'
import { isValidKvKey, validateAction } from './model.js'

/** Picker order mirrors the visual design: event → prompt → pool → setVar → storeKey → expression. */
export const ACTION_EDITOR_KINDS = Object.freeze([
  'sendEvent',
  'sendPrompt',
  'sentEventPool',
  'setVar',
  'storeKey',
  'expression',
])

/** Longest inline value shown in one summary row. */
const SUMMARY_LIMIT = 72

/**
 * @param {unknown} value
 * @returns {string}
 */
function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Preserve the exact user input (templates/expressions are user data).
 *
 * @param {unknown} value
 * @returns {string}
 */
function rawText(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function positiveIntegerOrNull(value) {
  if (value === '' || value === null || value === undefined) return null
  const source = typeof value === 'number' ? String(value) : String(value).trim()
  if (!/^[0-9]+$/.test(source)) return null
  const parsed = Number(source)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

/**
 * @param {unknown} value
 * @param {number} limit
 * @returns {string}
 */
function truncate(value, limit = SUMMARY_LIMIT) {
  const source = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  if (source.length <= limit) return source
  return `${source.slice(0, Math.max(0, limit - 1))}…`
}

/**
 * A blank draft for one kind (all fields present so switching kinds keeps the
 * other inputs harmless).
 *
 * @param {string} kind
 * @returns {Record<string, any>}
 */
export function emptyActionDraft(kind = 'sendEvent') {
  return {
    kind: ACTION_EDITOR_KINDS.includes(kind) ? kind : 'sendEvent',
    event: '',
    prompt: '',
    pool: '',
    count: '',
    name: '',
    key: '',
    expression: '',
    source: '',
  }
}

/**
 * Draft from an existing ActionSpec (or an arbitrary stored object).
 *
 * @param {Record<string, any> | null | undefined} action
 * @returns {Record<string, any>}
 */
export function draftFromAction(action) {
  const source = action !== null && typeof action === 'object' ? action : {}
  return {
    kind: ACTION_EDITOR_KINDS.includes(source.kind) ? source.kind : 'expression',
    event: rawText(source.event),
    prompt: rawText(source.prompt ?? source.template),
    pool: rawText(source.pool),
    count: source.count === undefined || source.count === null ? '' : String(source.count),
    name: rawText(source.name),
    key: rawText(source.key),
    expression: rawText(source.expression),
    source: rawText(source.source),
  }
}

/**
 * Build one ActionSpec from a draft, with the same normalization the wire
 * builder uses (trimmed names, integer count, empty fields rejected).
 *
 * @param {Record<string, any>} draft
 * @returns {{ ok: true, action: Record<string, any> } | { ok: false, errorKey: string }}
 */
export function actionFromDraft(draft) {
  const kind = draft?.kind
  switch (kind) {
    case 'sendEvent': {
      const event = text(draft.event)
      if (event === '') return { ok: false, errorKey: 'actionEditor.eventRequired' }
      return { ok: true, action: { kind, event } }
    }
    case 'sendPrompt': {
      if (rawText(draft.prompt).trim() === '') {
        return { ok: false, errorKey: 'actionEditor.promptRequired' }
      }
      return { ok: true, action: { kind, prompt: rawText(draft.prompt) } }
    }
    case 'sentEventPool': {
      const pool = text(draft.pool)
      if (pool === '') return { ok: false, errorKey: 'actionEditor.poolRequired' }
      if (draft.count === '' || draft.count === null || draft.count === undefined) {
        return { ok: true, action: { kind, pool } }
      }
      const count = positiveIntegerOrNull(draft.count)
      if (count === null) return { ok: false, errorKey: 'actionEditor.countInvalid' }
      return { ok: true, action: { kind, pool, count } }
    }
    case 'setVar': {
      const name = text(draft.name)
      const expression = rawText(draft.expression)
      if (name === '') return { ok: false, errorKey: 'actionEditor.varRequired' }
      if (expression.trim() === '') return { ok: false, errorKey: 'actionEditor.expressionRequired' }
      const action = { kind, name, expression }
      if (!validateAction(action)) return { ok: false, errorKey: 'actionEditor.varInvalid' }
      return { ok: true, action }
    }
    case 'storeKey': {
      const key = text(draft.key)
      const expression = rawText(draft.expression)
      if (!isValidKvKey(key)) return { ok: false, errorKey: 'actionEditor.kvKeyInvalid' }
      if (expression.trim() === '') {
        return { ok: false, errorKey: 'actionEditor.kvExpressionRequired' }
      }
      // 展开后的语句就是保存的 wire 形状，先按同一套语法检查一遍。
      const checked = parseActionsText(`storeKey(${JSON.stringify(key)}, ${expression})`)
      if (checked.ok !== true) {
        return { ok: false, errorKey: 'actionEditor.kvExpressionInvalid' }
      }
      return { ok: true, action: { kind, key, expression } }
    }
    case 'expression': {
      const source = rawText(draft.source)
      const parsed = parseActionsText(source)
      if (parsed.ok !== true) {
        return { ok: false, errorKey: 'actionEditor.sourceInvalid' }
      }
      return { ok: true, action: { kind, source } }
    }
    default:
      return { ok: false, errorKey: 'actionEditor.kindInvalid' }
  }
}

/**
 * One-line summary for the aligned action list.
 *
 * @param {Record<string, any> | null | undefined} action
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {{ label: string, value: string }}
 */
export function summarizeAction(action, t) {
  const translate = typeof t === 'function' ? t : (key) => key
  const source = action !== null && typeof action === 'object' ? action : {}
  const kind = ACTION_EDITOR_KINDS.includes(source.kind) ? source.kind : 'expression'
  const label = translate(`actionKind.${kind}`)
  switch (kind) {
    case 'sendEvent':
      return { label, value: truncate(source.event) }
    case 'sendPrompt':
      return { label, value: truncate(source.prompt ?? source.template) }
    case 'sentEventPool':
      return { label, value: `${truncate(source.pool)}${source.count === undefined || source.count === null ? '' : ` × ${source.count}`}` }
    case 'setVar':
      return { label, value: truncate(`${rawText(source.name)} = ${rawText(source.expression)}`) }
    case 'storeKey':
      return { label, value: truncate(`${rawText(source.key)} = ${rawText(source.expression)}`) }
    default:
      return { label, value: truncate(source.source) }
  }
}
