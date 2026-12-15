/**
 * B14 动作执行：可注入函数（`promptPool`）、特殊函数名单与公共小工具。
 *
 * - `promptPool` 是纯函数，由 B19 注入 B01 函数表（filter/action/模板均可用）；
 *   它只从池存储取**原文**，不渲染（渲染由 `sendPrompt` 做一次）。
 * - `SPECIAL_FUNCTIONS` 是 action 模式经 `Context.callSpecial` 解析的名字集合；
 *   B01 不维护这份名单。
 */

import { ERROR_CODE } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message);
}

/** action 模式特殊函数名（`Context.callSpecial` 解析）。 */
export const SPECIAL_FUNCTIONS = Object.freeze([
  'sendEvent',
  'sendHostEvent',
  'sentEventPool',
  'sendPrompt',
  'storeKey',
  'readKey',
]);

/** filter 模式允许调用的只读特殊函数。 */
export const FILTER_SPECIAL_FUNCTIONS = Object.freeze(['readKey']);

const SPECIAL_FUNCTION_SET = new Set(SPECIAL_FUNCTIONS);

/**
 * @param {unknown} name
 * @returns {boolean}
 */
export function isSpecialFunction(name) {
  return typeof name === 'string' && SPECIAL_FUNCTION_SET.has(name);
}

/** 缺省 logger：全部丢弃。 */
const NOOP_LOGGER = Object.freeze({
  debug() {},
  info() {},
  warn() {},
  error() {},
});

/**
 * 归一化 logger：缺省为 no-op；显式传入时只保底四个方法，不改变调用方实现。
 *
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
export function normalizeLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw invalidInput('logger 必须是对象');
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? (...args) => logger[level](...args) : () => {};
  return {
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  };
}

/**
 * 创建注入 B01 函数表的 `promptPool(name)`。
 *
 * 返回池条目**原文**：空池/池不存在 → None。池内容需要变量时，
 * 由 `sendPrompt` 把它当模板渲染一次（模板本身不会二次解析）。
 *
 * @param {{ poolStore: Pick<import('../contracts/index.js').PoolStore, 'draw'> }} options
 * @returns {(name: string) => import('../contracts/index.js').VarValue | null}
 */
export function createPromptPool(options = {}) {
  const { poolStore } = options ?? {};
  if (
    poolStore === null
    || typeof poolStore !== 'object'
    || typeof poolStore.draw !== 'function'
  ) {
    throw invalidInput('createPromptPool: poolStore.draw 必须是函数');
  }

  return function promptPool(name) {
    if (typeof name !== 'string' || name.length === 0) {
      throw invalidInput('promptPool: 池名必须是非空字符串');
    }
    const entries = poolStore.draw('prompt', name, 1);
    if (!Array.isArray(entries) || entries.length === 0) {
      return null;
    }
    const entry = entries[0];
    return entry === undefined || entry === null ? null : (entry.value ?? null);
  };
}

/**
 * 构造注入 B01 的函数表（设计 §2 的 `createEvalFunctions`）。
 *
 * `random` 由 poolStore（B07）持有，这里不需要；保留多余键不影响调用方。
 *
 * @param {{ poolStore?: object, logger?: import('../contracts/index.js').Logger }} [options]
 * @returns {{ promptPool: (name: string) => import('../contracts/index.js').VarValue | null }}
 */
/**
 * 注入函数签名（供 B01 parser 在生成 call 节点时校验）。
 */
export const EVAL_FUNCTION_SIGNATURES = Object.freeze({
  // promptPool 是纯函数：filter/condition/模板/action 均可调用（与 usage 文档一致）。
  promptPool: { args: ['string'], modes: ['filter', 'action'], returns: 'any' },
});

export function createEvalFunctions(options = {}) {
  return {
    promptPool: createPromptPool(
      /** @type {{ poolStore: object }} */ (options),
    ),
  };
}
