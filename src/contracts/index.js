/**
 * B00 跨模块契约：常量、消息形状与接口定义。
 *
 * 这里只放“所有模块都同意”的东西；不放业务实现。
 * 模块之间通过本文件（或本目录后续拆分出的类型文件）交互，
 * 不要把某个模块的实现类型泄漏到别的模块。
 *
 * 约定：
 * - 槽位只有 trigger / delay 两种；
 * - 路由消息 opt 只有 trigger / insert / update / delete 四种；
 * - handler 结果使用 RESULT 中的稳定字符串；
 * - 对外错误码使用 ERROR_CODE 中的稳定字符串。
 */

export const CONTRACTS_VERSION = 1;

/** 定时器槽位。 */
export const SLOT = Object.freeze({
  TRIGGER: 'trigger',
  DELAY: 'delay',
});

/** 路由消息类型。 */
export const OPT = Object.freeze({
  TRIGGER: 'trigger',
  INSERT: 'insert',
  UPDATE: 'update',
  DELETE: 'delete',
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

/** 对外错误码。 */
export const ERROR_CODE = Object.freeze({
  INVALID_RULE: 'invalid-rule',
  INVALID_INPUT: 'invalid-input',
  NOT_FOUND: 'not-found',
  VERSION_MISMATCH: 'version-mismatch',
  UNAUTHORIZED: 'unauthorized',
  STORAGE: 'storage-error',
  TIMER: 'timer-error',
  EXPRESSION: 'expression-error',
  SECURITY: 'security-error',
  INTERNAL: 'internal-error',
});

export function isSlot(value) {
  return value === SLOT.TRIGGER || value === SLOT.DELAY;
}

export function isOpt(value) {
  return (
    value === OPT.TRIGGER ||
    value === OPT.INSERT ||
    value === OPT.UPDATE ||
    value === OPT.DELETE
  );
}

/**
 * @typedef {'trigger' | 'delay'} Slot
 * @typedef {'trigger' | 'insert' | 'update' | 'delete'} Opt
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
 * 路由消息。taskId / eventName 二选一。
 *
 * @typedef {object} TriggerMessage
 * @property {Opt} opt
 * @property {string | null} taskId
 * @property {string | null} eventName
 * @property {string | null} sessionId
 * @property {number | null} taskVersion
 * @property {number} triggerUtcTime
 * @property {boolean} isSingleTask
 * @property {boolean} isDelayWake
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
 * 触发器接口（B10/B11/B12/B13 实现）。
 * 触发器只负责排期和发信号，不执行业务。
 *
 * @typedef {object} Trigger
 * @property {(task: object) => void} listen
 * @property {(task: object) => void} remove
 * @property {(task: object) => number} nextAt
 */

/**
 * 通用串行消息队列接口（B08 实现）。
 *
 * @typedef {object} Inbox
 * @property {(message: object) => void} post
 * @property {(opt: Opt, handler: (message: object) => Promise<unknown> | unknown) => void} register
 */
