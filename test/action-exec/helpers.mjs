/**
 * B14 action-exec 测试辅助：内存 taskStorage / poolStore 桩、记录型 logger、假时钟、
 * 任务与求值上下文/执行器构造。
 *
 * 只使用 B00 契约与 B01 公共 API；taskStorage/poolStore 为内存桩，
 * 行为按《任务模型设计》§4.4/§5 与《池存储设计》`draw` 契约实现（不 import 被测实现细节）。
 */

import assert from 'node:assert/strict';

import { TASK_STATE_VAR_NAMES } from '../../src/contracts/index.js';
import { StoreError } from '../../src/core/errors.js';
import { createExpressionEngine } from '../../src/expression/index.js';
import { createActionExecutor } from '../../src/action-exec/index.js';
import { createEvalContext } from '../../src/action-exec/context.js';
import { createEvalFunctions } from '../../src/action-exec/functions.js';
import { resolveTimeSnapshot } from '../../src/action-exec/snapshot.js';

const SCOPE_LABEL_RE = /^[A-Za-z0-9_][0-9A-Za-z_.-]*$/;
const NAME_RE = /^[A-Za-z_][0-9A-Za-z._]*$/;

/** @param {string} message */
export function invalidInput(message) {
  return new StoreError('invalid-input', message);
}

/**
 * 断言 fn 抛 StoreError('invalid-input')。
 *
 * @param {() => unknown} fn
 * @param {string} [label]
 */
export function assertInvalidInput(fn, label) {
  assert.throws(
    fn,
    (error) => error instanceof StoreError && error.name === 'StoreError' && error.code === 'invalid-input',
    label,
  );
}

/** 记录所有日志调用的 logger。 */
export function makeLogger() {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = [];
  const record = (level) => (...args) => entries.push({ level, args });
  return {
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
    entries,
    warnings: () => entries.filter((entry) => entry.level === 'warn'),
    errors: () => entries.filter((entry) => entry.level === 'error'),
  };
}

/**
 * 可推进的假时钟。
 *
 * @param {number} [now]
 */
export function makeClock(now = 0) {
  let current = now;
  return {
    now: () => current,
    set(value) {
      current = value;
    },
    advance(ms) {
      current += ms;
    },
  };
}

/**
 * 以 Asia/Shanghai（UTC+8，无夏令时）构造 triggerUtcTime。
 *
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day
 * @param {number} [hour]
 * @param {number} [minute]
 * @param {number} [second]
 * @returns {number} UNIX 毫秒
 */
export function shanghai(year, month, day, hour = 0, minute = 0, second = 0) {
  return Date.UTC(year, month - 1, day, hour - 8, minute, second);
}

/**
 * 构造一个不可变任务（state 为 getter）。
 *
 * @param {{ taskId?: string, sessionId?: string | null, name?: string, state?: object }} [options]
 */
export function makeTask({ taskId = 'task-1', sessionId = 'sess-1', name, state } = {}) {
  const config = name === undefined ? {} : { name };
  return Object.freeze({
    taskId,
    sessionId,
    config: Object.freeze(config),
    version: 1,
    compiled: Object.freeze({}),
    available: true,
    get state() {
      return state;
    },
  });
}

/**
 * 内存 taskStorage 桩。
 *
 * - `vars`: Map<完整变量名, 标量>；
 * - `getVar`: session/global 两层读（会话优先），`sys/` 永远 undefined；
 * - `getVarFullNameWr`: 写权限矩阵 + TASK_STATE_VAR_NAMES 静态拒绝；
 * - `getEventFullName`: 裸名按任务作用域补全，已带前缀原样返回；
 * - `writeCalls`/`eventCalls`: 记录调用，便于断言。
 */
export function makeTaskStorage() {
  /** @type {Map<string, unknown>} */
  const vars = new Map();
  const writeCalls = [];
  const eventCalls = [];

  return {
    vars,
    writeCalls,
    eventCalls,
    /**
     * @param {string} fullName
     * @param {unknown} value
     */
    seed(fullName, value) {
      vars.set(fullName, value);
    },
    getVar(sessionId, taskId, name) {
      const slash = name.indexOf('/');
      if (slash !== -1) {
        const prefix = name.slice(0, slash);
        const rest = name.slice(slash + 1);
        if (prefix === 'sys') {
          return undefined;
        }
        return vars.get(`${prefix}/${rest}`);
      }
      if (sessionId !== null) {
        const own = vars.get(`${sessionId}/${name}`);
        if (own !== undefined) {
          return own;
        }
      }
      return vars.get(`global/${name}`);
    },
    getVarFullNameWr(sessionId, taskId, name) {
      writeCalls.push({ sessionId, taskId, name });
      const slash = name.indexOf('/');
      if (slash === -1) {
        if (TASK_STATE_VAR_NAMES.includes(name)) {
          throw invalidInput(`任务作用域变量只读: ${name}`);
        }
        if (!NAME_RE.test(name) || name.endsWith('.') || name.includes('..')) {
          throw invalidInput(`非法变量名: ${name}`);
        }
        return sessionId === null ? `global/${name}` : `${sessionId}/${name}`;
      }
      const prefix = name.slice(0, slash);
      const rest = name.slice(slash + 1);
      if (!SCOPE_LABEL_RE.test(prefix) || rest.length === 0 || !NAME_RE.test(rest)
        || rest.endsWith('.') || rest.includes('..')) {
        throw invalidInput(`非法变量名: ${name}`);
      }
      if (prefix === 'sys') {
        throw invalidInput(`sys/ 作用域只读: ${name}`);
      }
      if (prefix === 'global') {
        if (sessionId !== null) {
          throw invalidInput(`会话任务不能写全局变量: ${name}`);
        }
        return `global/${rest}`;
      }
      if (sessionId !== null && prefix !== sessionId) {
        throw invalidInput(`会话任务不能写其他会话的变量: ${name}`);
      }
      return `${prefix}/${rest}`;
    },
    getEventFullName(sessionId, name) {
      eventCalls.push({ sessionId, name });
      const slash = name.indexOf('/');
      if (slash === -1) {
        if (!NAME_RE.test(name) || name.endsWith('.') || name.includes('..')) {
          throw invalidInput(`非法事件名: ${name}`);
        }
        return `${sessionId === null ? 'global' : sessionId}/${name}`;
      }
      const prefix = name.slice(0, slash);
      const rest = name.slice(slash + 1);
      if (!SCOPE_LABEL_RE.test(prefix) || rest.length === 0 || !NAME_RE.test(rest)
        || rest.endsWith('.') || rest.includes('..')) {
        throw invalidInput(`非法事件名: ${name}`);
      }
      return name;
    },
  };
}

/**
 * 内存 poolStore 桩：`draw` 按池内顺序取前 count 条（不做加权，测试用固定顺序）。
 *
 * @param {{ prompts?: Record<string, unknown[]>, events?: Record<string, unknown[]> }} [options]
 */
export function makePoolStore({ prompts = {}, events = {} } = {}) {
  /** @type {{ kind: string, name: string, count: number }[]} */
  const draws = [];
  const pools = { prompt: prompts, event: events };

  return {
    draws,
    draw(kind, name, count = 1) {
      draws.push({ kind, name, count });
      const values = pools[/** @type {'prompt'|'event'} */ (kind)]?.[name];
      if (!Array.isArray(values) || values.length === 0) {
        return [];
      }
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
        throw invalidInput(`draw: count 必须是 >= 1 的整数: ${String(count)}`);
      }
      return values.slice(0, Math.min(count, values.length)).map((value, index) => ({
        id: `${name}#${index}`,
        value,
        weight: 1,
      }));
    },
  };
}

/**
 * 用真实 B01 引擎 + 注入 promptPool（模拟 B19 的装配）。
 *
 * @param {{ poolStore: ReturnType<typeof makePoolStore> }} options
 */
export function makeEngine({ poolStore }) {
  const functions = createEvalFunctions({ poolStore });
  return createExpressionEngine({ functions });
}

/**
 * 构造被测执行器及其依赖。
 *
 * @param {{
 *   taskStorage?: object,
 *   poolStore?: object,
 *   expressionEngine?: object,
 *   clock?: object,
 *   timeZone?: string,
 *   logger?: object,
 *   holidayYears?: object,
 *   random?: () => number,
 * }} [overrides]
 */
export function makeExecutor(overrides = {}) {
  const taskStorage = overrides.taskStorage ?? makeTaskStorage();
  const poolStore = overrides.poolStore ?? makePoolStore();
  const expressionEngine = overrides.expressionEngine ?? makeEngine({ poolStore });
  const clock = overrides.clock ?? makeClock(shanghai(2026, 2, 15, 9, 15, 30));
  const logger = overrides.logger ?? makeLogger().logger;
  const executor = createActionExecutor({
    taskStorage,
    poolStore,
    expressionEngine,
    clock,
    timeZone: overrides.timeZone ?? 'Asia/Shanghai',
    logger,
    holidayYears: overrides.holidayYears,
    calendar: overrides.calendar,
    random: overrides.random,
  });
  return { executor, taskStorage, poolStore, expressionEngine, clock, logger };
}

/**
 * 直接构造 createEvalContext 及其依赖。
 *
 * @param {{
 *   task?: object,
 *   vars?: Map<string, any>,
 *   triggerEvent?: string,
 *   timeSnapshot?: object,
 *   taskStorage?: object,
 *   poolStore?: object,
 *   expressionEngine?: object,
 *   logger?: object,
 * }} [overrides]
 */
export function makeEvalContext(overrides = {}) {
  const task = overrides.task ?? makeTask();
  const taskStorage = overrides.taskStorage ?? makeTaskStorage();
  const poolStore = overrides.poolStore ?? makePoolStore();
  const expressionEngine = overrides.expressionEngine ?? makeEngine({ poolStore });
  const logger = overrides.logger ?? makeLogger().logger;
  const timeSnapshot = overrides.timeSnapshot
    ?? resolveTimeSnapshot(shanghai(2026, 2, 15, 9, 15, 30), 'Asia/Shanghai');

  const result = createEvalContext({
    task,
    vars: overrides.vars,
    triggerEvent: overrides.triggerEvent,
    timeSnapshot,
    taskStorage,
    poolStore,
    expressionEngine,
    logger,
  });

  return { ...result, task, taskStorage, poolStore, expressionEngine, logger, timeSnapshot };
}

/**
 * 编译 action 模式表达式。
 *
 * @param {object} engine
 * @param {string} source
 */
export function compileAction(engine, source) {
  return engine.compile(source, { mode: 'action' });
}

/**
 * 编译 filter 模式表达式。
 *
 * @param {object} engine
 * @param {string} source
 */
export function compileFilter(engine, source) {
  return engine.compile(source, { mode: 'filter' });
}
