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
 * 通用定时器接口（B02 实现）。
 *
 * @typedef {object} Timer
 * @property {(taskId: string, slot: Slot, at: number, callback: () => void) => void} insert
 * @property {(taskId: string, slot: Slot, at: number, callback: () => void) => void} update
 * @property {(taskId: string, slot: Slot) => void} delete
 * @property {(taskId: string, slot: Slot) => boolean} hasTask
 * @property {() => void} arm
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
