/**
 * B00 跨模块契约：常量、消息形状与接口定义。
 *
 * 这里只放“所有模块都同意”的东西；不放业务实现。
 * 模块之间通过本文件（或本目录后续拆分出的类型文件）交互，
 * 不要把某个模块的实现类型泄漏到别的模块。
 *
 * 约定：
 * - 槽位只有 trigger / delay 两种；
 * - 路由消息 opt 只有 trigger / command 两种；
 * - handler 结果使用 RESULT 中的稳定字符串；
 * - 对外错误码使用 ERROR_CODE 中的稳定字符串。
 */

export const CONTRACTS_VERSION = 1;

/** 定时器槽位。 */
export const SLOT = Object.freeze({
  TRIGGER: 'trigger',
  DELAY: 'delay',
});

/** 路由消息类型：触发信号与生命周期命令。 */
export const OPT = Object.freeze({
  TRIGGER: 'trigger',
  COMMAND: 'command',
});

/** 触发处理结果（handler 返回给调用方的稳定字符串）。 */
export const RESULT = Object.freeze({
  OK: 'ok',
  DELAYED: 'delayed',
  SKIPPED: 'skipped',
  NOT_FOUND: 'not-found',
  VERSION_MISMATCH: 'version-mismatch',
  UNAUTHORIZED: 'unauthorized',
  INVALID: 'invalid',
  ERROR: 'error',
});

/** B05 任务状态字段名：任务作用域只读变量，B15 组合读视图与「写前先读」判定时使用。 */
export const TASK_STATE_VAR_NAMES = Object.freeze([
  'executedToday',
  'executedTotal',
  'lastActionTime',
]);

/** 对外错误码。 */
export const ERROR_CODE = Object.freeze({
  INVALID_RULE: 'invalid-rule',
  INVALID_INPUT: 'invalid-input',
  INVALID_CONFIG: 'invalid-config',
  NOT_FOUND: 'not-found',
  VERSION_MISMATCH: 'version-mismatch',
  UNAUTHORIZED: 'unauthorized',
  STORAGE: 'storage-error',
  FORMAT_VERSION: 'format-version',
  TIMER: 'timer-error',
  EXPRESSION: 'expression-error',
  SECURITY: 'security-error',
  INTEROP_CLOSED: 'interop-closed',
  INTERNAL: 'internal-error',
});

/** B19 合并变更事件的宿主事件名。 */
export const CHANGE_EVENT_NAME = 'trigger/changed';

/** B19 插件间只读服务名。 */
export const INTEROP_SERVICE_NAME = 'dshTrigger';

/** 插件间只读 API 版本。 */
export const INTEROP_API_VERSION = 1;

/** 外部插件 → dsh-trigger 的入站控制事件。 */
export const INTEROP_IN_EVENT = 'dsh-trigger.in';

/** 入站事件的目标前缀：`dsh-trigger.in/<name>`。 */
export const INTEROP_IN_PREFIX = 'dsh-trigger.in/';

/** dsh-trigger → 外部插件的出站事件前缀：`dsh-trigger.out/<name>`。 */
export const INTEROP_OUT_PREFIX = 'dsh-trigger.out/';

/** 入站 payload 可展平的最大 key 数。 */
export const INTEROP_EVENT_DATA_MAX_KEYS = 32;

/** 入站 payload JSON 字符串字节上限。 */
export const INTEROP_EVENT_JSON_MAX_BYTES = 8192;

/** 出站 payload JSON 字符串字节上限。 */
export const INTEROP_HOST_EVENT_MAX_BYTES = 16384;

/** 入站/出站事件裸名长度上限。 */
export const INTEROP_EVENT_NAME_MAX = 128;

export function isSlot(value) {
  return value === SLOT.TRIGGER || value === SLOT.DELAY;
}

export function isOpt(value) {
  return value === OPT.TRIGGER || value === OPT.COMMAND;
}

/**
 * @typedef {'trigger' | 'delay'} Slot
 * @typedef {'trigger' | 'command'} Opt
 * @typedef {'ok' | 'delayed' | 'skipped' | 'not-found' | 'version-mismatch' | 'unauthorized' | 'invalid' | 'error'} TriggerResult
 */

/**
 * 可注入时钟，方便单测和定时器假时钟。
 *
 * @typedef {object} Clock
 * @property {() => number} now              当前 UNIX 毫秒时间戳
 * @property {(callback: () => void, delayMs: number) => unknown} setTimeout
 * @property {(handle: unknown) => void} clearTimeout
 */

/**
 * 最小日志接口。
 *
 * @typedef {object} Logger
 * @property {(...args: unknown[]) => void} debug
 * @property {(...args: unknown[]) => void} info
 * @property {(...args: unknown[]) => void} warn
 * @property {(...args: unknown[]) => void} error
 */

/**
 * 路由消息。按 opt 取用字段：
 * - `opt:'trigger'`（触发信号）：`taskId` / `eventName` 二选一，
 *   以及 `taskVersion`/`triggerUtcTime`/`isSingleTask`/`isDelayWake`/`sessionId`/`vars`；
 * - `opt:'command'`（B16 生命周期的写命令）：只使用 `command`，由 B16 解释。
 *
 * @typedef {object} TriggerMessage
 * @property {Opt} opt
 * @property {string | null} [taskId] 仅 trigger：任务触发时携带
 * @property {string | null} [eventName] 仅 trigger：事件触发时携带完整事件名
 * @property {string | null} [sessionId] 仅 trigger
 * @property {number | null} [taskVersion] 仅 trigger
 * @property {number} [triggerUtcTime] 仅 trigger
 * @property {boolean} [isSingleTask] 仅 trigger
 * @property {boolean} [isDelayWake] 仅 trigger
 * @property {ReadonlyMap<string, VarValue>} [vars] 仅 trigger：触发期只读变量
 *   （平铺名，如 `probe.stdout`、`lastProbe.stdout`、`event.ok`；由 B12/B13 等触发器构造，
 *   B15 原样交给 B14 求值上下文；任务触发时只给根任务，根事件触发时只给直接命中该事件的候选任务）
 * @property {LifecycleCommand} [command] 仅 command：B16 生命周期命令
 * @property {(error: unknown, result?: unknown) => void} [cb] 结果回调，仅内存传递
 */

/**
 * B16 生命周期命令（`opt:'command'` 的载荷，按 `kind` 判别）。
 *
 * | kind | 载荷 | 返回 |
 * |---|---|---|
 * | `task.create` | `{ sessionId, spec }` | `{ task: TaskView }` |
 * | `task.update` | `{ sessionId, taskId, spec }` | `{ task: TaskView }` |
 * | `task.delete` | `{ sessionId, taskId }` | `{ taskId, deleted: true }` |
 * | `var.set` | `{ sessionId, taskId?, name, value }` | `{ name, value }`（name 为完整名） |
 * | `kv.set` | `{ sessionId, key, value }` | `{ key, fullKey, value }`（key 为 key segment） |
 * | `session.cleanup` | `{ sessionId }` | `{ sessionId, removedTasks }`（**内部命令**，不暴露给工具） |
 * | `task.simulate` | `{ sessionId, taskId, params }` | 模拟运行摘要（见 docs/backend/模拟运行设计.md） |
 *
 * `sessionId === null` 表示全局作用域；`var.set` / `kv.set` 的 `value === null` 表示删除。
 * `session.cleanup` 由 B16 自己从宿主 `session/disposed` 事件投递，保证清理与分发/命令串行。
 *
 * @typedef {object} LifecycleCommand
 * @property {'task.create' | 'task.update' | 'task.delete' | 'var.set' | 'kv.set' | 'session.cleanup'} kind
 * @property {string | null} sessionId 目标作用域；null = 全局
 * @property {string} [taskId] task.update/task.delete 必填；task.create 可省略（内部导入用）
 * @property {TaskSpec} [spec] task.create/task.update 必填
 * @property {string} [name] var.set 的变量名（裸名或完整名）
 * @property {VarValue | null} [value] var.set 的新值；null = 删除
 * @property {string} [key] kv.set 的 key（裸 key 或带作用域前缀的完整 key）
 */

/**
 * 任务创建/修改规格（B18 → B16 的约定，见《生命周期设计》§4.1）。
 *
 * @typedef {object} TaskSpec
 * @property {string} [name] 显示名
 * @property {boolean} [available] 缺省 true
 * @property {TriggerSpec} trigger 必填
 * @property {string[]} [events] 监听事件（裸名或完整名；缺省 []）
 * @property {string | null} [filter] 过滤表达式源码
 * @property {ActionSpec[]} [actions] 动作糖列表；空数组 = 无动作
 * @property {number | null} [delayMs] 任务级触发后延时
 * @property {number | null} [maxPerDay] 每日次数上限（内部条件）
 * @property {number | null} [maxTotal] 总次数上限（内部条件）
 * @property {boolean} [deliveryHint] 投递时加“触发器消息”围栏；缺省 true（false = 原文投递）
 * @property {string} [taskId] 仅测试/内部导入用
 */

/**
 * 触发器规格（B16 翻译成 `triggerConfig`，见《生命周期设计》§4.2）。
 *
 * @typedef {object} TriggerSpec
 * @property {'at' | 'after' | 'periodic' | 'cron' | 'event' | 'variable' | 'shell' | 'web'} type
 * @property {string | number} [at] at：绝对时间。支持 `YYYY-MM-DD`、`YYYY-MM-DDTHH[:MM[:SS]]`、
 *   空格分隔、`Z`/`±HH[:MM]` 时区后缀、unix 秒时间戳；只写时间=下一个可行时间点
 * @property {string | number} [relative] at：相对时间；数字默认秒，字符串支持 `ms/s/m/h/d/w`（可组合）
 * @property {number} [relativeMs] at：旧字段，相对毫秒（兼容保留）
 * @property {number} [delayMs] after：延迟毫秒数
 * @property {number} [intervalMs] periodic/shell/web：间隔毫秒
 * @property {number} [jitterMs] periodic：抖动
 * @property {RandomSpec} [random] periodic：随机分布规格（《触发器设计》§5.3；有分布即随机触发）
 * @property {string} [expression] cron：五字段表达式
 * @property {string[]} [events] event：监听事件（裸名或完整名）
 * @property {string} [name] variable：变量名
 * @property {string} [command] shell：命令
 * @property {string} [cwd] shell：工作目录
 * @property {string} [url] web：URL
 * @property {number} [timeoutMs] shell/web：超时
 * @property {number} [maxBytes] web：响应体上限
 * @property {object} [condition] shell/web：命中条件
 * @property {boolean} [once] shell/web：命中一次后停止
 * @property {object | boolean} [burst] shell/web：突发轮询配置
 */

/**
 * 随机分布规格（《触发器设计》§5.3）。
 *
 * @typedef {object} RandomSpec
 * @property {'uniform' | 'normal' | 'exponential'} kind
 * @property {number} [minMs] uniform：最短毫秒
 * @property {number} [maxMs] uniform：最长毫秒
 * @property {number} [meanMs] normal/exponential：均值毫秒
 * @property {number} [stddevMs] normal：标准差毫秒
 */

/**
 * 动作糖（B16 渲染成一个 action 表达式源码，见《生命周期设计》§4.3）。
 *
 * @typedef {object} ActionSpec
 * @property {'sendPrompt' | 'sendEvent' | 'sentEventPool' | 'setVar' | 'expression'} kind
 * @property {string} [template] sendPrompt：提示词模板
 * @property {string} [event] sendEvent：事件名
 * @property {string} [pool] sentEventPool：事件池名
 * @property {number} [count] sentEventPool：抽取数量
 * @property {string} [name] setVar：变量名
 * @property {string} [expression] setVar：赋值表达式
 * @property {string} [source] expression：表达式源码（原样拼入）
 */

/**
 * 任务只读视图（命令返回；B18 负责展示/裁剪，读取不回译糖）。
 *
 * @typedef {object} TaskView
 * @property {string} taskId
 * @property {string | null} sessionId
 * @property {string} [name]
 * @property {boolean} available
 * @property {number} version
 * @property {string} triggerType
 * @property {string[]} triggerEvents 配置原样（裸名就是裸名）
 * @property {string | null} filterConfig
 * @property {string | null} actionConfig
 * @property {object | null} delayConfig
 * @property {object | null} limitConfig
 * @property {boolean} [deliveryHint] 仅当显式配置时出现；缺省语义 = true
 * @property {TaskState | null} state 无状态记录为 null（工具输出要求无损 JSON）
 */

/**
 * B16 生命周期（B19 装配）。命令经 inbox 串行执行。
 *
 * @typedef {object} Lifecycle
 * @property {() => Promise<void>} start 启动：打开 scope、恢复排期、订阅宿主会话事件
 * @property {() => Promise<void>} close 关闭：退订、拒绝后续命令
 * @property {(sessionId: string | null) => Promise<void>} ensureScope 打开（或复用）作用域：B04 → B05 → B09；读其他会话前由 B18 调用
 * @property {(command: LifecycleCommand) => Promise<object>} handleCommand 处理 `opt:'command'` 的载荷
 * @property {(sessionId: string | null, taskId: string) => Promise<void>} deleteTask 供 B15 一次性收尾回调（走完整删除管线）
 * @property {(options?: TaskQueryOptions) => TaskViewWithNextAt[]} listTasks 只读任务列表（不 openScope）
 * @property {(options: { sessionId?: string | null, taskId: string }) => TaskDetailView | null} taskDetail 单任务详情（不跨作用域回退；含 triggerConfig）
 * @property {(taskId: string) => number | null} nextAt 任务的下次排期（真实 trigger 槽）
 * @property {(options: OccurrencesQuery) => Occurrence[]} occurrences 日历排点（只读、有硬上限）
 * @property {(listener: (change: ChangeEvent) => void) => (() => void)} onChanged 订阅变更事件；返回退订函数
 */

/**
 * B16 只读任务列表查询选项。
 *
 * @typedef {object} TaskQueryOptions
 * @property {string | null} [sessionId] 省略/null = 全局作用域
 * @property {boolean} [includeGlobal] 默认 true；sessionId 为 null 时忽略
 * @property {boolean} [availableOnly] 默认 false
 * @property {string | null} [triggerType] 默认 null = 不过滤
 */

/**
 * 带下次排期的任务只读视图（B16 查询）；不可排期/事件型任务 nextAt 为 null。
 *
 * `nextApproximate` 只由 trigger 类型决定（探针/带 random 分布或抖动的 periodic 为 true），
 * 与 nextAt 是否为 null 无关：看板对"约"的标注不因当前无排期而消失。
 *
 * @typedef {object} TaskViewWithNextAt
 * @property {number | null} nextAt 下次排期（epoch ms）；无排期/不可用/事件型 → null
 * @property {boolean} nextApproximate true = nextAt 不可精确预测（日历/看板标注"约"）
 * （其余字段同 TaskView）
 */

/**
 * 任务详情视图（B16 `taskDetail`，P2 B20 编辑器用）。
 *
 * `triggerConfig` 是 canonical 配置的只读浅拷贝（无配置的旧数据为 `{}`）；
 * 列表 `listTasks` 不返回该字段，避免列表变重。
 *
 * @typedef {TaskViewWithNextAt & { triggerConfig: object }} TaskDetailView
 */

/**
 * 日历排点（B16 `occurrences`）。
 *
 * @typedef {object} Occurrence
 * @property {string} taskId
 * @property {string | null} sessionId
 * @property {string | null} name
 * @property {string} triggerType
 * @property {number} at 排点时刻（epoch ms）
 * @property {'at'|'after'|'cron'|'periodic'|'probe'} kind
 * @property {boolean} approximate true = 该时刻只是"下一次/轮询时刻"，日历需标注约
 */

/**
 * 日历排点查询选项（B16）。
 *
 * @typedef {object} OccurrencesQuery
 * @property {string | null} [sessionId] 省略/null = 全局
 * @property {boolean} [includeGlobal] 默认 false
 * @property {number} from 起始时刻（含，epoch ms，安全整数）
 * @property {number} to 结束时刻（含，epoch ms，安全整数；跨度 ≤ 62 天）
 * @property {string[] | null} [taskIds] 只查这些任务（去重）
 */

/**
 * B16 变更事件（微事件中心）。
 *
 * @typedef {object} ChangeEvent
 * @property {string | null} sessionId null = 全局
 * @property {string | null} taskId 无具体任务（var/session/restored）为 null
 * @property {'created'|'updated'|'deleted'|'var'|'session'|'restored'} reason
 * @property {number} [version] created/updated 时的任务版本
 */

/**
 * `trigger/changed` 事件 payload（B19 合并窗口产出）。
 *
 * @typedef {object} TriggerChangedPayload
 * @property {string[]} sessions 变更涉及的会话（`global` 表示全局作用域）
 * @property {('tasks'|'variables'|'records'|'session')[]} kinds 变更种类
 */

/**
 * B15 执行记录事件（入队成功后的同步通知）。
 *
 * @typedef {object} RecordEvent
 * @property {string | null} sessionId
 * @property {string} taskId
 * @property {string} result executed/skipped/delayed/error
 * @property {number} time 记录时刻（epoch ms）
 */

/**
 * 探针输出（B13 归一化；B13 用 `probe.*` / `lastProbe.*` 平铺进触发消息 `vars`，
 * 经 B15 交给 B14 以只读变量暴露，不直接进消息）。
 *
 * @typedef {object} ProbeInfo
 * @property {'shell' | 'web'} kind
 * @property {boolean} ok
 * @property {string} [stdout]
 * @property {string} [stderr]
 * @property {number | null} [exitCode]
 * @property {string | null} [signal]
 * @property {number} [status]
 * @property {string} [body]
 * @property {string} [finalUrl]
 * @property {boolean} truncated
 * @property {boolean} timedOut
 * @property {number} durationMs
 */

/**
 * 一次分发内固定的时间快照（本地时区）。
 *
 * @typedef {object} TimeSnapshot
 * @property {number} year
 * @property {number} month 1-12
 * @property {number} day
 * @property {number} hour
 * @property {number} minute
 * @property {number} second
 * @property {number} weekday 1=周一 … 7=周日
 * @property {string} weekdayName mon…sun
 * @property {string} date YYYY-MM-DD
 * @property {number} timestamp 触发消息 triggerUtcTime
 * @property {'sleep'|'dawn'|'work_morning'|'lunch'|'work_afternoon'|'evening'|'dinner'|'night'} slot
 * @property {boolean} isWorkTime
 * @property {boolean} isWorkday
 * @property {boolean} isHoliday
 * @property {string | null} holiday 节假日名称
 * @property {boolean} holidayKnown 该年份节假日数据是否已收录
 */

/**
 * 表达式求值上下文（与 B01 Context 对齐）。
 *
 * @typedef {object} EvalContext
 * @property {(name: string) => VarValue | undefined} getVar
 * @property {(name: string, value: VarValue) => void} setVar
 * @property {(name: string, args: VarValue[]) => VarValue | undefined} callSpecial
 * @property {(name: string) => boolean} [isFilterSpecial]
 */

/**
 * 动作执行结果（B14）。
 *
 * @typedef {object} ActionRunResult
 * @property {VarValue | undefined} value 动作最后一个语句的值
 * @property {Map<string, VarValue>} changes 完整变量名 → 新值（null = 删除）
 * @property {Map<string, VarValue | null>} keyChanges 完整 KV key → 新值（null = 删除）
 * @property {string[]} events 待发送的完整事件名
 * @property {string[]} prompts 待交付的提示词文本
 * @property {HostEvent[]} hostEvents 待显式发送的宿主事件
 */

/**
 * 待发送的宿主事件。
 *
 * @typedef {object} HostEvent
 * @property {string} name 完整事件名（`dsh-trigger.out/<name>`）
 * @property {unknown} data 任意 JSON 值；省略时为 undefined
 */

/**
 * 动作执行器（B14）。
 *
 * @typedef {object} ActionExecutor
 * @property {(triggerUtcTime: number) => Readonly<TimeSnapshot>} createTimeSnapshot 一次分发生成一次
 * @property {(options: object) => { context: EvalContext, changes: Map<string, VarValue>, events: string[], prompts: string[] }} createContext
 * @property {(compiledFilter: object, options: object) => boolean} runFilter
 * @property {(compiledFilter: object, options: object) => unknown} evaluateFilter 返回原始求值结果（记录未命中原因用）
 * @property {(compiledAction: object, options: object) => ActionRunResult} runAction
 */

/**
 * 分发结果（B15）。
 *
 * `status` 是根任务终态；事件分发（无根任务）恒为 `ok`。
 *
 * @typedef {object} DispatchResult
 * @property {'ok' | 'skipped' | 'delayed' | 'error'} status 根任务终态
 * @property {{ executed: number, skipped: number, delayed: number, errors: number }} stats
 * @property {number} rounds 实际执行轮次
 * @property {boolean} truncated 是否触发轮次上限
 */

/**
 * 分发主循环入参（B15）。
 *
 * `rootTask` 与 `rootEvent` 互斥：taskId 触发传前者，事件触发传后者。
 *
 * @typedef {object} ExecuteTaskOptions
 * @property {Task | null} [rootTask] 由 taskId 触发的根任务（B09 当前对象）
 * @property {string | null} [rootEvent] 由事件触发的根事件（完整名）
 * @property {boolean} [isDelayWake] 本次是否 delay 唤醒
 * @property {boolean} [isSingleTask] 根任务是否一次性（仅决定收尾，不影响循环）
 * @property {number} [triggerUtcTime] 触发时刻（缺省用 clock.now()）
 * @property {ReadonlyMap<string, VarValue> | null} [vars] 触发期只读变量（只给根任务）
 */

/**
 * 分发引擎（B15）。
 *
 * @typedef {object} Dispatcher
 * @property {(message: TriggerMessage) => Promise<TriggerResult>} handleTrigger inbox trigger handler 入口
 * @property {(options: ExecuteTaskOptions) => Promise<DispatchResult>} executeTask 分发主循环（测试/内部）
 * @property {(task: Task, error: unknown, triggerUtcTime: number) => Promise<void>} recordProbeFailure 记录一次探针失败（B13 上报）
 * @property {(taskId: string) => void} cancelDelay 取消任务的 delay 槽
 * @property {() => void} close 关闭入口；之后 handleTrigger 返回 ERROR
 */

/**
 * B15 dispatcher 构造选项的 onRecord 扩展。
 *
 * @typedef {object} DispatcherOptionsExtra
 * @property {(info: RecordEvent) => void} [onRecord]
 *   每次执行记录入队（B06 append 调用成功）后同步回调；只用于通知/诊断，
 *   回调抛错只 log，不影响分发、不改变结果码。
 */

/**
 * 定时器到期回调。
 *
 * `at` 是排期时间，不是实际触发时间；实际触发时间用 Clock.now() 取。
 * 回调必须同步返回；需要异步工作（探针等）由触发器子类自己发起并重校验。
 *
 * @callback TimerCallback
 * @param {string} taskId
 * @param {Slot} slot
 * @param {number} at
 * @returns {void}
 */

/**
 * 定时器构造选项（B02）。
 *
 * @typedef {object} TimerOptions
 * @property {Clock} clock 必传；生产用 systemClock，测试用假时钟
 * @property {(error: unknown, info: { taskId: string, slot: Slot, at: number }) => void} [onError]
 *   单个回调抛错时的出口；缺省静默丢弃，生产入口（B19）必须传日志版
 */

/**
 * 通用定时器接口（B02 实现）。
 *
 * 约定：
 * - 所有方法同步，内部不 await；
 * - 写方法成功后自动 arm()，调用方不需要手动重排；
 * - 条目到期时先从索引移除再调用回调：回调内 hasTask(taskId, slot) 为 false，
 *   rearm 必须用 insert，update 会报「不存在」；
 * - (taskId, slot) 唯一，trigger 与 delay 两个槽互不影响；
 * - 只依赖注入的 Clock；不持久化、不补发、不做业务判断。
 *
 * @typedef {object} Timer
 * @property {(taskId: string, slot: Slot, at: number, callback: TimerCallback) => void} insert
 *   重复 (taskId, slot)、`at < clock.now()` 或参数非法时抛 TimerError
 * @property {(taskId: string, slot: Slot, at: number, callback: TimerCallback) => void} update
 *   条目不存在、`at < clock.now()` 或参数非法时抛 TimerError
 * @property {(taskId: string, slot: Slot) => void} delete 条目不存在时抛 TimerError
 * @property {(taskId: string, slot: Slot) => boolean} hasTask
 * @property {(taskId: string, slot: Slot) => number | null} getNextAt
 *   只读：返回该槽当前排期时刻（epoch ms）；无条目 → null。
 *   与 hasTask 相同的参数/生命周期校验：参数非法抛 invalid-input；
 *   timer 已关闭返回 null。不消费、不 rearm、不 arm。
 * @property {() => void} arm 幂等；按当前堆顶重排系统定时器
 * @property {() => void} close 清除句柄与全部条目；之后写操作抛 TimerError
 */

/**
 * 定时器错误（B02）。
 *
 * `code` 只有 'timer-error'（状态冲突/已关闭）和 'invalid-input'（参数非法）；
 * B02 不抛其他异常类型，Clock 自身抛出的环境错误原样传播。
 *
 * @typedef {Error & { name: 'TimerError', code: 'timer-error' | 'invalid-input' }} TimerError
 */

/**
 * 触发器上下文（B10 创建，传给所有触发器子类）。
 *
 * @typedef {object} TriggerContext
 * @property {Timer} timer
 * @property {TaskStorage} taskStorage
 * @property {Clock} clock
 * @property {() => number} random
 * @property {string | undefined} timeZone IANA；缺省宿主时区
 * @property {Logger} logger
 * @property {(message: TriggerMessage) => void} sendTrigger 投递到 B08 inbox
 */

/**
 * 触发器接口（B10 定义，B11/B12/B13 实现）。
 * 触发器只负责排期和发信号，不执行业务。
 *
 * @typedef {object} Trigger
 * @property {() => string[]} getSupportTriggerType
 * @property {(config: object) => void} validateConfig 抛错 = 配置非法
 * @property {(config: object) => (null | {
 *   code: string,
 *   message: string,
 *   suggestion: string,
 *   sandboxUnavailable?: boolean,
 *   cause?: unknown,
 * })} [checkRunnable]
 *   可选：创建/修改任务时的"可运行性预检"（只读、不执行）。返回 null = 当前安全策略下能跑；
 *   否则返回不可运行原因，由 B16 转成带修复指引的 invalid-config（预检自身异常 → internal-error）。
 *   约定：只对已通过 validateConfig 的配置调用；实现方不应抛错（B13 兜底把异常转成
 *   `preflight-error` issue）。启动恢复不调用它（安全策略变化不应让历史任务消失）。
 * @property {(options: {
 *   task: Task,
 *   params: Record<string, unknown>,
 *   vars: Map<string, VarValue>,
 *   now: number,
 *   timeZone?: string,
 *   logger: Logger,
 * }) => ({
 *   kind: 'task' | 'event' | 'none',
 *   fire?: boolean,
 *   rootEvent?: string,
 *   vars?: Map<string, VarValue>,
 *   variables?: Record<string, VarValue>,
 *   warnings?: string[],
 *   skippedReason?: string,
 *   recordTriggerKind?: 'task' | 'event' | 'probe',
 * })} [simulateTrigger]
 *   可选：模拟运行钩子。触发器自己决定“它的触发器现在命中”所需的触发上下文
 *   （探针条件、事件名、变量变更），B21 只按返回的 kind 走通用执行路径，
 *   不按 triggerType 分支——类型知识留在各触发器模块内。
 * @property {(task: Task) => boolean} isSingleShot 触发一次后是否收尾
 * @property {(ctx: TriggerContext, task: Task) => void} listen 同步
 * @property {(ctx: TriggerContext, task: Task) => void} remove
 * @property {(ctx: TriggerContext, task: Task) => number | null} nextAt 测试/诊断
 * @property {(ctx: TriggerContext) => void} [close] 可选：管理器关闭时释放订阅等资源
 */

/**
 * 触发器管理器（B10）。所有变更由 B16 调用；对外方法不抛错（只 log）。
 *
 * @typedef {object} TriggerManager
 * @property {(trigger: Trigger) => void} register 重复类型 → invalid-input
 * @property {(triggerType: string) => Trigger | undefined} getTriggerType
 * @property {(task: Task) => void} listenTask
 * @property {(task: Task) => void} removeTask
 * @property {(taskId: string) => void} updateTask remove 旧槽 → 读当前 task → listen
 * @property {() => void} listenAll 启动时 global + 全部 session 的 available 任务
 * @property {(taskId: string) => number | null} getNextAt
 *   只读真实 trigger 槽（不调用子类 nextAt，避免"从现在重新起算"导致查询漂移）；
 *   未 listen/已关闭/事件型/参数非法 → null，不抛错
 * @property {() => void} close
 */

/**
 * 会话投递来源元数据（B15 → B19 → 宿主消息 source）。
 *
 * @typedef {object} DeliveryMeta
 * @property {string} [taskId] 触发任务
 * @property {string} [taskName] 任务显示名（config.name，可缺省）
 * @property {string} [triggerType] at/after/periodic/cron/event/variable/keyword/shell/web
 * @property {number} [firedAt] 触发时刻（epoch ms）
 * @property {boolean} [isDelayWake] true = 任务级 delay 唤醒
 */

/**
 * 会话交付接口（B19 实现，B15 调用）。
 *
 * @typedef {object} SessionDeliveryOptions
 * @property {boolean} [framing] 是否给消息加“触发器投递”围栏（缺省 true）
 */

/**
 * @typedef {object} SessionDelivery
 * @property {(sessionId: string, prompt: string, meta?: DeliveryMeta, options?: SessionDeliveryOptions) => void | Promise<void>} sendPrompt
 */

/**
 * 队列消息 handler（B08）。
 *
 * @callback InboxHandler
 * @param {TriggerMessage} message
 * @returns {unknown | Promise<unknown>}
 */

/**
 * 消息队列构造选项（B08）。
 *
 * @typedef {object} InboxOptions
 * @property {Logger} [logger]
 * @property {number} [maxQueueSize] 默认 1000；0 表示不限制
 */

/**
 * 消息队列错误（B08）。
 *
 * @typedef {Error & { name: 'InboxError', code: 'invalid-message' | 'invalid-input' | 'queue-full' | 'closed' }} InboxError
 */

/**
 * 通用串行消息队列接口（B08 实现）。
 *
 * `post` 同步入队；handler 串行、可 await；错误隔离；close 拒绝新消息并 drain。
 *
 * @typedef {object} Inbox
 * @property {(message: TriggerMessage) => void} post 非法/关闭/队列满 → 同步抛 InboxError
 * @property {(opt: Opt, handler: InboxHandler) => void} register 启动阶段注册/覆盖
 * @property {() => Promise<void>} flush 等当前队列（含 flush 期间新入队）排空
 * @property {() => Promise<void>} close 拒绝新消息、drain 已入队消息；幂等
 * @property {() => number} size 待处理消息数（不含正在执行的）
 */

/**
 * @typedef {'prompt' | 'event'} PoolKind
 */

/**
 * 池条目（B07）。
 *
 * @typedef {object} PoolEntry
 * @property {string} id B07 生成，池内唯一
 * @property {string} value prompt: 模板文本；event: 事件名
 * @property {number} weight 有限数、>= 0；0 不参与抽取
 */

/**
 * 命名池快照（B07，冻结）。
 *
 * @typedef {object} Pool
 * @property {string} name
 * @property {ReadonlyArray<PoolEntry>} entries
 * @property {number} revision 快照生成时的 store 级 revision
 * @property {number} weightSum 有效权重和
 */

/**
 * 池存储（B07）：全局 prompts.json / events.json，两个文件两个单写者队列。
 *
 * @typedef {object} PoolStore
 * @property {() => Promise<void>} open 加载两个文件（幂等）
 * @property {(kind: PoolKind) => ReadonlyArray<string>} listPools
 * @property {(kind: PoolKind, name: string) => Readonly<Pool> | undefined} getPool
 * @property {(kind: PoolKind, name: string) => Promise<Readonly<Pool>>} createPool
 * @property {(kind: PoolKind, name: string) => Promise<void>} deletePool
 * @property {(kind: PoolKind, name: string, entry: object) => Promise<Readonly<PoolEntry>>} upsertEntry
 *   无 id 新建；有 id 更新（不存在 → not-found）
 * @property {(kind: PoolKind, name: string, entryId: string, patch: object) => Promise<Readonly<PoolEntry>>} updateEntry
 * @property {(kind: PoolKind, name: string, entryId: string) => Promise<void>} deleteEntry
 * @property {(kind: PoolKind, name: string, count: number) => ReadonlyArray<PoolEntry>} draw
 *   加权不放回；空池/全零权重 → []
 * @property {(kind: PoolKind) => number} getRevision
 * @property {() => Promise<void>} flush
 * @property {() => Promise<void>} close
 */

/**
 * 存储模块错误码（B04/B05/B06）。
 *
 * @typedef {'storage-error' | 'invalid-input' | 'invalid-config' | 'not-found' | 'format-version'} StoreErrorCode
 */

/**
 * 存储模块错误。
 *
 * `cause` 保留底层 I/O 错误；`storage-error` 时调用方可以只 log 不区分。
 *
 * @typedef {Error & { name: 'StoreError', code: StoreErrorCode, cause?: unknown }} StoreError
 */

/**
 * 存储模块通用构造选项。
 *
 * @typedef {object} StoreOptions
 * @property {string} root 插件 storage 根目录（B19 传入）
 * @property {Clock} clock
 * @property {string} pluginVersion 记录里的插件版本
 * @property {Logger} [logger]
 */

/**
 * 任务状态（B05 记录里的 state；额外字段允许原样保留）。
 *
 * @typedef {object} TaskState
 * @property {number} executedToday 按天计数，跨天清零
 * @property {number} executedTotal 累计执行次数
 * @property {number | null} lastActionTime 上次执行时间（UNIX 毫秒）
 */

/**
 * 任务状态记录（B05 的 JSONL 一行）。
 *
 * @typedef {object} StateRecord
 * @property {1} v 记录格式版本，只接受 1
 * @property {string} pluginVersion
 * @property {number} time 记录时间（UNIX 毫秒）
 * @property {string} taskId
 * @property {boolean} deleted true 时为 tombstone，state 不出现
 * @property {TaskState} [state] deleted === false 时必须存在
 */

/**
 * 执行记录（B06 的 JSONL 一行）。
 *
 * @typedef {object} RunRecord
 * @property {1} v 记录格式版本，只接受 1
 * @property {string} pluginVersion
 * @property {number} time 记录时间（store 用 clock.now() 填）
 * @property {string} taskId
 * @property {string} result 非空字符串；B15 约定 executed/skipped/delayed/error
 * @property {object} detail 业务明细，B06 原样保存
 * @property {boolean} [simulated] 记录来源：模拟运行写 true；缺省（旧记录/真实记录）视为 false
 */

/**
 * 任务配置存储（B04）。
 *
 * 每个 scope 一个 `tasks.json`，原子整文件重写；读同步读 COW 快照，写异步串行。
 *
 * @typedef {object} ConfigStore
 * @property {(sessionId: string | null) => Promise<ConfigScope>} openScope
 *   加载（或创建）一个作用域的配置；并发 open 同一 scope 共享实例
 * @property {() => Promise<string[]>} listSessionIds 扫描 sessions/，坏目录名跳过
 * @property {(sessionId: string) => Promise<void>} deleteSession 删整个会话目录；不存在时忽略
 * @property {() => Promise<void>} close 等待队列 drain；之后写操作抛 storage-error
 */

/**
 * 单个作用域的任务配置文件（B04）。
 *
 * @typedef {object} ConfigScope
 * @property {string | null} sessionId null 表示全局
 * @property {number} size 当前任务数
 * @property {(taskId: string) => Readonly<object> | undefined} getTask 同步读快照
 * @property {() => ReadonlyArray<Readonly<object>>} listTasks 当前快照数组（稳定）
 * @property {(config: object) => Promise<void>} insertTask 重复 taskId → invalid-input
 * @property {(taskId: string, config: object) => Promise<void>} updateTask
 *   不存在 → not-found；config.taskId 必须等于 taskId
 * @property {(taskId: string) => Promise<void>} deleteTask 不存在 → not-found
 * @property {() => Promise<void>} flush 等待写队列 drain
 */

/**
 * 任务状态存储（B05）。
 *
 * @typedef {object} StateStore
 * @property {(sessionId: string | null) => Promise<ScopeState>} openScope
 *   加载 + 清理保留窗口 + 回放；加载失败 reject
 * @property {() => Promise<void>} flush 等待所有已打开 scope 的追加队列 drain
 * @property {() => Promise<void>} close flush 后关闭；之后写操作 reject
 */

/**
 * 单个作用域的任务状态（B05）。
 *
 * @typedef {object} ScopeState
 * @property {string | null} sessionId
 * @property {(taskId: string) => Readonly<TaskState> | undefined} getState 冻结副本
 * @property {() => ReadonlyArray<{ taskId: string, state: Readonly<TaskState> }>} listStates
 * @property {(taskId: string, state: TaskState) => Promise<void>} setState
 *   内存立即生效；promise 在追加落盘后 resolve
 * @property {(taskId: string) => Promise<void>} deleteTask 内存立即删除 + 追加 tombstone；幂等
 * @property {() => Promise<void>} flush 等待追加队列 drain
 */

/**
 * 执行记录查询选项（B06）。
 *
 * @typedef {object} RunQuery
 * @property {number} [from] 起始时间（含）
 * @property {number} [to] 结束时间（含）
 * @property {string} [taskId]
 * @property {string} [result]
 * @property {boolean} [simulated] true 只看模拟记录，false 只看真实记录；省略=全部
 * @property {number} [limit] 默认 50，clamp 1..500
 * @property {number} [offset] 默认 0，负数视为 0
 */

/**
 * 执行记录存储（B06）。
 *
 * @typedef {object} RunStore
 * @property {(sessionId: string | null) => Promise<ScopeRuns>} openScope 建目录 + 清理保留窗口
 * @property {() => Promise<void>} flush 等待所有已打开 scope 的追加队列 drain
 * @property {() => Promise<void>} close flush 后关闭；之后 append reject
 */

/**
 * 单个作用域的执行记录（B06）。
 *
 * @typedef {object} ScopeRuns
 * @property {string | null} sessionId
 * @property {(entry: { taskId: string, result: string, detail?: object, simulated?: boolean }) => Promise<void>} append
 *   队列顺序 = 文件行顺序；失败 reject
 * @property {(options?: RunQuery) => Promise<{ records: ReadonlyArray<Readonly<RunRecord>>, hasMore: boolean }>} read
 *   新 → 旧；坏行/坏文件跳过
 * @property {() => Promise<void>} flush 等待追加队列 drain
 */

/**
 * 任务配置规范结构（B09 校验 envelope；triggerConfig/delayConfig/limitConfig 对 B09 不透明）。
 *
 * @typedef {object} TaskConfig
 * @property {string} taskId 必填，非空
 * @property {string} [name] 任务显示名
 * @property {boolean} [available] 缺省 true
 * @property {string} triggerType 必填，由 B10 触发类型注册表解释
 * @property {object} triggerConfig plain object，B10/B11-B13 校验
 * @property {string[]} triggerEvents 监听事件名数组（可为空；裸名=任务作用域，建索引时展开）
 * @property {string | null} [filterConfig] 表达式源码，B16 编译
 * @property {string | null} [actionConfig] 表达式源码，B16 编译
 * @property {object | null} [delayConfig] B15 解释；形状见《分发引擎设计.md》§3.1
 * @property {object | null} [limitConfig] B15 解释；形状见《分发引擎设计.md》§3.2
 * @property {boolean} [deliveryHint] 投递时加“触发器消息”围栏；缺省 true
 */

/**
 * 变量/事件值：只允许标量。
 *
 * @typedef {null | boolean | number | string} VarValue
 */

/**
 * 内存任务（不可变；配置修改产生新对象并递增 version）。
 *
 * @typedef {object} Task
 * @property {string} taskId
 * @property {string | null} sessionId null = 全局任务
 * @property {Readonly<TaskConfig>} config
 * @property {number} version U32；启动加载 = 0，配置修改 +1，回绕跳过 0
 * @property {Readonly<object>} compiled B16 的编译结果，B09 不解释
 * @property {boolean} available
 * @property {Readonly<TaskState> | null} [state] 任务状态视图（无记录为 null；工具输出要求无损 JSON）
 */

/**
 * 启动加载时被跳过的非法配置。
 *
 * @typedef {object} SkippedTask
 * @property {string} taskId
 * @property {string} reason
 */

/**
 * 单个作用域的内存任务表（B09）。
 *
 * @typedef {object} TaskList
 * @property {string | null} sessionId
 * @property {number} size
 * @property {ReadonlyArray<SkippedTask>} skipped
 * @property {(taskId: string) => Task | undefined} getTask
 * @property {() => IterableIterator<Task>} getTaskIterator 稳定快照
 * @property {(config: object, compiled?: Readonly<object>) => Task} insertTask
 * @property {(taskId: string, config: object, compiled?: Readonly<object>) => Task} updateTask
 *   version + 1；不存在 → not-found
 * @property {(taskId: string) => void} deleteTask 不存在 → not-found
 * @property {(name: string) => VarValue | undefined} getVar
 * @property {(name: string, value: VarValue) => void} setVar null = 删除
 * @property {() => ReadonlyArray<{ name: string, value: VarValue }>} getVarIterator
 * @property {(fullEventNames: readonly string[]) => Task[]} findTaskByEvent
 */

/**
 * 任务模型（B09）：global + sessions 的 TaskList、按 ID 全局索引、变量/事件作用域解析。
 *
 * 所有变更方法同步；只有 openScope 是异步（等 B04/B05 加载）。
 * 变更方法只允许 B16 调用；读方法可被 B10/B14/B15/B18 使用。
 *
 * @typedef {object} TaskStorage
 * @property {(sessionId: string | null, prepare?: (config: Readonly<TaskConfig>) => Readonly<object>) => Promise<TaskList>} openScope
 *   加载配置 + 回放状态；prepare 抛错 = 该任务配置非法，跳过并记入 TaskList.skipped
 * @property {(sessionId: string) => void} removeScope 移除单个会话 scope 的内存（不落盘、不删配置）
 * @property {(sessionId: string) => Promise<void>} [closeKeyScope] 关闭该会话的 KV scope（排空 append，不删文件）
 * @property {() => Promise<void>} close
 * @property {(sessionId: string | null) => TaskList | undefined} getList
 * @property {() => string[]} listSessions
 * @property {(sessionId: string, taskId: string) => Task | undefined} getTask
 * @property {(taskId: string) => Task | undefined} getTaskById
 * @property {(sessionId: string | null) => IterableIterator<Task>} getTaskIterator
 * @property {(sessionId: string | null, config: object, compiled?: Readonly<object>) => Task} insertTask
 * @property {(sessionId: string | null, taskId: string, config: object, compiled?: Readonly<object>) => Task} updateTask
 * @property {(sessionId: string | null, taskId: string) => void} deleteTask
 * @property {(sessionId: string | null, taskId: string | null, name: string) => VarValue | undefined} getVar
 *   B09 只解析 session/global 两层；task/sys 由 B15 求值上下文组合
 * @property {(sessionId: string | null, taskId: string | null, name: string) => string | null} getVarFullNameRd
 * @property {(sessionId: string | null, taskId: string | null, name: string) => string} getVarFullNameWr
 *   非法目标/越权 → invalid-input
 * @property {(sessionId: string | null, taskId: string | null, name: string, value: VarValue) => void} setVar
 *   null = 删除
 * @property {(sessionId: string | null) => ReadonlyArray<{ name: string, value: VarValue }>} getVarIterator
 * @property {(changes: Map<string, VarValue>) => string[]} updateVars 分发批量应用；单条非法只记 log 跳过，返回实际应用的完整名（顺序同输入）
 * @property {(sessionId: string | null, name: string) => string} getEventFullName 裸名补全 / 已带前缀原样
 * @property {(fullVarName: string) => string} getVarEventFullName global/x → global/var:x
 * @property {(fullEventNames: readonly string[]) => Task[]} findTaskByEvent 去重、稳定顺序、不含 available=false
 */

/**
 * 运行时安全策略快照（B03）。
 *
 * @typedef {object} SecurityPolicy
 * @property {ReadonlyArray<string>} shellWhitelist 命令白名单（token 前缀匹配）
 * @property {ReadonlyArray<string>} webWhitelist URL 白名单（scheme/host/port/path 边界）
 * @property {ReadonlyArray<string>} fakeIpCidrs fake-ip 代理地址段（SSRF 例外）
 */

/**
 * shell 探针执行结果（B03）。
 *
 * @typedef {object} ShellResult
 * @property {boolean} ok exitCode === 0 && !timedOut
 * @property {number | null} exitCode
 * @property {string | null} signal
 * @property {string} stdout UTF-8，已截断
 * @property {string} stderr
 * @property {boolean} truncated
 * @property {boolean} timedOut
 * @property {number} durationMs
 * @property {'bwrap'} sandbox
 */

/**
 * web 探针结果（B03）。
 *
 * @typedef {object} WebResult
 * @property {boolean} ok 2xx 且未超时
 * @property {number} status
 * @property {object} headers 只保留白名单响应头
 * @property {string} body UTF-8，已截断
 * @property {boolean} truncated
 * @property {number} durationMs
 * @property {string} finalUrl 跟随重定向后的 URL
 */

/**
 * 安全模块构造选项（B03）。注入点仅用于测试。
 *
 * @typedef {object} SecurityOptions
 * @property {string} root
 * @property {Clock} clock
 * @property {Logger} [logger]
 * @property {Function} [spawnImpl]
 * @property {Function} [dnsImpl]
 * @property {Function} [requestImpl]
 */

/**
 * 运行时安全模块（B03）：shell 沙箱执行 + web GET + 全局策略存储。
 *
 * @typedef {object} SecurityShellPreflight
 * @property {boolean} ok true = 可运行
 * @property {'not-whitelisted' | 'sandbox-unavailable' | 'unsupported-platform'} [code] 不可运行原因（ok=false 时）
 * @property {boolean} [sandboxUnavailable] 沙箱不可用标记（not-whitelisted 时也可能为 true）
 * @property {string[]} argv 解析后的命令 argv
 * @property {string} [message] 不可运行时的人类可读说明
 */

/**
 * @typedef {object} SecurityWebPreflight
 * @property {boolean} ok true = 可运行
 * @property {'blocked-url' | 'not-whitelisted'} [code] 不可运行原因（ok=false 时）
 * @property {string} url 校验后的绝对 URL
 * @property {string} [message] 不可运行时的人类可读说明
 */

/**
 * @typedef {object} Security
 * @property {() => Promise<void>} open 加载 security.json + bwrap 自检（幂等）
 * @property {() => Readonly<SecurityPolicy>} getPolicy
 * @property {(patch: object) => Promise<void>} updatePolicy 整体替换白名单数组；授权由 B17/B18 负责
 * @property {(request: { command: string, cwd?: string, timeoutMs?: number, maxOutputBytes?: number }) => Promise<ShellResult>} runShell
 * @property {(request: { url: string, timeoutMs?: number, maxBytes?: number }) => Promise<WebResult>} fetchUrl
 * @property {(request: { command: string }) => SecurityShellPreflight} [checkShellCommand]
 *   只读预检：不执行命令，判断 runShell 是否会被白名单/沙箱拒绝（创建期校验用）。
 *   真实装配（createSecurity）一定提供；B13 对旧替身/单测桩做能力检测并退化。
 * @property {(request: { url: string }) => SecurityWebPreflight} [checkWebUrl]
 *   只读预检：不发起请求，判断 fetchUrl 是否会被静态 SSRF 检查/白名单拒绝（创建期校验用）
 * @property {() => 'bwrap' | 'unavailable' | 'unsupported-platform'} getSandboxStatus
 * @property {() => Promise<void>} flush
 * @property {() => Promise<void>} close
 */

/**
 * 安全模块错误（B03）。
 *
 * @typedef {Error & { name: 'SecurityError', code: 'invalid-input' | 'not-whitelisted' | 'blocked-url' | 'sandbox-unavailable' | 'timeout' | 'spawn' | 'http-error' | 'storage-error' }} SecurityError
 */

/**
 * 日历数据存储（B00 calendar-sync）。
 *
 * 运行时抓取中国法定节假日（NateScarlet/holiday-cn，MIT）并缓存；
 * `getYears()` 同步返回 `{ 年份: { holidays: {date: name}, workdays: string[] } }`。
 *
 * @typedef {object} CalendarStore
 * @property {() => Promise<void>} open 加载缓存/覆盖/打包数据；随后后台刷新（不阻塞）
 * @property {(options?: { force?: boolean }) => Promise<void>} refresh 刷新当前年/下一年（TTL 内跳过）
 * @property {() => Readonly<Record<string, object>>} getYears 同步读取当前数据
 * @property {() => Promise<void>} close 清理刷新定时器
 */

/**
 * 触发器核心错误（B10）。运行时方法不抛错；只在装配/注册期抛出。
 *
 * @typedef {Error & { name: 'TriggerCoreError', code: 'invalid-config' | 'invalid-input' | 'internal-error' }} TriggerCoreError
 */

/**
 * 工具授权规则（B17，B18 注册）。
 *
 * `evaluate` 返回 allow/ask/deny；抛错或返回未知值由 B17 兜底为 deny（fail closed）。
 * `reason` / `displayReason` 只接收工具参数，文案只带 scope 标识，不包含提示词/变量值。
 *
 * @typedef {object} ToolAuthRule
 * @property {(context: { args: object, callerSessionId: string }) => 'allow' | 'ask' | 'deny'} evaluate
 * @property {(args: object) => string} [reason] 拒绝/询问原因（模型可见）
 * @property {(args: object) => { en: string, zh: string }} [displayReason] 审批 UI 展示文案
 */

/**
 * 工具授权决策（B17 产出，宿主 tools/pre-execute PreToolDecision 的子集）。
 *
 * B17 只产生前三种；`ask` 由宿主转成审批请求，`deny` 的 reason 直接返回给模型。
 *
 * @typedef {{ kind: 'allow' }
 *   | { kind: 'ask', reason: string, displayReason: { en: string, zh: string } }
 *   | { kind: 'deny', reason: string }} ToolAuthDecision
 */

/**
 * 授权决策器（B17）。B19 用 `(handler) => ctx.on('tools/pre-execute', handler)` 注入。
 *
 * 工具规则与动作规则互不影响：工具 `handle` 只走 `#rules`，动作 `evaluateAction`
 * 只走 `#actionRules`（P2 B20 的 Remote 写方法使用后者）。
 *
 * @typedef {object} Authorizer
 * @property {(toolName: string, rule: ToolAuthRule) => (() => void)} registerRule
 *   返回幂等注销函数；重复注册同名 → 覆盖并 warn
 * @property {(action: string, rule: ActionAuthRule) => (() => void)} registerActionRule
 *   P2 新增：动作级规则；返回幂等注销函数；重复注册同名 → 覆盖并 warn
 * @property {(exec: object, next: () => Promise<ToolAuthDecision>) => Promise<ToolAuthDecision>} handle
 *   测试/直调入口；监听器内部也走它
 * @property {(request: ActionAuthRequest) => ActionAuthDecision} evaluateAction
 *   计算一次动作授权；参数非法/未注册/规则抛错/关闭 → deny（fail closed）
 * @property {() => void} close 注销监听器并清空规则；幂等
 */

/**
 * 动作作用域（B20 Remote 的 scope 翻译结果）。
 *
 * @typedef {object} ActionScope
 * @property {'session' | 'global'} kind
 * @property {string | null} sessionId session 时非空；global 时 null
 */

/**
 * 动作授权规则（B17，P2 B20 注册）。
 *
 * `evaluate` 返回 allow/ask/deny；抛错或返回未知值由 B17 兜底为 deny（fail closed）。
 * `reason` 只接收同一份上下文，文案只带 scope 标识，不包含任务名/变量值。
 *
 * @typedef {object} ActionAuthRule
 * @property {(context: ActionAuthContext) => 'allow' | 'ask' | 'deny'} evaluate
 * @property {(context: ActionAuthContext) => string} [reason] ask/deny 原因（透传给客户端）
 */

/**
 * 动作规则求值上下文。
 *
 * @typedef {object} ActionAuthContext
 * @property {string} action 动作名（如 `task.update`）
 * @property {ActionScope} scope 目标作用域
 * @property {string | null} callerSessionId 调用方会话（仅用于确认语义，不参与安全判断）
 */

/**
 * `evaluateAction` 入参。
 *
 * @typedef {object} ActionAuthRequest
 * @property {string} action
 * @property {ActionScope} scope
 * @property {string | null} [callerSessionId]
 */

/**
 * 动作授权决策（B17 产出）。
 *
 * @typedef {{ kind: 'allow' }
 *   | { kind: 'ask', reason: string }
 *   | { kind: 'deny', reason: string }} ActionAuthDecision
 */
