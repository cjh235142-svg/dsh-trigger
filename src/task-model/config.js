/**
 * B09 TaskConfig envelope：严格 allowlist、类型校验、默认值填充、deepFreeze。
 *
 * B09 只校验自己关心的 envelope（§3.3）：
 * - `taskId` / `triggerType` 必填非空字符串；
 * - `triggerConfig` 必填 plain object；
 * - `triggerEvents` 必填事件名数组（裸名/完整名均可；B09 不补前缀，
 *   建事件索引时按任务 scope 用 `expandTriggerEventName` 展开）；
 * - `filterConfig` / `actionConfig` 只允许 string|null；
 * - `delayConfig` / `limitConfig` 只允许 plain object|null；
 * - `available` 缺省 true；未知顶层字段一律拒绝。
 *
 * triggerConfig / delayConfig / limitConfig 对 B09 不透明，原样冻结保存。
 */

import { ERROR_CODE } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import { validateTriggerEventName } from './vars.js';

// B16 创建任务时复用同一套纯函数；实现放在 vars.js（名字/作用域是 var 层职责），
// 这里 re-export 是为让 envelope 与“创建期校验”从同一入口可达。
export {
  isEventFullName,
  isValidEventRemainder,
  isValidVarName,
  resolveWriteTarget,
  isTriggerEventName,
  isVarEventFullName,
  validateEventFullName,
  validateTriggerEventName,
  validateWriteTarget,
} from './vars.js';

/** envelope 允许的顶层字段（严格 allowlist）。 */
const ALLOWED_FIELDS = new Set([
  'taskId',
  'name',
  'available',
  'triggerType',
  'triggerConfig',
  'triggerEvents',
  'filterConfig',
  'actionConfig',
  'delayConfig',
  'limitConfig',
  'deliveryHint',
]);

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 */
function invalidInput(message, options) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message, options);
}

/**
 * 严格 plain object：拒绝数组、null、class 实例（prototype 不是 Object/null）。
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * 递归冻结；WeakSet 防循环结构。数组、plain object、函数都会被冻结。
 *
 * @template T
 * @param {T} value
 * @param {WeakSet<object>} [seen]
 * @returns {T}
 */
export function deepFreeze(value, seen = new WeakSet()) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);
  for (const key of Object.keys(value)) {
    deepFreeze(/** @type {Record<string, unknown>} */ (value)[key], seen);
  }
  return Object.freeze(value);
}

/**
 * 任务显示名：可选，但存在时必须是非空字符串。
 *
 * @param {Record<string, unknown>} config
 */
function validateOptionalName(config) {
  if (config.name === undefined) {
    return;
  }
  if (typeof config.name !== 'string' || config.name.length === 0) {
    throw invalidInput('task config.name 必须是非空字符串');
  }
}

/**
 * @param {Record<string, unknown>} config
 * @param {string} key
 */
function validateOptionalString(config, key) {
  const value = config[key];
  if (value === undefined || value === null) {
    return;
  }
  if (typeof value !== 'string') {
    throw invalidInput(`task config.${key} 只允许 string 或 null`);
  }
}

/**
 * @param {Record<string, unknown>} config
 * @param {string} key
 */
function validateOptionalPlainObject(config, key) {
  const value = config[key];
  if (value === undefined || value === null) {
    return;
  }
  if (!isPlainObject(value)) {
    throw invalidInput(`task config.${key} 只允许 plain object 或 null`);
  }
}

/**
 * TaskConfig envelope 校验；不填默认值、不冻结、不改写入参。
 *
 * @param {unknown} config
 * @returns {asserts config is import('../contracts/index.js').TaskConfig}
 */
export function validateTaskConfig(config) {
  if (!isPlainObject(config)) {
    throw invalidInput('task config 必须是 plain object');
  }
  for (const key of Object.keys(config)) {
    if (!ALLOWED_FIELDS.has(key)) {
      throw invalidInput(`task config 含未知字段: ${key}`);
    }
  }

  if (typeof config.taskId !== 'string' || config.taskId.length === 0) {
    throw invalidInput('task config.taskId 必须是非空字符串');
  }
  validateOptionalName(config);

  if (config.available !== undefined && typeof config.available !== 'boolean') {
    throw invalidInput('task config.available 只允许 boolean');
  }
  if (config.deliveryHint !== undefined && typeof config.deliveryHint !== 'boolean') {
    throw invalidInput('task config.deliveryHint 只允许 boolean');
  }

  if (typeof config.triggerType !== 'string' || config.triggerType.length === 0) {
    throw invalidInput('task config.triggerType 必须是非空字符串');
  }
  if (!isPlainObject(config.triggerConfig)) {
    throw invalidInput('task config.triggerConfig 必须是 plain object');
  }
  if (!Array.isArray(config.triggerEvents)) {
    throw invalidInput('task config.triggerEvents 必须是数组');
  }
  for (const [index, event] of config.triggerEvents.entries()) {
    try {
      validateTriggerEventName(event);
    } catch (error) {
      const detail = error instanceof Error && error.message !== '' ? `（${error.message}）` : '';
      throw invalidInput(
        `task config.triggerEvents[${index}] 不是合法触发事件名: ${String(event)}${detail}；`
          + '名字只能用字母/数字/下划线/点/连字符，且以字母或下划线开头（变量名不允许 "-"）',
        { cause: error },
      );
    }
  }

  validateOptionalString(config, 'filterConfig');
  validateOptionalString(config, 'actionConfig');
  validateOptionalPlainObject(config, 'delayConfig');
  validateOptionalPlainObject(config, 'limitConfig');
}

/**
 * envelope 校验 + 默认值填充 + deepFreeze；返回值是唯一配置事实来源。
 *
 * @param {unknown} config
 * @returns {Readonly<import('../contracts/index.js').TaskConfig>}
 */
export function normalizeTaskConfig(config) {
  validateTaskConfig(config);

  // JSON 往返归一化：保证内存里的 config 与 B04 落盘/回读形状一致
  // （undefined 字段被丢弃、Date 变 ISO 字符串；BigInt/循环引用在入口拒绝）。
  let jsonConfig;
  try {
    jsonConfig = JSON.parse(JSON.stringify(config));
  } catch (error) {
    throw invalidInput('task config 必须可 JSON 序列化', { cause: error });
  }
  if (!isPlainObject(jsonConfig)) {
    throw invalidInput('task config 必须可 JSON 序列化');
  }

  // 破坏性变更（允许）：原 `random` 触发类型已合并进 `periodic`。
  // 旧任务读取时静默迁移，避免历史数据落到未注册的类型上。
  if (jsonConfig.triggerType === 'random') {
    jsonConfig.triggerType = 'periodic';
  }

  /** @type {Record<string, unknown>} */
  const normalized = {
    taskId: jsonConfig.taskId,
    available: jsonConfig.available === undefined ? true : jsonConfig.available,
    triggerType: jsonConfig.triggerType,
    triggerConfig: jsonConfig.triggerConfig,
    triggerEvents: [...jsonConfig.triggerEvents],
    filterConfig: jsonConfig.filterConfig === undefined ? null : jsonConfig.filterConfig,
    actionConfig: jsonConfig.actionConfig === undefined ? null : jsonConfig.actionConfig,
    delayConfig: jsonConfig.delayConfig === undefined ? null : jsonConfig.delayConfig,
    limitConfig: jsonConfig.limitConfig === undefined ? null : jsonConfig.limitConfig,
  };
  if (jsonConfig.name !== undefined) {
    normalized.name = jsonConfig.name;
  }
  if (jsonConfig.deliveryHint !== undefined) {
    normalized.deliveryHint = jsonConfig.deliveryHint;
  }
  return /** @type {Readonly<import('../contracts/index.js').TaskConfig>} */ (
    deepFreeze(normalized)
  );
}
