/**
 * B09 TaskList：单个作用域的任务表（COW）、变量表、事件反查索引、skipped。
 *
 * 读快照约定：`#tasks` / `#eventIndex` 在每次变更时整体替换（COW）；
 * `getTaskIterator()` 返回对当前 Map 的迭代器，旧迭代器内容不随之后变更改变。
 * 所有变更/查询都是同步的。
 */

import { ERROR_CODE } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import { normalizeTaskConfig } from './config.js';
import { createTask, nextTaskVersion, normalizeCompiled } from './task.js';
import {
  assertVarValue,
  eventAncestorNames,
  expandTriggerEventName,
  isValidVarName,
  parseScopedName,
} from './vars.js';

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 */
function invalidInput(message, options) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message, options);
}

/**
 * @param {string} taskId
 * @param {string} message
 */
function notFound(taskId, message) {
  return new StoreError(ERROR_CODE.NOT_FOUND, `${message}: ${taskId}`);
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
 * 建事件反查索引：配置里的监听名按任务 scope 展开成完整名，
 * `#eventIndex` 的 key 始终是完整名（《任务模型设计》§3.2/§5.1）。
 *
 * @param {Iterable<import('../contracts/index.js').Task>} tasks
 * @param {string | null} sessionId 任务所在 scope
 * @returns {Map<string, import('../contracts/index.js').Task[]>}
 */
function buildEventIndex(tasks, sessionId) {
  /** @type {Map<string, import('../contracts/index.js').Task[]>} */
  const index = new Map();
  for (const task of tasks) {
    for (const name of task.config.triggerEvents) {
      const fullName = expandTriggerEventName(sessionId, name);
      let bucket = index.get(fullName);
      if (!bucket) {
        bucket = [];
        index.set(fullName, bucket);
      }
      bucket.push(task);
    }
  }
  return index;
}

/**
 * 校验查询用事件名（允许运行期 `var:` 形式），返回解析结果。
 *
 * @param {unknown} name
 */
function parseQueryEventName(name) {
  const parsed = parseScopedName(name, { allowVarEvent: true, eventRemainder: true });
  if (parsed.kind === 'bare') {
    throw invalidInput(`事件名必须带作用域前缀: ${String(name)}`);
  }
  return parsed;
}

/** 单个作用域的任务表。 */
export class TaskList {
  #sessionId;
  #stateScope;
  /** @type {Map<string, import('../contracts/index.js').Task>} */
  #tasks;
  /** @type {Map<string, import('../contracts/index.js').VarValue>} */
  #vars = new Map();
  /** @type {Map<string, import('../contracts/index.js').Task[]>} */
  #eventIndex;
  /** @type {ReadonlyArray<import('../contracts/index.js').SkippedTask>} */
  #skipped;

  /**
   * @param {object} options
   * @param {string | null} options.sessionId
   * @param {{ getState: (taskId: string) => Readonly<import('../contracts/index.js').TaskState> | undefined } | undefined} options.stateScope
   * @param {ReadonlyArray<{ config: unknown, compiled?: unknown, version?: number }>} [options.entries]
   * @param {ReadonlyArray<{ taskId: string, reason: string }>} [options.skipped]
   */
  constructor({ sessionId, stateScope, entries = [], skipped = [] }) {
    if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
      throw invalidInput('TaskList.sessionId 必须是 null 或非空字符串');
    }
    this.#sessionId = sessionId;
    this.#stateScope = stateScope;

    /** @type {Map<string, import('../contracts/index.js').Task>} */
    const tasks = new Map();
    for (const entry of entries) {
      const config = normalizeTaskConfig(entry.config);
      if (tasks.has(config.taskId)) {
        throw invalidInput(`taskId 重复: ${config.taskId}`);
      }
      const version = entry.version === undefined ? 0 : entry.version;
      const task = createTask({
        taskId: config.taskId,
        sessionId,
        config,
        version,
        compiled: entry.compiled,
        getState: (taskId) => this.#stateScope?.getState(taskId),
      });
      tasks.set(config.taskId, task);
    }
    this.#tasks = tasks;
    this.#eventIndex = buildEventIndex(tasks.values(), this.#sessionId);
    this.#skipped = Object.freeze(
      skipped.map((item) =>
        Object.freeze({
          taskId: String(item.taskId),
          reason: String(item.reason),
        }),
      ),
    );
  }

  /** @returns {string | null} */
  get sessionId() {
    return this.#sessionId;
  }

  /** @returns {number} */
  get size() {
    return this.#tasks.size;
  }

  /** @returns {ReadonlyArray<import('../contracts/index.js').SkippedTask>} */
  get skipped() {
    return this.#skipped;
  }

  /**
   * @param {string} taskId
   * @returns {import('../contracts/index.js').Task | undefined}
   */
  getTask(taskId) {
    assertTaskId(taskId);
    return this.#tasks.get(taskId);
  }

  /**
   * 当前快照的迭代器；之后的 COW 变更不会影响它。
   *
   * @returns {IterableIterator<import('../contracts/index.js').Task>}
   */
  getTaskIterator() {
    return this.#tasks.values();
  }

  /**
   * @param {unknown} config
   * @param {unknown} [compiled]
   * @returns {import('../contracts/index.js').Task}
   */
  insertTask(config, compiled) {
    const normalized = normalizeTaskConfig(config);
    if (this.#tasks.has(normalized.taskId)) {
      throw invalidInput(`taskId 已存在: ${normalized.taskId}`);
    }
    const frozenCompiled = normalizeCompiled(compiled);
    const task = createTask({
      taskId: normalized.taskId,
      sessionId: this.#sessionId,
      config: normalized,
      version: 1,
      compiled: frozenCompiled,
      getState: (taskId) => this.#stateScope?.getState(taskId),
    });
    const next = new Map(this.#tasks);
    next.set(task.taskId, task);
    this.#replaceTasks(next);
    return task;
  }

  /**
   * @param {string} taskId
   * @param {unknown} config
   * @param {unknown} [compiled]
   * @returns {import('../contracts/index.js').Task}
   */
  updateTask(taskId, config, compiled) {
    assertTaskId(taskId);
    const existing = this.#tasks.get(taskId);
    if (!existing) {
      throw notFound(taskId, '任务不存在');
    }
    const normalized = normalizeTaskConfig(config);
    if (normalized.taskId !== taskId) {
      throw invalidInput(
        `config.taskId 与目标 taskId 不一致: ${normalized.taskId} !== ${taskId}`,
      );
    }
    const task = createTask({
      taskId,
      sessionId: this.#sessionId,
      config: normalized,
      version: nextTaskVersion(existing.version),
      // 省略 compiled = 保留旧编译结果，避免一次漏传把编译缓存静默清空。
      compiled: compiled === undefined ? existing.compiled : compiled,
      getState: (id) => this.#stateScope?.getState(id),
    });
    const next = new Map(this.#tasks);
    next.set(taskId, task);
    this.#replaceTasks(next);
    return task;
  }

  /**
   * @param {string} taskId
   * @returns {void}
   */
  deleteTask(taskId) {
    assertTaskId(taskId);
    if (!this.#tasks.has(taskId)) {
      throw notFound(taskId, '任务不存在');
    }
    const next = new Map(this.#tasks);
    next.delete(taskId);
    this.#replaceTasks(next);
  }

  /**
   * @param {string} name 本作用域变量名（不含前缀）
   * @returns {import('../contracts/index.js').VarValue | undefined}
   */
  getVar(name) {
    if (!isValidVarName(name)) {
      throw invalidInput(`非法变量名: ${String(name)}`);
    }
    return this.#vars.get(name);
  }

  /**
   * 本作用域是否存有该变量（值为 null 表示不存在）。
   *
   * @param {string} name
   * @returns {boolean}
   */
  hasVar(name) {
    return this.#vars.has(name);
  }

  /**
   * @param {string} name
   * @param {import('../contracts/index.js').VarValue} value null = 删除
   * @returns {void}
   */
  setVar(name, value) {
    if (!isValidVarName(name)) {
      throw invalidInput(`非法变量名: ${String(name)}`);
    }
    if (value === null) {
      this.#vars.delete(name);
      return;
    }
    assertVarValue(value);
    this.#vars.set(name, value);
  }

  /**
   * 本作用域读视图：名字为裸名，按名字排序、冻结。
   *
   * @returns {ReadonlyArray<{ name: string, value: import('../contracts/index.js').VarValue }>}
   */
  getVarIterator() {
    const entries = [...this.#vars]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([name, value]) => Object.freeze({ name, value }));
    return Object.freeze(entries);
  }

  /**
   * 本作用域内监听这些完整事件名的任务：去重、按 taskId 排序、过滤 available=false。
   *
   * @param {readonly string[]} fullEventNames
   * @returns {import('../contracts/index.js').Task[]}
   */
  findTaskByEvent(fullEventNames) {
    if (!Array.isArray(fullEventNames)) {
      throw invalidInput('findTaskByEvent: 需要完整事件名数组');
    }
    /** @type {Map<string, import('../contracts/index.js').Task>} */
    const matched = new Map();
    for (const rawName of fullEventNames) {
      const parsed = parseQueryEventName(rawName);
      for (const ancestor of eventAncestorNames(parsed.fullName)) {
        const bucket = this.#eventIndex.get(ancestor);
        if (!bucket) {
          continue;
        }
        for (const task of bucket) {
          if (task.available) {
            matched.set(task.taskId, task);
          }
        }
      }
    }
    return [...matched.values()].sort(compareTaskIds);
  }

  /**
   * @param {Map<string, import('../contracts/index.js').Task>} next
   */
  #replaceTasks(next) {
    this.#tasks = next;
    this.#eventIndex = buildEventIndex(next.values(), this.#sessionId);
  }
}
