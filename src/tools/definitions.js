/**
 * B18 11 个 `trigger_*` 工具定义（《工具层设计》§5；`trigger_simulate` 见《模拟运行设计》）。
 *
 * 每个定义返回 `{ definition, rule }`：definition 交给宿主 `tools.register`，
 * rule 交给 B17 `authorizer.registerRule`（授权绑定见 §7）。
 *
 * 工具只做参数收集/校验、命令投递、结果组装；业务校验与副作用全在 B16/B15。
 */

import { allowAll, currentSessionTask } from '../auth/rules.js'
import {
  ACTIONS_HINT,
  ACTIONS_SHAPE,
  BATCH_RULE,
  EVENTS_RULE,
  EXPR_HINT,
  PROBE_HINT,
  SCOPE_DESCRIPTION,
  VARIABLE_RULE,
} from './description-snippets.js'
import { getHelpContent, listHelpTopics } from './help/index.js'
import { epochToLocal } from '../core/time.js'
import { parseKeyRef, readKeyCandidates } from '../key-store/keys.js'
import { postCommand } from './commands.js'
import {
  JSON_OUTPUT,
  clampLimit,
  clampOffset,
  invalidInput,
  isPlainObject,
  notFound,
  optionalBoolean,
  optionalFiniteNumber,
  optionalNonEmptyString,
  optionalTaskIds,
  optionalString,
  paginate,
  requireString,
  success,
} from './results.js'
import { callerSessionIdOf, ensureScope, resolveScope } from './scope.js'
import { expandTriggerEventName } from '../task-model/index.js'
import {
  applyPatch,
  assertPatch,
  createDelaySpec,
  createSpec,
  specFromTask,
} from './task-spec.js'

/** trigger_help 的输出声明：直接把 markdown 正文作为文本渲染（不套 JSON 转义）。 */
const HELP_OUTPUT = Object.freeze({
  schema: JSON_OUTPUT.schema,
  render: (_args, value) => [
    {
      type: 'text',
      text: value !== null && typeof value === 'object' && typeof value.content === 'string'
        ? value.content
        : JSON.stringify(value === undefined ? null : value),
    },
  ],
})

/** trigger_var 允许的 op。 */
const VAR_OPS = new Set(['get', 'list', 'set'])

/** trigger_pool 允许的 op。 */
const POOL_OPS = new Set(['list', 'get', 'create', 'delete', 'entry_set', 'entry_delete', 'preview'])

/** trigger_pool 中放行的只读 op（其余 ask，见 §7）。 */
const POOL_READ_OPS = new Set(['list', 'get', 'preview'])

/** trigger_kv 允许的 op。 */
const KV_OPS = new Set(['list', 'get', 'set'])

/** trigger_kv list 的字符串预览长度（完整值用 op=get）。 */
const KV_PREVIEW_CHARS = 200

/** 池 kind。 */
const POOL_KINDS = new Set(['prompt', 'event'])

/** trigger_security 允许的 op。 */
const SECURITY_OPS = new Set(['get', 'update', 'add', 'remove'])

/** trigger_security 可单条增删的三个数组字段。 */
const SECURITY_FIELDS = Object.freeze(['shellWhitelist', 'webWhitelist', 'fakeIpCidrs'])

/** trigger_record_list 允许的 result。 */
const RUN_RESULTS = new Set(['executed', 'skipped', 'delayed', 'error'])

/** preview 抽取数量上限。 */
const PREVIEW_MAX = 100

/** `after` 延迟上限（B11 排期时的 clamp 上界：365 天）。 */
const AFTER_MAX_MS = 365 * 24 * 60 * 60 * 1000

/** `after` 延迟下限（B11 排期时的 clamp 下界：1 秒）。 */
const AFTER_MIN_MS = 1000

/**
 * 必填正整数（delay 参数；B11 排期时 clamp 到 [1s, 365d]）。
 *
 * @param {object} args
 * @param {string} name
 * @param {string} label
 * @returns {number}
 */
function requirePositiveInteger(args, name, label) {
  const value = args?.[name]
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw invalidInput(label)
  }
  return value
}

/**
 * preview 的 count：缺省 1，clamp 1..100。
 *
 * @param {unknown} value
 * @returns {number}
 */
function clampPreviewCount(value) {
  if (value === undefined) {
    return 1
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalidInput('count 必须是有限数字')
  }
  return Math.min(PREVIEW_MAX, Math.max(1, Math.trunc(value)))
}

/**
 * entry_set 的 weight：缺省 1；必须是有限数且 >= 0。
 *
 * @param {unknown} value
 * @returns {number}
 */
function resolveWeight(value) {
  if (value === undefined) {
    return 1
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw invalidInput('weight 必须是 >= 0 的有限数字')
  }
  return value
}

/**
 * trigger_pool 的授权规则：只读 op 放行，其它 ask（《工具层设计》§7）。
 *
 * 文案只带 subject 与 op，不包含池内容。
 *
 * @returns {import('../contracts/index.js').ToolAuthRule}
 */
function poolRule() {
  const opLabel = (args) => {
    const op = args?.op
    return typeof op === 'string' && op !== '' ? op : '<未知>'
  }
  return {
    evaluate({ args }) {
      return POOL_READ_OPS.has(args?.op) ? 'allow' : 'ask'
    },
    reason(args) {
      return `dsh-trigger 需要用户授权：对提示词池/事件池执行 ${opLabel(args)} 操作`
    },
    displayReason(args) {
      const op = opLabel(args)
      return {
        en: `dsh-trigger needs approval to perform pool op "${op}" (prompt/event pool)`,
        zh: `dsh-trigger 需要授权对提示词池/事件池执行 ${op} 操作`,
      }
    },
  }
}

/**
 * trigger_var 的授权规则：读/写按"目标变量名的显式作用域前缀"判定（《授权设计》§3/§5）。
 *
 * - `op=list`：列表会合并 global 与当前会话的读视图 → ask；
 * - `op=get`：`global/x` 或 `<otherSid>/x` → ask；裸名/本会话前缀 → allow；
 * - `op=set`：写目标由 B09 权限矩阵兜底（会话任务只能写本会话，越权会 invalid-input）→ allow。
 *
 * @returns {import('../contracts/index.js').ToolAuthRule}
 */
function varRule() {
  const targetOf = (args) => {
    const name = args?.name
    return typeof name === 'string' && name !== '' ? name : '<未知变量>'
  }
  return {
    evaluate({ args, callerSessionId }) {
      const op = args?.op
      if (op === 'list') {
        // includeGlobal=false 时只列当前会话变量，属"当前会话变量查看"，免授权。
        return args?.includeGlobal === false ? 'allow' : 'ask'
      }
      if (op === 'get') {
        const name = args?.name
        if (typeof name !== 'string' || !name.includes('/')) {
          return 'allow'
        }
        if (name.startsWith('global/')) {
          return 'ask'
        }
        const sid = name.slice(0, name.indexOf('/'))
        return sid === callerSessionId ? 'allow' : 'ask'
      }
      return 'allow'
    },
    reason(args) {
      if (args?.op === 'list') {
        return args?.includeGlobal === false
          ? 'dsh-trigger 需要用户授权：列出变量'
          : 'dsh-trigger 需要用户授权：列出变量（包含全局作用域变量）'
      }
      return `dsh-trigger 需要用户授权：读取变量 ${targetOf(args)}（跨作用域）`
    },
    displayReason(args) {
      if (args?.op === 'list') {
        return args?.includeGlobal === false
          ? {
              en: 'dsh-trigger needs approval to list variables',
              zh: 'dsh-trigger 需要授权列出变量',
            }
          : {
              en: 'dsh-trigger needs approval to list variables (includes global scope)',
              zh: 'dsh-trigger 需要授权列出变量（包含全局作用域变量）',
            }
      }
      const target = targetOf(args)
      return {
        en: `dsh-trigger needs approval to read variable "${target}" from another scope`,
        zh: `dsh-trigger 需要授权读取其他作用域的变量 ${target}`,
      }
    },
  }
}

/**
 * 任务列表项：只含轻量字段，不含表达式（省 token）。
 *
 * @param {Readonly<Record<string, any>>} task
 * @returns {object}
 */
function summaryOf(task) {
  const config = task.config
  const state = task.state ?? {}
  return {
    taskId: task.taskId,
    name: config.name ?? null,
    triggerType: config.triggerType,
    available: task.available !== false,
    version: task.version,
    executedToday: state.executedToday ?? 0,
    executedTotal: state.executedTotal ?? 0,
    lastActionTime: state.lastActionTime ?? null,
  }
}

/**
 * 任务详情：canonical 字段原样返回（读取不回译糖）。
 *
 * @param {Readonly<Record<string, any>>} task
 * @returns {object}
 */
function detailOf(task) {
  const config = task.config
  return {
    ok: true,
    taskId: task.taskId,
    sessionId: task.sessionId,
    name: config.name ?? null,
    available: task.available !== false,
    version: task.version,
    triggerType: config.triggerType,
    triggerEvents: [...(config.triggerEvents ?? [])],
    triggerConfig: { ...config.triggerConfig },
    filterConfig: config.filterConfig ?? null,
    actionConfig: config.actionConfig ?? null,
    delayConfig: config.delayConfig ?? null,
    limitConfig: config.limitConfig ?? null,
    deliveryHint: config.deliveryHint ?? true,
    state: task.state ?? null,
  }
}

/**
 * 创建成功后的补充信息：canonical triggerConfig、实际生效的 deliveryHint、
 * 事件全名回显、下次触发时间，以及"没有动作"这类可行动提醒。
 *
 * 读不到刚创建的任务时保持原返回（例如 fake 存储/极端竞态），不额外报错。
 *
 * @param {object} result
 * @param {{ sessionId: string | null, taskStorage: object, lifecycle: object }} deps
 * @returns {object}
 */
function enrichCreatedResult(result, { sessionId, taskStorage, lifecycle }) {
  const taskId = result?.task?.taskId
  if (typeof taskId !== 'string') {
    return result
  }
  const stored = taskStorage.getTask(sessionId, taskId)
  if (stored === undefined || stored === null) {
    return result
  }
  const config = stored.config ?? {}
  const enriched = {
    ...result,
    triggerConfig: { ...(config.triggerConfig ?? {}) },
    deliveryHint: config.deliveryHint ?? true,
  }
  const events = Array.isArray(config.triggerEvents) ? config.triggerEvents : []
  if (events.length > 0) {
    enriched.resolvedTriggerEvents = events.map((name) => {
      try {
        return expandTriggerEventName(sessionId, name)
      } catch {
        return name
      }
    })
  }
  if (config.actionConfig === null || config.actionConfig === undefined || config.actionConfig === '') {
    enriched.warnings = ['任务没有 actions（actionConfig 为空），触发时不会产生任何效果']
  }
  try {
    const nextAt = lifecycle.nextAt(taskId)
    enriched.nextAt = nextAt
    enriched.nextAtLocal = nextAt === null ? null : epochToLocal(nextAt, undefined)
  } catch {
    // 查询下次触发时间失败不影响创建结果
  }
  return enriched
}

/**
 * 安全策略快照 → 工具结果（三个数组整体返回）。
 *
 * @param {import('../contracts/index.js').SecurityPolicy} policy
 * @returns {object}
 */
function policyOf(policy) {
  return {
    shellWhitelist: [...policy.shellWhitelist],
    webWhitelist: [...policy.webWhitelist],
    fakeIpCidrs: [...policy.fakeIpCidrs],
  }
}

/**
 * trigger_security 的授权规则：`op=get`（只读白名单）免授权，其余写操作 ask。
 *
 * @returns {import('../contracts/index.js').ToolAuthRule}
 */
function securityRule() {
  const opLabel = (args) => (typeof args?.op === 'string' && args.op !== '' ? args.op : '<未知>')
  return {
    evaluate({ args }) {
      return args?.op === 'get' ? 'allow' : 'ask'
    },
    reason(args) {
      return `dsh-trigger 需要用户授权：修改安全白名单（${opLabel(args)}）`
    },
    displayReason(args) {
      return {
        en: `dsh-trigger needs approval to modify the security whitelist (${opLabel(args)})`,
        zh: `dsh-trigger 需要授权修改安全白名单（${opLabel(args)}）`,
      }
    },
  }
}

/**
 * trigger_kv 的授权规则（与 trigger_var 同形状）：
 * - `op=list`：默认合并 global → ask；`includeGlobal:false` 只列本会话 → allow；
 * - `op=get`：裸 key/本会话前缀 → allow；`global/` 或其它会话 → ask；
 * - `op=set`：写目标由 B22 权限矩阵兜底（会话任务写不了 global/其它会话）→ allow。
 *
 * @returns {import('../contracts/index.js').ToolAuthRule}
 */
function kvRule() {
  const targetOf = (args) => {
    const key = args?.key
    return typeof key === 'string' && key !== '' ? key : '<未知 key>'
  }
  return {
    evaluate({ args, callerSessionId }) {
      const op = args?.op
      if (op === 'list') {
        return args?.includeGlobal === false ? 'allow' : 'ask'
      }
      if (op === 'get') {
        const key = args?.key
        if (typeof key !== 'string' || !key.includes('/')) {
          return 'allow'
        }
        if (key.startsWith('global/')) {
          return 'ask'
        }
        const sid = key.slice(0, key.indexOf('/'))
        return sid === callerSessionId ? 'allow' : 'ask'
      }
      return 'allow'
    },
    reason(args) {
      if (args?.op === 'list') {
        return args?.includeGlobal === false
          ? 'dsh-trigger 需要用户授权：列出键值'
          : 'dsh-trigger 需要用户授权：列出键值（包含全局作用域）'
      }
      return `dsh-trigger 需要用户授权：读取键值 ${targetOf(args)}（跨作用域）`
    },
    displayReason(args) {
      if (args?.op === 'list') {
        return args?.includeGlobal === false
          ? {
              en: 'dsh-trigger needs approval to list keys',
              zh: 'dsh-trigger 需要授权列出键值',
            }
          : {
              en: 'dsh-trigger needs approval to list keys (includes global scope)',
              zh: 'dsh-trigger 需要授权列出键值（包含全局作用域）',
            }
      }
      const target = targetOf(args)
      return {
        en: `dsh-trigger needs approval to read key "${target}" from another scope`,
        zh: `dsh-trigger 需要授权读取其他作用域的键值 ${target}`,
      }
    },
  }
}

/**
 * 一个值在 list 输出里的形状：标量原样类型 + 字符串截断预览。
 *
 * @param {unknown} value
 * @returns {{ type: 'string' | 'number' | 'boolean', preview: string, truncated: boolean }}
 */
function kvPreview(value) {
  if (typeof value === 'string') {
    return {
      type: 'string',
      preview: value.length > KV_PREVIEW_CHARS ? value.slice(0, KV_PREVIEW_CHARS) : value,
      truncated: value.length > KV_PREVIEW_CHARS,
    }
  }
  if (typeof value === 'number') {
    return { type: 'number', preview: String(value), truncated: false }
  }
  return { type: 'boolean', preview: String(value), truncated: false }
}

/**
 * 合并一个读视图（会话作用域时 global 在前、session 覆盖同名 key）并生成 list 条目。
 *
 * @param {{ getScope: (sessionId: string | null) => any }} keyStore
 * @param {string | null} sessionId
 * @param {boolean} includeGlobal
 * @param {string | null} prefix
 * @returns {Array<Record<string, unknown>>}
 */
function collectKVItems(keyStore, sessionId, includeGlobal, prefix) {
  /** @type {Map<string, { key: string, fullKey: string, scope: 'global' | 'session', value: unknown, updatedAt: number | null }>} */
  const merged = new Map()
  /** @type {(string | null)[]} */
  const scopes = sessionId === null
    ? [null]
    : (includeGlobal ? [null, sessionId] : [sessionId])
  for (const scopeId of scopes) {
    const scope = keyStore.getScope(scopeId)
    if (scope === undefined || scope === null || typeof scope.list !== 'function') {
      continue
    }
    for (const { key, value, updatedAt } of scope.list()) {
      merged.set(key, {
        key,
        fullKey: `${scopeId === null ? 'global' : scopeId}/${key}`,
        scope: scopeId === null ? 'global' : 'session',
        value,
        updatedAt: typeof updatedAt === 'number' ? updatedAt : null,
      })
    }
  }
  const items = []
  for (const entry of merged.values()) {
    if (prefix !== null && !entry.key.startsWith(prefix)) {
      continue
    }
    items.push({
      key: entry.key,
      fullKey: entry.fullKey,
      scope: entry.scope,
      updatedAt: entry.updatedAt,
      ...kvPreview(entry.value),
    })
  }
  items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return items
}

/**
 * 创建 12 个工具定义。
 *
 * @param {object} options
 * @param {Function} options.defineTool 宿主 defineTool
 * @param {{ post: Function }} options.inbox
 * @param {{ ensureScope: Function }} options.lifecycle
 * @param {object} options.taskStorage
 * @param {{ get: Function, getScope: Function }} options.keyStore
 * @param {object} options.runStore
 * @param {object} options.poolStore
 * @param {object} options.security
 * @param {{ now: () => number }} options.clock
 * @returns {{ definition: object, rule: import('../contracts/index.js').ToolAuthRule }[]}
 */
export function createDefinitions(options) {
  const { defineTool, inbox, lifecycle, taskStorage, keyStore, runStore, poolStore, security, clock } = options

  const taskRule = () => currentSessionTask()

  return [
    {
      definition: defineTool({
        name: 'trigger_create',
        description:
          '创建自动化任务：触发条件命中后执行动作（发提示词/事件、写变量、抽池文案）。支持 9 种触发器。'
          + '返回 task 及 triggerConfig/deliveryHint/resolvedTriggerEvents/nextAt；无 actions 时含 warnings。'
          + '选型：定点 at、间隔 periodic、延时 after、日历 cron、事件 event、变量 variable、'
          + '关键词 keyword、命令 shell、网址 web。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          trigger: {
            type: 'object',
            additionalProperties: true,
            required: true,
            description:
              'type：at|after|periodic|cron|event|variable|keyword|shell|web。'
              + '必填：at→at|relative（如 "2026-01-02 09:00"、"30m"）；after→delayMs；periodic→intervalMs；'
              + 'cron→expression；event→events；variable→name；'
              + 'keyword→keywords/source/caseSensitive/cooldownTurns（只做字面包含，仅会话任务；'
              + 'cooldownTurns 缺省=直到下一条真实用户消息，0=不冷却，N=跳过之后 N 个 turn）；'
              + 'shell→command；web→url。'
              + PROBE_HINT + '。字段/示例见 trigger_help("<type>")。',
          },
          name: { type: 'string', description: '任务显示名（可省）' },
          events: {
            type: 'array',
            items: { type: 'string' },
            description: '额外监听事件（可省）；' + EVENTS_RULE,
          },
          filter: { type: 'string', description: '执行前过滤：' + EXPR_HINT },
          actions: {
            type: 'array',
            items: { type: 'object', additionalProperties: true },
            description: ACTIONS_SHAPE + '。全局任务不能 sendPrompt。' + ACTIONS_HINT,
          },
          delayMs: { type: 'integer', description: '触发并过滤后延迟执行，毫秒（1s~24h）' },
          maxPerDay: { type: 'integer', description: '每日执行上限（只计 executed）' },
          maxTotal: { type: 'integer', description: '累计执行上限（只计 executed）' },
          available: { type: 'boolean', description: '是否启用（默认 true）' },
          deliveryHint: { type: 'boolean', description: '提示词加 [TRIGGER DELIVERY] 围栏（默认 true）' },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = resolveScope(args, callerSessionIdOf(exec))
          const spec = createSpec(args)
          const result = await postCommand(inbox, { kind: 'task.create', sessionId, spec })
          return success(enrichCreatedResult(result, { sessionId, taskStorage, lifecycle }))
        },
      }),
      rule: taskRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_delay',
        description:
          '让自己在 N 毫秒后收到一条提示词并继续（替代长 sleep）；等价 after + sendPrompt。'
          + '每会话仅一条，触发后自动删除，重启重新计时。返回 {ok,task,fireAtHint}。',
        parameters: {
          delayMs: { type: 'integer', required: true, description: '延迟毫秒（1s~365 天）' },
          prompt: { type: 'string', description: '唤醒提示词（可省）' },
          name: { type: 'string', description: '任务显示名（可省）' },
          filter: { type: 'string', description: '唤醒前过滤（可省）；' + EXPR_HINT },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = callerSessionIdOf(exec)
          const delayMs = requirePositiveInteger(args, 'delayMs', 'delayMs 必须是正整数毫秒')
          const spec = createDelaySpec(args)
          const result = await postCommand(inbox, { kind: 'task.create', sessionId, spec })
          const clamped = Math.min(AFTER_MAX_MS, Math.max(AFTER_MIN_MS, delayMs))
          const fireAtHint = epochToLocal(clock.now() + clamped, undefined)
          return { ok: true, task: result?.task, fireAtHint }
        },
      }),
      rule: taskRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_update',
        description:
          '修改任务：读旧任务→用 patch 覆盖→整体校验保存（只给要改的字段）。'
          + 'trigger 需完整配置（字段同 create）；探针命令/URL 变化或重新启用时重检白名单。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', required: true, description: '任务 id' },
          patch: {
            type: 'object',
            additionalProperties: true,
            required: true,
            description:
              '可改：name/available/events/filter/actions/delayMs/maxPerDay/maxTotal/deliveryHint/trigger。'
              + 'actions 与 trigger 写法见 trigger_help("actions")。',
          },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = resolveScope(args, callerSessionIdOf(exec))
          const taskId = requireString(args, 'taskId', 'taskId 必须是非空字符串')
          await ensureScope(lifecycle, sessionId)
          const task = taskStorage.getTask(sessionId, taskId)
          if (task === undefined) {
            throw notFound(`任务不存在: ${taskId}`)
          }
          // 先读任务再校验 patch 内容：空 patch 也走完"读 → 重建"再拒绝（§5.3 流程）。
          const patch = assertPatch(args.patch)
          const spec = applyPatch(specFromTask(task), patch)
          const result = await postCommand(inbox, {
            kind: 'task.update',
            sessionId,
            taskId,
            spec,
          })
          return success(result)
        },
      }),
      rule: taskRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_delete',
        description:
          '删除任务，使其不再触发；一次性任务（at/after/once 探针）触发后自动删除。' + BATCH_RULE,
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: {
            oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
            required: true,
            description: '任务 id（字符串或数组）',
          },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = resolveScope(args, callerSessionIdOf(exec))
          if (args.taskId === undefined) {
            throw invalidInput('taskId 必填：字符串或非空字符串数组')
          }
          const taskId = optionalTaskIds(args.taskId)
          if (Array.isArray(taskId)) {
            const deleted = []
            const missing = []
            const failed = []
            for (const id of taskId) {
              try {
                await postCommand(inbox, { kind: 'task.delete', sessionId, taskId: id })
                deleted.push(id)
              } catch (error) {
                if (error !== null && typeof error === 'object' && error.code === 'not-found') {
                  missing.push(id)
                } else {
                  failed.push({
                    taskId: id,
                    message: error instanceof Error ? error.message : String(error),
                  })
                }
              }
            }
            return success({ deleted, missing, failed })
          }
          await postCommand(inbox, { kind: 'task.delete', sessionId, taskId })
          return success({ taskId, deleted: true })
        },
      }),
      rule: taskRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_get',
        description:
          '查任务：省略 taskId 返回列表（含 actionConfig/nextAt/nextAtLocal）；给 taskId 返回详情'
          + '（触发配置、filter/actions 源码、启停、版本、执行计数、nextAt；null=当前无排期）。' + BATCH_RULE,
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: {
            oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
            description: '任务 id；省略=列表，单值=详情，数组=批量详情',
          },
          availableOnly: { type: 'boolean', description: '列表：只看启用中的' },
          triggerType: { type: 'string', description: '列表：按触发类型过滤（如 cron）' },
          limit: { type: 'integer', description: '分页大小，默认 50，1~200' },
          offset: { type: 'integer', description: '分页偏移，默认 0' },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = resolveScope(args, callerSessionIdOf(exec))
          const taskIdArg = optionalTaskIds(args.taskId)

          if (Array.isArray(taskIdArg)) {
            await ensureScope(lifecycle, sessionId)
            const items = []
            const missing = []
            for (const taskId of taskIdArg) {
              const task = taskStorage.getTask(sessionId, taskId)
              if (task === undefined) {
                missing.push(taskId)
                continue
              }
              let nextAt = null
              try {
                nextAt = lifecycle.nextAt(taskId)
              } catch {
                nextAt = null
              }
              const { ok: _ok, ...detail } = detailOf(task)
              items.push({
                ...detail,
                nextAt,
                nextAtLocal: nextAt === null ? null : epochToLocal(nextAt, undefined),
              })
            }
            return success({ items, missing })
          }

          if (taskIdArg !== undefined) {
            const taskId = requireString(args, 'taskId', 'taskId 必须是非空字符串')
            await ensureScope(lifecycle, sessionId)
            const task = taskStorage.getTask(sessionId, taskId)
            if (task === undefined) {
              throw notFound(`任务不存在: ${taskId}`)
            }
            const nextAt = lifecycle.nextAt(taskId)
            return {
              ...detailOf(task),
              nextAt,
              nextAtLocal: nextAt === null ? null : epochToLocal(nextAt, undefined),
            }
          }

          const availableOnly = optionalBoolean(
            args,
            'availableOnly',
            'availableOnly 必须是布尔值',
          )
          const triggerType = optionalString(args, 'triggerType', 'triggerType 必须是字符串')
          const limit = clampLimit(args.limit)
          const offset = clampOffset(args.offset)
          await ensureScope(lifecycle, sessionId)

          const items = []
          for (const task of taskStorage.getTaskIterator(sessionId)) {
            if (availableOnly === true && task.available === false) {
              continue
            }
            if (triggerType !== undefined && task.config.triggerType !== triggerType) {
              continue
            }
            items.push(summaryOf(task))
          }
          items.sort((left, right) =>
            left.taskId < right.taskId ? -1 : left.taskId > right.taskId ? 1 : 0,
          )
          const page = paginate(items, { limit, offset })
          // 只在当前页补充 nextAt/actionConfig，避免为整表计算排期。
          const enriched = page.items.map((item) => {
            const task = taskStorage.getTask(sessionId, item.taskId)
            let nextAt = null
            try {
              nextAt = lifecycle.nextAt(item.taskId)
            } catch {
              nextAt = null
            }
            return {
              ...item,
              actionConfig: task === undefined ? null : (task.config.actionConfig ?? null),
              nextAt,
              nextAtLocal: nextAt === null ? null : epochToLocal(nextAt, undefined),
            }
          })
          return success({ items: enriched, total: page.total, hasMore: page.hasMore })
        },
      }),
      rule: taskRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_record_list',
        description:
          '查执行记录（新→旧）：每次触发是否执行/跳过/延迟/出错、原因、错误、投递正文；排错先看这里。'
          + '记录字段与原因码见 trigger_help("records")。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', description: '只看某个任务的记录' },
          result: { type: 'string', enum: ['executed', 'skipped', 'delayed', 'error'], description: '按结果过滤' },
          simulated: { type: 'boolean', description: 'true=仅模拟记录，false=仅真实记录' },
          from: { type: 'integer', description: '起始时间戳（毫秒，含）' },
          to: { type: 'integer', description: '结束时间戳（毫秒，含）' },
          limit: { type: 'integer', description: '分页大小，默认 50，1~200' },
          offset: { type: 'integer', description: '分页偏移，默认 0' },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = resolveScope(args, callerSessionIdOf(exec))

          let resultFilter
          if (args.result !== undefined) {
            if (!RUN_RESULTS.has(args.result)) {
              throw invalidInput(`result 只允许 executed/skipped/delayed/error: ${String(args.result)}`)
            }
            resultFilter = args.result
          }
          const taskId = optionalNonEmptyString(args, 'taskId', 'taskId 必须是非空字符串')
          const simulatedFilter = optionalBoolean(
            args,
            'simulated',
            'simulated 必须是布尔值',
          )
          const from = optionalFiniteNumber(args, 'from', 'from 必须是毫秒时间戳')
          const to = optionalFiniteNumber(args, 'to', 'to 必须是毫秒时间戳')
          const limit = clampLimit(args.limit)
          const offset = clampOffset(args.offset)

          await ensureScope(lifecycle, sessionId)
          const scope = await runStore.openScope(sessionId)
          /** @type {Record<string, unknown>} */
          const query = { limit, offset }
          if (taskId !== undefined) {
            query.taskId = taskId
          }
          if (resultFilter !== undefined) {
            query.result = resultFilter
          }
          if (simulatedFilter !== undefined) {
            query.simulated = simulatedFilter
          }
          if (from !== undefined) {
            query.from = from
          }
          if (to !== undefined) {
            query.to = to
          }
          const page = await scope.read(query)
          return success({ records: page.records, hasMore: page.hasMore === true })
        },
      }),
      rule: taskRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_var',
        description:
          '读写任务变量：' + VARIABLE_RULE + '。内存态（重启丢失）；手动 set 不触发 variable 触发器。'
          + '作用域/读写规则见 trigger_help("scopes")。',
        parameters: {
          op: { type: 'string', enum: ['get', 'list', 'set'], required: true, description: 'get 读单个；list 列可见；set 写入' },
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          name: { type: 'string', description: '变量名（get/set 必填；可带 global/ 或 <sid>/ 前缀）' },
          taskId: { type: 'string', description: '可选任务上下文（影响裸名解析）' },
          includeGlobal: { type: 'boolean', description: 'list 是否含全局变量（默认 true）' },
          value: {
            oneOf: [{ type: 'boolean' }, { type: 'number' }, { type: 'string' }, { type: 'null' }],
            description: 'set 的值（null=删除）',
          },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const op = args.op
          if (!VAR_OPS.has(op)) {
            throw invalidInput(`未知 var op: ${String(op)}`)
          }
          const sessionId = resolveScope(args, callerSessionIdOf(exec))

          if (op === 'list') {
            const includeGlobal = args.includeGlobal !== false
            await ensureScope(lifecycle, sessionId)
            const items = includeGlobal || sessionId === null
              ? taskStorage.getVarIterator(sessionId, { includeGlobal })
              : taskStorage.getVarIterator(sessionId, { includeGlobal: false })
            return success({ items })
          }

          if (op === 'get') {
            const name = requireString(args, 'name', 'name 必须是非空字符串')
            const taskId = optionalNonEmptyString(args, 'taskId', 'taskId 必须是非空字符串')
            await ensureScope(lifecycle, sessionId)
            const fullName = taskStorage.getVarFullNameRd(sessionId, taskId ?? null, name)
            if (fullName === null) {
              return success({ name, value: null })
            }
            const value = taskStorage.getVar(sessionId, taskId ?? null, name)
            return success({ name, fullName, value: value === undefined ? null : value })
          }

          const name = requireString(args, 'name', 'name 必须是非空字符串')
          if (!Object.hasOwn(args, 'value')) {
            throw invalidInput('value 必填（null 表示删除）')
          }
          const value = args.value
          const validValue =
            value === null ||
            typeof value === 'boolean' ||
            typeof value === 'string' ||
            (typeof value === 'number' && Number.isFinite(value))
          if (!validValue) {
            throw invalidInput('value 只允许标量（null/boolean/number/string）')
          }
          const taskId = optionalNonEmptyString(args, 'taskId', 'taskId 必须是非空字符串')
          /** @type {Record<string, unknown>} */
          const command = { kind: 'var.set', sessionId, name, value }
          if (taskId !== undefined) {
            command.taskId = taskId
          }
          const result = await postCommand(inbox, command)
          // 与 get/list 对齐：返回裸名 + 实际写入的完整名（set 之前只给完整名，容易误解）。
          return success({
            name,
            fullName: result?.name ?? null,
            value: result?.value ?? null,
          })
        },
      }),
      rule: varRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_kv',
        description:
          '读写显式键值持久化（跨重启保留，与内存变量独立）：op=list 列 key（值只给预览）、'
          + 'op=get 读完整值、op=set 写入（value=null 删除）。'
          + '作用域/读写规则见 trigger_help("scopes")，键值说明见 trigger_help("actions")。',
        parameters: {
          op: {
            type: 'string',
            enum: ['list', 'get', 'set'],
            required: true,
            description: 'list 列可见 key；get 读单个；set 写入（value=null 删除）',
          },
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          key: {
            type: 'string',
            description: 'key（get/set 必填）：裸 key、global/<key> 或 <sessionId>/<key>；规则同变量名',
          },
          value: {
            oneOf: [{ type: 'boolean' }, { type: 'number' }, { type: 'string' }, { type: 'null' }],
            description: 'set 的值；null 表示删除',
          },
          prefix: { type: 'string', description: 'list 的 key 前缀过滤（可省）' },
          includeGlobal: {
            type: 'boolean',
            description: 'list 是否合并 global 作用域（默认 true）',
          },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const op = args.op
          if (!KV_OPS.has(op)) {
            throw invalidInput(`未知 kv op: ${String(op)}`)
          }
          const sessionId = resolveScope(args, callerSessionIdOf(exec))

          if (op === 'list') {
            const includeGlobal = args.includeGlobal !== false
            const prefix = args.prefix === undefined || args.prefix === null ? null : args.prefix
            if (prefix !== null && (typeof prefix !== 'string' || prefix === '')) {
              throw invalidInput('prefix 必须是非空字符串或省略')
            }
            await ensureScope(lifecycle, sessionId)
            if (sessionId !== null && includeGlobal) {
              await ensureScope(lifecycle, null)
            }
            const items = collectKVItems(keyStore, sessionId, includeGlobal, prefix)
            return success({ items, sessionId })
          }

          const key = requireString(args, 'key', 'key 必须是非空字符串')

          if (op === 'get') {
            const ref = parseKeyRef(key)
            await ensureScope(lifecycle, sessionId)
            if (sessionId !== null) {
              await ensureScope(lifecycle, null)
            }
            const candidates = readKeyCandidates(sessionId, key)
            for (const fullKey of candidates) {
              const value = keyStore.get(fullKey)
              if (value !== undefined) {
                return success({ key: ref.segment, fullKey, value })
              }
            }
            return success({ key: ref.segment, value: null })
          }

          // set
          if (!Object.hasOwn(args, 'value')) {
            throw invalidInput('value 必填（null 表示删除）')
          }
          const value = args.value
          const validValue =
            value === null
            || typeof value === 'boolean'
            || typeof value === 'string'
            || (typeof value === 'number' && Number.isFinite(value))
          if (!validValue) {
            throw invalidInput('value 只允许标量（null/boolean/number/string）')
          }
          const result = await postCommand(inbox, {
            kind: 'kv.set',
            sessionId,
            key,
            value,
          })
          return success({
            key: result?.key ?? key,
            fullKey: result?.fullKey ?? null,
            value: result?.value ?? null,
          })
        },
      }),
      rule: kvRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_pool',
        description:
          '维护随机内容池：prompt=文案池（promptPool(name) 抽一条），event=事件池（sentEventPool 随机发）。'
          + 'entry_set 不传 id=新增条目、传 id=修改条目；读操作免授权，写需授权。用法见 trigger_help("actions")。',
        parameters: {
          op: {
            type: 'string',
            enum: ['list', 'get', 'create', 'delete', 'entry_set', 'entry_delete', 'preview'],
            required: true,
            description: 'list/get/preview 只读；create/delete/entry_set/entry_delete 写',
          },
          kind: { type: 'string', enum: ['prompt', 'event'], required: true, description: 'prompt=文案池；event=事件池' },
          name: { type: 'string', description: '池名（除 list 外必填）' },
          id: { type: 'string', description: '条目 id（entry_set 省略=新建；entry_delete 必填）' },
          value: { type: 'string', description: '条目内容（entry_set 必填）' },
          weight: { type: 'number', description: '条目权重（默认 1，>=0）' },
          count: { type: 'integer', description: 'preview 抽取条数（默认 1，1~100）' },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          // 池是全局资源（没有 scope 概念）：这里只校验调用者存在，避免无会话上下文调用。
          callerSessionIdOf(exec)
          const op = args.op
          if (!POOL_OPS.has(op)) {
            throw invalidInput(`未知 pool op: ${String(op)}`)
          }
          const kind = args.kind
          if (!POOL_KINDS.has(kind)) {
            throw invalidInput('kind 必须是 prompt 或 event')
          }

          if (op === 'list') {
            const names = poolStore.listPools(kind)
            return success({ items: names.map((name) => ({ name })) })
          }

          if (op === 'get') {
            const name = requireString(args, 'name', 'name 必须是非空字符串')
            const pool = poolStore.getPool(kind, name)
            if (pool === undefined) {
              throw notFound(`池不存在: ${kind}/${name}`)
            }
            return success({
              name: pool.name,
              revision: pool.revision,
              weightSum: pool.weightSum,
              entries: pool.entries,
            })
          }

          if (op === 'create') {
            const name = requireString(args, 'name', 'name 必须是非空字符串')
            const pool = await poolStore.createPool(kind, name)
            return success({ pool })
          }

          if (op === 'delete') {
            const name = requireString(args, 'name', 'name 必须是非空字符串')
            await poolStore.deletePool(kind, name)
            return success({ name, deleted: true })
          }

          if (op === 'entry_set') {
            const name = requireString(args, 'name', 'name 必须是非空字符串')
            if (typeof args.value !== 'string') {
              throw invalidInput('value 必须是字符串')
            }
            const weight = resolveWeight(args.weight)
            const id = optionalNonEmptyString(args, 'id', 'id 必须是非空字符串')
            const entry =
              id === undefined
                ? await poolStore.upsertEntry(kind, name, { value: args.value, weight })
                : await poolStore.updateEntry(kind, name, id, { value: args.value, weight })
            return success({ entry })
          }

          if (op === 'entry_delete') {
            const name = requireString(args, 'name', 'name 必须是非空字符串')
            const id = requireString(args, 'id', 'id 必须是非空字符串')
            await poolStore.deleteEntry(kind, name, id)
            return success({ name, id, deleted: true })
          }

          // preview
          const name = requireString(args, 'name', 'name 必须是非空字符串')
          const count = clampPreviewCount(args.count)
          return success({ items: poolStore.draw(kind, name, count) })
        },
      }),
      rule: poolRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_security',
        description:
          '读/改安全白名单：shell 命令、web URL、fake-ip 段；' + PROBE_HINT + '。'
          + 'op=add/remove 单条增删（field+entry，幂等）；op=update 整体替换指定数组。op=get 免授权，写操作需要用户授权。',
        parameters: {
          op: { type: 'string', enum: ['get', 'update', 'add', 'remove'], required: true, description: 'get/update/add/remove' },
          field: { type: 'string', enum: ['shellWhitelist', 'webWhitelist', 'fakeIpCidrs'], description: 'add/remove 的目标数组' },
          entry: { type: 'string', description: 'add/remove 的单条内容' },
          patch: { type: 'object', additionalProperties: true, description: 'update 的补丁：shellWhitelist/webWhitelist/fakeIpCidrs（整体替换，未提供的不变）' },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          callerSessionIdOf(exec)
          const op = args.op
          if (!SECURITY_OPS.has(op)) {
            throw invalidInput(`未知 security op: ${String(op)}`)
          }
          if (op === 'get') {
            return success(policyOf(security.getPolicy()))
          }
          if (op === 'add' || op === 'remove') {
            const field = args.field
            if (!SECURITY_FIELDS.includes(field)) {
              throw invalidInput('field 必须是 shellWhitelist / webWhitelist / fakeIpCidrs')
            }
            const entry = requireString(args, 'entry', 'entry 必须是非空字符串')
            const policy = security.getPolicy()
            const current = [...policy[field]]
            const exists = current.includes(entry)
            if ((op === 'add' && exists) || (op === 'remove' && !exists)) {
              return success({ ...policyOf(policy), changed: false, field, entry })
            }
            const next = op === 'add'
              ? [...current, entry]
              : current.filter((item) => item !== entry)
            await security.updatePolicy({ [field]: next })
            return success({ ...policyOf(security.getPolicy()), changed: true, field, entry })
          }
          const patch = args.patch === undefined ? {} : args.patch
          if (!isPlainObject(patch)) {
            throw invalidInput('patch 必须是对象')
          }
          await security.updatePolicy(patch)
          return success(policyOf(security.getPolicy()))
        },
      }),
      rule: securityRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_help',
        description:
          '按主题取使用手册（不占常驻上下文；写配置不确定时先查一篇）。'
          + 'at=定时；after=稍后；periodic=间隔；cron=日历；event=事件；variable=变量变更；keyword=关键词；'
          + 'shell=命令探针；web=URL 探针；expressions=表达式/函数；actions=动作/池；'
          + 'simulate=模拟；scopes=作用域/变量/事件；records=记录/排错；all=全部。',
        parameters: {
          topic: {
            type: 'string',
            enum: listHelpTopics(),
            required: true,
            description: '主题（见工具说明）',
          },
        },
        output: HELP_OUTPUT,
        async execute(args, exec) {
          callerSessionIdOf(exec)
          const topic = args.topic
          if (typeof topic !== 'string' || topic === '') {
            throw invalidInput('topic 必须是非空字符串')
          }
          const content = getHelpContent(topic)
          if (content === undefined) {
            throw invalidInput(`未知 help 主题: ${topic}；可用主题：${listHelpTopics().join('/')}`)
          }
          return success({ topic, content })
        },
      }),
      rule: allowAll(),
    },
    {
      definition: defineTool({
        name: 'trigger_simulate',
        description:
          '模拟一次触发（dry-run）：假设任务此刻命中，跑真实链路（filter/限额/动作/链式），'
          + '但不执行命令、不投递提示词、不写状态、不排期、不删任务；写入 simulated 记录并返回摘要。'
          + '参数与返回见 trigger_help("simulate")。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', required: true, description: '要模拟的任务 id（可停用）' },
          now: { type: 'number', description: '虚拟触发时刻（epoch ms）' },
          probe: { type: 'object', additionalProperties: true, description: '假装的探针结果' },
          lastProbe: { type: 'object', additionalProperties: true, description: '上一轮探针结果' },
          vars: { type: 'object', additionalProperties: true, description: '触发期变量覆盖' },
          event: { type: 'string', description: '假装命中的事件名' },
          variable: { type: 'object', additionalProperties: true, description: '假装变更的变量 {name,value}' },
          text: { type: 'string', description: 'keyword 触发器：假装出现的正文，用于字面匹配' },
          state: { type: 'object', additionalProperties: true, description: '任务状态覆盖' },
          variables: { type: 'object', additionalProperties: true, description: '存储变量覆盖' },
          maxRounds: { type: 'integer', description: '轮次上限（默认 64）' },
          maxDelayWakes: { type: 'integer', description: '延时唤醒上限（默认 16）' },
          maxVirtualMs: { type: 'integer', description: '虚拟时钟上限（默认 7 天）' },
          includeRecords: { type: 'boolean', description: '返回记录（默认 true）' },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const callerSessionId = callerSessionIdOf(exec)
          const sessionId = resolveScope(args, callerSessionId)
          const taskId = requireString(args, 'taskId', 'taskId 必须是非空字符串')
          /** @type {Record<string, unknown>} */
          const params = {}
          for (const key of [
            'now',
            'probe',
            'lastProbe',
            'vars',
            'event',
            'variable',
            'text',
            'state',
            'variables',
            'maxRounds',
            'maxDelayWakes',
            'maxVirtualMs',
            'includeRecords',
          ]) {
            if (args[key] !== undefined) {
              params[key] = args[key]
            }
          }
          const result = await postCommand(inbox, {
            kind: 'task.simulate',
            sessionId,
            taskId,
            params,
          })
          return success(result)
        },
      }),
      rule: taskRule(),
    },
  ]
}
