/**
 * B14 求值上下文：把任务作用域、B09 存储、`time.*` 快照与动作特殊函数
 * 组合成 B01 需要的 `EvalContext`，并收集本轮副作用。
 *
 * 读取顺序（小作用域 → 大作用域）：
 *   pending changes → 触发期 vars（probe.* / lastProbe.*）→ 任务字段 → 任务状态字段
 *   → session/global → time.* → None
 *
 * 触发期 vars 是"遮蔽"语义：名字不在全局保留，只在本次分发里遮蔽同名存储变量。
 * 写入遵循"写前先读"：先按任务作用域读，命中（含触发期 vars）即拒绝写入。
 *
 * 写入只进 `changes`（完整名 → 标量），不调用 B09；由 B15 在整轮后批量应用。
 */

import { ERROR_CODE, TASK_STATE_VAR_NAMES } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import {
  assertScalarValue,
  parseKeyRef,
  readKeyCandidates,
  resolveKeyWriteTarget,
} from '../key-store/keys.js';
import { MAX_KEYS } from '../key-store/replay.js';
import { FILTER_SPECIAL_FUNCTIONS, isSpecialFunction, normalizeLogger } from './functions.js';
import { sendEvent, sendHostEvent, sendPrompt, sentEventPool } from './specials.js';
import { TIME_SNAPSHOT_FIELDS } from './snapshot.js';

const TASK_FIELD_NAMES = new Set(['taskId', 'sessionId', 'taskName', 'triggerEvent']);
const TASK_STATE_NAMES = new Set(TASK_STATE_VAR_NAMES);
const TIME_FIELDS = new Set(TIME_SNAPSHOT_FIELDS);

const TIME_PREFIX = 'time.';
const SYS_PREFIX = 'sys/';
const FILTER_SPECIAL_SET = new Set(FILTER_SPECIAL_FUNCTIONS);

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
 *   vars?: ReadonlyMap<string, import('../contracts/index.js').VarValue> | null,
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
 *   hostEvents: Array<{ name: string, data: unknown }>,
 * }}
 */
export function createEvalContext(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw invalidInput('createEvalContext: options 必须是对象');
  }

  const { task, vars, triggerEvent, timeSnapshot, taskStorage, keyStore, poolStore, expressionEngine } =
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
  if (vars !== undefined && vars !== null && !(vars instanceof Map)) {
    throw invalidInput('createEvalContext: vars 必须是 Map');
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
  if (
    keyStore !== undefined
    && keyStore !== null
    && (
      typeof keyStore !== 'object'
      || typeof keyStore.get !== 'function'
      || typeof keyStore.hasScope !== 'function'
      || typeof keyStore.getScope !== 'function'
    )
  ) {
    throw invalidInput('createEvalContext: keyStore.get/hasScope/getScope 必须是函数');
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
  /** @type {Map<string, import('../contracts/index.js').VarValue | null>} */
  const keyChanges = new Map();
  /** @type {string[]} */
  const events = [];
  /** @type {string[]} */
  const prompts = [];
  /** @type {Array<{ name: string, data: unknown }>} */
  const hostEvents = [];

  /**
   * 任务作用域只读层（触发期 vars / 任务字段 / 任务状态）。
   *
   * 读：vars 优先（遮蔽同名存储变量）；
   * 写：命中任一层即拒绝（"写前先读"规则）。
   *
   * @param {string} name
   * @returns {{ hit: boolean, value: import('../contracts/index.js').VarValue | undefined }}
   */
  function readTaskScope(name) {
    if (vars !== undefined && vars !== null && vars.has(name)) {
      return { hit: true, value: asVarValue(vars.get(name)) };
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

    // 2-5. 触发期 vars / 任务字段 / 任务状态（同一 task 层）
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

    // 写裸名前先读任务作用域（含触发期 vars）：命中只读名（含值可为 None 的名字）→ 拒绝。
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

  /**
   * @param {unknown} name
   * @param {unknown} fallback
   * @param {boolean} hasDefault
   * @returns {import('../contracts/index.js').VarValue | undefined}
   */
  function readKey(name, fallback, hasDefault) {
    if (typeof name !== 'string' || name.length === 0) {
      throw invalidInput('readKey: key 必须是非空字符串');
    }
    const candidates = readKeyCandidates(task.sessionId, name);
    for (const fullKey of candidates) {
      if (keyChanges.has(fullKey)) {
        const value = keyChanges.get(fullKey);
        if (value === null) return hasDefault ? fallback : null;
        return value;
      }
      if (keyStore === undefined || keyStore === null) continue;
      const value = keyStore.get(fullKey);
      if (value !== undefined) return value;
    }
    return hasDefault ? /** @type {any} */ (fallback) : null;
  }

  /**
   * @param {unknown} name
   * @param {unknown} value
   * @returns {boolean}
   */
  function storeKey(name, value) {
    if (typeof name !== 'string' || name.length === 0) {
      throw invalidInput('storeKey: key 必须是非空字符串');
    }
    assertScalarValue(value);
    if (keyStore === undefined || keyStore === null) {
      throw invalidInput('storeKey: key-store 未装配');
    }
    const fullKey = resolveKeyWriteTarget(task.sessionId, name);
    const ref = parseKeyRef(fullKey);
    const scopeSessionId = ref.kind === 'global' ? null : ref.sessionId;
    if (!keyStore.hasScope(scopeSessionId)) {
      throw invalidInput(`写入目标作用域未加载: ${scopeSessionId ?? 'global'}`);
    }
    const scope = keyStore.getScope(scopeSessionId);
    if (scope === undefined) {
      throw invalidInput(`写入目标作用域未加载: ${scopeSessionId ?? 'global'}`);
    }
    if (value !== null && !scope.has(ref.segment) && scope.count() >= MAX_KEYS) {
      throw invalidInput(`每个作用域最多 ${MAX_KEYS} 个 key`);
    }
    keyChanges.set(fullKey, /** @type {import('../contracts/index.js').VarValue | null} */ (value));
    return true;
  }

  /** @type {any} */
  const deps = { task, taskStorage, poolStore, expressionEngine, logger, events, prompts };

  /**
   * action 模式（以及 filter 模式显式允许的只读函数）走到这里；
   * 名字必须是 SPECIAL_FUNCTIONS 之一。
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
      case 'sendHostEvent':
        return sendHostEvent({ hostEvents }, list[0], list[1], list.length > 1);
      case 'sentEventPool':
        return sentEventPool(deps, list[0], list[1]);
      case 'sendPrompt':
        return sendPrompt({ ...deps, context }, list[0]);
      case 'storeKey':
        return storeKey(list[0], list[1]);
      case 'readKey':
        return readKey(list[0], list[1], list.length > 1);
      default:
        throw invalidInput(`未知特殊函数: ${String(name)}`);
    }
  }

  /** @type {import('../contracts/index.js').EvalContext} */
  const context = {
    getVar,
    setVar,
    callSpecial,
    isFilterSpecial: (name) => FILTER_SPECIAL_SET.has(name),
  };

  return { context, changes, keyChanges, events, prompts, hostEvents };
}
