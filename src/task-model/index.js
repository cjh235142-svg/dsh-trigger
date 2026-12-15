/**
 * B09 TaskStorage：global + sessions 的 TaskList、全局 byId 索引、作用域变量/事件路由。
 *
 * 依赖只通过构造参数注入：B04 configStore（读配置快照）、B05 stateStore（state getter）。
 * 不 import 任何 B04/B05/B01/B02/B10 实现。
 *
 * 线程模型（《任务模型设计》§7）：所有变更/查询同步；只有 openScope 异步。
 * 变更方法只允许 B16 调用；读方法可被 B10/B14/B15/B18 使用。
 */

import { ERROR_CODE } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import { parseScopedRef, readCandidates } from '../core/scoped-ref.js';
import { isPlainObject, normalizeTaskConfig } from './config.js';
import { TaskList } from './task-list.js';
import { normalizeCompiled } from './task.js';
import {
  assertSessionId,
  assertVarValue,
  isValidVarName,
  makeVarEventFullName,
  parseScopedName,
  resolveWriteTarget,
  validateEventFullName,
} from './vars.js';

export { normalizeTaskConfig, validateTaskConfig } from './config.js';
export {
  expandTriggerEventName,
  isEventFullName,
  isTriggerEventName,
  isValidEventRemainder,
  isValidVarName,
  isVarEventFullName,
  makeVarEventFullName,
  resolveWriteTarget,
  validateEventFullName,
  validateTriggerEventName,
  validateWriteTarget,
} from './vars.js';

const NOOP = () => {};
const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 */
function invalidInput(message, options) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message, options);
}

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 */
function storageError(message, options) {
  return new StoreError(ERROR_CODE.STORAGE, message, options);
}

/**
 * @param {string} scope
 */
function notLoaded(scope) {
  return new StoreError(ERROR_CODE.NOT_FOUND, `作用域未加载: ${scope}`);
}

/**
 * @param {string} taskId
 */
function assertTaskId(taskId) {
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw invalidInput('taskId 必须是非空字符串');
  }
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorReason(error) {
  if (error instanceof Error) {
    return error.message || error.name || 'unknown error';
  }
  const text = String(error);
  return text.length > 0 ? text : 'unknown error';
}

/**
 * @param {{ taskId: string }} a
 * @param {{ taskId: string }} b
 */
function compareTaskIds(a, b) {
  if (a.taskId < b.taskId) {
    return -1;
  }
  if (a.taskId > b.taskId) {
    return 1;
  }
  return 0;
}

/**
 * @param {{ name: string }} a
 * @param {{ name: string }} b
 */
function compareNames(a, b) {
  if (a.name < b.name) {
    return -1;
  }
  if (a.name > b.name) {
    return 1;
  }
  return 0;
}

/**
 * @param {string | null} sessionId
 */
function scopeLabel(sessionId) {
  return sessionId === null ? 'global' : sessionId;
}

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function normalizeLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw invalidInput('logger 必须是对象或省略');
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

/** 任务模型（B09）。 */
class TaskStorage {
  #configStore;
  #stateStore;
  #keyStore;
  #logger;
  /** @type {TaskList | undefined} */
  #global;
  /** @type {Map<string, TaskList>} */
  #sessions = new Map();
  /** @type {Map<string, import('../contracts/index.js').Task>} */
  #byId = new Map();
  /** @type {Map<string | null, Promise<TaskList>>} */
  #openings = new Map();
  /** @type {Set<string>} 已加载（或正在加载）的 taskId，用于跨 scope 重复仲裁 */
  #reservedIds = new Set();
  #closed = false;

  /**
   * @param {object} options
   * @param {import('../contracts/index.js').ConfigStore} options.configStore
   * @param {import('../contracts/index.js').StateStore} options.stateStore
   * @param {import('../contracts/index.js').Logger} options.logger
   */
  constructor({ configStore, stateStore, keyStore, logger }) {
    this.#configStore = configStore;
    this.#stateStore = stateStore;
    this.#keyStore = keyStore ?? null;
    this.#logger = logger;
  }

  /**
   * 加载（或复用）一个作用域：B04 配置快照 + B05 状态 scope → TaskList。
   *
   * `prepare(config) => compiled` 抛错表示该任务配置非法：跳过并记入 `skipped`，
   * 不影响同 scope 其他任务。重复调用返回同一 TaskList（忽略新的 prepare）。
   *
   * @param {string | null} sessionId
   * @param {(config: Readonly<import('../contracts/index.js').TaskConfig>) => Readonly<object>} [prepare]
   * @returns {Promise<TaskList>}
   */
  async openScope(sessionId, prepare) {
    if (this.#closed) {
      throw storageError('task-model 已关闭：openScope 不可用');
    }
    assertSessionId(sessionId);

    const existing = this.#readList(sessionId);
    if (existing) {
      return existing;
    }
    const pending = this.#openings.get(sessionId);
    if (pending) {
      return pending;
    }
    if (prepare !== undefined && typeof prepare !== 'function') {
      throw invalidInput('prepare 必须是函数');
    }

    const opening = this.#loadScope(sessionId, prepare);
    this.#openings.set(sessionId, opening);
    try {
      return await opening;
    } finally {
      this.#openings.delete(sessionId);
    }
  }

  /**
   * 清空内存；不持久化、不关闭注入的 B04/B05。
   *
   * @returns {Promise<void>}
   */
  async close() {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    this.#global = undefined;
    this.#sessions.clear();
    this.#byId.clear();
    this.#openings.clear();
    this.#reservedIds.clear();
  }

  /**
   * 移除单个会话 scope 的内存（不落盘、不删 B04 配置）；会话删除时由 B16 调用。
   *
   * 只影响目标会话：global 与其它会话不变；scope 不存在时静默返回；
   * 已关闭时同样静默返回（close 已清空全部内存，再移除无意义）。
   *
   * @param {string} sessionId
   * @returns {void}
   */
  removeScope(sessionId) {
    if (this.#closed) {
      return;
    }
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw invalidInput('removeScope: sessionId 必须是非空字符串');
    }
    const list = this.#sessions.get(sessionId);
    if (!list) {
      return;
    }
    this.#sessions.delete(sessionId);
    this.#keyStore?.dropScope?.(sessionId);
    // 释放该 scope 占用的跨 scope 唯一 taskId，允许之后重新 openScope 时重新占位。
    for (const task of list.getTaskIterator()) {
      this.#reservedIds.delete(task.taskId);
    }
    this.#rebuildById();
  }

  /**
   * 关闭会话的 KV scope（排空 append 队列、移除内存），不删文件。
   * 会话清理在删除目录前调用，避免 append 与 rm 竞争。
   *
   * @param {string} sessionId
   * @returns {Promise<void>}
   */
  async closeKeyScope(sessionId) {
    if (this.#keyStore === null) return;
    await this.#keyStore.closeScope(sessionId);
  }

  /**
   * @param {string | null} sessionId
   * @returns {TaskList | undefined}
   */
  getList(sessionId) {
    if (this.#closed) {
      return undefined;
    }
    assertSessionId(sessionId);
    return this.#readList(sessionId);
  }

  /**
   * @returns {string[]}
   */
  listSessions() {
    if (this.#closed) {
      return [];
    }
    return [...this.#sessions.keys()].sort();
  }

  /**
   * @param {string | null} sessionId
   * @param {string} taskId
   * @returns {import('../contracts/index.js').Task | undefined}
   */
  getTask(sessionId, taskId) {
    if (this.#closed) {
      return undefined;
    }
    assertSessionId(sessionId);
    assertTaskId(taskId);
    return this.#readList(sessionId)?.getTask(taskId);
  }

  /**
   * @param {string} taskId
   * @returns {import('../contracts/index.js').Task | undefined}
   */
  getTaskById(taskId) {
    if (this.#closed) {
      return undefined;
    }
    assertTaskId(taskId);
    return this.#byId.get(taskId);
  }

  /**
   * @param {string | null} sessionId
   * @returns {IterableIterator<import('../contracts/index.js').Task>}
   */
  getTaskIterator(sessionId) {
    if (this.#closed) {
      return new Map().values();
    }
    assertSessionId(sessionId);
    const list = this.#readList(sessionId);
    return list ? list.getTaskIterator() : new Map().values();
  }

  /**
   * @param {string | null} sessionId
   * @param {unknown} config
   * @param {unknown} [compiled]
   * @returns {import('../contracts/index.js').Task}
   */
  insertTask(sessionId, config, compiled) {
    this.#assertWritable();
    assertSessionId(sessionId);
    const normalized = normalizeTaskConfig(config);
    const frozenCompiled = normalizeCompiled(compiled);
    const list = this.#listForWrite(sessionId);
    if (this.#byId.has(normalized.taskId)) {
      throw invalidInput(`taskId 已存在: ${normalized.taskId}`);
    }
    const task = list.insertTask(normalized, frozenCompiled);
    this.#rebuildById();
    return task;
  }

  /**
   * @param {string | null} sessionId
   * @param {string} taskId
   * @param {unknown} config
   * @param {unknown} [compiled]
   * @returns {import('../contracts/index.js').Task}
   */
  updateTask(sessionId, taskId, config, compiled) {
    this.#assertWritable();
    assertSessionId(sessionId);
    assertTaskId(taskId);
    const normalized = normalizeTaskConfig(config);
    if (normalized.taskId !== taskId) {
      throw invalidInput(
        `config.taskId 与目标 taskId 不一致: ${normalized.taskId} !== ${taskId}`,
      );
    }
    const list = this.#listForWrite(sessionId);
    const task = list.updateTask(taskId, normalized, compiled);
    this.#rebuildById();
    return task;
  }

  /**
   * @param {string | null} sessionId
   * @param {string} taskId
   * @returns {void}
   */
  deleteTask(sessionId, taskId) {
    this.#assertWritable();
    assertSessionId(sessionId);
    assertTaskId(taskId);
    const list = this.#listForWrite(sessionId);
    list.deleteTask(taskId);
    // 任务已删除：释放跨 scope 唯一 id 的占位，否则后续加载同 id 的另一个 scope 会被误跳过。
    this.#reservedIds.delete(taskId);
    this.#rebuildById();
  }

  /**
   * B09 只解析 session/global 两层；task/sys 由 B15 求值上下文组合。
   *
   * @param {string | null} sessionId
   * @param {string | null} taskId 仅用于权限/保留名判断（不查任务表）
   * @param {string} name
   * @returns {import('../contracts/index.js').VarValue | undefined}
   */
  getVar(sessionId, taskId, name) {
    if (this.#closed) {
      return undefined;
    }
    assertSessionId(sessionId);
    const fullName = this.getVarFullNameRd(sessionId, taskId, name);
    if (fullName === null) {
      return undefined;
    }
    return this.#readFullVar(fullName);
  }

  /**
   * @param {string | null} sessionId
   * @param {string | null} taskId
   * @param {string} name
   * @returns {string | null}
   */
  getVarFullNameRd(sessionId, taskId, name) {
    if (this.#closed) {
      return null;
    }
    assertSessionId(sessionId);
    const ref = parseScopedRef(name, { validateSegment: isValidVarName });
    for (const fullName of readCandidates(ref, sessionId)) {
      const parsed = parseScopedName(fullName);
      if (parsed.kind === 'global') {
        if (this.#global?.hasVar(parsed.name)) return fullName;
      } else if (parsed.kind === 'session') {
        const list = this.#sessions.get(parsed.sessionId);
        if (list?.hasVar(parsed.name)) return fullName;
      }
    }
    return null;
  }

  /**
   * 写目标解析 + 权限矩阵；非法/越权 → invalid-input。纯解析，不写变量。
   *
   * @param {string | null} sessionId
   * @param {string | null} taskId
   * @param {string} name
   * @returns {string}
   */
  getVarFullNameWr(sessionId, taskId, name) {
    return resolveWriteTarget(sessionId, name);
  }

  /**
   * 作用域解析 + 权限 + 保留名 + 标量校验；value=null 删除。
   *
   * @param {string | null} sessionId
   * @param {string | null} taskId
   * @param {string} name
   * @param {import('../contracts/index.js').VarValue} value
   * @returns {void}
   */
  setVar(sessionId, taskId, name, value) {
    this.#assertWritable();
    assertSessionId(sessionId);
    assertVarValue(value);
    const target = resolveWriteTarget(sessionId, name);
    const parsed = parseScopedName(target);
    const list = parsed.kind === 'global' ? this.#global : this.#sessions.get(parsed.sessionId);
    if (!list) {
      throw invalidInput(`写入目标作用域未加载: ${target}`);
    }
    list.setVar(parsed.name, value);
  }

  /**
   * @param {string | null} sessionId
   * @param {{ includeGlobal?: boolean }} [options] includeGlobal=false 只返回会话自己的变量
   * @returns {ReadonlyArray<{ name: string, value: import('../contracts/index.js').VarValue }>}
   */
  getVarIterator(sessionId, options = {}) {
    if (this.#closed) {
      return Object.freeze([]);
    }
    assertSessionId(sessionId);
    const includeGlobal = options === null || typeof options !== 'object'
      || options.includeGlobal !== false;

    /** @type {Map<string, { prefix: string, value: import('../contracts/index.js').VarValue }>} */
    const merged = new Map();
    if (includeGlobal && this.#global) {
      for (const { name, value } of this.#global.getVarIterator()) {
        merged.set(name, { prefix: 'global', value });
      }
    }
    if (sessionId !== null) {
      const list = this.#sessions.get(sessionId);
      if (list) {
        for (const { name, value } of list.getVarIterator()) {
          merged.set(name, { prefix: sessionId, value });
        }
      }
    }
    const entries = [...merged]
      .map(([name, { prefix, value }]) => Object.freeze({ name: `${prefix}/${name}`, value }))
      .sort(compareNames);
    return Object.freeze(entries);
  }

  /**
   * 分发批量应用：非法项/越权/未加载目标只 logger.error 跳过，不抛。
   *
   * 返回**实际应用**的完整名数组（顺序同输入；被跳过的项不出现），供 B15
   * 只对真正落地的变量派生事件。
   *
   * @param {Map<string, import('../contracts/index.js').VarValue>} changes
   * @returns {string[]}
   */
  updateVars(changes) {
    this.#assertWritable();
    if (!(changes instanceof Map)) {
      throw invalidInput('updateVars: changes 必须是 Map');
    }
    /** @type {string[]} */
    const applied = [];
    for (const [key, value] of changes) {
      try {
        if (typeof key !== 'string') {
          throw invalidInput(`变量名必须是字符串: ${String(key)}`);
        }
        const parsed = parseScopedName(key);
        if (parsed.kind === 'bare') {
          throw invalidInput(`updateVars 需要完整变量名: ${key}`);
        }
        if (parsed.kind === 'sys') {
          throw invalidInput(`sys/ 作用域只读: ${key}`);
        }
        assertVarValue(value);
        const list =
          parsed.kind === 'global' ? this.#global : this.#sessions.get(parsed.sessionId);
        if (!list) {
          throw invalidInput(`写入目标作用域未加载: ${key}`);
        }
        list.setVar(parsed.name, value);
        applied.push(key);
      } catch (error) {
        this.#logger.error(
          `task-model: updateVars 跳过非法项 ${String(key)}（${errorReason(error)}）`,
        );
      }
    }
    return applied;
  }

  /**
   * 裸名按任务作用域补全；已带合法前缀原样返回。
   *
   * @param {string | null} sessionId
   * @param {string} name
   * @returns {string}
   */
  getEventFullName(sessionId, name) {
    assertSessionId(sessionId);
    if (typeof name !== 'string' || name.length === 0) {
      throw invalidInput('事件名必须是非空字符串');
    }
    if (name.includes('/')) {
      validateEventFullName(name);
      return name;
    }
    if (!isValidVarName(name)) {
      throw invalidInput(`非法事件名: ${name}`);
    }
    return `${scopeLabel(sessionId)}/${name}`;
  }

  /**
   * @param {string} fullVarName
   * @returns {string}
   */
  getVarEventFullName(fullVarName) {
    return makeVarEventFullName(fullVarName);
  }

  /**
   * @param {readonly string[]} fullEventNames
   * @returns {import('../contracts/index.js').Task[]}
   */
  findTaskByEvent(fullEventNames) {
    if (this.#closed) {
      return [];
    }
    if (!Array.isArray(fullEventNames)) {
      throw invalidInput('findTaskByEvent: 需要完整事件名数组');
    }

    /** @type {Map<string, import('../contracts/index.js').Task>} */
    const matched = new Map();
    for (const rawName of fullEventNames) {
      const parsed = parseScopedName(rawName, { allowVarEvent: true });
      if (parsed.kind === 'bare') {
        throw invalidInput(`事件名必须带作用域前缀: ${String(rawName)}`);
      }
      // 监听名自带作用域前缀，跨 scope 误配不可能发生（N 与 E 前缀不同则 N 不会匹配 E）；
      // 因此对「监听不受限」最简单的实现是在所有已加载 TaskList 上反查。
      for (const list of this.#allLists()) {
        for (const task of list.findTaskByEvent([parsed.fullName])) {
          if (task.available) {
            matched.set(task.taskId, task);
          }
        }
      }
    }
    return [...matched.values()].sort(compareTaskIds);
  }

  /**
   * @param {string | null} sessionId
   * @param {(config: Readonly<import('../contracts/index.js').TaskConfig>) => Readonly<object>} [prepare]
   * @returns {Promise<TaskList>}
   */
  async #loadScope(sessionId, prepare) {
    const configScope = await this.#configStore.openScope(sessionId);
    const stateScope = await this.#stateStore.openScope(sessionId);
    if (this.#keyStore !== null) {
      await this.#keyStore.openScope(sessionId);
    }

    /** @type {{ taskId: string, reason: string }[]} */
    const skipped = [];
    /** @type {{ config: Readonly<import('../contracts/index.js').TaskConfig>, compiled: Readonly<object> }[]} */
    const entries = [];

    const rawTasks = configScope.listTasks();
    /** @type {Set<string>} 启动加载去重：重复 taskId 只保留第一条。 */
    const seenTaskIds = new Set();
    for (let index = 0; index < rawTasks.length; index += 1) {
      const raw = rawTasks[index];
      /** @type {Readonly<import('../contracts/index.js').TaskConfig>} */
      let config;
      try {
        config = normalizeTaskConfig(raw);
      } catch (error) {
        this.#addSkipped(skipped, raw, index, error);
        continue;
      }
      if (seenTaskIds.has(config.taskId)) {
        this.#addSkipped(skipped, config, index, invalidInput(`taskId 重复: ${config.taskId}`));
        continue;
      }
      try {
        const compiled =
          typeof prepare === 'function' ? prepare(config) : undefined;
        // 跨 scope 唯一性：先加载的 scope 占位；后加载 scope 里重复的 taskId 跳过并 warn。
        // check-and-claim 在同步段内完成，避免并发 openScope 交错。
        if (this.#reservedIds.has(config.taskId)) {
          const reason = `taskId 跨作用域重复（已由先加载的 scope 占用）: ${config.taskId}`;
          skipped.push({ taskId: config.taskId, reason });
          this.#logger.warn(`task-model: 跳过重复 taskId ${config.taskId}（${reason}）`);
          continue;
        }
        entries.push({ config, compiled: normalizeCompiled(compiled) });
        seenTaskIds.add(config.taskId);
        this.#reservedIds.add(config.taskId);
      } catch (error) {
        this.#addSkipped(skipped, config, index, error);
      }
    }

    if (this.#closed) {
      throw storageError('task-model 已关闭：openScope 不可用');
    }
    const list = new TaskList({ sessionId, stateScope, entries, skipped });
    if (sessionId === null) {
      this.#global = list;
    } else {
      this.#sessions.set(sessionId, list);
    }
    this.#rebuildById();
    return list;
  }

  /**
   * @param {{ taskId: string, reason: string }[]} skipped
   * @param {unknown} raw
   * @param {number} index
   * @param {unknown} error
   */
  #addSkipped(skipped, raw, index, error) {
    const taskId =
      isPlainObject(raw) && typeof raw.taskId === 'string' && raw.taskId.length > 0
        ? raw.taskId
        : `#${index}`;
    const reason = errorReason(error);
    skipped.push({ taskId, reason });
    this.#logger.error(`task-model: 跳过非法任务配置 ${taskId}（${reason}）`);
  }

  /**
   * @param {string | null} sessionId
   * @returns {TaskList | undefined}
   */
  #readList(sessionId) {
    return sessionId === null ? this.#global : this.#sessions.get(sessionId);
  }

  /**
   * @param {string | null} sessionId
   * @returns {TaskList}
   */
  #listForWrite(sessionId) {
    const list = this.#readList(sessionId);
    if (!list) {
      throw notLoaded(scopeLabel(sessionId));
    }
    return list;
  }

  #assertWritable() {
    if (this.#closed) {
      throw storageError('task-model 已关闭：写操作不可用');
    }
  }

  /**
   * 全局 byId 索引（COW 重建）：global 在前，sessions 按 id 排序。
   *
   * @returns {void}
   */
  #rebuildById() {
    /** @type {Map<string, import('../contracts/index.js').Task>} */
    const byId = new Map();
    /**
     * @param {TaskList} list
     */
    const add = (list) => {
      for (const task of list.getTaskIterator()) {
        if (byId.has(task.taskId)) {
          this.#logger.warn(`task-model: taskId 跨作用域重复，byId 以前者为准: ${task.taskId}`);
          continue;
        }
        byId.set(task.taskId, task);
      }
    };
    if (this.#global) {
      add(this.#global);
    }
    for (const sessionId of [...this.#sessions.keys()].sort()) {
      const list = this.#sessions.get(sessionId);
      if (list) {
        add(list);
      }
    }
    this.#byId = byId;
  }

  /**
   * @param {{ kind: 'sys' | 'global' | 'session', sessionId: string | null }} parsed
   * @returns {TaskList[]}
   */
  #allLists() {
    /** @type {TaskList[]} */
    const lists = [];
    if (this.#global) {
      lists.push(this.#global);
    }
    lists.push(...this.#sessions.values());
    return lists;
  }

  /**
   * @param {string} fullName
   * @returns {import('../contracts/index.js').VarValue | undefined}
   */
  #readFullVar(fullName) {
    const parsed = parseScopedName(fullName);
    const list = parsed.kind === 'global' ? this.#global : this.#sessions.get(parsed.sessionId);
    return list?.getVar(parsed.name);
  }
}

/**
 * 创建任务模型。
 *
 * @param {{
 *   configStore: import('../contracts/index.js').ConfigStore,
 *   stateStore: import('../contracts/index.js').StateStore,
 *   keyStore?: object,
 *   logger?: import('../contracts/index.js').Logger,
 * }} [options]
 * @returns {import('../contracts/index.js').TaskStorage}
 */
export function createTaskStorage(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createTaskStorage: options 必须是对象');
  }
  const { configStore, stateStore, keyStore } = options;
  if (
    configStore === null ||
    typeof configStore !== 'object' ||
    typeof configStore.openScope !== 'function'
  ) {
    throw invalidInput('createTaskStorage: configStore.openScope 必须是函数');
  }
  if (
    stateStore === null ||
    typeof stateStore !== 'object' ||
    typeof stateStore.openScope !== 'function'
  ) {
    throw invalidInput('createTaskStorage: stateStore.openScope 必须是函数');
  }
  if (
    keyStore !== undefined
    && keyStore !== null
    && (
      typeof keyStore !== 'object'
      || typeof keyStore.openScope !== 'function'
      || typeof keyStore.dropScope !== 'function'
    )
  ) {
    throw invalidInput('createTaskStorage: keyStore.openScope/dropScope 必须是函数');
  }
  const logger = normalizeLogger(options.logger);
  return /** @type {import('../contracts/index.js').TaskStorage} */ (
    new TaskStorage({ configStore, stateStore, keyStore, logger })
  );
}
