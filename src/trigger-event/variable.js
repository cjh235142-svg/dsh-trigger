/**
 * B12 variable 触发（语法糖）：监听本任务作用域的变量变更事件。
 *
 * B16 写裸 `var:<name>`（创建期不补前缀，索引期按 scope 展开），写入 `triggerEvents`；
 * 运行期与 event 触发完全相同，没有 timer 槽。
 */

import { isTriggerEventName, isValidVarName } from '../task-model/index.js';
import { expandTriggerEventName, makeVarEventFullName } from '../task-model/vars.js';
import { TriggerCoreError } from '../trigger-core/errors.js';

const ALLOWED_KEYS = new Set(['kind', 'name']);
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
 * @param {Record<string, unknown>} config
 * @returns {void}
 */
function assertNoUnknownKeys(config) {
  for (const key of Object.keys(config)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw invalidConfig(`variable 触发器配置不支持字段: ${key}`);
    }
  }
}

/**
 * 校验 `variable` 触发器配置（纯函数，B16 创建期调用）。
 *
 * @param {unknown} config
 * @returns {void}
 */
export function validateVariableConfig(config) {
  if (!isPlainObject(config)) {
    throw invalidConfig('variable 触发器配置必须是对象');
  }
  assertNoUnknownKeys(config);
  if (config.kind !== 'variable') {
    throw invalidConfig(
      `variable 触发器 kind 必须为 "variable"，实际 ${String(config.kind)}`,
    );
  }
  if (!isValidVarName(config.name)) {
    throw invalidConfig(`variable 触发器 name 不是合法变量名: ${String(config.name)}`);
  }
}

/**
 * 变量变更事件完整名：`global/var:<name>` 或 `<sessionId>/var:<name>`。
 *
 * B16 用它展开 `triggerEvents`；B12 不直接写任务配置。
 *
 * @param {string | null} sessionId null = 全局作用域
 * @param {string} name 合法变量名（不含作用域前缀）
 * @returns {string}
 */
export function variableTriggerEventName(sessionId, name) {
  if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
    throw invalidInput('variableTriggerEventName: sessionId 必须是 null 或非空字符串');
  }
  if (!isValidVarName(name)) {
    throw invalidInput(`variableTriggerEventName: 非法变量名 ${String(name)}`);
  }
  const scope = sessionId === null ? 'global' : sessionId;
  const fullName = `${scope}/var:${name}`;
  // 借用 B09 的触发事件名校验，统一拒绝非法 scope 前缀（如 sys/var:x）。
  if (!isTriggerEventName(fullName)) {
    throw invalidInput(`variableTriggerEventName: 非法变量触发事件名 ${fullName}`);
  }
  return fullName;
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
 * @param {unknown} task
 * @returns {string}
 */
function taskLabel(task) {
  return isPlainObject(task) && typeof task.taskId === 'string' ? task.taskId : 'unknown';
}

/**
 * 创建 `variable` 触发器。
 *
 * @returns {import('../contracts/index.js').Trigger}
 */
export function createVariableTrigger() {
  function getSupportTriggerType() {
    return ['variable'];
  }

  function validateConfig(config) {
    validateVariableConfig(config);
  }

  function isSingleShot() {
    return false;
  }

  function listen(ctx, task) {
    const logger = asLogger(isPlainObject(ctx) ? ctx.logger : undefined);
    // 与 event 相同：无 timer 槽，只确认任务当前可用。
    if (!isPlainObject(task) || task.available !== true) {
      logSafely(
        logger,
        'debug',
        `trigger-event: 任务不可用或非法，跳过 listen（taskId=${taskLabel(task)}）`,
      );
      return;
    }
  }

  function remove() {
    // 空操作：变量变更事件由 B15 在 updateVars 后产生，无 timer 槽可清。
  }

  function nextAt() {
    return null;
  }

  /**
   * 模拟运行：解析要假装的变量变更（缺省取任务配置的变量名），生成派生事件名，
   * 并把“新值”交给 B21 作为覆盖层变量；不派发全局事件。
   *
   * @param {{ task: object, params?: object }} options
   * @returns {{ kind: 'event', rootEvent: string, variables: Record<string, unknown>,
   *   vars: Map<string, unknown>, warnings: string[] }}
   */
  function simulateTrigger(options = {}) {
    const task = options.task;
    if (!isPlainObject(task)) {
      throw invalidInput('variable simulateTrigger: task 必须是对象');
    }
    const params = isPlainObject(options.params) ? options.params : {};
    const configured = Array.isArray(task.config?.triggerEvents) ? task.config.triggerEvents : [];
    const configName = task.config?.triggerConfig?.name;
    const provided = isPlainObject(params.variable) ? params.variable : null;
    const name =
      provided !== null && typeof provided.name === 'string'
        ? provided.name
        : typeof configName === 'string'
          ? configName
          : null;
    if (name === null || name.length === 0) {
      throw invalidInput('variable simulateTrigger: 该任务没有可模拟的变量名，请传 variable');
    }
    if (provided === null || provided.value === undefined) {
      throw invalidInput('variable simulateTrigger: variable.value 必填');
    }
    const sessionId = task.sessionId ?? null;
    const fullVarName = name.includes('/')
      ? name
      : `${sessionId === null ? 'global' : sessionId}/${name}`;
    let rootEvent;
    let allowed;
    try {
      rootEvent = makeVarEventFullName(fullVarName);
      allowed = configured.map((eventName) => expandTriggerEventName(sessionId, eventName));
    } catch (error) {
      throw new TriggerCoreError('invalid-input', `variable simulateTrigger: ${error.message}`, {
        cause: error,
      });
    }
    if (!allowed.includes(rootEvent)) {
      throw invalidInput(
        `variable simulateTrigger: 变量不属于该任务配置: ${name}；`
        + 'trigger_simulate 的 variable.name 必须是该任务配置的变量名（trigger_get 可查看）',
      );
    }
    return {
      kind: 'event',
      rootEvent,
      variables: { [fullVarName]: provided.value },
      vars: new Map(),
      warnings: [],
    };
  }

  return Object.freeze({
    getSupportTriggerType,
    validateConfig,
    isSingleShot,
    simulateTrigger,
    listen,
    remove,
    nextAt,
  });
}
