/**
 * B12 event 触发：监听事件名。
 *
 * 配置里的监听名可以是**裸名**（= 任务所属作用域：会话任务 `<sid>/<name>`、全局任务
 * `global/<name>`），也可以是完整名（`sys/`、`global/`、`<sid>/`，含 `<scope>/var:<name>`）。
 * 裸名由 B09 建事件索引、B12 判断宿主事件订阅时用 `expandTriggerEventName` 按任务 scope 展开。
 *
 * 事件触发器**没有 timer 槽**：触发由 B15 分发时 `taskStorage.findTaskByEvent(events)` 反查发现，
 * 因此 `listen/remove` 只做可用性确认，`nextAt` 恒为 null。
 */

import { isTriggerEventName } from '../task-model/index.js';
import { expandTriggerEventName } from '../task-model/vars.js';
import { TriggerCoreError } from '../trigger-core/errors.js';

const ALLOWED_KEYS = new Set(['kind', 'events']);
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
function invalidConfig(message) {
  return new TriggerCoreError('invalid-config', message);
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {Record<string, unknown>} config
 * @returns {void}
 */
function assertNoUnknownKeys(config) {
  for (const key of Object.keys(config)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw invalidConfig(`event 触发器配置不支持字段: ${key}`);
    }
  }
}

/**
 * 校验 `event` 触发器配置（纯函数，B16 创建期调用；不抛以外的副作用）。
 *
 * @param {unknown} config
 * @returns {void}
 */
export function validateEventConfig(config) {
  if (!isPlainObject(config)) {
    throw invalidConfig('event 触发器配置必须是对象');
  }
  assertNoUnknownKeys(config);
  if (config.kind !== 'event') {
    throw invalidConfig(`event 触发器 kind 必须为 "event"，实际 ${String(config.kind)}`);
  }
  if (!Array.isArray(config.events)) {
    throw invalidConfig('event 触发器 events 必须是数组');
  }
  for (let index = 0; index < config.events.length; index += 1) {
    const name = config.events[index];
    if (typeof name !== 'string' || !isTriggerEventName(name)) {
      throw invalidConfig(
        `event 触发器 events[${index}] 不是合法事件名: ${String(name)}`,
      );
    }
  }
}

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function asLogger(logger) {
  if (logger === null || typeof logger !== 'object') {
    return NOOP_LOGGER;
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? (...args) => logger[level](...args) : NOOP;
  return {
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  };
}

/**
 * 日志失败不能破坏 listen 的 no-throw 契约。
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
 * @param {unknown} task
 * @returns {string}
 */
function taskLabel(task) {
  return isPlainObject(task) && typeof task.taskId === 'string' ? task.taskId : 'unknown';
}

/**
 * 创建 `event` 触发器。
 *
 * @param {{ hub?: { addTask: Function, removeTask: Function, close: Function } }} [options]
 * @returns {import('../contracts/index.js').Trigger}
 */
export function createEventTrigger(options = {}) {
  const hub = options?.hub ?? null;
  function getSupportTriggerType() {
    return ['event'];
  }

  function validateConfig(config) {
    validateEventConfig(config);
  }

  function isSingleShot() {
    return false;
  }

  function listen(ctx, task) {
    const logger = asLogger(isPlainObject(ctx) ? ctx.logger : undefined);
    // 没有 timer 槽：只确认任务当前可用 + 登记系统事件订阅引用。
    if (!isPlainObject(task) || task.available !== true) {
      logSafely(
        logger,
        'debug',
        `trigger-event: 任务不可用或非法，跳过 listen（taskId=${taskLabel(task)}）`,
      );
      return;
    }
    try {
      hub?.addTask(ctx, task);
    } catch (error) {
      logSafely(logger, 'error', 'trigger-event: 登记系统事件订阅失败', error);
    }
  }

  function remove(ctx, task) {
    // 事件索引由 B09 随任务删除自动消失；这里只释放系统事件引用计数。
    try {
      hub?.removeTask(task);
    } catch (error) {
      logSafely(asLogger(isPlainObject(ctx) ? ctx.logger : undefined), 'warn', 'trigger-event: 释放系统事件订阅失败', error);
    }
  }

  function close(ctx) {
    try {
      hub?.close();
    } catch (error) {
      logSafely(asLogger(isPlainObject(ctx) ? ctx.logger : undefined), 'warn', 'trigger-event: 关闭系统事件订阅失败', error);
    }
  }

  function nextAt() {
    return null;
  }

  /**
   * 模拟运行：解析要假装命中的事件名（必须是本任务配置的事件），只返回事件触发上下文；
   * 不派发全局事件（B21 用 rootEvent 收敛到本任务）。
   *
   * @param {{ task: object, params?: object }} options
   * @returns {{ kind: 'event', rootEvent: string, vars: Map<string, unknown>, warnings: string[] }}
   */
  function simulateTrigger(options = {}) {
    const task = options.task;
    if (!isPlainObject(task)) {
      throw invalidConfig('event simulateTrigger: task 必须是对象');
    }
    const params = isPlainObject(options.params) ? options.params : {};
    const configured = Array.isArray(task.config?.triggerEvents) ? task.config.triggerEvents : [];
    const provided = typeof params.event === 'string' ? params.event : configured[0];
    if (typeof provided !== 'string' || provided.length === 0) {
      throw invalidConfig('event simulateTrigger: 该任务没有可模拟的事件名，请传 event');
    }
    let rootEvent;
    let allowed;
    try {
      rootEvent = expandTriggerEventName(task.sessionId ?? null, provided);
      allowed = configured.map((name) => expandTriggerEventName(task.sessionId ?? null, name));
    } catch (error) {
      throw new TriggerCoreError('invalid-config', `event simulateTrigger: ${error.message}`, {
        cause: error,
      });
    }
    if (!allowed.includes(rootEvent)) {
      throw invalidConfig(
        `event simulateTrigger: event 不属于该任务配置: ${provided}；`
        + 'trigger_simulate 的 event 只能取该任务 trigger.events 中的值（trigger_get 可查看 triggerEvents）',
      );
    }
    return { kind: 'event', rootEvent, vars: new Map(), warnings: [] };
  }

  return Object.freeze({
    getSupportTriggerType,
    validateConfig,
    isSingleShot,
    simulateTrigger,
    listen,
    remove,
    nextAt,
    close,
  });
}
