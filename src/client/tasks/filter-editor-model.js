/**
 * Visual filter editor model (P10c) — the simplified homogeneous AND/OR form.
 *
 * 设计见《P9-全局与会话分离重构详细设计》§18：过滤器只支持「连续 and」或
 * 「连续 or」的简单比较（`左值 op 右值`），生成表达式时分别用 ` && ` / ` || `
 * 连接（引擎只认符号形式）。复杂表达式无法可视化 → `parseFilterExpression`
 * 返回 `ok:false`，弹窗保留“原始表达式”输入框，避免保存时静默丢失。
 *
 * 本模块不依赖 DOM / React / Remote。
 *
 * @module dsh-trigger/client/tasks/filter-editor-model
 */

/** Comparison operators offered by the visual builder (design order). */
export const FILTER_OPERATORS = Object.freeze(['==', '!=', '>', '>=', '<', '<='])

/** Joiner values. */
export const FILTER_MODES = Object.freeze(['and', 'or'])

/** Two-character operators must be probed before their one-character prefix. */
const OPERATOR_PROBES = Object.freeze(['==', '!=', '>=', '<=', '>', '<'])

/**
 * @param {unknown} value
 * @returns {string}
 */
function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Split one comparison (`left op right`) on the first top-level operator.
 *
 * @param {string} source
 * @returns {{ left: string, op: string, right: string } | null}
 */
export function splitComparison(source) {
  const part = text(source)
  if (part === '') return null
  for (const op of OPERATOR_PROBES) {
    const index = part.indexOf(op)
    if (index < 0) continue
    const left = part.slice(0, index).trim()
    const right = part.slice(index + op.length).trim()
    if (left === '' || right === '') return null
    // `>=` must not be read as `>` followed by `=…`; probing two-char first and
    // slicing the whole operator already guarantees that.
    return { left, op, right }
  }
  return null
}

/**
 * Parse a stored filter source into the visual model.
 *
 * - empty → `{ ok: true, mode: 'and', conditions: [] }` (always passes);
 * - single comparison without a joiner → AND with one condition;
 * - homogeneous `&&`/`||` list of comparisons → corresponding mode;
 * - anything else (mixed joiners, parentheses, nested logic) → `ok:false`.
 *
 * @param {unknown} source
 * @returns {{ ok: true, mode: 'and' | 'or', conditions: Array<{ left: string, op: string, right: string }> }
 *   | { ok: false }}
 */
export function parseFilterExpression(source) {
  const trimmed = text(source)
  if (trimmed === '') return { ok: true, mode: 'and', conditions: [] }
  // The simplified builder has no parentheses; keep arbitrary expressions in
  // the raw-expression fallback instead of pretending they fit the form.
  if (trimmed.includes('(') || trimmed.includes(')')) return { ok: false }

  const hasAnd = trimmed.includes('&&')
  const hasOr = trimmed.includes('||')
  if (hasAnd && hasOr) return { ok: false }

  const joiner = hasAnd ? '&&' : hasOr ? '||' : null
  const parts = joiner === null ? [trimmed] : trimmed.split(joiner)
  /** @type {Array<{ left: string, op: string, right: string }>} */
  const conditions = []
  for (const part of parts) {
    const piece = part.trim()
    if (piece === '') return { ok: false }
    // A split part must not still contain a logical operator of the other kind.
    if (piece.includes('&&') || piece.includes('||')) return { ok: false }
    const comparison = splitComparison(piece)
    if (comparison === null) return { ok: false }
    conditions.push(comparison)
  }
  if (conditions.length === 0) return { ok: true, mode: 'and', conditions: [] }
  return { ok: true, mode: joiner === '||' ? 'or' : 'and', conditions }
}

/**
 * Render the visual model back to a filter source.
 *
 * Empty condition list → '' (Host treats it as "always pass"); otherwise the
 * conditions are joined with the engine's symbolic operators.
 *
 * @param {'and' | 'or'} mode
 * @param {Array<{ left?: unknown, op?: unknown, right?: unknown }>} conditions
 * @returns {string}
 */
export function buildFilterExpression(mode, conditions) {
  const joiner = FILTER_MODES.includes(mode) && mode === 'or' ? ' || ' : ' && '
  const rows = (Array.isArray(conditions) ? conditions : [])
    .map((condition) => {
      const left = text(condition?.left)
      const right = text(condition?.right)
      const op = FILTER_OPERATORS.includes(condition?.op) ? condition.op : null
      if (left === '' || right === '' || op === null) return null
      return `${left} ${op} ${right}`
    })
    .filter((row) => row !== null)
  return rows.join(joiner)
}

/**
 * Human summary for the config dialog (visual when parseable, raw otherwise).
 *
 * @param {unknown} source
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {{ kind: 'empty' | 'visual' | 'raw', text: string }}
 */
export function summarizeFilter(source, t) {
  const translate = typeof t === 'function' ? t : (key) => key
  const parsed = parseFilterExpression(source)
  if (parsed.ok !== true) {
    return { kind: 'raw', text: text(source) }
  }
  if (parsed.conditions.length === 0) {
    return { kind: 'empty', text: translate('config.filterSummaryEmpty') }
  }
  const joiner = parsed.mode === 'or' ? translate('filterEditor.orShort') : translate('filterEditor.andShort')
  return {
    kind: 'visual',
    text: parsed.conditions
      .map((condition) => `${condition.left} ${condition.op} ${condition.right}`)
      .join(` ${joiner} `),
  }
}
