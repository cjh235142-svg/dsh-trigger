/**
 * B19 变更通知器（P1 §8.1）：把 B16/B15 的高频变更合并成 100ms 一次的
 * `trigger/changed` 事件，payload 只有 `{ sessions, kinds }`。
 *
 * 不持久化、不跨进程；定时器可注入，测试不使用真实等待。
 */

import { CHANGE_EVENT_NAME, ERROR_CODE } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';

/** 允许的变更种类白名单。 */
export const CHANGE_KINDS = Object.freeze(['tasks', 'variables', 'records', 'session']);

/** 默认合并窗口（毫秒）。 */
export const DEFAULT_CHANGE_INTERVAL_MS = 100;

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function resolveLogger(logger) {
  const noop = () => {};
  if (logger === undefined || logger === null) {
    return { debug: noop, info: noop, warn: noop, error: noop };
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw invalidInput('createChangeNotifier: logger 必须是对象或省略');
  }
  const pick = (level) => {
    const method = logger[level];
    if (typeof method !== 'function') {
      return noop;
    }
    return (...args) => {
      try {
        method.call(logger, ...args);
      } catch {
        // 日志实现自身异常不能破坏通知链。
      }
    };
  };
  return { debug: pick('debug'), info: pick('info'), warn: pick('warn'), error: pick('error') };
}

/**
 * 创建变更通知器。
 *
 * @param {{
 *   emit: (eventName: string, payload: import('../contracts/index.js').TriggerChangedPayload) => void,
 *   intervalMs?: number,
 *   setTimeoutFn?: (callback: () => void, delayMs: number) => unknown,
 *   clearTimeoutFn?: (handle: unknown) => void,
 *   logger?: import('../contracts/index.js').Logger,
 * }} options
 * @returns {{
 *   notify: (change: { sessionId?: string | null, kind: string }) => void,
 *   flush: () => void,
 *   close: () => void,
 * }}
 */
export function createChangeNotifier(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createChangeNotifier: options 必须是 plain object');
  }
  const {
    emit,
    intervalMs = DEFAULT_CHANGE_INTERVAL_MS,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
  } = options;

  if (typeof emit !== 'function') {
    throw invalidInput('createChangeNotifier: emit 必须是函数');
  }
  if (typeof intervalMs !== 'number' || !Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw invalidInput('createChangeNotifier: intervalMs 必须是正数');
  }
  if (typeof setTimeoutFn !== 'function' || typeof clearTimeoutFn !== 'function') {
    throw invalidInput('createChangeNotifier: setTimeoutFn/clearTimeoutFn 必须是函数');
  }
  const logger = resolveLogger(options.logger);
  const allowedKinds = new Set(CHANGE_KINDS);

  /** @type {Set<string>} */
  const pendingSessions = new Set();
  /** @type {Set<string>} */
  const pendingKinds = new Set();
  /** @type {unknown | null} */
  let handle = null;
  let closed = false;
  /** 成功 emit 的批次数（P2 §3.2）：只读 revision 供 Remote 轮询。 */
  let revision = 0;

  /** 立即发送当前 pending；空集合不 emit。 */
  function flushPending() {
    if (pendingSessions.size === 0 && pendingKinds.size === 0) {
      return;
    }
    const payload = {
      sessions: [...pendingSessions].sort(),
      kinds: [...pendingKinds].sort(),
    };
    pendingSessions.clear();
    pendingKinds.clear();
    try {
      emit(CHANGE_EVENT_NAME, payload);
    } catch (error) {
      logger.warn('entry: trigger/changed emit 失败（已忽略）', error);
      return;
    }
    revision += 1;
  }

  // 定时器到点：清句柄后统一走 flushPending。
  function onTimer() {
    if (closed) {
      return;
    }
    handle = null;
    flushPending();
  }

  /**
   * 累积一次变更；首次调用启动合并窗口（后续不重置）。
   *
   * @param {{ sessionId?: string | null, kind?: string }} [change]
   * @returns {void}
   */
  function notify(change) {
    if (closed) {
      return;
    }
    if (!isPlainObject(change)) {
      logger.warn('entry: 忽略非法变更通知（必须是对象）');
      return;
    }
    const { kind } = change;
    if (typeof kind !== 'string' || !allowedKinds.has(kind)) {
      logger.warn(`entry: 忽略未知变更种类（kind=${String(kind)}）`);
      return;
    }

    const sessionId = change.sessionId;
    let sessionKey;
    if (sessionId === undefined || sessionId === null) {
      sessionKey = 'global';
    } else if (typeof sessionId === 'string' && sessionId.length > 0) {
      sessionKey = sessionId;
    } else {
      logger.warn('entry: 忽略非法变更 sessionId');
      return;
    }

    pendingSessions.add(sessionKey);
    pendingKinds.add(kind);

    if (handle === null) {
      try {
        handle = setTimeoutFn(onTimer, intervalMs);
      } catch (error) {
        logger.warn('entry: 启动变更合并定时器失败（改为手动 flush）', error);
      }
    }
  }

  /** 立即发送并取消未触发的合并定时器。 */
  function flush() {
    if (closed) {
      return;
    }
    if (handle !== null) {
      try {
        clearTimeoutFn(handle);
      } catch (error) {
        logger.warn('entry: 取消变更合并定时器失败', error);
      }
      handle = null;
    }
    flushPending();
  }

  /** 取消定时器并清空 pending；幂等。 */
  function close() {
    if (closed) {
      return;
    }
    closed = true;
    if (handle !== null) {
      try {
        clearTimeoutFn(handle);
      } catch {
        // 关闭阶段不再关心清理失败。
      }
      handle = null;
    }
    pendingSessions.clear();
    pendingKinds.clear();
  }

  return {
    notify,
    flush,
    close,
    /** 成功 emit 的批次数；初始 0，close 后不变（P2 §3.2）。 */
    get revision() {
      return revision;
    },
  };
}
