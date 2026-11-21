/**
 * B14 求值上下文：把任务作用域、B09 存储、`time.*` 快照与动作特殊函数
 * 组合成 B01 需要的 `EvalContext`，并收集本轮副作用。
 *
 * 读取顺序（小作用域 → 大作用域）：
 *   pending changes → probe.* → 任务字段 → 任务状态字段 → session/global → time.* → None
 *
 * 写入只进 `changes`（完整名 → 标量），不调用 B09；由 B15 在整轮后批量应用。
 */

import { ERROR_CODE, TASK_STATE_VAR_NAMES } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import { isSpecialFunction, normalizeLogger } from './functions.js';
import { sendEvent, sendPrompt, sentEventPool } from './specials.js';
import { TIME_SNAPSHOT_FIELDS } from './snapshot.js';

const TASK_FIELD_NAMES = new Set(['taskId', 'sessionId', 'taskName', 'triggerEvent']);
const TASK_STATE_NAMES = new Set(TASK_STATE_VAR_NAMES);
const PROBE_FIELDS = new Set([
  'kind',
  'ok',
  'stdout',
  'stderr',
  'exitCode',
  'signal',
  'status',
  'body',
  'finalUrl',
  'truncated',
  'timedOut',
  'durationMs',
]);
const TIME_FIELDS = new Set(TIME_SNAPSHOT_FIELDS);

const PROBE_PREFIX = 'probe.';
const TIME_PREFIX = 'time.';
const SYS_PREFIX = 'sys/';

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
function isScalar(value) {
  if (value === null) {
    return true;
  }
  switch (typeof value) {
    case 'boolean':
    case 'string':
      return true;
    case 'number':
      return Number.isFinite(value);
    default:
      return false;
  }
}

/**
 * 裸名在“当前任务作用域”里的写目标完整名（不触发权限校验）。
 *
 * @param {string | null} sessionId
 * @param {string} name
 * @returns {string}
 */
function bareTargetName(sessionId, name) {
  return `${sessionId === null ? 'global' : sessionId}/${name}`;
}

/**
 * @param {unknown} value
 * @returns {import('../contracts/index.js').VarValue | undefined}
 */
function asVarValue(value) {
  return value === undefined ? null : /** @type {any} */ (value);
}

/**
 * 创建一轮动作求值上下文。
 *
 * @param {{
 *   task: import('../contracts/index.js').Task,
 *   probe?: import('../contracts/index.js').ProbeInfo,
 *   triggerEvent?: string,
 *   timeSnapshot?: Readonly<import('../contracts/index.js').TimeSnapshot>,
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   poolStore: import('../contracts/index.js').PoolStore,
 *   expressionEngine: { render: (template: string, context: object) => string },
 *   logger?: import('../contracts/index.js').Logger,
 * }} options
 * @returns {{
 *   context: import('../contracts/index.js').EvalContext,
 *   changes: Map<string, import('../contracts/index.js').VarValue>,
 *   events: string[],
 *   prompts: string[],
 * }}
 */
export function createEvalContext(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw invalidInput('createEvalContext: options 必须是对象');
  }

  const { task, probe, triggerEvent, timeSnapshot, taskStorage, poolStore, expressionEngine } =
    /** @type {Record<string, any>} */ (options);

  if (task === null || typeof task !== 'object' || Array.isArray(task)) {
    throw invalidInput('createEvalContext: task 必须是对象');
  }
  if (typeof task.taskId !== 'string' || task.taskId.length === 0) {
    throw invalidInput('createEvalContext: task.taskId 必须是非空字符串');
  }
  if (task.sessionId !== null && (typeof task.sessionId !== 'string' || task.sessionId.length === 0)) {
    throw invalidInput('createEvalContext: task.sessionId 必须是 null 或非空字符串');
  }
  if (probe !== undefined && probe !== null && (typeof probe !== 'object' || Array.isArray(probe))) {
    throw invalidInput('createEvalContext: probe 必须是对象');
  }
  if (triggerEvent !== undefined && triggerEvent !== null && typeof triggerEvent !== 'string') {
    throw invalidInput('createEvalContext: triggerEvent 必须是字符串');
  }
  if (
    taskStorage === null
    || typeof taskStorage !== 'object'
    || typeof taskStorage.getVar !== 'function'
    || typeof taskStorage.getVarFullNameWr !== 'function'
  ) {
    throw invalidInput('createEvalContext: taskStorage.getVar/getVarFullNameWr 必须是函数');
  }
  if (poolStore === null || typeof poolStore !== 'object' || typeof poolStore.draw !== 'function') {
    throw invalidInput('createEvalContext: poolStore.draw 必须是函数');
  }
  if (
    expressionEngine === null
    || typeof expressionEngine !== 'object'
    || typeof expressionEngine.render !== 'function'
  ) {
    throw invalidInput('createEvalContext: expressionEngine.render 必须是函数');
  }

  const logger = normalizeLogger(options.logger);
  const snapshot = timeSnapshot ?? null;

  /** @type {Map<string, import('../contracts/index.js').VarValue>} */
  const changes = new Map();
  /** @type {string[]} */
  const events = [];
  /** @type {string[]} */
  const prompts = [];

  /**
   * 任务作用域只读层（探测输出 / 任务字段 / 任务状态）。
   *
   * @param {string} name
   * @returns {{ hit: boolean, value: import('../contracts/index.js').VarValue | undefined }}
   */
  function readTaskScope(name) {
    if (name.startsWith(PROBE_PREFIX)) {
      const field = name.slice(PROBE_PREFIX.length);
      if (probe === undefined || probe === null || !PROBE_FIELDS.has(field)) {
        return { hit: true, value: null };
      }
      return { hit: true, value: asVarValue(probe[field]) };
    }

    if (TASK_STATE_NAMES.has(name)) {
      const state = task.state;
      if (state === undefined || state === null) {
        return { hit: true, value: null };
      }
      return { hit: true, value: asVarValue(state[name]) };
    }

    if (TASK_FIELD_NAMES.has(name)) {
      switch (name) {
        case 'taskId':
          return { hit: true, value: task.taskId };
        case 'sessionId':
          return { hit: true, value: task.sessionId };
        case 'taskName':
          return { hit: true, value: asVarValue(task.config?.name) };
        case 'triggerEvent':
          return { hit: true, value: triggerEvent ?? null };
        default:
          return { hit: true, value: null };
      }
    }

    return { hit: false, value: undefined };
  }

  /**
   * @param {string} name
   * @returns {import('../contracts/index.js').VarValue | undefined}
   */
  function getVar(name) {
    if (typeof name !== 'string' || name.length === 0) {
      return undefined;
    }

    // 1. pending changes（read-your-writes）：完整名精确匹配；裸名先解析任务作用域目标
    if (name.includes('/')) {
      if (changes.has(name)) {
        return changes.get(name);
      }
    } else {
      const target = bareTargetName(task.sessionId, name);
      if (changes.has(target)) {
        return changes.get(target);
      }
    }

    // 2-5. probe.* / 任务字段 / 任务状态（同一 task 层）
    const local = readTaskScope(name);
    if (local.hit) {
      return local.value;
    }

    // 6. session/global（B09 解析前缀与优先级；读不受限）
    const stored = taskStorage.getVar(task.sessionId, task.taskId, name);
    if (stored !== undefined) {
      return stored;
    }

    // 7. sys：time.* 来自本次分发快照；其他 sys/ 名字为 None
    if (name.startsWith(TIME_PREFIX)) {
      const field = name.slice(TIME_PREFIX.length);
      if (!TIME_FIELDS.has(field) || snapshot === null) {
        return null;
      }
      return asVarValue(snapshot[field]);
    }
    if (name.startsWith(SYS_PREFIX)) {
      return null;
    }

    // 8. 未命中
    return undefined;
  }

  /**
   * @param {string} name
   * @returns {string} 完整写目标名
   */
  function resolveWriteTarget(name) {
    if (name.includes('/')) {
      return taskStorage.getVarFullNameWr(task.sessionId, task.taskId, name);
    }

    // 写裸名前先读任务作用域：命中只读名（含值可为 None 的名字）→ 拒绝
    const local = readTaskScope(name);
    if (local.hit) {
      throw invalidInput(`任务作用域变量只读，禁止写入: ${name}`);
    }
    if (name.startsWith(TIME_PREFIX)) {
      throw invalidInput(`sys 时间变量只读，禁止写入: ${name}`);
    }
    return taskStorage.getVarFullNameWr(task.sessionId, task.taskId, name);
  }

  /**
   * @param {string} name
   * @param {import('../contracts/index.js').VarValue} value
   * @returns {void}
   */
  function setVar(name, value) {
    if (typeof name !== 'string' || name.length === 0) {
      throw invalidInput('setVar: 变量名必须是非空字符串');
    }
    if (!isScalar(value)) {
      throw invalidInput(`setVar: 变量值只允许标量（null/boolean/number/string）: ${String(value)}`);
    }
    const fullName = resolveWriteTarget(name);
    changes.set(fullName, /** @type {import('../contracts/index.js').VarValue} */ (value));
  }

  /** @type {any} */
  const deps = { task, taskStorage, poolStore, expressionEngine, logger, events, prompts };

  /**
   * 仅 action 模式会走到这里（B01 保证）；名字必须是 SPECIAL_FUNCTIONS 之一。
   *
   * @param {string} name
   * @param {unknown[]} args 已由 B01 求值（任一参 None 时不会调用）
   * @returns {import('../contracts/index.js').VarValue | undefined}
   */
  function callSpecial(name, args) {
    if (!isSpecialFunction(name)) {
      throw invalidInput(`未知特殊函数: ${String(name)}`);
    }
    const list = Array.isArray(args) ? args : [];
    switch (name) {
      case 'sendEvent':
        return sendEvent(deps, list[0]);
      case 'sentEventPool':
        return sentEventPool(deps, list[0], list[1]);
      case 'sendPrompt':
        return sendPrompt({ ...deps, context }, list[0]);
      default:
        throw invalidInput(`未知特殊函数: ${String(name)}`);
    }
  }

  /** @type {import('../contracts/index.js').EvalContext} */
  const context = { getVar, setVar, callSpecial };

  return { context, changes, events, prompts };
}
