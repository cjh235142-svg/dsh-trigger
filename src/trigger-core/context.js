/**
 * B10 trigger-core 的公共 helper：TriggerContext 创建、排期护栏、触发消息构造。
 *
 * 触发器子类（B11/B12/B13）只通过这里的 helper 接触 timer / B09 读接口；
 * 本文件不 import 任何具体触发器实现。
 */

import { OPT, SLOT } from '../contracts/index.js';
import { TriggerCoreError } from './errors.js';

const NOOP = () => {};
const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {string} message
 * @returns {TriggerCoreError}
 */
function invalidInput(message) {
  return new TriggerCoreError('invalid-input', message);
}

/**
 * 归一化 logger：缺省 noop；非对象 → invalid-input；缺级别 → noop。
 *
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function normalizeLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (!isPlainObject(logger)) {
    throw invalidInput('createTriggerContext: logger 必须是对象或省略');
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
 * 日志失败不能破坏 no-throw / 定时器回调契约。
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
    // 注入的 logger 自身抛错时静默丢弃。
  }
}

/**
 * 包装 sendTrigger：下游队列满/关闭时只 log，不向触发器或定时器回调抛错。
 *
 * @param {(message: import('../contracts/index.js').TriggerMessage) => void} sendTrigger
 * @param {import('../contracts/index.js').Logger} logger
 * @returns {(message: import('../contracts/index.js').TriggerMessage) => void}
 */
function wrapSendTrigger(sendTrigger, logger) {
  return (message) => {
    try {
      sendTrigger(message);
    } catch (error) {
      logSafely(logger, 'error', 'trigger-core: sendTrigger 投递失败', error);
    }
  };
}

/**
 * 创建并校验 TriggerContext。
 *
 * @param {{
 *   timer: import('../contracts/index.js').Timer,
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   clock: import('../contracts/index.js').Clock,
 *   random?: () => number,
 *   timeZone?: string,
 *   logger?: import('../contracts/index.js').Logger,
 *   sendTrigger: (message: import('../contracts/index.js').TriggerMessage) => void,
 * }} options
 * @returns {import('../contracts/index.js').TriggerContext}
 */
export function createTriggerContext(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createTriggerContext: options 必须是对象');
  }

  const { timer, taskStorage, clock, random, timeZone, sendTrigger } = options;

  if (
    !isPlainObject(timer) ||
    typeof timer.insert !== 'function' ||
    typeof timer.delete !== 'function' ||
    typeof timer.hasTask !== 'function'
  ) {
    throw invalidInput('createTriggerContext: timer 必须包含 insert/delete/hasTask');
  }
  if (
    !isPlainObject(taskStorage) ||
    typeof taskStorage.getTaskById !== 'function' ||
    typeof taskStorage.getTaskIterator !== 'function' ||
    typeof taskStorage.listSessions !== 'function'
  ) {
    throw invalidInput(
      'createTriggerContext: taskStorage 必须包含 getTaskById/getTaskIterator/listSessions',
    );
  }
  if (!isPlainObject(clock) || typeof clock.now !== 'function') {
    throw invalidInput('createTriggerContext: clock.now 必须是函数');
  }
  if (random !== undefined && typeof random !== 'function') {
    throw invalidInput('createTriggerContext: random 必须是函数或省略');
  }
  if (typeof sendTrigger !== 'function') {
    throw invalidInput('createTriggerContext: sendTrigger 必须是函数');
  }

  const logger = normalizeLogger(options.logger);

  return Object.freeze({
    timer,
    taskStorage,
    clock,
    random: random ?? Math.random,
    timeZone,
    logger,
    sendTrigger: wrapSendTrigger(sendTrigger, logger),
  });
}

/**
 * 排期护栏：所有触发器子类的 timer 排期都走这里。
 *
 * - at <= now：视为已过期，log debug，不插槽；
 * - 异常状态下已有 trigger 槽：先 delete 再 insert（log warn）；
 * - 回调里重新读 B09：任务不存在/停用/版本变化 → 丢弃，不 rearm、不发信号；
 * - 回调同步返回；onFire 抛错不吞，交给 B02 的 onError。
 *
 * @param {import('../contracts/index.js').TriggerContext} ctx
 * @param {import('../contracts/index.js').Task} task
 * @param {number} at 排期的 UNIX 毫秒
 * @param {(current: import('../contracts/index.js').Task) => void} onFire
 * @returns {void}
 */
export function scheduleGuarded(ctx, task, at, onFire) {
  const { timer, taskStorage, clock, logger } = ctx;

  if (typeof at !== 'number' || !Number.isFinite(at)) {
    throw new TriggerCoreError(
      'invalid-input',
      `trigger-core: 排期时间必须是有限数字（taskId=${String(task?.taskId)} at=${String(at)}）`,
    );
  }

  if (at <= clock.now()) {
    logSafely(
      logger,
      'debug',
      `trigger-core: 排期时间已过期，跳过（taskId=${String(task?.taskId)} at=${String(at)}）`,
    );
    return;
  }

  const taskId = task.taskId;

  if (timer.hasTask(taskId, SLOT.TRIGGER)) {
    logSafely(
      logger,
      'warn',
      `trigger-core: trigger 槽已存在，先删除再插入（taskId=${taskId}）`,
    );
    timer.delete(taskId, SLOT.TRIGGER);
  }

  timer.insert(taskId, SLOT.TRIGGER, at, () => {
    // 到期时 B09 的当前对象才是权威：被改/删/停用都丢弃，不 rearm。
    const current = taskStorage.getTaskById(taskId);
    if (!current || !current.available || current.version !== task.version) {
      return;
    }
    onFire(current);
  });
}

/**
 * 构造 trigger 路由消息（§4.4）。
 *
 * @param {import('../contracts/index.js').Task} task
 * @param {{
 *   triggerUtcTime: number,
 *   isSingleTask?: boolean,
 *   vars?: ReadonlyMap<string, import('../contracts/index.js').VarValue>,
 * }} options
 * @returns {import('../contracts/index.js').TriggerMessage}
 */
export function buildTriggerMessage(task, options = {}) {
  const { triggerUtcTime, isSingleTask = false, vars } = options ?? {};

  const message = {
    opt: OPT.TRIGGER,
    taskId: task.taskId,
    sessionId: task.sessionId,
    taskVersion: task.version,
    triggerUtcTime,
    isSingleTask: Boolean(isSingleTask),
    isDelayWake: false,
  };

  if (vars !== undefined && vars !== null) {
    message.vars = vars;
  }

  return message;
}
