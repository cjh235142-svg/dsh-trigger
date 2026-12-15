/**
 * B12b keyword 触发器：会话消息正文出现字面关键词时触发。
 *
 * 数据源是宿主 `session/event`（提交后通知）：
 * - `user/message`：只认 `source.kind === 'user'` 的真实用户消息，
 *   跳过 trigger 投递、runtime-context、schedule 等来源；
 * - `assistant/message`：只取 `content` 里的 `text` 块，忽略 `reasoning`（思考）。
 *
 * 冷却策略由 cooldownTurns 控制：缺省保持“一次真实用户输入后最多触发一次”；
 * 0 = 不冷却；N = 触发后跳过当前 turn 剩余与后续 N 个 turn。真实用户消息始终清零冷却。
 * 事件是提交后通知，因此不是逐 token 匹配，也不会因流式分片漏掉关键词。
 */

import { buildTriggerMessage } from '../trigger-core/index.js';
import { TriggerCoreError } from '../trigger-core/errors.js';
import {
  compileKeywordMatcher,
  normalizeKeywordConfig,
  validateKeywordConfig,
} from './config.js';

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
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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
 * 消息是否真实用户输入（不是触发器投递/运行期上下文/日程等）。
 *
 * @param {unknown} event
 * @returns {boolean}
 */
export function isRealUserMessageEvent(event) {
  if (!isPlainObject(event) || event.type !== 'user/message') {
    return false;
  }
  const message = event.data;
  return isPlainObject(message)
    && message.role === 'user'
    && isPlainObject(message.source)
    && message.source.kind === 'user';
}

/**
 * 取出消息里的正文块；没有可匹配正文时返回 null。
 *
 * 只看 `user/message` 与 `assistant/message`；assistant 的 `reasoning` 块被忽略。
 *
 * @param {unknown} event
 * @param {'user' | 'assistant' | 'both'} source
 * @returns {{ role: 'user' | 'assistant', texts: string[] } | null}
 */
export function keywordTextOf(event, source = 'both') {
  if (!isPlainObject(event)) {
    return null;
  }
  if (event.type === 'user/message') {
    if (source === 'assistant') {
      return null;
    }
    if (!isRealUserMessageEvent(event)) {
      return null;
    }
    return { role: 'user', texts: textBlocks(event.data.content) };
  }
  if (event.type === 'assistant/message') {
    if (source === 'user') {
      return null;
    }
    const message = isPlainObject(event.data) ? event.data.message : null;
    if (!isPlainObject(message) || message.role !== 'assistant') {
      return null;
    }
    return { role: 'assistant', texts: textBlocks(message.content) };
  }
  return null;
}

/**
 * @param {unknown} content
 * @returns {string[]}
 */
function textBlocks(content) {
  if (!Array.isArray(content)) {
    return [];
  }
  const texts = [];
  for (const block of content) {
    if (
      isPlainObject(block)
      && block.type === 'text'
      && typeof block.text === 'string'
      && block.text.length > 0
    ) {
      texts.push(block.text);
    }
  }
  return texts;
}

/**
 * 创建 session/event 订阅中心：按任务维护匹配器与“本轮已触发”标记。
 *
 * @param {{
 *   hostEvents: { subscribe: (hostName: string, handler: (payload: unknown) => void) => () => void },
 *   logger?: object,
 * }} options
 */
export function createKeywordHub(options = {}) {
  if (!isPlainObject(options) || !isPlainObject(options.hostEvents)) {
    throw new TypeError('createKeywordHub: hostEvents 必须是对象');
  }
  const { hostEvents } = options;
  if (typeof hostEvents.subscribe !== 'function') {
    throw new TypeError('createKeywordHub: hostEvents.subscribe 必须是函数');
  }
  const logger = asLogger(options.logger);

  /** @type {Map<string, { task: any, matcher: ReturnType<typeof compileKeywordMatcher>,
   *   suppressAssistant: boolean, suppressUntilTurn: number | null }>} */
  const tasks = new Map();
  /** @type {Map<string, number>} sessionId → 当前 turn（turn/start 事件维护） */
  const currentTurns = new Map();
  /** @type {any} */
  let ctx = null;
  let subscribed = false;
  /** @type {null | (() => void)} */
  let unsubscribe = null;
  let closed = false;

  /**
   * @param {unknown} payload
   */
  function onEvent(payload) {
    if (closed || !isPlainObject(payload)) {
      return;
    }
    const sessionId = payload.sessionId;
    const event = payload.event;
    if (typeof sessionId !== 'string' || sessionId.length === 0 || !isPlainObject(event)) {
      logSafely(logger, 'warn', 'trigger-keyword: 丢弃无法适配的 session/event');
      return;
    }
    if (typeof ctx?.sendTrigger !== 'function' || typeof ctx?.clock?.now !== 'function') {
      logSafely(logger, 'warn', 'trigger-keyword: TriggerContext 不可用，丢弃关键词事件');
      return;
    }

    if (event.type === 'turn/start') {
      const turn = isPlainObject(event.data) ? event.data.turn : undefined;
      if (Number.isInteger(turn)) {
        currentTurns.set(sessionId, turn);
      }
    }

    const realUser = isRealUserMessageEvent(event);
    if (realUser) {
      // 新的一轮真实用户输入：解除所有本会话任务的“本轮已触发”抑制。
      for (const entry of tasks.values()) {
        if (entry.task.sessionId === sessionId) {
          entry.suppressAssistant = false;
          entry.suppressUntilTurn = null;
        }
      }
    }

    for (const entry of tasks.values()) {
      if (entry.task.sessionId !== sessionId) {
        continue;
      }
      const extracted = keywordTextOf(event, entry.matcher.source);
      if (extracted === null) {
        continue;
      }
      if (extracted.role === 'assistant') {
        if (entry.suppressAssistant) {
          continue;
        }
        if (entry.suppressUntilTurn !== null) {
          const turn = assistantTurn(event) ?? currentTurns.get(sessionId) ?? null;
          if (turn === null || turn <= entry.suppressUntilTurn) {
            continue;
          }
          entry.suppressUntilTurn = null;
        }
      }
      if (!entry.matcher.matches(extracted.texts)) {
        continue;
      }
      applyCooldown(entry, event, extracted.role, sessionId);
      try {
        ctx.sendTrigger(
          buildTriggerMessage(entry.task, { triggerUtcTime: ctx.clock.now() }),
        );
      } catch (error) {
        logSafely(
          logger,
          'error',
          `trigger-keyword: 投递触发失败（taskId=${String(entry.task.taskId)}）`,
          error,
        );
      }
    }
  }

  /**
   * assistant/message 的 turn 字段。
   *
   * @param {unknown} event
   * @returns {number | null}
   */
  function assistantTurn(event) {
    if (!isPlainObject(event) || event.type !== 'assistant/message') {
      return null;
    }
    const data = event.data;
    return isPlainObject(data) && Number.isInteger(data.turn) ? data.turn : null;
  }

  /**
   * 命中后设置冷却：
   * - cooldownTurns 缺省（null）→ 旧行为：直到下一条真实用户消息前抑制 agent 正文；
   * - 0 → 不冷却；
   * - N > 0 → 抑制当前 turn 剩余部分与后续 N 个 turn。
   *
   * @param {{ matcher: ReturnType<typeof compileKeywordMatcher>, suppressAssistant: boolean,
   *   suppressUntilTurn: number | null }} entry
   * @param {unknown} event
   * @param {'user' | 'assistant'} role
   * @param {string} sessionId
   */
  function applyCooldown(entry, event, role, sessionId) {
    entry.suppressAssistant = false;
    entry.suppressUntilTurn = null;
    const cooldown = entry.matcher.cooldownTurns;
    if (cooldown === null) {
      entry.suppressAssistant = true;
      return;
    }
    if (cooldown === 0) {
      return;
    }
    const turn = role === 'assistant'
      ? assistantTurn(event) ?? currentTurns.get(sessionId) ?? null
      : currentTurns.get(sessionId) ?? null;
    if (turn === null) {
      // 没有 turn 信息时保守退回旧行为，避免无冷却地自激。
      entry.suppressAssistant = true;
      return;
    }
    entry.suppressUntilTurn = turn + cooldown;
  }

  function ensureSubscribed() {
    if (subscribed || tasks.size === 0 || closed) {
      return;
    }
    subscribed = true;
    try {
      const off = hostEvents.subscribe('session/event', onEvent);
      unsubscribe = typeof off === 'function' ? off : null;
      if (unsubscribe === null) {
        logSafely(logger, 'warn', 'trigger-keyword: session/event 未返回 disposer');
      }
    } catch (error) {
      subscribed = false;
      logSafely(logger, 'warn', 'trigger-keyword: 订阅 session/event 失败', error);
    }
  }

  function releaseIfIdle() {
    if (tasks.size > 0 || !subscribed) {
      return;
    }
    subscribed = false;
    currentTurns.clear();
    const off = unsubscribe;
    unsubscribe = null;
    if (typeof off === 'function') {
      try {
        off();
      } catch (error) {
        logSafely(logger, 'warn', 'trigger-keyword: 退订 session/event 失败', error);
      }
    }
  }

  /**
   * @param {any} currentCtx
   * @param {any} task
   */
  function addTask(currentCtx, task) {
    if (closed) {
      return;
    }
    if (!isPlainObject(task) || typeof task.taskId !== 'string' || task.taskId.length === 0) {
      logSafely(logger, 'warn', 'trigger-keyword: 忽略非法任务');
      return;
    }
    if (typeof task.sessionId !== 'string' || task.sessionId.length === 0) {
      logSafely(
        logger,
        'warn',
        `trigger-keyword: 只支持会话任务，忽略作用域 ${String(task.sessionId)}（taskId=${task.taskId}）`,
      );
      return;
    }
    const matcher = compileKeywordMatcher(task.config?.triggerConfig);
    const previous = tasks.get(task.taskId);
    tasks.set(task.taskId, {
      task,
      matcher,
      suppressAssistant: previous?.suppressAssistant === true,
      suppressUntilTurn: previous?.suppressUntilTurn ?? null,
    });
    ctx = currentCtx;
    ensureSubscribed();
  }

  /**
   * @param {any} task
   */
  function removeTask(task) {
    const taskId = isPlainObject(task) ? task.taskId : null;
    if (typeof taskId !== 'string') {
      return;
    }
    tasks.delete(taskId);
    releaseIfIdle();
  }

  function close() {
    closed = true;
    tasks.clear();
    currentTurns.clear();
    subscribed = false;
    const off = unsubscribe;
    unsubscribe = null;
    if (typeof off === 'function') {
      try {
        off();
      } catch (error) {
        logSafely(logger, 'warn', 'trigger-keyword: 关闭时退订失败', error);
      }
    }
  }

  return Object.freeze({
    addTask,
    removeTask,
    close,
    /** 测试/诊断用：当前登记任务数。 */
    size: () => tasks.size,
  });
}

/**
 * 创建 `keyword` 触发器。
 *
 * @param {{ hostEvents?: { subscribe: Function }, logger?: object }} [options]
 * @returns {import('../contracts/index.js').Trigger}
 */
export function createKeywordTrigger(options = {}) {
  const hub = isPlainObject(options) && options.hostEvents
    ? createKeywordHub({ hostEvents: options.hostEvents, logger: options.logger })
    : null;

  function getSupportTriggerType() {
    return ['keyword'];
  }

  function validateConfig(config) {
    validateKeywordConfig(config);
  }

  function isSingleShot() {
    return false;
  }

  function listen(ctx, task) {
    const logger = asLogger(isPlainObject(ctx) ? ctx.logger : undefined);
    if (!isPlainObject(task) || task.available !== true) {
      logSafely(
        logger,
        'debug',
        `trigger-keyword: 任务不可用或非法，跳过 listen（taskId=${isPlainObject(task) ? String(task.taskId) : 'unknown'}）`,
      );
      return;
    }
    try {
      hub?.addTask(ctx, task);
    } catch (error) {
      logSafely(logger, 'error', 'trigger-keyword: 登记关键词任务失败', error);
    }
  }

  function remove(ctx, task) {
    try {
      hub?.removeTask(task);
    } catch (error) {
      logSafely(
        asLogger(isPlainObject(ctx) ? ctx.logger : undefined),
        'warn',
        'trigger-keyword: 移除关键词任务失败',
        error,
      );
    }
  }

  function close(ctx) {
    try {
      hub?.close();
    } catch (error) {
      logSafely(
        asLogger(isPlainObject(ctx) ? ctx.logger : undefined),
        'warn',
        'trigger-keyword: 关闭关键词订阅失败',
        error,
      );
    }
  }

  function nextAt() {
    return null;
  }

  /**
   * 模拟运行：`params.text` 给出时做真实字面匹配；缺省按“直接命中”模拟。
   *
   * @param {{ task: object, params?: object, vars?: Map<string, unknown> }} options
   * @returns {object}
   */
  function simulateTrigger(options = {}) {
    const task = isPlainObject(options) ? options.task : null;
    if (!isPlainObject(task)) {
      throw invalidInput('keyword simulateTrigger: task 必须是对象');
    }
    const config = normalizeKeywordConfig(task.config?.triggerConfig);
    const baseVars = options.vars instanceof Map ? new Map(options.vars) : new Map();
    const params = isPlainObject(options.params) ? options.params : {};
    if (params.text === undefined || params.text === null) {
      return {
        kind: 'task',
        vars: baseVars,
        warnings: ['未提供 text：按“直接命中”模拟，未评估关键词匹配'],
      };
    }
    if (typeof params.text !== 'string') {
      throw invalidInput('keyword simulateTrigger: text 必须是字符串');
    }
    const matcher = compileKeywordMatcher(config);
    if (!matcher.matches([params.text])) {
      return {
        kind: 'none',
        fire: false,
        skippedReason: 'keyword',
        recordTriggerKind: 'keyword',
        vars: baseVars,
        warnings: [],
      };
    }
    return { kind: 'task', vars: baseVars, warnings: [] };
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

export {
  KEYWORD_MAX_COUNT,
  KEYWORD_MAX_COOLDOWN_TURNS,
  KEYWORD_MAX_LENGTH,
  KEYWORD_SOURCES,
  compileKeywordMatcher,
  normalizeKeywordConfig,
  validateKeywordConfig,
} from './config.js';
