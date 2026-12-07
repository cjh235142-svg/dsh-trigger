/**
 * B18 9 个 `trigger_*` 工具定义（《工具层设计》§5）。
 *
 * 每个定义返回 `{ definition, rule }`：definition 交给宿主 `tools.register`，
 * rule 交给 B17 `authorizer.registerRule`（授权绑定见 §7）。
 *
 * 工具只做参数收集/校验、命令投递、结果组装；业务校验与副作用全在 B16/B15。
 */

import { askAll, currentSessionTask } from '../auth/rules.js'
import { epochToLocal } from '../core/time.js'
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
  optionalString,
  paginate,
  requireString,
  success,
} from './results.js'
import { callerSessionIdOf, ensureScope, resolveScope } from './scope.js'
import {
  applyPatch,
  assertPatch,
  createDelaySpec,
  createSpec,
  specFromTask,
} from './task-spec.js'

/** scope 参数的统一 description（《工具层设计》§3）。 */
const SCOPE_DESCRIPTION = '目标作用域：省略=当前会话；`global`=全局；其它=会话 id'

/** trigger_var 允许的 op。 */
const VAR_OPS = new Set(['get', 'list', 'set'])

/** trigger_pool 允许的 op。 */
const POOL_OPS = new Set(['list', 'get', 'create', 'delete', 'entry_set', 'entry_delete', 'preview'])

/** trigger_pool 中放行的只读 op（其余 ask，见 §7）。 */
const POOL_READ_OPS = new Set(['list', 'get', 'preview'])

/** 池 kind。 */
const POOL_KINDS = new Set(['prompt', 'event'])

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
    state: task.state ?? null,
  }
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
 * 创建 9 个工具定义。
 *
 * @param {object} options
 * @param {Function} options.defineTool 宿主 defineTool
 * @param {{ post: Function }} options.inbox
 * @param {{ ensureScope: Function }} options.lifecycle
 * @param {object} options.taskStorage
 * @param {object} options.runStore
 * @param {object} options.poolStore
 * @param {object} options.security
 * @param {{ now: () => number }} options.clock
 * @returns {{ definition: object, rule: import('../contracts/index.js').ToolAuthRule }[]}
 */
export function createDefinitions(options) {
  const { defineTool, inbox, lifecycle, taskStorage, runStore, poolStore, security, clock } = options

  const taskRule = () => currentSessionTask()

  return [
    {
      definition: defineTool({
        name: 'trigger_create',
        description:
          '创建触发器任务。trigger 按 type 判别：at（at 或 relativeMs）/after/periodic/cron/event/variable/shell/web；actions 为动作糖数组（sendPrompt/sendEvent/sentEventPool/setVar/expression）。时间参数单位都是毫秒。periodic 可带 random 分布规格（uniform/normal/exponential）实现随机间隔。注意：创建（启用状态）shell/web 探针时会做可运行性预检——shell 命令须在 shell 白名单内且 bwrap 沙箱可用，web URL 须在 web 白名单内且不是内网/回环/保留地址；不满足会被拒绝并提示原因与配置入口（改白名单用 trigger_security op=update，需用户授权）。可用 available:false 先建草稿，启用时再校验。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          trigger: {
            type: 'object',
            additionalProperties: true,
            required: true,
            description:
              '触发器规格（必填）。type=at 时用 at（YYYY-MM-DDTHH:mm:ss 本地时间）或 relativeMs（正整数毫秒）二选一；after 用 delayMs；periodic/shell/web 用 intervalMs（periodic 可加 random 分布：{kind:"uniform",minMs,maxMs} / {kind:"normal",meanMs,stddevMs} / {kind:"exponential",meanMs}）；cron 用 expression；event 用 events；variable 用 name。',
          },
          name: { type: 'string', description: '任务显示名' },
          events: {
            type: 'array',
            items: { type: 'string' },
            description: '监听事件名（裸名=任务作用域；带前缀=显式跨作用域）',
          },
          filter: { type: 'string', description: '过滤表达式源码；缺省不过滤' },
          actions: {
            type: 'array',
            items: { type: 'object', additionalProperties: true },
            description: '动作糖数组：sendPrompt/sendEvent/sentEventPool/setVar/expression',
          },
          delayMs: { type: 'integer', description: '任务级触发后延时（毫秒）' },
          maxPerDay: { type: 'integer', description: '每日执行次数上限' },
          maxTotal: { type: 'integer', description: '总执行次数上限' },
          available: { type: 'boolean', description: '是否启用；缺省 true' },
          deliveryHint: {
            type: 'boolean',
            description: '投递时加“[TRIGGER DELIVERY]”围栏提示 agent 这是触发器消息；缺省 true，false = 原文投递',
          },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = resolveScope(args, callerSessionIdOf(exec))
          const spec = createSpec(args)
          const result = await postCommand(inbox, { kind: 'task.create', sessionId, spec })
          return success(result)
        },
      }),
      rule: taskRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_delay',
        description:
          '创建一个"延迟唤醒"任务（会话级单例）：delayMs 后给当前会话发送提示词（排期按 [1 秒, 365 天] clamp）。没有 scope 参数；全局任务没有会话可唤醒。第二次创建会被 B16 拒绝。',
        parameters: {
          delayMs: {
            type: 'integer',
            required: true,
            description: '延迟毫秒数；排期时按 [1 秒, 365 天] clamp（B11）',
          },
          prompt: { type: 'string', description: '唤醒提示词；缺省使用内置文案' },
          name: { type: 'string', description: '任务显示名' },
          filter: { type: 'string', description: '过滤表达式源码（可选）' },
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
          '修改任务：先读当前任务、按 canonical 配置重建完整 spec，再用 patch 覆盖后提交（全量替换语义）。patch 至少一个字段；trigger 提供时整体替换。探针任务在 shell 命令/web URL 变化或从停用改启用时会重新做可运行性预检。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', required: true, description: '任务 id' },
          patch: {
            type: 'object',
            additionalProperties: true,
            required: true,
            description:
              '要修改的字段：available/name/events/filter/actions/delayMs/maxPerDay/maxTotal/deliveryHint/trigger（trigger 需完整规格）',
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
        description: '删除任务（支持其他会话/全局，需授权）。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', required: true, description: '任务 id' },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = resolveScope(args, callerSessionIdOf(exec))
          const taskId = requireString(args, 'taskId', 'taskId 必须是非空字符串')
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
          '查询任务：省略 taskId = 列表（availableOnly/triggerType 过滤、limit/offset 分页、按 taskId 排序）；提供 taskId = 详情（canonical 字段与 state，表达式原样）。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', description: '任务 id；省略=列表，提供=详情' },
          availableOnly: { type: 'boolean', description: '列表：只看启用中的任务' },
          triggerType: { type: 'string', description: '列表：按触发类型过滤（如 cron/at）' },
          limit: { type: 'integer', description: '列表分页大小，默认 50，clamp 1..200' },
          offset: { type: 'integer', description: '列表分页偏移，默认 0，负数视为 0' },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          const sessionId = resolveScope(args, callerSessionIdOf(exec))

          if (args.taskId !== undefined) {
            const taskId = requireString(args, 'taskId', 'taskId 必须是非空字符串')
            await ensureScope(lifecycle, sessionId)
            const task = taskStorage.getTask(sessionId, taskId)
            if (task === undefined) {
              throw notFound(`任务不存在: ${taskId}`)
            }
            return detailOf(task)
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
          return success(paginate(items, { limit, offset }))
        },
      }),
      rule: taskRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_record_list',
        description:
          '查询执行记录（新→旧）：可按 taskId/result/from/to 过滤，limit/offset 分页；返回 B06 原样记录（含 detail）。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', description: '只看某个任务的记录' },
          result: {
            type: 'string',
            enum: ['executed', 'skipped', 'delayed', 'error'],
            description: '按执行结果过滤',
          },
          from: { type: 'integer', description: '起始时间（毫秒时间戳，含）' },
          to: { type: 'integer', description: '结束时间（毫秒时间戳，含）' },
          limit: { type: 'integer', description: '分页大小，默认 50，clamp 1..200' },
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
          '变量二级菜单。op=get：读变量（name 必填，未命中 value=null）；op=list：列出当前作用域可见变量（名字带 global/ 或会话前缀）；默认合并全局变量需要授权，includeGlobal=false 只列当前会话变量（免授权）；op=set：写变量（name、value 必填；value=null 删除）。可选 taskId 影响裸名解析。',
        parameters: {
          op: {
            type: 'string',
            enum: ['get', 'list', 'set'],
            required: true,
            description: '子操作：get / list / set',
          },
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          name: { type: 'string', description: '变量名（get/set 必填；裸名或带作用域前缀）' },
          taskId: { type: 'string', description: '可选任务上下文（影响裸名解析）' },
          includeGlobal: {
            type: 'boolean',
            description: 'op=list 时是否合并全局变量（缺省 true）；false=只列当前会话变量（免授权）',
          },
          value: {
            oneOf: [
              { type: 'boolean' },
              { type: 'number' },
              { type: 'string' },
              { type: 'null' },
            ],
            description: 'set 的新值（必填；null=删除）',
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
          return success({ name: result?.name, value: result?.value })
        },
      }),
      rule: varRule(),
    },
    {
      definition: defineTool({
        name: 'trigger_pool',
        description:
          '提示词池/事件池二级菜单。op=list：列池名；op=get：读池（name）；op=create：建池（name）；op=delete：删池（name）；op=entry_set：新增/更新条目（name、value；id 提供=更新，weight 缺省 1）；op=entry_delete：删条目（name、id）；op=preview：试抽（name、count 缺省 1，clamp 1..100）。kind 必填（prompt/event）。读操作放行，写操作需授权。',
        parameters: {
          op: {
            type: 'string',
            enum: ['list', 'get', 'create', 'delete', 'entry_set', 'entry_delete', 'preview'],
            required: true,
            description: '子操作：list / get / create / delete / entry_set / entry_delete / preview',
          },
          kind: {
            type: 'string',
            enum: ['prompt', 'event'],
            required: true,
            description: '池类型：prompt=提示词池，event=事件池',
          },
          name: {
            type: 'string',
            description: '池名（get/create/delete/entry_set/entry_delete/preview 必填）',
          },
          id: {
            type: 'string',
            description: '条目 id（entry_set 省略=新建、提供=更新；entry_delete 必填）',
          },
          value: { type: 'string', description: '条目内容（entry_set 必填）' },
          weight: { type: 'number', description: '条目权重（entry_set 可选，缺省 1，>= 0）' },
          count: { type: 'integer', description: 'preview 抽取数量，缺省 1，clamp 1..100' },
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
          '安全白名单二级菜单（读写都需要用户授权）。op=get：读取 shell/web 白名单与 fake-ip 段；op=update：整体替换提供的数组（patch 字段缺省=不动，非法由 B03 拒绝）。创建/修改 shell/web 探针遇到白名单错误时，按错误信息用 op=get 读当前数组、op=update 整体替换加入所需条目（需用户授权）。',
        parameters: {
          op: {
            type: 'string',
            enum: ['get', 'update'],
            required: true,
            description: '子操作：get / update',
          },
          patch: {
            type: 'object',
            additionalProperties: true,
            description:
              'update 的补丁：shellWhitelist/webWhitelist/fakeIpCidrs（数组整体替换，缺省不动）',
          },
        },
        output: JSON_OUTPUT,
        async execute(args, exec) {
          callerSessionIdOf(exec)
          const op = args.op
          if (op !== 'get' && op !== 'update') {
            throw invalidInput(`未知 security op: ${String(op)}`)
          }
          if (op === 'get') {
            return success(policyOf(security.getPolicy()))
          }
          const patch = args.patch === undefined ? {} : args.patch
          if (!isPlainObject(patch)) {
            throw invalidInput('patch 必须是对象')
          }
          await security.updatePolicy(patch)
          return success(policyOf(security.getPolicy()))
        },
      }),
      rule: askAll({ subject: '安全白名单' }),
    },
  ]
}
