/**
 * B14 action-exec 公共入口：创建动作执行器。
 *
 * 执行器不创建/不缓存表达式引擎（B19 注入同一个 B01 实例，函数表已含 `promptPool`），
 * 只负责：生成 `time.*` 快照 → 构建求值上下文 → 求值 filter/action → 收集副作用。
 * 副作用（changes/events/prompts）原样交给 B15。
 */

import { ERROR_CODE } from '../contracts/index.js';
import { CHINA_HOLIDAY_YEARS, mergeHolidayYears } from '../core/calendar.js';
import { StoreError } from '../core/errors.js';
import { createEvalContext } from './context.js';
import { normalizeLogger } from './functions.js';
import { resolveTimeSnapshot } from './snapshot.js';

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {StoreError}
 */
function invalidInput(message, options) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message, options);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isFunction(value) {
  return typeof value === 'function';
}

/**
 * 校验 IANA 时区（不是合法时区 → invalid-input）。
 *
 * @param {unknown} timeZone
 * @returns {string | undefined}
 */
function normalizeTimeZone(timeZone) {
  if (timeZone === undefined || timeZone === null) {
    return undefined;
  }
  if (typeof timeZone !== 'string' || timeZone.length === 0) {
    throw invalidInput('createActionExecutor: timeZone 必须是非空 IANA 时区名');
  }
  try {
    // 构造一次即可让 Intl 校验非法时区（RangeError）。
    // eslint-disable-next-line no-new
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch (error) {
    throw invalidInput(`createActionExecutor: 非法时区 ${timeZone}`, { cause: error });
  }
  return timeZone;
}

/**
 * 校验并保留节假日覆盖数据（同 `CHINA_HOLIDAY_YEARS` 结构）。
 *
 * @param {unknown} holidayYears
 * @returns {Record<string, object> | undefined}
 */
function normalizeHolidayYears(holidayYears) {
  if (holidayYears === undefined || holidayYears === null) {
    return undefined;
  }
  if (typeof holidayYears !== 'object' || Array.isArray(holidayYears)) {
    throw invalidInput('createActionExecutor: holidayYears 必须是按年份的对象');
  }
  try {
    mergeHolidayYears(CHINA_HOLIDAY_YEARS, holidayYears);
  } catch (error) {
    throw invalidInput('createActionExecutor: holidayYears 结构非法', { cause: error });
  }
  return /** @type {Record<string, object>} */ (holidayYears);
}

/**
 * 创建动作执行器。
 *
 * @param {{
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   poolStore: import('../contracts/index.js').PoolStore,
 *   expressionEngine: {
 *     evaluate: (program: object, context?: object) => unknown,
 *     render: (template: string, context?: object) => string,
 *   },
 *   clock: import('../contracts/index.js').Clock,
 *   timeZone?: string,
 *   random?: () => number,
 *   logger?: import('../contracts/index.js').Logger,
 *   holidayYears?: Record<string, { holidays?: Record<string, string>, workdays?: readonly string[] }>,
 *   calendar?: { getYears: () => Readonly<Record<string, object>> },
 * }} options
 * @returns {import('../contracts/index.js').ActionExecutor}
 */
export function createActionExecutor(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw invalidInput('createActionExecutor: options 必须是对象');
  }

  const { taskStorage, keyStore, poolStore, expressionEngine, clock } =
    /** @type {Record<string, any>} */ (options);

  if (
    taskStorage === null
    || typeof taskStorage !== 'object'
    || !isFunction(taskStorage.getVar)
    || !isFunction(taskStorage.getVarFullNameWr)
    || !isFunction(taskStorage.getEventFullName)
  ) {
    throw invalidInput(
      'createActionExecutor: taskStorage.getVar/getVarFullNameWr/getEventFullName 必须是函数',
    );
  }
  if (poolStore === null || typeof poolStore !== 'object' || !isFunction(poolStore.draw)) {
    throw invalidInput('createActionExecutor: poolStore.draw 必须是函数');
  }
  if (
    keyStore !== undefined
    && keyStore !== null
    && (
      typeof keyStore !== 'object'
      || !isFunction(keyStore.get)
      || !isFunction(keyStore.hasScope)
      || !isFunction(keyStore.getScope)
    )
  ) {
    throw invalidInput('createActionExecutor: keyStore.get/hasScope/getScope 必须是函数');
  }
  if (
    expressionEngine === null
    || typeof expressionEngine !== 'object'
    || !isFunction(expressionEngine.evaluate)
    || !isFunction(expressionEngine.render)
  ) {
    throw invalidInput('createActionExecutor: expressionEngine.evaluate/render 必须是函数');
  }
  if (clock === null || typeof clock !== 'object' || !isFunction(clock.now)) {
    throw invalidInput('createActionExecutor: clock.now 必须是函数');
  }

  const timeZone = normalizeTimeZone(options.timeZone);
  const holidayYears = normalizeHolidayYears(options.holidayYears);
  const calendar = /** @type {Record<string, any>} */ (options).calendar;
  if (calendar !== undefined && calendar !== null) {
    if (typeof calendar !== 'object' || !isFunction(calendar.getYears)) {
      throw invalidInput('createActionExecutor: calendar.getYears 必须是函数');
    }
  }
  const random = /** @type {Record<string, any>} */ (options).random;
  if (random !== undefined && !isFunction(random)) {
    throw invalidInput('createActionExecutor: random 必须是函数');
  }
  const logger = normalizeLogger(options.logger);
  /** 未收录年份的 warn 去重（executor 级，按本地日期）。 */
  const warnState = new Set();

  /**
   * 快照用的节假日数据：优先运行时 calendar（含缓存/覆盖）；calendar 未注入
   * 或 `getYears()` 返回 undefined/null 时回退 holidayYears/内置（设计 §3 的承诺）。
   *
   * @returns {{ holidayData?: Readonly<Record<string, object>>, holidayYears?: Readonly<Record<string, object>> }}
   */
  function holidaySnapshotOptions() {
    if (calendar !== undefined && calendar !== null) {
      const data = calendar.getYears();
      if (data !== undefined && data !== null) {
        return { holidayData: data };
      }
    }
    return { holidayYears };
  }

  /**
   * 生成一次分发的固定 `time.*` 快照（B15 每次分发调用一次后传给各 context）。
   *
   * @param {number} triggerUtcTime
   * @returns {Readonly<import('../contracts/index.js').TimeSnapshot>}
   */
  function createTimeSnapshot(triggerUtcTime) {
    return resolveTimeSnapshot(triggerUtcTime, timeZone, {
      ...holidaySnapshotOptions(),
      logger,
      warnState,
    });
  }

  /**
   * @param {object} [contextOptions]
   * @returns {ReturnType<typeof createEvalContext>}
   */
  function createContext(contextOptions) {
    if (
      contextOptions === null
      || typeof contextOptions !== 'object'
      || Array.isArray(contextOptions)
    ) {
      throw invalidInput('createContext: options 必须是对象');
    }

    const { task, vars, triggerEvent, timeSnapshot } =
      /** @type {Record<string, any>} */ (contextOptions);
    const snapshot = timeSnapshot ?? createTimeSnapshot(clock.now());

    return createEvalContext({
      task,
      vars,
      triggerEvent,
      timeSnapshot: snapshot,
      taskStorage,
      keyStore,
      poolStore,
      expressionEngine,
      logger,
    });
  }

  /**
   * 求值 filter：返回严格布尔值（只有顶层 true 为 true；None 由 B01 转 false）。
   *
   * @param {object} compiledFilter
   * @param {object} contextOptions `{ task, vars?, triggerEvent?, timeSnapshot? }`
   * @returns {boolean}
   */
  function runFilter(compiledFilter, contextOptions) {
    const { context } = createContext(contextOptions);
    return expressionEngine.evaluate(compiledFilter, context) === true;
  }

  /**
   * 求值 filter 并返回原始值（true/false/None 等），供记录未命中原因。
   *
   * @param {object} compiledFilter
   * @param {object} contextOptions
   * @returns {unknown}
   */
  function evaluateFilter(compiledFilter, contextOptions) {
    const { context } = createContext(contextOptions);
    return expressionEngine.evaluate(compiledFilter, context);
  }

  /**
   * 求值 action 并返回本轮副作用。
   *
   * @param {object} compiledAction
   * @param {object} contextOptions `{ task, vars?, triggerEvent?, timeSnapshot? }`
   * @returns {import('../contracts/index.js').ActionRunResult}
   */
  function runAction(compiledAction, contextOptions) {
    const { context, changes, keyChanges, events, prompts, hostEvents } = createContext(contextOptions);
    const value = expressionEngine.evaluate(compiledAction, context);
    return {
      value: /** @type {import('../contracts/index.js').VarValue | undefined} */ (value),
      changes,
      keyChanges,
      events,
      prompts,
      hostEvents,
    };
  }

  return { createContext, createTimeSnapshot, runFilter, evaluateFilter, runAction };
}

export { createEvalContext } from './context.js';
export {
  EVAL_FUNCTION_SIGNATURES,
  SPECIAL_FUNCTIONS,
  createEvalFunctions,
  createPromptPool,
  isSpecialFunction,
} from './functions.js';
export { SPECIAL_FUNCTION_SIGNATURES } from './specials.js';
export { resolveTimeSnapshot } from './snapshot.js';
export { validateActionAst } from './validate.js';
