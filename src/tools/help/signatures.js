/**
 * help 主题的机器可读函数签名表（`expressions` 主题用）。
 *
 * 与 `src/expression/functions.js` 的 `BUILTIN_SIGNATURES`、
 * `src/action-exec/functions.js` 的 `EVAL_FUNCTION_SIGNATURES`、
 * `src/action-exec/specials.js` 的 `SPECIAL_FUNCTION_SIGNATURES` 保持一致（测试断言）。
 */

/**
 * @typedef {object} SignatureEntry
 * @property {string} name
 * @property {string[]} params 形如 `'s: String'`
 * @property {number} optional 可选参数个数（从末尾算）
 * @property {boolean} [variadic] 最后一个参数可变
 * @property {string} returns
 * @property {'string' | 'number' | 'predicate' | 'pool' | 'action'} group
 */

/** @type {ReadonlyArray<SignatureEntry>} */
export const FUNCTION_SIGNATURES = Object.freeze([
  { name: 'len', params: ['s: String'], optional: 0, returns: 'Number', group: 'string' },
  { name: 'lower', params: ['s: String'], optional: 0, returns: 'String', group: 'string' },
  { name: 'upper', params: ['s: String'], optional: 0, returns: 'String', group: 'string' },
  { name: 'trim', params: ['s: String'], optional: 0, returns: 'String', group: 'string' },
  { name: 'contains', params: ['s: String', 'sub: String'], optional: 0, returns: 'Bool', group: 'string' },
  { name: 'startsWith', params: ['s: String', 'prefix: String'], optional: 0, returns: 'Bool', group: 'string' },
  { name: 'endsWith', params: ['s: String', 'suffix: String'], optional: 0, returns: 'Bool', group: 'string' },
  { name: 'substring', params: ['s: String', 'start: Number', 'end: Number'], optional: 1, returns: 'String', group: 'string' },
  { name: 'part', params: ['s: String', 'sep: String', 'index: Number'], optional: 0, returns: 'String', group: 'string' },
  { name: 'count', params: ['s: String', 'sep: String'], optional: 0, returns: 'Number', group: 'string' },
  { name: 'before', params: ['s: String', 'sep: String'], optional: 0, returns: 'String|None', group: 'string' },
  { name: 'after', params: ['s: String', 'sep: String'], optional: 0, returns: 'String|None', group: 'string' },
  { name: 'between', params: ['s: String', 'start: String', 'end: String'], optional: 0, returns: 'String|None', group: 'string' },
  { name: 'replace', params: ['s: String', 'from: String', 'to: String'], optional: 0, returns: 'String', group: 'string' },
  { name: 'match', params: ['s: String', 'pattern: String', 'group: Number'], optional: 1, returns: 'String|None', group: 'string' },
  { name: 'matches', params: ['s: String', 'pattern: String'], optional: 0, returns: 'Bool', group: 'string' },
  { name: 'toNumber', params: ['s: String'], optional: 0, returns: 'Number|None', group: 'number' },
  { name: 'number', params: ['v: Any'], optional: 0, returns: 'Number|None', group: 'number' },
  { name: 'string', params: ['v: Any'], optional: 0, returns: 'String', group: 'number' },
  { name: 'abs', params: ['n: Number'], optional: 0, returns: 'Number', group: 'number' },
  { name: 'min', params: ['n: Number'], optional: 0, variadic: true, returns: 'Number', group: 'number' },
  { name: 'max', params: ['n: Number'], optional: 0, variadic: true, returns: 'Number', group: 'number' },
  { name: 'isNone', params: ['v: Any'], optional: 0, returns: 'Bool', group: 'predicate' },
  { name: 'isNumber', params: ['v: Any'], optional: 0, returns: 'Bool', group: 'predicate' },
  { name: 'isString', params: ['v: Any'], optional: 0, returns: 'Bool', group: 'predicate' },
  { name: 'isBoolean', params: ['v: Any'], optional: 0, returns: 'Bool', group: 'predicate' },
  { name: 'default', params: ['v: Any', 'fallback: Any'], optional: 0, returns: 'Any', group: 'predicate' },
  { name: 'promptPool', params: ['name: String'], optional: 0, returns: 'String|None', group: 'pool' },
  { name: 'sendPrompt', params: ['template: String'], optional: 0, returns: 'None', group: 'action' },
  { name: 'sendEvent', params: ['name: String'], optional: 0, returns: 'None', group: 'action' },
  { name: 'sendHostEvent', params: ['name: String', 'data: Any'], optional: 1, returns: 'String', group: 'action' },
  { name: 'sentEventPool', params: ['pool: String', 'count: Number'], optional: 1, returns: 'None', group: 'action' },
  { name: 'storeKey', params: ['key: String', 'value: Any'], optional: 0, returns: 'Bool', group: 'key' },
  { name: 'readKey', params: ['key: String', 'default: Any'], optional: 1, returns: 'Any', group: 'key' },
])

/** @type {Readonly<Record<string, string>>} */
const GROUP_TITLES = Object.freeze({
  string: '字符串',
  number: '数字 / 转换',
  predicate: '判定 / 兜底',
  pool: '内容池（filter/condition/action/模板均可用）',
  action: '动作专用（仅 action 模式）',
  key: '持久 KV（readKey 可用于 filter/action；storeKey 仅 action）',
})

/**
 * 渲染 markdown 签名表。
 *
 * @returns {string}
 */
export function renderSignatures() {
  const lines = []
  for (const [group, title] of Object.entries(GROUP_TITLES)) {
    const entries = FUNCTION_SIGNATURES.filter((entry) => entry.group === group)
    if (entries.length === 0) {
      continue
    }
    lines.push(`**${title}**`, '')
    for (const entry of entries) {
      const params = entry.params.join(', ')
      const variadic = entry.variadic === true && params.length > 0 ? `${params}, ...` : params
      lines.push(`- \`${entry.name}(${variadic}) -> ${entry.returns}\``)
    }
    lines.push('')
  }
  return lines.join('\n').replace(/\n{2,}$/, '\n')
}
