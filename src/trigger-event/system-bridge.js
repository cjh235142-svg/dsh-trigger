/**
 * B12 系统事件源适配：DSH 宿主事件 → `sys/<小写点分名>` → 直接投递 B08 inbox。
 *
 * 关键语义（《触发器设计》§6.3 / D8）：
 * - 触发器层**不查监听者**：是否有任务命中由 B15 分发时反查 B09；
 * - 宿主事件不能因为本插件异常而中断：notify 全程 try/catch，任何失败只 log；
 * - 非法宿主事件名/映射结果丢弃（warn），不抛；
 * - 订阅哪些宿主事件由 B19 决定（传 `map`），B12 不硬编码宿主事件名。
 */

import { TriggerCoreError } from '../trigger-core/errors.js';

/** `sys/` 前缀；宿主名与 map 结果都按不含前缀的裸名规范化。 */
const SYS_PREFIX = 'sys/';
/** 小写点分名：`[a-z0-9_.]`，每段以字母/下划线开头、之后可带数字/下划线。 */
const SYS_NAME_PATTERN = /^[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*$/;
const NOOP = () => {};
const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/**
 * @param {string} message
 * @returns {TriggerCoreError}
 */
function invalidInput(message) {
  return new TriggerCoreError('invalid-input', message);
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function normalizeLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (!isPlainObject(logger)) {
    throw invalidInput('createSystemEventBridge: logger 必须是对象或省略');
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? (...args) => logger[level](...args) : NOOP;
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  });
}

/**
 * 日志失败不能破坏 notify 的 no-throw 契约。
 *
 * @param {import('../contracts/index.js').Logger} logger
 * @param {'debug' | 'info' | 'warn' | 'error'} level
 * @param {...unknown} args
 */
function logSafely(logger, level, ...args) {
  try {
    const method = logger[level];
    if (typeof method === 'function') {
      method(...args);
    }
  } catch {
    // 注入 logger 自身抛错时静默丢弃。
  }
}

/**
 * 裸名规范化（小写化 + 语法校验）。非法返回 null。
 *
 * @param {unknown} raw
 * @returns {string | null}
 */
function normalizeBareName(raw) {
  if (typeof raw !== 'string' || raw.length === 0) {
    return null;
  }
  const name = raw.toLowerCase();
  return SYS_NAME_PATTERN.test(name) ? name : null;
}

/**
 * map 结果规范化：已带 `sys/` 前缀时剥离后原样使用，统一小写。
 *
 * @param {unknown} raw
 * @returns {string | null}
 */
function normalizeMappedName(raw) {
  if (typeof raw !== 'string' || raw.length === 0) {
    return null;
  }
  let name = raw;
  if (
    name.length >= SYS_PREFIX.length &&
    name.slice(0, SYS_PREFIX.length).toLowerCase() === SYS_PREFIX
  ) {
    name = name.slice(SYS_PREFIX.length);
  }
  return normalizeBareName(name);
}

/**
 * 创建系统事件桥。
 *
 * @param {{
 *   clock: import('../contracts/index.js').Clock,
 *   logger?: import('../contracts/index.js').Logger,
 *   sendTrigger: (message: import('../contracts/index.js').TriggerMessage) => void,
 *   map?: Record<string, string> | ((hostEventName: string, payload?: unknown) => unknown),
 * }} options
 * @returns {{ notify: (hostEventName: string, payload?: unknown) => object | null }}
 */
export function createSystemEventBridge(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createSystemEventBridge: options 必须是对象');
  }

  const { clock, sendTrigger, map } = options;

  if (!isPlainObject(clock) || typeof clock.now !== 'function') {
    throw invalidInput('createSystemEventBridge: clock.now 必须是函数');
  }
  if (typeof sendTrigger !== 'function') {
    throw invalidInput('createSystemEventBridge: sendTrigger 必须是函数');
  }
  if (
    map !== undefined &&
    map !== null &&
    typeof map !== 'function' &&
    !isPlainObject(map)
  ) {
    throw invalidInput('createSystemEventBridge: map 必须是对象、函数或省略');
  }

  const logger = normalizeLogger(options.logger);

  /**
   * 用 map（或默认恒等）解析映射结果；map 抛错由调用方隔离。
   *
   * 对象 map 先查规范化后的宿主名，再查原始名（只查自有键）；
   * 函数 map 收到的是规范化（小写）后的宿主事件名。
   *
   * @param {string} hostName 已规范化的宿主事件名
   * @param {string} rawHostName 调用方传入的原始名
   * @param {unknown} payload
   * @returns {unknown}
   */
  function resolveMappedName(hostName, rawHostName, payload) {
    if (typeof map === 'function') {
      return map(hostName, payload);
    }
    if (map !== null && typeof map === 'object') {
      if (Object.prototype.hasOwnProperty.call(map, hostName)) {
        return map[hostName];
      }
      if (rawHostName !== hostName && Object.prototype.hasOwnProperty.call(map, rawHostName)) {
        return map[rawHostName];
      }
    }
    return hostName;
  }

  /**
   * 宿主事件通知：校验 → 映射 → 规范化 → 直接投递。永不抛错。
   *
   * @param {string} hostEventName
   * @param {unknown} [payload] 只传给 map（触发消息没有 payload 字段）
   * @returns {object | null} 已投递的消息；丢弃时 null
   */
  function notify(hostEventName, payload) {
    try {
      if (typeof hostEventName !== 'string' || hostEventName.length === 0) {
        logSafely(
          logger,
          'warn',
          `trigger-event: 忽略非法宿主事件名 ${String(hostEventName)}`,
        );
        return null;
      }

      const hostName = normalizeBareName(hostEventName);
      if (hostName === null) {
        logSafely(
          logger,
          'warn',
          `trigger-event: 忽略非法宿主事件名 ${hostEventName}`,
        );
        return null;
      }

      let mapped;
      try {
        mapped = resolveMappedName(hostName, hostEventName, payload);
      } catch (error) {
        logSafely(
          logger,
          'warn',
          `trigger-event: 宿主事件 map 执行失败（host=${hostEventName}）`,
          error,
        );
        return null;
      }

      const name = normalizeMappedName(mapped);
      if (name === null) {
        logSafely(
          logger,
          'warn',
          `trigger-event: 映射结果不是合法系统事件名（host=${hostEventName} mapped=${String(mapped)}）`,
        );
        return null;
      }

      const message = {
        opt: 'trigger',
        eventName: `${SYS_PREFIX}${name}`,
        sessionId: null,
        taskVersion: null,
        triggerUtcTime: clock.now(),
        isSingleTask: false,
        isDelayWake: false,
      };
      sendTrigger(message);
      return message;
    } catch (error) {
      // sendTrigger 抛错（队列满/关闭）、clock 抛错等：宿主事件不能被中断。
      logSafely(logger, 'error', 'trigger-event: sendTrigger 投递系统事件失败', error);
      return null;
    }
  }

  return Object.freeze({ notify });
}
