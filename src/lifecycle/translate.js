/**
 * B16 TaskSpec → TaskConfig 语法糖翻译（纯函数）。
 *
 * 只做“友好形式 → canonical 配置”的一次性翻译（《生命周期设计》§4）：
 * - trigger 9 种类型的形状转发（配置规则仍由 B11-B13/B12b 的 validateConfig 决定）；
 * - 动作糖渲染成一个 action 表达式源码；
 * - 事件/变量名创建期不补作用域前缀（裸名 = 任务作用域，索引/执行期展开）；
 * - `at` 的多种输入（绝对时间/时区后缀/unix 秒/相对时间）在接口层解析后统一存成本地 wall-clock；
 * - delay/limit 复用 B15 的规范化函数。
 *
 * 不读 store；所有失败抛 StoreError（invalid-input / invalid-config）。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { epochToLocal } from '../core/time.js'
import {
  AtInputError,
  canonicalLocalAt,
  parseAtInput,
  parseRelativeInput,
} from '../core/at-input.js'
import { normalizeDelayConfig, normalizeLimitConfig } from '../dispatch/index.js'
import {
  isTriggerEventName,
  isValidVarName,
  validateEventFullName,
} from '../task-model/index.js'
import { normalizeKeywordConfig } from '../trigger-keyword/config.js'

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
  cron: ['expression'],
  shell: ['command', 'cwd', 'intervalMs', 'timeoutMs', 'condition', 'once', 'burst'],
  web: ['url', 'intervalMs', 'timeoutMs', 'maxBytes', 'condition', 'once', 'burst'],
})

/** 各 trigger 类型的严格字段白名单（`type` 之外只允许本类字段）。 */
const TRIGGER_ALLOWED_FIELDS = Object.freeze({
  at: ['at', 'relative', 'relativeMs'],
  event: ['events'],
  variable: ['name'],
  keyword: ['keywords', 'source', 'caseSensitive', 'cooldownTurns'],
  ...TRIGGER_FIELDS,
})

/** 支持的 triggerType（B16 只认识这 9 种；具体是否注册由 B10 判定）。 */
const TRIGGER_TYPES = new Set([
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
      throw invalidInput(
        `${label}[${index}] 不是合法触发事件名: ${event}`
        + '（名字只能用字母/数字/下划线/点，且以字母或下划线开头，不能含 "-"；'
        + '裸名=当前任务作用域，如 "deploy_done"；跨作用域写成 "global/<name>" 或 "<sessionId>/<name>"）',
      )
    }
  }
  return events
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
function translateTrigger(trigger, { sessionId, events, now, timeZone }) {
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
    const provided = ['at', 'relative', 'relativeMs'].filter((field) => trigger[field] !== undefined)
    if (provided.length !== 1) {
      throw invalidInput('trigger.at / trigger.relative / trigger.relativeMs 必须且只能给一个')
    }
    let nowLocal = ''
    try {
      nowLocal = epochToLocal(now, timeZone)
    } catch {
      nowLocal = ''
    }
    const nowHint = nowLocal === '' ? '' : `当前本地时间 ${nowLocal}；`
    let localAt
    if (trigger.at !== undefined) {
      let epoch
      try {
        epoch = parseAtInput(trigger.at, { now, timeZone })
      } catch (error) {
        if (error instanceof AtInputError) {
          throw invalidInput(
            `trigger.at 无法解析：${error.message}（${nowHint}支持 YYYY-MM-DD[THH[:MM[:SS]]]、空格分隔、`
              + 'Z/±HH:MM 时区后缀、unix 秒时间戳；只写时间表示下一个可行时间点）',
          )
        }
        throw error
      }
      if (epoch <= now) {
        throw invalidInput(
          `trigger.at 目标时间已过去: ${String(trigger.at)}（${nowHint}`
            + '相对时间请用 trigger.relative，如 "30m"）',
        )
      }
      try {
        localAt = canonicalLocalAt(epoch, { now, timeZone })
      } catch (error) {
        if (error instanceof AtInputError) {
          throw invalidInput(`trigger.at 时间换算失败：${error.message}`)
        }
        throw error
      }
    } else {
      let relativeMs
      if (trigger.relative !== undefined) {
        try {
          relativeMs = parseRelativeInput(trigger.relative)
        } catch (error) {
          if (error instanceof AtInputError) {
            throw invalidInput(`trigger.relative 无法解析：${error.message}`)
          }
          throw error
        }
      } else {
        const legacy = trigger.relativeMs
        if (typeof legacy !== 'number' || !Number.isSafeInteger(legacy) || legacy <= 0) {
          throw invalidInput('trigger.relativeMs（旧字段）必须是正整数毫秒')
        }
        relativeMs = legacy
      }
      const target = Math.ceil((now + relativeMs) / 1_000) * 1_000
      try {
        localAt = canonicalLocalAt(target, { now, timeZone })
      } catch (error) {
        if (error instanceof AtInputError) {
          throw invalidInput(`trigger.relative 时间换算失败：${error.message}`)
        }
        throw error
      }
    }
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

  if (type === 'keyword') {
    if (sessionId === null) {
      throw invalidInput('keyword 触发器只支持会话任务：请先绑定会话，再创建关键词任务')
    }
    let config
    try {
      config = normalizeKeywordConfig({
        kind: 'keyword',
        keywords: trigger.keywords,
        ...(trigger.source === undefined ? {} : { source: trigger.source }),
        ...(trigger.caseSensitive === undefined ? {} : { caseSensitive: trigger.caseSensitive }),
        ...(trigger.cooldownTurns === undefined ? {} : { cooldownTurns: trigger.cooldownTurns }),
      })
    } catch (error) {
      throw invalidInput(
        error instanceof Error && error.message !== '' ? error.message : 'keyword 触发器配置非法',
        { cause: error },
      )
    }
    return {
      triggerType: 'keyword',
      triggerConfig: config,
      triggerEvents: events,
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

/** 动作对象各 kind 的必填字段提示（错误文案共用）。 */
const ACTION_KIND_HINTS = Object.freeze({
  sendPrompt: '{kind:"sendPrompt", prompt:"正文"}（正文字段是 prompt；旧名 template 仍兼容）',
  sendEvent: '{kind:"sendEvent", event:"事件名"}',
  sentEventPool: '{kind:"sentEventPool", pool:"池名", count?:2}',
  setVar: '{kind:"setVar", name:"变量名", expression:"表达式"}',
  expression: '{kind:"expression", source:"表达式源码"}',
})

/**
 * 错误文案用的“实际收到什么”：键名列表，帮助模型对照正确字段。
 *
 * @param {Record<string, unknown>} action
 * @returns {string}
 */
function receivedKeys(action) {
  const keys = Object.keys(action)
  return keys.length === 0 ? '对象为空' : `收到键：${keys.join(', ')}`
}

/**
 * @param {Record<string, unknown>} action
 * @param {{ sessionId: string | null, index: number }} options
 * @returns {string}
 */
function renderAction(action, { sessionId, index }) {
  if (!isPlainObject(action)) {
    throw invalidInput(
      `actions[${index}] 必须是 plain object（收到：${Array.isArray(action) ? 'array' : typeof action}）`,
    )
  }
  // 同时接受 `kind` 与 `type`（模型常把动作类型写成 trigger 风格的 type）；`kind` 优先。
  const actionKind = action.kind ?? action.type
  switch (actionKind) {
    case 'sendPrompt': {
      if (sessionId === null) {
        throw invalidInput('全局任务不支持 sendPrompt（没有可交付的会话）')
      }
      // 正文字段：prompt 是现行名字；template 作为旧名继续兼容（客户端/旧调用方）。
      const promptValue = action.prompt ?? action.template
      if (typeof promptValue !== 'string' || promptValue.length === 0) {
        throw invalidInput(
          `actions[${index}].prompt 必须是非空字符串；sendPrompt 的提醒正文放在 prompt 字段（旧名 template 也兼容）。正确形状：${ACTION_KIND_HINTS.sendPrompt}；${receivedKeys(action)}`,
        )
      }
      return `sendPrompt(${JSON.stringify(promptValue)})`
    }
    case 'sendEvent': {
      if (typeof action.event !== 'string' || action.event.length === 0) {
        throw invalidInput(
          `actions[${index}].event 必须是非空字符串；正确形状：${ACTION_KIND_HINTS.sendEvent}；${receivedKeys(action)}`,
        )
      }
      return `sendEvent(${JSON.stringify(action.event)})`
    }
    case 'sentEventPool': {
      if (typeof action.pool !== 'string' || action.pool.length === 0) {
        throw invalidInput(
          `actions[${index}].pool 必须是非空字符串；正确形状：${ACTION_KIND_HINTS.sentEventPool}；${receivedKeys(action)}`,
        )
      }
      if (action.count === undefined || action.count === null) {
        return `sentEventPool(${JSON.stringify(action.pool)})`
      }
      if (!Number.isSafeInteger(action.count)) {
        throw invalidInput(
          `actions[${index}].count 必须是整数（可选）；正确形状：${ACTION_KIND_HINTS.sentEventPool}；${receivedKeys(action)}`,
        )
      }
      return `sentEventPool(${JSON.stringify(action.pool)}, ${action.count})`
    }
    case 'setVar': {
      if (typeof action.name !== 'string' || action.name.length === 0) {
        throw invalidInput(
          `actions[${index}].name 必须是非空字符串；正确形状：${ACTION_KIND_HINTS.setVar}；${receivedKeys(action)}`,
        )
      }
      if (typeof action.expression !== 'string' || action.expression.length === 0) {
        throw invalidInput(
          `actions[${index}].expression 必须是非空字符串；正确形状：${ACTION_KIND_HINTS.setVar}；${receivedKeys(action)}`,
        )
      }
      return `${renderAssignTarget(action.name, index)} = ${action.expression}`
    }
    case 'expression': {
      if (typeof action.source !== 'string' || action.source.length === 0) {
        throw invalidInput(
          `actions[${index}].source 必须是非空字符串；正确形状：${ACTION_KIND_HINTS.expression}；${receivedKeys(action)}`,
        )
      }
      return action.source
    }
    default: {
      const kinds = Object.entries(ACTION_KIND_HINTS)
        .map(([kind, shape]) => `${kind} ${shape}`)
        .join('；')
      throw invalidInput(
        `actions[${index}] 的 kind 无效（收到 ${String(actionKind)}）。可用 kind：${kinds}。`
          + `注意：trigger 用 type，actions 用 kind（也接受 type 作为别名）；${receivedKeys(action)}`,
      )
    }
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
    sessionId,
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
