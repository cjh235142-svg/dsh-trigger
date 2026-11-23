/**
 * B18 参数 ↔ TaskSpec（《工具层设计》§5.1 / §5.2 / §5.3，契约见《生命周期设计》§4.1）。
 *
 * 本模块只做形状组装，不翻译语义：
 * - `createSpec`：trigger_create 参数 → TaskSpec（可选字段只在提供时带上）；
 * - `createDelaySpec`：trigger_delay 参数 → after + sendPrompt 糖；
 * - `specFromTask`：canonical TaskConfig → base TaskSpec（读取不回译糖）；
 * - `applyPatch`：patch 覆盖（trigger 整体替换）。
 */

import { invalidInput, isPlainObject } from './results.js'

/** trigger_delay 缺省唤醒文案（B18 内部常量）。 */
export const DEFAULT_DELAY_PROMPT = '⏰ 延迟结束（dsh-trigger delay 任务触发）'

/** trigger_create 允许透传的可选 TaskSpec 字段。 */
const CREATE_OPTIONAL_FIELDS = Object.freeze([
  'name',
  'available',
  'events',
  'filter',
  'actions',
  'delayMs',
  'maxPerDay',
  'maxTotal',
  'deliveryHint',
])

/** trigger_update.patch 允许的字段（trigger 提供则整体替换）。 */
export const PATCH_FIELDS = Object.freeze([
  'available',
  'name',
  'events',
  'filter',
  'actions',
  'delayMs',
  'maxPerDay',
  'maxTotal',
  'deliveryHint',
  'trigger',
])

/**
 * trigger_create 参数 → TaskSpec。
 *
 * `trigger` 必填且必须是普通对象；其余字段只在参数出现时带上，
 * 翻译/校验/单例全部交给 B16。
 *
 * @param {object} args
 * @returns {import('../contracts/index.js').TaskSpec}
 */
export function createSpec(args) {
  const trigger = args?.trigger
  if (!isPlainObject(trigger)) {
    throw invalidInput('trigger 必须是对象（按 type 判别：at/after/periodic/random/cron/event/variable/shell/web）')
  }
  /** @type {Record<string, unknown>} */
  const spec = { trigger }
  for (const field of CREATE_OPTIONAL_FIELDS) {
    if (args[field] !== undefined) {
      spec[field] = args[field]
    }
  }
  return /** @type {import('../contracts/index.js').TaskSpec} */ (spec)
}

/**
 * trigger_delay 参数 → TaskSpec：`after` 触发 + `sendPrompt` 动作糖。
 *
 * @param {{ delayMs: number, prompt?: string | null, name?: string, filter?: string }} args
 * @returns {import('../contracts/index.js').TaskSpec}
 */
export function createDelaySpec(args) {
  const spec = {
    trigger: { type: 'after', delayMs: args.delayMs },
    actions: [
      {
        kind: 'sendPrompt',
        template: args.prompt ?? DEFAULT_DELAY_PROMPT,
      },
    ],
  }
  if (args.name !== undefined) {
    spec.name = args.name
  }
  if (args.filter !== undefined) {
    spec.filter = args.filter
  }
  return /** @type {import('../contracts/index.js').TaskSpec} */ (spec)
}

/**
 * canonical `triggerConfig` → TriggerSpec（`kind` 去掉，按 type 还原）。
 *
 * @param {string} triggerType
 * @param {unknown} triggerConfig
 * @returns {Record<string, unknown>}
 */
function triggerFromConfig(triggerType, triggerConfig) {
  const source = isPlainObject(triggerConfig) ? triggerConfig : {}
  switch (triggerType) {
    case 'at':
      return { type: 'at', at: source.at }
    case 'event':
      return { type: 'event', events: [...(Array.isArray(source.events) ? source.events : [])] }
    case 'variable':
      return { type: 'variable', name: source.name }
    default: {
      /** @type {Record<string, unknown>} */
      const trigger = { type: triggerType }
      for (const [key, value] of Object.entries(source)) {
        if (key !== 'kind') {
          trigger[key] = value
        }
      }
      return trigger
    }
  }
}

/**
 * canonical Task → base TaskSpec（trigger_update 用；读取不回译糖）。
 *
 * - trigger 从 `triggerType/triggerConfig` 还原；
 * - events 用 `triggerEvents`；filter 用 `filterConfig`；
 * - actions 用 expression 形式提交，表达式内容不变；
 * - delayMs / maxPerDay / maxTotal 从 `delayConfig` / `limitConfig` 还原。
 *
 * @param {{ config: Readonly<Record<string, any>>, available?: boolean }} task
 * @returns {import('../contracts/index.js').TaskSpec}
 */
export function specFromTask(task) {
  const config = task.config
  const limitConfig = config.limitConfig
  const actionConfig = config.actionConfig
  /** @type {Record<string, unknown>} */
  const spec = {
    trigger: triggerFromConfig(config.triggerType, config.triggerConfig),
    events: [...(Array.isArray(config.triggerEvents) ? config.triggerEvents : [])],
    filter: config.filterConfig ?? null,
    actions:
      actionConfig === null || actionConfig === undefined
        ? []
        : [{ kind: 'expression', source: actionConfig }],
    delayMs: config.delayConfig?.delayMs ?? null,
    maxPerDay: limitConfig?.maxPerDay ?? null,
    maxTotal: limitConfig?.maxTotal ?? null,
    available: config.available !== false,
  }
  // 只在任务显式配置过时回读：缺省语义 = true，不必给旧任务补字段。
  if (config.deliveryHint !== undefined) {
    spec.deliveryHint = config.deliveryHint
  }
  if (config.name !== undefined) {
    spec.name = config.name
  }
  return /** @type {import('../contracts/index.js').TaskSpec} */ (spec)
}

/**
 * 校验 patch：必须是普通对象、非空、只含允许字段。
 *
 * @param {unknown} patch
 * @returns {Record<string, unknown>}
 */
export function assertPatch(patch) {
  if (!isPlainObject(patch)) {
    throw invalidInput('patch 必须是对象')
  }
  const keys = Object.keys(patch)
  if (keys.length === 0) {
    throw invalidInput('patch 不能为空（避免无意义写入）')
  }
  for (const key of keys) {
    if (!PATCH_FIELDS.includes(key)) {
      throw invalidInput(`patch 不支持字段: ${key}`)
    }
  }
  return patch
}

/**
 * 用 patch 覆盖 base TaskSpec；`trigger` 提供时整体替换。
 *
 * @param {import('../contracts/index.js').TaskSpec} base
 * @param {Record<string, unknown>} patch
 * @returns {import('../contracts/index.js').TaskSpec}
 */
export function applyPatch(base, patch) {
  /** @type {Record<string, unknown>} */
  const merged = { ...base }
  for (const key of Object.keys(patch)) {
    merged[key] = patch[key]
  }
  return /** @type {import('../contracts/index.js').TaskSpec} */ (merged)
}
