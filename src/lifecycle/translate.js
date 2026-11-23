/**
 * B16 TaskSpec → TaskConfig 语法糖翻译（纯函数）。
 *
 * 只做“友好形式 → canonical 配置”的一次性翻译（《生命周期设计》§4）：
 * - trigger 8 种类型的形状转发（配置规则仍由 B11-B13 的 validateConfig 决定）；
 * - 动作糖渲染成一个 action 表达式源码；
 * - 事件/变量名创建期不补作用域前缀（裸名 = 任务作用域，索引/执行期展开）；
 * - `at.relativeMs` 经 B00 `core/time.js` 换算成本地 wall-clock，并拒绝已过去的时间；
 * - delay/limit 复用 B15 的规范化函数。
 *
 * 不读 store；所有失败抛 StoreError（invalid-input / invalid-config）。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { localTimeParts, localToEpoch, parseLocalDateTime } from '../core/time.js'
import { normalizeDelayConfig, normalizeLimitConfig } from '../dispatch/index.js'
import {
  isTriggerEventName,
  isValidVarName,
  validateEventFullName,
} from '../task-model/index.js'

/** TaskSpec 允许的顶层字段（严格 allowlist）。 */
const SPEC_FIELDS = new Set([
  'name',
  'available',
  'trigger',
  'events',
  'filter',
  'actions',
  'delayMs',
  'maxPerDay',
  'maxTotal',
  'deliveryHint',
  'taskId',
])

/** 各 trigger 类型转发给 triggerConfig 的字段（事件/变量单独处理）。 */
const TRIGGER_FIELDS = Object.freeze({
  after: ['delayMs'],
  periodic: ['intervalMs', 'jitterMs', 'random'],
  random: ['intervalMs', 'jitterMs', 'random'],
  cron: ['expression'],
  shell: ['command', 'cwd', 'intervalMs', 'timeoutMs', 'condition', 'once', 'burst'],
  web: ['url', 'intervalMs', 'timeoutMs', 'maxBytes', 'condition', 'once', 'burst'],
})

/** 各 trigger 类型的严格字段白名单（`type` 之外只允许本类字段）。 */
const TRIGGER_ALLOWED_FIELDS = Object.freeze({
  at: ['at', 'relativeMs'],
  event: ['events'],
  variable: ['name'],
  ...TRIGGER_FIELDS,
})

/** 支持的 triggerType（B16 只认识这 8 种；具体是否注册由 B10 判定）。 */
const TRIGGER_TYPES = new Set([
  'at',
  'after',
  'periodic',
  'random',
  'cron',
  'event',
  'variable',
  'shell',
  'web',
])

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {StoreError}
 */
function invalidInput(message, options) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message, options)
}

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidConfig(message) {
  return new StoreError(ERROR_CODE.INVALID_CONFIG, message)
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput(`${label} 必须是非空字符串`)
  }
  return value
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {string[]}
 */
function assertStringArray(value, label) {
  if (!Array.isArray(value)) {
    throw invalidInput(`${label} 必须是字符串数组`)
  }
  return value.map((item, index) => {
    if (typeof item !== 'string' || item.length === 0) {
      throw invalidInput(`${label}[${index}] 必须是非空字符串`)
    }
    return item
  })
}

/**
 * 校验并原样返回监听事件名（裸名/裸 var:/完整名都允许；不补前缀）。
 *
 * @param {string[]} events
 * @param {string} label
 * @returns {string[]}
 */
function assertTriggerEvents(events, label) {
  for (const [index, event] of events.entries()) {
    if (!isTriggerEventName(event)) {
      throw invalidInput(`${label}[${index}] 不是合法触发事件名: ${event}`)
    }
  }
  return events
}

/**
 * 把 `at` 相对时间换算成本地 wall-clock；目标时间必须严格晚于当前时刻。
 *
 * @param {{ now: number, relativeMs: number, timeZone: string | undefined }} options
 * @returns {string}
 */
function relativeToLocalAt({ now, relativeMs, timeZone }) {
  if (typeof relativeMs !== 'number' || !Number.isSafeInteger(relativeMs) || relativeMs <= 0) {
    throw invalidInput('trigger.relativeMs 必须是正整数毫秒')
  }
  // 向上取整到整秒：now 带毫秒尾数时，目标瞬间不能被截到过去。
  const target = Math.ceil((now + relativeMs) / 1_000) * 1_000
  const pad = (value) => String(value).padStart(2, '0')
  /** @param {number} ms */
  const format = (ms) => {
    const parts = localTimeParts(ms, timeZone)
    return `${parts.date}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`
  }

  let localAt
  try {
    localAt = format(target)
  } catch (error) {
    throw invalidInput(`trigger.at 无法按 timeZone 换算: ${String(timeZone)}`, { cause: error })
  }

  // DST fall-back overlap 可能把同一 wall-clock 重解释到 now 之前：逐秒后移（最多 5 次）。
  for (let attempt = 0; attempt <= 5; attempt += 1) {
    if (attempt > 0) {
      try {
        localAt = format(target + attempt * 1_000)
      } catch (error) {
        throw invalidInput(`trigger.at 无法按 timeZone 换算: ${String(timeZone)}`, {
          cause: error,
        })
      }
    }
    let epoch
    try {
      epoch = localToEpoch(localAt, timeZone)
    } catch (error) {
      throw invalidInput(`trigger.at 无法换算成时间戳: ${localAt}`, { cause: error })
    }
    if (epoch !== null && epoch > now) {
      return localAt
    }
  }
  throw invalidInput(`trigger.relativeMs 换算后的 at 仍不晚于当前时刻: ${localAt}`)
}

/**
 * `at` 必须是合法本地时间、DST 下可解析，且严格晚于 now。
 *
 * @param {{ localAt: string, now: number, timeZone: string | undefined }} options
 * @returns {string}
 */
function assertAtInFuture({ localAt, now, timeZone }) {
  if (parseLocalDateTime(localAt) === null) {
    throw invalidInput(`trigger.at 必须是合法的本地时间 YYYY-MM-DDTHH:mm:ss: ${String(localAt)}`)
  }
  let epoch
  try {
    epoch = localToEpoch(localAt, timeZone)
  } catch (error) {
    throw invalidInput(`trigger.at 无法换算成时间戳: ${String(localAt)}`, { cause: error })
  }
  if (epoch === null) {
    throw invalidInput(`trigger.at 在该时区不存在（DST 跳变）: ${localAt}`)
  }
  if (epoch <= now) {
    throw invalidInput(`trigger.at 目标时间已过去: ${localAt}`)
  }
  return localAt
}

/**
 * @param {Record<string, unknown>} source
 * @param {readonly string[]} fields
 * @returns {Record<string, unknown>}
 */
function pickFields(source, fields) {
  /** @type {Record<string, unknown>} */
  const picked = {}
  for (const field of fields) {
    if (source[field] !== undefined) {
      picked[field] = source[field]
    }
  }
  return picked
}

/**
 * TriggerSpec → { triggerType, triggerConfig, triggerEvents }。
 *
 * @param {Record<string, unknown>} trigger
 * @param {{
 *   sessionId: string | null,
 *   events: string[],
 *   now: number,
 *   timeZone: string | undefined,
 * }} options
 */
function translateTrigger(trigger, { events, now, timeZone }) {
  const type = trigger.type
  if (typeof type !== 'string' || type.length === 0) {
    throw invalidInput('trigger.type 必须是非空字符串')
  }
  if (!TRIGGER_TYPES.has(type)) {
    throw invalidConfig(`未知 triggerType: ${type}`)
  }
  const allowedFields = new Set(['type', ...(TRIGGER_ALLOWED_FIELDS[type] ?? [])])
  for (const field of Object.keys(trigger)) {
    if (!allowedFields.has(field)) {
      throw invalidConfig(`trigger.${type} 不支持字段: ${field}`)
    }
  }

  if (type === 'at') {
    const hasAt = trigger.at !== undefined
    const hasRelative = trigger.relativeMs !== undefined
    if (hasAt === hasRelative) {
      throw invalidInput('trigger.at 与 trigger.relativeMs 必须二选一')
    }
    const localAt = hasAt
      ? assertAtInFuture({
          localAt: assertNonEmptyString(trigger.at, 'trigger.at'),
          now,
          timeZone,
        })
      : relativeToLocalAt({ now, relativeMs: trigger.relativeMs, timeZone })
    return {
      triggerType: 'at',
      triggerConfig: { kind: 'at', at: localAt },
      triggerEvents: events,
    }
  }

  if (type === 'event') {
    const triggerEvents = assertTriggerEvents(
      assertStringArray(trigger.events, 'trigger.events'),
      'trigger.events',
    )
    return {
      triggerType: 'event',
      triggerConfig: { kind: 'event', events: triggerEvents },
      triggerEvents,
    }
  }

  if (type === 'variable') {
    const name = assertNonEmptyString(trigger.name, 'trigger.name')
    if (!isValidVarName(name)) {
      throw invalidInput(`trigger.name 不是合法变量名: ${name}`)
    }
    // 裸 var:<name> = 任务所属作用域（索引期由 B09 展开）。
    return {
      triggerType: 'variable',
      triggerConfig: { kind: 'variable', name },
      triggerEvents: [`var:${name}`],
    }
  }

  return {
    triggerType: type,
    triggerConfig: { kind: type, ...pickFields(trigger, TRIGGER_FIELDS[type] ?? []) },
    triggerEvents: events,
  }
}

/**
 * 赋值目标：裸名原样；跨作用域必须渲染成 `${<scope>/<name>}`（B01 赋值目标语法）。
 *
 * @param {string} name
 * @param {number} index
 * @returns {string}
 */
function renderAssignTarget(name, index) {
  if (name.includes(':')) {
    throw invalidInput(`actions[${index}].name 不能包含 ':': ${name}`)
  }
  if (!name.includes('/')) {
    if (!isValidVarName(name)) {
      throw invalidInput(`actions[${index}].name 不是合法变量名: ${name}`)
    }
    return name
  }
  try {
    validateEventFullName(name)
  } catch (error) {
    throw invalidInput(`actions[${index}].name 不是合法跨作用域变量名: ${name}`, {
      cause: error,
    })
  }
  return `\${${name}}`
}

/**
 * @param {Record<string, unknown>} action
 * @param {{ sessionId: string | null, index: number }} options
 * @returns {string}
 */
function renderAction(action, { sessionId, index }) {
  if (!isPlainObject(action)) {
    throw invalidInput(`actions[${index}] 必须是 plain object`)
  }
  switch (action.kind) {
    case 'sendPrompt': {
      if (sessionId === null) {
        throw invalidInput('全局任务不支持 sendPrompt（没有可交付的会话）')
      }
      const template = assertNonEmptyString(action.template, `actions[${index}].template`)
      return `sendPrompt(${JSON.stringify(template)})`
    }
    case 'sendEvent': {
      const event = assertNonEmptyString(action.event, `actions[${index}].event`)
      return `sendEvent(${JSON.stringify(event)})`
    }
    case 'sentEventPool': {
      const pool = assertNonEmptyString(action.pool, `actions[${index}].pool`)
      if (action.count === undefined || action.count === null) {
        return `sentEventPool(${JSON.stringify(pool)})`
      }
      if (!Number.isSafeInteger(action.count)) {
        throw invalidInput(`actions[${index}].count 必须是整数`)
      }
      return `sentEventPool(${JSON.stringify(pool)}, ${action.count})`
    }
    case 'setVar': {
      const name = assertNonEmptyString(action.name, `actions[${index}].name`)
      if (typeof action.expression !== 'string') {
        throw invalidInput(`actions[${index}].expression 必须是字符串`)
      }
      return `${renderAssignTarget(name, index)} = ${action.expression}`
    }
    case 'expression': {
      if (typeof action.source !== 'string' || action.source.length === 0) {
        throw invalidInput(`actions[${index}].source 必须是非空字符串`)
      }
      return action.source
    }
    default:
      throw invalidInput(`actions[${index}] 未知动作糖 kind: ${String(action.kind)}`)
  }
}

/**
 * @param {unknown} actions
 * @param {string | null} sessionId
 * @returns {string | null}
 */
function translateActions(actions, sessionId) {
  if (actions === undefined || actions === null) {
    return null
  }
  if (!Array.isArray(actions)) {
    throw invalidInput('spec.actions 必须是数组')
  }
  if (actions.length === 0) {
    return null
  }
  return actions
    .map((action, index) => renderAction(action, { sessionId, index }))
    .join('; ')
}

/**
 * `spec.events`（非 event/variable 类型）：缺省 []，每项按触发事件名校验。
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function translateEvents(value) {
  if (value === undefined || value === null) {
    return []
  }
  return assertTriggerEvents(assertStringArray(value, 'spec.events'), 'spec.events')
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {number | null}
 */
function optionalPositiveInteger(value, label) {
  if (value === undefined || value === null) {
    return null
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw invalidConfig(`${label} 必须是正整数`)
  }
  return value
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {void}
 */
function assertOptionalString(value, label) {
  if (value === undefined || value === null) {
    return
  }
  if (typeof value !== 'string') {
    throw invalidInput(`${label} 必须是字符串或 null`)
  }
}

/**
 * 翻译 TaskSpec。
 *
 * @param {unknown} spec
 * @param {{
 *   sessionId: string | null,
 *   taskId: string,
 *   clock: { now: () => number },
 *   timeZone?: string,
 * }} options
 * @returns {Record<string, unknown>} TaskConfig 草稿（未 normalize/freeze）
 */
export function translateTaskSpec(spec, options) {
  if (!isPlainObject(options)) {
    throw invalidInput('translateTaskSpec: options 必须是 plain object')
  }
  const { sessionId, taskId, clock, timeZone } = options
  if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
    throw invalidInput('translateTaskSpec: sessionId 必须是 null 或非空字符串')
  }
  const resolvedTaskId = assertNonEmptyString(taskId, 'taskId')
  if (clock === null || typeof clock !== 'object' || Array.isArray(clock)) {
    throw invalidInput('translateTaskSpec: clock 必须是对象')
  }
  if (typeof clock.now !== 'function') {
    throw invalidInput('translateTaskSpec: clock.now 必须是函数')
  }
  if (timeZone !== undefined && (typeof timeZone !== 'string' || timeZone.length === 0)) {
    throw invalidInput('translateTaskSpec: timeZone 必须是非空字符串或省略')
  }
  if (!isPlainObject(spec)) {
    throw invalidInput('TaskSpec 必须是 plain object')
  }
  for (const key of Object.keys(spec)) {
    if (!SPEC_FIELDS.has(key)) {
      throw invalidInput(`TaskSpec 含未知字段: ${key}`)
    }
  }
  if (spec.taskId !== undefined) {
    const specTaskId = assertNonEmptyString(spec.taskId, 'spec.taskId')
    if (specTaskId !== resolvedTaskId) {
      throw invalidInput('spec.taskId 与翻译目标 taskId 不一致')
    }
  }

  let name
  if (spec.name !== undefined) {
    name = assertNonEmptyString(spec.name, 'spec.name')
  }
  if (spec.available !== undefined && typeof spec.available !== 'boolean') {
    throw invalidInput('spec.available 只允许 boolean')
  }
  if (spec.deliveryHint !== undefined && typeof spec.deliveryHint !== 'boolean') {
    throw invalidInput('spec.deliveryHint 只允许 boolean')
  }
  if (!isPlainObject(spec.trigger)) {
    throw invalidInput('spec.trigger 必须是 plain object')
  }
  assertOptionalString(spec.filter, 'spec.filter')

  const now = clock.now()
  const trigger = translateTrigger(spec.trigger, {
    events: translateEvents(spec.events),
    now,
    timeZone,
  })

  const delayMs = optionalPositiveInteger(spec.delayMs, 'spec.delayMs')
  const maxPerDay = optionalPositiveInteger(spec.maxPerDay, 'spec.maxPerDay')
  const maxTotal = optionalPositiveInteger(spec.maxTotal, 'spec.maxTotal')

  /** @type {Record<string, unknown>} */
  const config = {
    taskId: resolvedTaskId,
    available: spec.available === undefined ? true : spec.available,
    triggerType: trigger.triggerType,
    triggerConfig: trigger.triggerConfig,
    triggerEvents: trigger.triggerEvents,
    filterConfig: spec.filter === undefined || spec.filter === null ? null : spec.filter,
    actionConfig: translateActions(spec.actions, sessionId),
    delayConfig: delayMs === null ? null : normalizeDelayConfig({ delayMs }),
    limitConfig:
      maxPerDay === null && maxTotal === null
        ? null
        : normalizeLimitConfig({
            ...(maxPerDay === null ? {} : { maxPerDay }),
            ...(maxTotal === null ? {} : { maxTotal }),
          }),
  }
  if (name !== undefined) {
    config.name = name
  }
  if (spec.deliveryHint !== undefined) {
    config.deliveryHint = spec.deliveryHint
  }
  return config
}
