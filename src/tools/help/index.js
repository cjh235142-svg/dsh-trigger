/**
 * `trigger_help` 的主题内容加载（《工具帮助与描述优化计划》§5–6）。
 *
 * 正文放在 `src/tools/help/*.md`（随 npm 包发布），按需读入并缓存；
 * `expressions` 主题里的 `<!-- SIGNATURES -->` 由机器签名表渲染，避免与代码漂移。
 */

import { readFileSync } from 'node:fs'
import { renderSignatures } from './signatures.js'

/** 可选主题（按展示顺序）；`all` 额外作为排错兜底。 */
export const HELP_TOPIC_IDS = Object.freeze([
  'at',
  'after',
  'periodic',
  'cron',
  'event',
  'variable',
  'keyword',
  'shell',
  'web',
  'expressions',
  'actions',
  'simulate',
  'scopes',
  'records',
  'all',
])

/** 实际文档主题（不含 all）。 */
export const HELP_DOC_TOPICS = Object.freeze(HELP_TOPIC_IDS.filter((topic) => topic !== 'all'))

/** topic → 文件名。 */
const TOPIC_FILES = Object.freeze({
  at: 'at.md',
  after: 'after.md',
  periodic: 'periodic.md',
  cron: 'cron.md',
  event: 'event.md',
  variable: 'variable.md',
  keyword: 'keyword.md',
  shell: 'shell.md',
  web: 'web.md',
  expressions: 'expressions.md',
  actions: 'actions.md',
  simulate: 'simulate.md',
  scopes: 'scopes.md',
  records: 'records.md',
})

/** @type {Map<string, string>} */
const cache = new Map()

/**
 * Normalize line endings before budgeting/rendering.
 *
 * A Windows checkout (core.autocrlf) turns every `\n` into `\r\n`, which made
 * the same documents report ~790 extra characters and pushed the total help
 * budget over 27,000 in `npm test`. The served text must be identical on every
 * platform, so normalize to LF at the single read point.
 *
 * @param {string} text
 * @returns {string}
 */
export function normalizeHelpText(text) {
  return typeof text === 'string' ? text.replace(/\r\n/g, '\n') : text
}

/**
 * 读入单个主题正文（带缓存）。
 *
 * @param {string} topic
 * @returns {string}
 */
function loadTopic(topic) {
  const cached = cache.get(topic)
  if (cached !== undefined) {
    return cached
  }
  const file = TOPIC_FILES[topic]
  const text = normalizeHelpText(readFileSync(new URL(`./${file}`, import.meta.url), 'utf8'))
  const rendered = topic === 'expressions'
    ? text.replace('<!-- SIGNATURES -->', renderSignatures())
    : text
  cache.set(topic, rendered)
  return rendered
}

/**
 * 取主题正文。
 *
 * @param {string} topic
 * @returns {string | undefined} 未知主题返回 undefined（由工具层报 invalid-input）
 */
export function getHelpContent(topic) {
  if (topic === 'all') {
    return HELP_DOC_TOPICS.map((id) => loadTopic(id)).join('\n\n---\n\n')
  }
  if (!Object.hasOwn(TOPIC_FILES, topic)) {
    return undefined
  }
  return loadTopic(topic)
}

/**
 * 主题列表（供错误信息/测试）。
 *
 * @returns {string[]}
 */
export function listHelpTopics() {
  return [...HELP_TOPIC_IDS]
}
