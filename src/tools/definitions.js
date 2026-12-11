/**
 * B18 10 个 `trigger_*` 工具定义（《工具层设计》§5；`trigger_simulate` 见《模拟运行设计》）。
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
 * 创建 10 个工具定义。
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
          '在后台创建一条自动化任务：触发条件满足时自动执行动作——给本会话发提示词（提醒/唤醒）、发事件、写变量、从内容池随机抽文案。创建成功返回 task，并补充 triggerConfig / deliveryHint / resolvedTriggerEvents（事件全名）/ nextAt / nextAtLocal；没有 actions 时额外返回 warnings 提示任务不会产生效果。典型用途：每天 9 点提醒、每 5 分钟检查一个命令输出并在命中时通知、等某个事件或变量变化后继续。触发方式用 trigger.type 选择：at（指定时间或相对毫秒，一次性）、after（会话内最多一条，通常用 trigger_delay）、periodic（可加随机分布）、cron、event、variable、shell（轮询命令）、web（轮询 URL）。shell/web 探针要求命令/URL 已在安全白名单内（见 trigger_security），否则创建会被拒绝；可先建 available:false 的停用草稿，启用时再校验。全局任务不能发提示词。相比内置 schedule_*，这里额外支持事件/变量/探针触发、过滤条件、动作链与任务级延时。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          trigger: {
            type: 'object',
            additionalProperties: true,
            required: true,
            description:
              '触发器规格（必填，字段名是 type）。各类型字段：'
              + 'at → 至少且只能给 at / relative / relativeMs 之一（触发后任务自动删除）：'
              + 'at 支持 "YYYY-MM-DD"、"YYYY-MM-DDTHH[:MM[:SS]]"、空格分隔、Z/±HH:MM 时区后缀、unix 秒时间戳；'
              + '省略时间=00:00:00，只写时间（如 "18:00"）=下一个可行时间点；'
              + 'relative 支持数字秒或带单位字符串（"500ms"/"30s"/"10m"/"2h"/"1d"/"1w"，可组合如 "1h30m"）；'
              + 'relativeMs 是旧字段（毫秒，兼容保留）。at/relative 解析结果在保存时统一成 canonical 本地时间；'
              + 'after → delayMs（会话级单等待槽，通常改用 trigger_delay；直接建 after 与 trigger_delay 共享该槽）；'
              + 'periodic → intervalMs（必填；从创建时刻起算间隔，不按整点对齐，如 10 分钟 = 600000、1 小时 = 3600000；可加 jitterMs 或 random 分布：{kind:"uniform",minMs,maxMs} / {kind:"normal",meanMs,stddevMs} / {kind:"exponential",meanMs}）；'
              + 'cron → expression（5 段：分 时 日 月 周，周 0/7=周日、1=周一；支持 *、数字、范围 a-b、列表 a,b、步长 /n，如 "30 9 * * 1-5" 表示工作日 09:30）；'
              + 'shell → command（必填；直接执行「程序 + 参数」，不经 shell；支持简单管道 |（每一段都要命中 shell 白名单），不支持重定向/&&/$()/变量展开/子 shell；白名单命中看每段 token 前缀）、intervalMs?、cwd?、timeoutMs?、condition?、once?、burst?；'
              + 'web → url（必填；须已在 web 白名单）、intervalMs?、timeoutMs?、maxBytes?、condition?、once?；'
              + 'event → events（监听名只写在这里；裸名如 ["deploy_done"] 表示当前会话，跨作用域写 ["global/deploy_done"] 或 ["<sessionId>/deploy_done"]，名字不能含 "-"）；'
              + 'variable → name（变量名，裸名=当前会话）。'
              + 'condition 是探针条件表达式（省略时等价 probe.ok==true）：可用 probe.*/lastProbe.*（ok/stdout/stderr/exitCode/status/body/finalUrl 等）与 time.*；语法见 filter 参数说明。'
              + '注意：这里是 type，下面的 actions 数组里用 kind。',
          },
          name: { type: 'string', description: '任务显示名（可选；省略时任务没有名字，列表里显示空。可含中文/空格/括号）' },
          events: {
            type: 'array',
            items: { type: 'string' },
            description:
              '给非 event 型触发器额外监听的事件（与时间/探针触发并存）；type=event 时请改用 trigger.events，'
              + '此顶层 events 在该类型下不生效。**下面这些字符限制只针对事件名，任务名 name 不受限**：'
              + '事件名只能用字母/数字/下划线/点，以字母或下划线开头，不能含 "-"；'
              + '裸名（如 "deploy_done"）= 当前任务作用域，跨作用域写 "global/deploy_done" 或 "<sessionId>/deploy_done"，'
              + '变量变更事件写 "var:<变量名>"。注意：名称本身是标识符，需求里的 "deploy-done" 应写成 "deploy_done"。',
          },
          filter: {
            type: 'string',
            description:
              '过滤表达式（可选；缺省不过滤）：结果为 true 才执行动作。'
              + '求值语言是插件自带的简易“过程式”表达式（不是 JavaScript、无面向对象特性）：'
              + '不支持 obj.method()、链式求值、数组下标 [i]、模板字符串；'
              + '支持 && || !、比较、算术、括号、字符串/数字/布尔/null、三元 cond ? a : b（仅 true 走 then，短路）。'
              + '变量字段：probe.*/lastProbe.*（探针）、state.executedToday/executedTotal、以及任务变量（变量型任务新值用变量名引用）。'
              + '内置函数：len lower upper trim contains startsWith endsWith number string isNone abs min max；'
              + 'P1：substring part count before after between toNumber match matches replace；'
              + '（match 返回字符串，判“存在匹配”用 matches(x, "正则")；replace 是字面量替换；'
              + 'toNumber 取文本里第一个数字）'
              + '谓词/兜底：isNumber isString isBoolean default；'
              + 'None 参与运算/比较仍得 None（判空用 isNone，兜底用 default）。'
              + '例：probe.exitCode == 0 && contains(probe.stdout, "load average")；'
              + 'toNumber(probe.stdout) > 4；part(after(probe.stdout, "load average:"), ",", 0)；'
              + 'isNone(probe.stdout) ? "no output" : trim(probe.stdout)',
          },
          actions: {
            type: 'array',
            items: { type: 'object', additionalProperties: true },
            description:
              '动作数组，按顺序执行；每个动作用 kind 区分：'
              + '{"kind":"sendPrompt","prompt":"提醒正文"}（正文字段是 prompt，旧名 template 仍兼容；prompt 支持 {{表达式}} 插值，'
              + '如 {{promptPool("池名")}} 抽内容池、{{time.date}} 取日期；不写 {{}} 就按字面量发送）／'
              + '{"kind":"sendEvent","event":"事件名"}（会话任务只能发 <当前会话>/... 或无前缀裸名，裸名会自动补当前会话；'
              + '发 global/... 必须以 scope=global 建任务并授权）／'
              + '{"kind":"sentEventPool","pool":"池名","count":2}（count 可选）／'
              + '{"kind":"setVar","name":"变量名","expression":"counter + 1"}／'
              + '{"kind":"expression","source":"任意动作表达式源码"}。'
              + '例：actions:[{"kind":"sendPrompt","prompt":"该提交工时了"}]。'
              + 'setVar 的 expression 与 expression 的 source 用同一套表达式语言（语法见 filter 参数说明）；'
              + '变量不存在时读作 None，None 参与运算/比较仍得 None（不自动当 0），计数类赋值可先用 trigger_var set 初始化。'
              + '创建/更新返回的 actionConfig 是渲染后的表达式源码（如 days = days + 1; sendEvent("x"); sendPrompt("y")），不是 JSON 数组；'
              + '完整示例：actions:[{"kind":"setVar","name":"days","expression":"days + 1"},'
              + '{"kind":"sendEvent","event":"day_tick"},{"kind":"sendPrompt","prompt":"新的一天"}]',
          },
          delayMs: {
            type: 'integer',
            description:
              '任务级延时（毫秒）：触发命中且通过 filter 后先等这么久再执行 actions；'
              + '等待期间同一任务再次触发会被丢弃（不重复排期、不写记录）',
          },
          maxPerDay: {
            type: 'integer',
            description: '每日执行次数上限（只统计真正执行动作的 executed；skipped/delayed 不占额度）',
          },
          maxTotal: {
            type: 'integer',
            description: '总执行次数上限（只统计真正执行动作的 executed；skipped/delayed 不占额度）',
          },
          available: { type: 'boolean', description: '是否启用；缺省 true' },
          deliveryHint: {
            type: 'boolean',
            description: '投递时是否加“[TRIGGER DELIVERY]”围栏提示 agent 这是触发器消息；缺省 true（模型收到 围栏 + 正文）。设为 false 时模型只收到模板原文，逐字一致。',
          },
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
          '给 agent 自己的异步等待原语：N 毫秒后给本会话投递一条提示词，把自己唤醒后继续（等构建/下载/审批完成、稍后复查状态等）。需要等待一段时间时不要用 shell sleep——长时间 sleep 会先撞工具超时并转后台，醒来后上下文已经续不上；用本工具等，到点会以一条消息把你叫回来。等价于一条 after 触发 + sendPrompt 动作；每个会话最多一条（单等待槽，避免堆积；第二次创建会被拒绝并给出现有 taskId），触发后自动删除，重启后重新计时（相对语义）。返回 {ok:true, task, fireAtHint}，task.taskId 可用 trigger_get / trigger_record_list 查询；它创建的就是 after 任务，和手工 trigger_create 的 after 共享同一会话等待槽。需要绝对时间、多条定时、过滤条件或其它动作，用 trigger_create。',
        parameters: {
          delayMs: {
            type: 'integer',
            required: true,
            description: '延迟毫秒数；实际排期限制在 1 秒 ~ 365 天之间',
          },
          prompt: { type: 'string', description: '唤醒提示词；缺省使用内置文案' },
          name: { type: 'string', description: '任务显示名（可选；省略时任务没有名字，列表里显示空。可含中文/空格/括号）' },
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
          '修改一条已有任务：触发方式、过滤条件、动作、启停等。全量替换语义：内部先读出当前任务，用 patch 覆盖指定字段后整体校验保存；只需提供要改的字段（例如只给 patch.name 时触发器、过滤与动作保持原样，仅 version+1），提供 trigger 时需给出该触发方式的完整配置（字段名同 trigger_create）。改 actions 时同样用 kind + 各 kind 字段（sendPrompt 的正文是 prompt，旧名 template 兼容）；探针任务在 shell 命令/web URL 变化或从停用改为启用时会重新检查白名单/沙箱，不满足会被拒绝；只改名/停用/改过滤不受白名单影响。',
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
        description:
          '删除任务，使其不再触发。支持当前会话、全局或指定会话（跨作用域需要用户授权）。一次性任务（at/after/once 探针）触发后通常会自动删除，不需要手动清理。'
          + 'taskId 可传数组批量删除（同一 scope、最多 50；返回 deleted/missing/failed，缺失任务不报错）。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: {
            oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
            required: true,
            description: '任务 id；传数组=批量（同一 scope，最多 50）',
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
          '查看任务，确认是否存在、配置是否正确：省略 taskId 返回任务列表（可按是否启用、触发类型过滤并分页；每条带 actionConfig 摘要与 nextAt/nextAtLocal）；提供 taskId 返回单条详情（触发方式与配置、过滤/动作表达式原文、启停状态、版本号、执行计数 state、下次触发时间 nextAt/nextAtLocal）。'
          + 'taskId 传数组=批量详情（同一 scope、最多 50；返回 items/missing，顺序同输入）。'
          + 'nextAt 是下一次排期（定时任务今天该时刻已过则顺延到明天）；nextAt 为 null 表示当前没有排期：事件/变量型任务、一次性任务已触发、或任务停用。actionConfig 是渲染后的表达式源码，不是结构化 actions。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: {
            oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
            description: '任务 id；省略=列表，单值=详情，数组=批量详情（同一 scope，最多 50）',
          },
          availableOnly: { type: 'boolean', description: '列表：只看启用中的任务' },
          triggerType: { type: 'string', description: '列表：按触发类型过滤（如 cron/at）' },
          limit: { type: 'integer', description: '列表分页大小，默认 50，范围 1~200' },
          offset: { type: 'integer', description: '列表分页偏移，默认 0，负数视为 0' },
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
          '查看任务每次触发的执行记录（新→旧）：是否执行、被跳过/延迟的原因、错误信息，以及触发时投递的提示词内容。可按 taskId、result（executed/skipped/delayed/error）、simulated（模拟/真实来源）、时间范围过滤并分页。模拟运行（trigger_simulate）写入的记录顶层带 simulated:true，真实记录没有该字段。排错先看这里：例如探针任务反复出现 skipped(probe-error)，通常是白名单、网络或沙箱问题。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', description: '只看某个任务的记录' },
          result: {
            type: 'string',
            enum: ['executed', 'skipped', 'delayed', 'error'],
            description: '按执行结果过滤',
          },
          simulated: {
            type: 'boolean',
            description: '按记录来源过滤：true 只看模拟运行记录，false 只看真实记录；省略=全部',
          },
          from: { type: 'integer', description: '起始时间（毫秒时间戳，含）' },
          to: { type: 'integer', description: '结束时间（毫秒时间戳，含）' },
          limit: { type: 'integer', description: '分页大小，默认 50，范围 1~200' },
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
          '读写本插件自带的变量（不是系统环境变量）：任务可以在 filter/条件里读变量、在动作里用 setVar 写，用来做计数、开关、保存最近一次结果等小型状态。作用域分当前会话/全局/指定会话，跨作用域读写需要用户授权。op=get 读单个（不存在返回 null）、op=list 列出可见变量（默认合并全局）、op=set 写入（value=null 删除）。计数器类变量首次使用前先 set 初始化（如 0），否则任务里的 x + 1 恒为 None。返回形状统一：name 是裸名、fullName 是实际写入/命中的完整名（set 删除时 value 为 null）。注意：手动 set 不会触发 variable 触发器（变量触发只发生在任务动作链内）；要验证变量型任务，用 trigger_simulate 的 variable 参数。',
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
        name: 'trigger_pool',
        description:
          '维护随机内容池，供任务随机取用：提示词池（在 sendPrompt 模板里用 promptPool("池名") 抽一条文案，适合随机提醒/问候）与事件池（随机发出一个事件）。条目可设权重控制出现概率。op=list 列出池、op=get 查看内容、op=create/delete 建删池、op=entry_set/entry_delete 增删改条目、op=preview 试抽；查看免授权，写操作需要用户授权。',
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
          count: { type: 'integer', description: 'preview 抽取数量，缺省 1，范围 1~100' },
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
          '查看或修改安全白名单：shell 探针的命令白名单、web 探针的 URL 白名单、以及 fake-ip 代理段（IP 白名单）。shell/web 探针能否创建和运行由它决定：命令/URL 不在白名单时创建会被拒绝，错误信息会给出要加的条目。'
          + 'op=get 读当前三个数组；op=add/remove 单条增删（field + entry，幂等）；op=update 整体替换指定数组（未提供的字段保持不变）。读写都需要用户授权。',
        parameters: {
          op: {
            type: 'string',
            enum: ['get', 'update', 'add', 'remove'],
            required: true,
            description: '子操作：get / update / add / remove',
          },
          field: {
            type: 'string',
            enum: ['shellWhitelist', 'webWhitelist', 'fakeIpCidrs'],
            description: 'add/remove 的目标数组',
          },
          entry: {
            type: 'string',
            description: 'add/remove 的单条内容（如 "uptime"、"https://example.com"、"198.18.0.0/15"）',
          },
          patch: {
            type: 'object',
            additionalProperties: true,
            description:
              'update 的补丁：shellWhitelist（shell 命令白名单）/webWhitelist（web URL 白名单）/fakeIpCidrs（fake-ip 代理地址段）；数组整体替换，未提供的字段保持不变',
          },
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
      rule: askAll({ subject: '安全白名单' }),
    },
    {
      definition: defineTool({
        name: 'trigger_simulate',
        description:
          '模拟一次任务触发（dry-run）：假设指定的任务“它的触发器现在命中”，按真实链路跑一遍 filter/次数限制/动作/链式触发，但不执行命令、不投递提示词、不写真实状态与变量、不排真实定时器、不删任务，只把标记为模拟的执行记录（顶层 simulated:true，trigger_record_list 可按来源筛选）写进运行记录，并返回链路摘要。用于“这条任务现在触发会发生什么”“改了变量/状态后会不会命中”“探针结果这样会不会触发”。根任务可以是停用的（available:false）；由它的动作产生的事件/变量会继续触发**其它已激活**任务。摘要里 fired=false 时看 skippedReason 与 stats；stats.errors>0 时看 records[].detail.error（含 code/message，如表达式求值失败）。记录里的 simulationRoot.forcedUnavailable 只表示模拟把根任务按停用态跑（为了能模拟停用任务），不代表动作被跳过。',
        parameters: {
          scope: { type: 'string', description: SCOPE_DESCRIPTION },
          taskId: { type: 'string', required: true, description: '要模拟的任务 id' },
          now: {
            type: 'number',
            description: '虚拟触发时刻（epoch ms）；缺省=当前时间，影响 time.* 与延时',
          },
          probe: {
            type: 'object',
            additionalProperties: true,
            description:
              'shell/web 任务：假装本轮探针的原始结果（shell: {ok,exitCode,stdout,stderr,...}；web: {ok,status,body,finalUrl,...}）。缺省=不评估探针条件、按直接命中模拟',
          },
          lastProbe: {
            type: 'object',
            additionalProperties: true,
            description: '上一轮探针结果（用于 lastProbe.* 条件）；缺省 null',
          },
          vars: {
            type: 'object',
            additionalProperties: true,
            description: '触发期变量覆盖（如 probe.stdout、自定义名）；自定义优先',
          },
          event: {
            type: 'string',
            description: 'event 任务：假装命中的事件名（必须是该任务配置的事件）；缺省取第一个',
          },
          variable: {
            type: 'object',
            additionalProperties: true,
            description:
              'variable 任务：假装发生变更的变量 {name, value}（value 必填，标量）；缺省取任务配置的变量名。'
              + '该值会注入 filter/动作的求值上下文（变更后用变量名读取新值），可用于验证变量型任务的过滤条件',
          },
          state: {
            type: 'object',
            additionalProperties: true,
            description:
              '根任务的状态覆盖（executedToday/executedTotal/lastActionTime/自定义字段），与真实状态合并、自定义优先',
          },
          variables: {
            type: 'object',
            additionalProperties: true,
            description:
              '存储变量覆盖：完整名（如 global/x、session/x）或裸名（按任务作用域）；与真实变量合并、自定义优先',
          },
          maxRounds: { type: 'integer', description: '链路轮次上限，缺省 64' },
          maxDelayWakes: { type: 'integer', description: '虚拟延时唤醒次数上限，缺省 16' },
          maxVirtualMs: { type: 'integer', description: '虚拟时钟最多前进毫秒数，缺省 7 天' },
          includeRecords: {
            type: 'boolean',
            description: '返回值是否包含本次写入的记录，缺省 true',
          },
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
