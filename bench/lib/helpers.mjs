/**
 * bench / stress 共享辅助：
 * - 假时钟、假定时器、内存版 B04/B05/B06、可注入失败的 store；
 * - 真实 B09/B14/B15（带计数探针）与真实 B16（临时目录）装配；
 * - 种子随机数、临时目录、计时 / 内存 / 表格 / 断言工具。
 *
 * 只 import src/ 的公共入口；不读取模块内部状态。所有临时目录都在
 * `os.tmpdir()` 下创建，由调用方（withTempRoot）负责清理，不触碰 ~/.dsh。
 */

import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createActionExecutor } from '../../src/action-exec/index.js';
import { createConfigStore } from '../../src/config-store/index.js';
import { StoreError } from '../../src/core/errors.js';
import { createDispatcher } from '../../src/dispatch/index.js';
import { normalizeDelayConfig } from '../../src/dispatch/index.js';
import { PLUGIN_VERSION } from '../../src/entry/version.js';
import { createExpressionEngine } from '../../src/expression/index.js';
import { createInbox } from '../../src/inbox/index.js';
import { createLifecycle } from '../../src/lifecycle/index.js';
import { createRunStore } from '../../src/run-store/index.js';
import { createStateStore } from '../../src/state-store/index.js';
import { normalizeTaskConfig, createTaskStorage } from '../../src/task-model/index.js';
import { TriggerCoreError } from '../../src/trigger-core/index.js';
import { createTimer } from '../../src/timer/index.js';
import { OPT, SLOT } from '../../src/contracts/index.js';

/** 固定基准时刻：2026-01-01T00:00:00Z。 */
export const T0 = Date.UTC(2026, 0, 1, 0, 0, 0);

export const DEFAULT_SEED = 20260101;

/** 支持的 trigger 类型（与 B16 翻译层一致）。 */
export const TRIGGER_TYPES = Object.freeze([
  'at',
  'after',
  'periodic',
  'random',
  'cron',
  'event',
  'variable',
  'shell',
  'web',
]);

// ---------------------------------------------------------------------------
// CLI / 随机数 / 日志
// ---------------------------------------------------------------------------

/**
 * 解析 `--scale=N` / `--json` / `--seed=N` / `--quick`。
 *
 * @param {string[]} [argv]
 */
export function parseArgs(argv = process.argv.slice(2)) {
  const options = {
    scale: 1,
    seed: DEFAULT_SEED,
    json: false,
    quick: false,
    help: false,
  };
  for (const arg of argv) {
    if (arg === '--json') {
      options.json = true;
    } else if (arg === '--quick') {
      options.quick = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg.startsWith('--scale=')) {
      options.scale = parsePositiveNumber(arg.slice('--scale='.length), '--scale');
    } else if (arg === '--scale') {
      throw new Error('--scale 需要值，例如 --scale=2');
    } else if (arg.startsWith('--seed=')) {
      options.seed = parseInteger(arg.slice('--seed='.length), '--seed');
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  if (options.scale <= 0) {
    throw new Error('--scale 必须 > 0');
  }
  return options;
}

/**
 * @param {string} text
 * @param {string} name
 */
function parsePositiveNumber(text, name) {
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} 必须是正数`);
  }
  return value;
}

/**
 * @param {string} text
 * @param {string} name
 */
function parseInteger(text, name) {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} 必须是整数`);
  }
  return value;
}

/** 按 scale 放大整数工作量，至少 1。 */
export function scaled(value, scale) {
  return Math.max(1, Math.round(value * scale));
}

/**
 * mulberry32 种子随机数：快速、可重复，足够 fuzz/任务图生成。
 *
 * @param {number} seed
 */
export function createRng(seed = DEFAULT_SEED) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** [0, max) 整数 */
    int(max) {
      return Math.floor(next() * max);
    },
    /** [min, max] 整数 */
    between(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    pick(values) {
      return values[Math.floor(next() * values.length)];
    },
    chance(probability) {
      return next() < probability;
    },
    bool() {
      return next() < 0.5;
    },
    shuffle(values) {
      const copy = [...values];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

const NOOP = () => {};

/** 静默 logger。 */
export function silentLogger() {
  return { debug: NOOP, info: NOOP, warn: NOOP, error: NOOP };
}

/**
 * 记录型 logger；`maxEntries` 防止压力测试把内存打爆。
 *
 * @param {{ maxEntries?: number }} [options]
 */
export function createRecordingLogger({ maxEntries = 20_000 } = {}) {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = [];
  let dropped = 0;
  const record = (level) => (...args) => {
    if (entries.length >= maxEntries) {
      dropped += 1;
      return;
    }
    entries.push({ level, args });
  };
  const logger = {
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  };
  const levelEntries = (level) => entries.filter((entry) => entry.level === level);
  return {
    logger,
    entries,
    dropped: () => dropped,
    count: (level) => levelEntries(level).length,
    errors: () => levelEntries('error'),
    warnings: () => levelEntries('warn'),
    text(level) {
      return levelEntries(level)
        .map((entry) => entry.args.map((arg) => String(arg)).join(' '))
        .join('\n');
    },
    clear() {
      entries.length = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// 时钟 / 定时器
// ---------------------------------------------------------------------------

/**
 * 手动推进的假时钟（实现 contracts.Clock 的 now/setTimeout/clearTimeout）。
 * `advance()` 会按 (at, seq) 顺序同步触发所有到期回调。
 */
export class FakeClock {
  #now;
  #timers = new Map();
  #seq = 0;

  /** @param {number} [start] */
  constructor(start = T0) {
    this.#now = start;
  }

  now() {
    return this.#now;
  }

  /** @param {number} ms */
  set(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) {
      throw new TypeError('FakeClock.set: 需要有限数字');
    }
    this.#now = ms;
  }

  /** @param {number} ms */
  advance(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
      throw new TypeError('FakeClock.advance: ms 必须是非负有限数字');
    }
    this.#now += ms;
    this.#fireDue();
  }

  /**
   * @param {() => void} callback
   * @param {number} [delayMs]
   */
  setTimeout(callback, delayMs = 0) {
    const id = ++this.#seq;
    this.#timers.set(id, {
      id,
      at: this.#now + Math.max(0, delayMs),
      callback,
    });
    return id;
  }

  /** @param {unknown} handle */
  clearTimeout(handle) {
    this.#timers.delete(/** @type {number} */ (handle));
  }

  /** 尚未触发的系统定时器数量。 */
  pending() {
    return this.#timers.size;
  }

  /** 触发所有 at <= now 的定时器（含回调中新插入的到期项）。 */
  #fireDue() {
    let guard = 0;
    for (;;) {
      const due = [...this.#timers.values()]
        .filter((entry) => entry.at <= this.#now)
        .sort((a, b) => (a.at === b.at ? a.id - b.id : a.at - b.at));
      if (due.length === 0) {
        return;
      }
      if (guard++ > 100_000) {
        throw new Error('FakeClock: 定时器回调持续产生到期项（疑似死循环）');
      }
      for (const entry of due) {
        if (!this.#timers.has(entry.id)) {
          continue;
        }
        this.#timers.delete(entry.id);
        entry.callback();
      }
    }
  }
}

/**
 * B15 delay 槽用的假 timer（insert/update/delete/hasTask + 手动 fire）。
 *
 * @param {{ duplicateThrows?: boolean }} [options]
 */
export function createFakeTimer(options = {}) {
  const duplicateThrows = options.duplicateThrows !== false;
  /** @type {Map<string, { taskId: string, slot: string, at: number, callback: Function }>} */
  const entries = new Map();
  const ops = [];
  const keyOf = (taskId, slot) => `${slot}:${taskId}`;

  const timer = {
    entries,
    ops,

    insert(taskId, slot, at, callback) {
      ops.push({ op: 'insert', taskId, slot, at });
      const key = keyOf(taskId, slot);
      if (duplicateThrows && entries.has(key)) {
        const error = new Error(`timer: 条目已存在 ${slot}/${taskId}`);
        error.code = 'timer-error';
        throw error;
      }
      entries.set(key, { taskId, slot, at, callback });
    },

    update(taskId, slot, at, callback) {
      ops.push({ op: 'update', taskId, slot, at });
      const key = keyOf(taskId, slot);
      if (!entries.has(key)) {
        const error = new Error(`timer: 条目不存在 ${slot}/${taskId}`);
        error.code = 'timer-error';
        throw error;
      }
      entries.set(key, { taskId, slot, at, callback });
    },

    delete(taskId, slot) {
      ops.push({ op: 'delete', taskId, slot });
      const key = keyOf(taskId, slot);
      if (!entries.has(key)) {
        const error = new Error(`timer: 条目不存在 ${slot}/${taskId}`);
        error.code = 'timer-error';
        throw error;
      }
      entries.delete(key);
    },

    hasTask(taskId, slot) {
      ops.push({ op: 'hasTask', taskId, slot });
      return entries.has(keyOf(taskId, slot));
    },

    arm() {},
    close() {
      entries.clear();
    },

    size() {
      return entries.size;
    },

    has(taskId, slot = SLOT.DELAY) {
      return entries.has(keyOf(taskId, slot));
    },

    get(taskId, slot = SLOT.DELAY) {
      return entries.get(keyOf(taskId, slot));
    },

    /** 按真实 timer 语义：先移除条目，再同步回调。 */
    fire(taskId, slot = SLOT.DELAY) {
      const key = keyOf(taskId, slot);
      const entry = entries.get(key);
      if (!entry) {
        throw new Error(`timer: fire 未知条目 ${slot}/${taskId}`);
      }
      entries.delete(key);
      entry.callback(entry.taskId, entry.slot, entry.at);
    },

    /** 触发所有 at <= now 的 delay 条目。 */
    fireDue(now = Number.POSITIVE_INFINITY) {
      const due = [...entries.values()]
        .filter((entry) => entry.at <= now)
        .sort((a, b) => a.at - b.at);
      for (const entry of due) {
        if (!entries.has(keyOf(entry.taskId, entry.slot))) {
          continue;
        }
        timer.fire(entry.taskId, entry.slot);
      }
      return due.length;
    },

    inserts() {
      return ops.filter((op) => op.op === 'insert');
    },

    deletes() {
      return ops.filter((op) => op.op === 'delete');
    },
  };
  return timer;
}

// ---------------------------------------------------------------------------
// 内存版 B04 / B05 / B06（contract 形状；可注入失败）
// ---------------------------------------------------------------------------

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * 把失败配置归一化成“返回 Error|null”的函数。
 *
 * @param {unknown} failure
 * @returns {(info: object) => Error | null}
 */
function toFailure(failure) {
  if (typeof failure === 'function') {
    return (info) => {
      const result = failure(info);
      if (!result) {
        return null;
      }
      return result instanceof Error
        ? result
        : new StoreError('storage-error', `注入失败: ${JSON.stringify(info)}`);
    };
  }
  if (failure) {
    return (info) =>
      new StoreError('storage-error', `注入失败: ${JSON.stringify(info)}`);
  }
  return () => null;
}

/**
 * 内存 B04 config-store：只实现 B09/B16 用到的契约方法。
 *
 * @param {{ failures?: { openScope?: unknown, insertTask?: unknown, updateTask?: unknown, deleteTask?: unknown } }} [options]
 */
export function createMemoryConfigStore(options = {}) {
  const failure = {
    openScope: toFailure(options.failures?.openScope),
    insertTask: toFailure(options.failures?.insertTask),
    updateTask: toFailure(options.failures?.updateTask),
    deleteTask: toFailure(options.failures?.deleteTask),
  };
  /** @type {Map<string, Record<string, any>[]>} */
  const data = new Map();
  const keyOf = (sessionId) => (sessionId === null ? 'global' : `s:${sessionId}`);
  const ops = [];

  function tasksFor(sessionId) {
    const key = keyOf(sessionId);
    let tasks = data.get(key);
    if (!tasks) {
      tasks = [];
      data.set(key, tasks);
    }
    return tasks;
  }

  function buildScope(sessionId) {
    const tasks = tasksFor(sessionId);
    return Object.freeze({
      sessionId,
      get size() {
        return tasks.length;
      },
      getTask(taskId) {
        return tasks.find((task) => task.taskId === taskId);
      },
      listTasks() {
        return Object.freeze([...tasks]);
      },
      async insertTask(config) {
        const error = failure.insertTask({ sessionId, taskId: config?.taskId });
        if (error) {
          throw error;
        }
        if (tasks.some((task) => task.taskId === config.taskId)) {
          throw new StoreError('invalid-input', `任务已存在: ${config.taskId}`);
        }
        tasks.push(config);
        ops.push({ op: 'insert', sessionId, taskId: config.taskId });
      },
      async updateTask(taskId, config) {
        const error = failure.updateTask({ sessionId, taskId });
        if (error) {
          throw error;
        }
        const index = tasks.findIndex((task) => task.taskId === taskId);
        if (index === -1) {
          throw new StoreError('not-found', `任务不存在: ${taskId}`);
        }
        tasks[index] = config;
        ops.push({ op: 'update', sessionId, taskId });
      },
      async deleteTask(taskId) {
        const error = failure.deleteTask({ sessionId, taskId });
        if (error) {
          throw error;
        }
        const index = tasks.findIndex((task) => task.taskId === taskId);
        if (index === -1) {
          throw new StoreError('not-found', `任务不存在: ${taskId}`);
        }
        tasks.splice(index, 1);
        ops.push({ op: 'delete', sessionId, taskId });
      },
      async flush() {},
    });
  }

  function knownSessions() {
    return [...data.keys()]
      .filter((key) => key !== 'global')
      .map((key) => key.slice(2));
  }

  return {
    ops,
    /** 只读快照（深拷贝），用于失败前后比对。 */
    dump(sessionId) {
      return JSON.parse(JSON.stringify(tasksFor(sessionId)));
    },
    knownSessions,
    async openScope(sessionId) {
      const error = failure.openScope({ sessionId });
      if (error) {
        throw error;
      }
      return buildScope(sessionId);
    },
    async listSessionIds() {
      return knownSessions().sort();
    },
    async deleteSession(sessionId) {
      data.delete(keyOf(sessionId));
    },
    async close() {},
  };
}

/**
 * 内存 B05 state-store：内存立即生效；`failures.setState` 在更新内存后 reject。
 *
 * @param {{ failures?: { openScope?: unknown, setState?: unknown, deleteTask?: unknown } }} [options]
 */
export function createMemoryStateStore(options = {}) {
  const failure = {
    openScope: toFailure(options.failures?.openScope),
    setState: toFailure(options.failures?.setState),
    deleteTask: toFailure(options.failures?.deleteTask),
  };
  /** @type {Map<string, Map<string, object>>} */
  const data = new Map();
  const keyOf = (sessionId) => (sessionId === null ? 'global' : `s:${sessionId}`);
  const setCalls = [];

  function statesFor(sessionId) {
    const key = keyOf(sessionId);
    let states = data.get(key);
    if (!states) {
      states = new Map();
      data.set(key, states);
    }
    return states;
  }

  function buildScope(sessionId) {
    const states = statesFor(sessionId);
    return Object.freeze({
      sessionId,
      getState(taskId) {
        return states.get(taskId);
      },
      listStates() {
        return Object.freeze([...states].map(([taskId, state]) => ({ taskId, state })));
      },
      setState(taskId, state) {
        setCalls.push({ sessionId, taskId, state });
        states.set(taskId, Object.freeze({ ...state }));
        const error = failure.setState({ sessionId, taskId });
        return error ? Promise.reject(error) : Promise.resolve();
      },
      deleteTask(taskId) {
        states.delete(taskId);
        const error = failure.deleteTask({ sessionId, taskId });
        return error ? Promise.reject(error) : Promise.resolve();
      },
      flush() {
        return Promise.resolve();
      },
    });
  }

  return {
    setCalls,
    dump(sessionId) {
      const out = {};
      for (const [taskId, state] of statesFor(sessionId)) {
        out[taskId] = { ...state };
      }
      return out;
    },
    async openScope(sessionId) {
      const error = failure.openScope({ sessionId });
      if (error) {
        throw error;
      }
      return buildScope(sessionId);
    },
    async flush() {},
    async close() {},
  };
}

/**
 * 内存 B06 run-store：append 记录；`failures.append` 在记录后 reject（模拟落盘失败）。
 *
 * @param {{ failures?: { openScope?: unknown, append?: unknown } }} [options]
 */
export function createMemoryRunStore(options = {}) {
  const failure = {
    openScope: toFailure(options.failures?.openScope),
    append: toFailure(options.failures?.append),
  };
  /** @type {Map<string, object[]>} */
  const data = new Map();
  const keyOf = (sessionId) => (sessionId === null ? 'global' : `s:${sessionId}`);

  function recordsFor(sessionId) {
    const key = keyOf(sessionId);
    let records = data.get(key);
    if (!records) {
      records = [];
      data.set(key, records);
    }
    return records;
  }

  function buildScope(sessionId) {
    const records = recordsFor(sessionId);
    return Object.freeze({
      sessionId,
      append(entry) {
        records.push(entry);
        const error = failure.append({ sessionId, taskId: entry?.taskId });
        return error ? Promise.reject(error) : Promise.resolve();
      },
      async read() {
        return { records: Object.freeze([...records].reverse()), hasMore: false };
      },
      flush() {
        return Promise.resolve();
      },
    });
  }

  return {
    recordsFor(sessionId) {
      return recordsFor(sessionId);
    },
    async openScope(sessionId) {
      const error = failure.openScope({ sessionId });
      if (error) {
        throw error;
      }
      return buildScope(sessionId);
    },
    async flush() {},
    async close() {},
  };
}

// ---------------------------------------------------------------------------
// 分发装配（真实 B09/B14/B15 + 内存 store + 假 timer）
// ---------------------------------------------------------------------------

/**
 * @param {object} taskStorage
 * @param {string} name
 */
function delegate(taskStorage, name) {
  return (...args) => taskStorage[name](...args);
}

/**
 * 装配真实 B09/B14/B15；taskStorage / actionExecutor 外面套一层计数探针，
 * 便于断言“每个任务最多执行一次 / 每种事件最多反查一次”。
 *
 * @param {{
 *   logger?: { logger: object } | object,
 *   clock?: FakeClock,
 *   timeZone?: string,
 *   maxRounds?: number,
 *   failures?: { setState?: unknown, append?: unknown, updateVars?: unknown, deleteTask?: unknown, sendTrigger?: unknown, openState?: unknown, openRun?: unknown },
 *   delivery?: { sendPrompt: (sessionId: string | null, prompt: string) => Promise<void> },
 *   timer?: object,
 *   sendTrigger?: (message: object) => void,
 * }} [options]
 */
export function createDispatchHarness(options = {}) {
  const loggerBox = options.logger && typeof options.logger.logger === 'object'
    ? options.logger
    : { logger: /** @type {any} */ (options.logger ?? silentLogger()) };
  const logger = loggerBox.logger;
  const clock = options.clock ?? new FakeClock(T0);
  const timeZone = options.timeZone ?? 'UTC';
  const timer = options.timer ?? createFakeTimer();

  const failSetState = toFailure(options.failures?.setState);
  const failAppend = toFailure(options.failures?.append);
  const failUpdateVars = toFailure(options.failures?.updateVars);
  const failDeleteTask = toFailure(options.failures?.deleteTask);
  const failSendTrigger = toFailure(options.failures?.sendTrigger);

  const configStore = options.configStore ?? createMemoryConfigStore();
  const stateStore = options.stateStore ?? createMemoryStateStore({
    failures: { openScope: options.failures?.openState, setState: failSetState },
  });
  const runStore = options.runStore ?? createMemoryRunStore({
    failures: { openScope: options.failures?.openRun, append: failAppend },
  });

  const rawTaskStorage = createTaskStorage({ configStore, stateStore, logger });
  const expressionEngine = options.expressionEngine ?? createExpressionEngine();
  const poolStore = options.poolStore ?? { draw: () => [] };

  const rawActionExecutor = createActionExecutor({
    taskStorage: rawTaskStorage,
    poolStore,
    expressionEngine,
    clock,
    timeZone,
    logger,
  });

  const counts = {
    runs: [],
    filters: 0,
    emitted: [],
    findCalls: [],
    stateSets: 0,
    stateSetTaskIds: [],
    runAppends: 0,
    updateVarsCalls: 0,
    deleteTaskCalls: [],
  };

  /** @type {object} */
  const actionExecutor = {
    createTimeSnapshot: (time) => rawActionExecutor.createTimeSnapshot(time),
    runFilter(compiled, contextOptions) {
      counts.filters += 1;
      return rawActionExecutor.runFilter(compiled, contextOptions);
    },
    evaluateFilter(compiled, contextOptions) {
      counts.filters += 1;
      return rawActionExecutor.evaluateFilter(compiled, contextOptions);
    },
    runAction(compiled, contextOptions) {
      counts.runs.push(contextOptions?.task?.taskId);
      const result = rawActionExecutor.runAction(compiled, contextOptions);
      for (const eventName of result.events ?? []) {
        counts.emitted.push(eventName);
      }
      return result;
    },
  };

  /** @type {object} */
  const taskStorage = {
    openScope: delegate(rawTaskStorage, 'openScope'),
    getTaskById: delegate(rawTaskStorage, 'getTaskById'),
    getTask: delegate(rawTaskStorage, 'getTask'),
    getTaskIterator: delegate(rawTaskStorage, 'getTaskIterator'),
    listSessions: delegate(rawTaskStorage, 'listSessions'),
    getList: delegate(rawTaskStorage, 'getList'),
    insertTask: delegate(rawTaskStorage, 'insertTask'),
    updateTask: delegate(rawTaskStorage, 'updateTask'),
    deleteTask: delegate(rawTaskStorage, 'deleteTask'),
    setVar: delegate(rawTaskStorage, 'setVar'),
    getVar: delegate(rawTaskStorage, 'getVar'),
    getVarFullNameWr: delegate(rawTaskStorage, 'getVarFullNameWr'),
    getVarFullNameRd: delegate(rawTaskStorage, 'getVarFullNameRd'),
    getVarIterator: delegate(rawTaskStorage, 'getVarIterator'),
    getVarEventFullName: delegate(rawTaskStorage, 'getVarEventFullName'),
    getEventFullName: delegate(rawTaskStorage, 'getEventFullName'),
    removeScope: delegate(rawTaskStorage, 'removeScope'),
    updateVars(changes) {
      counts.updateVarsCalls += 1;
      const error = failUpdateVars({ changes });
      if (error) {
        throw error;
      }
      return rawTaskStorage.updateVars(changes);
    },
    findTaskByEvent(names) {
      for (const name of names) {
        counts.findCalls.push(name);
      }
      return rawTaskStorage.findTaskByEvent(names);
    },
  };

  const sent = [];
  const sendTrigger =
    options.sendTrigger
    ?? ((message) => {
      const error = failSendTrigger({ message });
      if (error) {
        throw error;
      }
      sent.push(message);
    });

  const deliveryCalls = [];
  const delivery = options.delivery ?? {
    async sendPrompt(sessionId, prompt) {
      deliveryCalls.push({ sessionId, prompt });
    },
  };

  const dispatcher = createDispatcher({
    taskStorage,
    actionExecutor,
    timer,
    stateStore: {
      openScope: async (sessionId) => {
        const scope = await stateStore.openScope(sessionId);
        return {
          ...scope,
          setState(taskId, state) {
            counts.stateSets += 1;
            counts.stateSetTaskIds.push(taskId);
            return scope.setState(taskId, state);
          },
        };
      },
    },
    runStore: {
      openScope: async (sessionId) => {
        const scope = await runStore.openScope(sessionId);
        return {
          ...scope,
          append(entry) {
            counts.runAppends += 1;
            return scope.append(entry);
          },
        };
      },
    },
    clock,
    sendTrigger,
    deleteTask: async (sessionId, taskId) => {
      counts.deleteTaskCalls.push({ sessionId, taskId });
      const error = failDeleteTask({ sessionId, taskId });
      if (error) {
        throw error;
      }
    },
    delivery,
    logger,
    ...(options.maxRounds === undefined ? {} : { maxRounds: options.maxRounds }),
  });

  /**
   * 打开 scope 并插入一个任务。
   *
   * @param {{
   *   sessionId?: string | null,
   *   taskId: string,
   *   triggerEvents?: string[],
   *   filter?: string | null,
   *   action?: string | null,
   *   delayMs?: number | null,
   *   maxPerDay?: number | null,
   *   maxTotal?: number | null,
   *   name?: string,
   *   available?: boolean,
   * }} spec
   */
  async function addTask(spec) {
    const sessionId = spec.sessionId ?? null;
    await rawTaskStorage.openScope(sessionId);
    const filterProgram = spec.filter === null || spec.filter === undefined
      ? null
      : expressionEngine.compile(spec.filter, { mode: 'filter' });
    const actionProgram = spec.action === null || spec.action === undefined
      ? null
      : expressionEngine.compile(spec.action, { mode: 'action' });
    const config = normalizeTaskConfig({
      taskId: spec.taskId,
      available: spec.available === undefined ? true : spec.available,
      triggerType: 'event',
      triggerConfig: { kind: 'event', events: [] },
      triggerEvents: spec.triggerEvents ?? [],
      filterConfig: spec.filter ?? null,
      actionConfig: spec.action ?? null,
      delayConfig:
        spec.delayMs === undefined || spec.delayMs === null
          ? null
          : normalizeDelayConfig({ delayMs: spec.delayMs }),
      limitConfig:
        spec.maxPerDay === undefined && spec.maxTotal === undefined
          ? null
          : {
              ...(spec.maxPerDay === undefined || spec.maxPerDay === null
                ? {}
                : { maxPerDay: spec.maxPerDay }),
              ...(spec.maxTotal === undefined || spec.maxTotal === null
                ? {}
                : { maxTotal: spec.maxTotal }),
            },
      ...(spec.name === undefined ? {} : { name: spec.name }),
    });
    return rawTaskStorage.insertTask(sessionId, config, {
      filter: filterProgram,
      action: actionProgram,
    });
  }

  function resetCounts() {
    counts.runs.length = 0;
    counts.filters = 0;
    counts.emitted.length = 0;
    counts.findCalls.length = 0;
    counts.stateSets = 0;
    counts.stateSetTaskIds.length = 0;
    counts.runAppends = 0;
    counts.updateVarsCalls = 0;
    counts.deleteTaskCalls.length = 0;
    sent.length = 0;
    deliveryCalls.length = 0;
  }

  return {
    configStore,
    stateStore,
    runStore,
    rawTaskStorage,
    taskStorage,
    expressionEngine,
    actionExecutor,
    timer,
    clock,
    dispatcher,
    counts,
    sent,
    delivery,
    deliveryCalls,
    logger: loggerBox,
    addTask,
    resetCounts,
    async open(sessionId = null) {
      return rawTaskStorage.openScope(sessionId);
    },
  };
}

// ---------------------------------------------------------------------------
// 生命周期装配（真实 B16 + B09 + B04/B05 临时目录 + 假 B10 / 假 dispatcher）
// ---------------------------------------------------------------------------

/**
 * 宽松触发器管理器：只做 shape 校验（B16 已负责 TaskSpec 翻译），
 * 记录 listen/remove/update/listenAll 调用，供失败零残留断言。
 */
export function createFakeTriggerManager() {
  const calls = { listened: [], removed: [], updated: [], listenAll: 0 };
  const registry = new Map();
  for (const type of TRIGGER_TYPES) {
    registry.set(type, {
      getSupportTriggerType: () => [type],
      validateConfig(config) {
        if (!isPlainObject(config)) {
          throw new TriggerCoreError('invalid-config', `${type} 配置必须是对象`);
        }
        if (config.kind !== type) {
          throw new TriggerCoreError('invalid-config', `${type} 配置 kind 不匹配`);
        }
      },
      listen() {},
      remove() {},
      nextAt() {
        return null;
      },
    });
  }
  return {
    calls,
    getTriggerType(type) {
      return registry.get(type);
    },
    listenTask(task) {
      calls.listened.push(task.taskId);
    },
    removeTask(task) {
      calls.removed.push(task.taskId);
    },
    updateTask(taskId) {
      calls.updated.push(taskId);
    },
    listenAll() {
      calls.listenAll += 1;
    },
    getNextAt() {
      return null;
    },
    close() {},
  };
}

/**
 * 用真实 B04/B05（临时目录）+ 真实 B09/B16 装配 lifecycle。
 *
 * @param {{
 *   root: string,
 *   clock?: FakeClock,
 *   timeZone?: string,
 *   logger?: { logger: object },
 *   triggerManager?: object,
 *   maxQueueSize?: number,
 * }} options
 */
export async function createLifecycleHarness(options) {
  const loggerBox = options.logger ?? { logger: silentLogger() };
  const logger = loggerBox.logger;
  const clock = options.clock ?? new FakeClock(T0);
  const timeZone = options.timeZone ?? 'UTC';
  const configStore = createConfigStore({ root: options.root, clock, logger });
  const stateStore = createStateStore({
    root: options.root,
    clock,
    pluginVersion: PLUGIN_VERSION,
    logger,
  });
  const taskStorage = createTaskStorage({ configStore, stateStore, logger });
  // B22 KV 只用于 kv.set；命令基准不写 KV，stub 即可。
  const keyStore = { async commit() {} };
  const expressionEngine = createExpressionEngine();
  const triggerManager = options.triggerManager ?? createFakeTriggerManager();
  const inbox = createInbox({
    logger,
    maxQueueSize: options.maxQueueSize ?? 0,
  });
  const delays = [];
  const dispatcher = {
    async handleTrigger() {
      return 'ok';
    },
  };
  const lifecycle = createLifecycle({
    inbox,
    configStore,
    stateStore,
    taskStorage,
    keyStore,
    triggerManager,
    cancelDelay: (taskId) => delays.push(taskId),
    expressionEngine,
    clock,
    timeZone,
    logger,
    hostEvents: null,
    listHostSessions: null,
    getDispatcher: () => dispatcher,
  });
  await lifecycle.start();

  /** 深拷贝任务配置，便于前后比对。 */
  function snapshotTasks(sessionId) {
    return [...taskStorage.getTaskIterator(sessionId)]
      .map((task) => JSON.parse(JSON.stringify(task.config)))
      .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
  }

  async function flushStores(sessions) {
    await configStore.openScope(null).then((scope) => scope.flush());
    for (const sessionId of sessions) {
      await configStore.openScope(sessionId).then((scope) => scope.flush());
    }
    await stateStore.flush();
  }

  return {
    logger: loggerBox,
    clock,
    configStore,
    stateStore,
    taskStorage,
    expressionEngine,
    triggerManager,
    inbox,
    lifecycle,
    dispatcher,
    delays,
    snapshotTasks,
    flushStores,
    async close() {
      await inbox.flush();
      await inbox.close();
      await lifecycle.close();
      await stateStore.close();
      await configStore.close();
      await taskStorage.close();
    },
  };
}

/**
 * 构造一份合法的 TaskSpec（默认 event 触发）。
 *
 * @param {{
 *   taskId: string,
 *   triggerType?: string,
 *   events?: string[],
 *   name?: string,
 *   filter?: string | null,
 *   actions?: object[],
 *   delayMs?: number | null,
 *   maxPerDay?: number | null,
 *   maxTotal?: number | null,
 *   available?: boolean,
 *   variableName?: string,
 *   atRelativeMs?: number,
 * }} options
 */
export function makeLifecycleSpec(options) {
  const triggerType = options.triggerType ?? 'event';
  const events = options.events ?? ['bench.event'];
  let trigger;
  switch (triggerType) {
    case 'event':
      trigger = { type: 'event', events };
      break;
    case 'variable':
      trigger = { type: 'variable', name: options.variableName ?? 'watched' };
      break;
    case 'after':
      trigger = { type: 'after', delayMs: options.delayMs ?? 60_000 };
      break;
    case 'at':
      trigger = { type: 'at', relativeMs: options.atRelativeMs ?? 60_000 };
      break;
    case 'periodic':
    case 'random':
      trigger = { type: triggerType, intervalMs: 60_000 };
      break;
    case 'cron':
      trigger = { type: 'cron', expression: '* * * * *' };
      break;
    default:
      trigger = { type: triggerType };
      break;
  }
  const spec = {
    taskId: options.taskId,
    trigger,
    events,
    actions: options.actions ?? [],
  };
  if (options.name !== undefined) {
    spec.name = options.name;
  }
  if (options.filter !== undefined && options.filter !== null) {
    spec.filter = options.filter;
  }
  if (options.delayMs !== undefined && options.delayMs !== null) {
    spec.delayMs = options.delayMs;
  }
  if (options.maxPerDay !== undefined && options.maxPerDay !== null) {
    spec.maxPerDay = options.maxPerDay;
  }
  if (options.maxTotal !== undefined && options.maxTotal !== null) {
    spec.maxTotal = options.maxTotal;
  }
  if (options.available !== undefined) {
    spec.available = options.available;
  }
  return spec;
}

/**
 * 真实 B16 + B09 + B14 + B15 全链路（B04/B05/B06 临时目录、假 timer / B10）。
 * 用于“分发进行中并发命令”的串行语义测试。
 *
 * @param {{
 *   root: string,
 *   clock?: FakeClock,
 *   timeZone?: string,
 *   logger?: { logger: object },
 *   triggerManager?: object,
 *   delivery?: { sendPrompt: (sessionId: string | null, prompt: string) => Promise<void> },
 *   maxRounds?: number,
 *   maxQueueSize?: number,
 * }} options
 */
export async function createFullStackHarness(options) {
  const loggerBox = options.logger ?? { logger: silentLogger() };
  const logger = loggerBox.logger;
  const clock = options.clock ?? new FakeClock(T0);
  const timeZone = options.timeZone ?? 'UTC';
  const configStore = createConfigStore({ root: options.root, clock, logger });
  const stateStore = createStateStore({
    root: options.root,
    clock,
    pluginVersion: PLUGIN_VERSION,
    logger,
  });
  const runStore = createRunStore({
    root: options.root,
    clock,
    pluginVersion: PLUGIN_VERSION,
    logger,
  });
  const taskStorage = createTaskStorage({ configStore, stateStore, logger });
  const expressionEngine = createExpressionEngine();
  const poolStore = { draw: () => [] };
  const actionExecutor = createActionExecutor({
    taskStorage,
    poolStore,
    expressionEngine,
    clock,
    timeZone,
    logger,
  });
  const timer = createFakeTimer();
  const inbox = createInbox({ logger, maxQueueSize: options.maxQueueSize ?? 0 });
  const triggerManager = options.triggerManager ?? createFakeTriggerManager();
  const delivery = options.delivery ?? {
    calls: [],
    async sendPrompt(sessionId, prompt) {
      this.calls.push({ sessionId, prompt });
    },
  };

  /** @type {object | undefined} */
  let dispatcher;
  const lifecycle = createLifecycle({
    inbox,
    configStore,
    stateStore,
    taskStorage,
    triggerManager,
    cancelDelay: (taskId) => dispatcher?.cancelDelay(taskId),
    expressionEngine,
    clock,
    timeZone,
    logger,
    hostEvents: null,
    listHostSessions: null,
    getDispatcher: () => dispatcher,
  });
  dispatcher = createDispatcher({
    taskStorage,
    actionExecutor,
    timer,
    stateStore,
    runStore,
    clock,
    sendTrigger: (message) => inbox.post(message),
    deleteTask: (sessionId, taskId) => lifecycle.deleteTask(sessionId, taskId),
    delivery,
    logger,
    ...(options.maxRounds === undefined ? {} : { maxRounds: options.maxRounds }),
  });
  await lifecycle.start();

  return {
    logger: loggerBox,
    clock,
    configStore,
    stateStore,
    runStore,
    taskStorage,
    expressionEngine,
    actionExecutor,
    timer,
    inbox,
    triggerManager,
    lifecycle,
    get dispatcher() {
      return dispatcher;
    },
    delivery,
    async close() {
      await inbox.flush();
      await inbox.close();
      await lifecycle.close();
      await dispatcher.close();
      await stateStore.close();
      await runStore.close();
      await configStore.close();
      await taskStorage.close();
    },
  };
}

/**
 * 用全新的 store 实例重新加载磁盘上的任务，供“磁盘与内存一致”断言。
 *
 * @param {{ root: string, clock: FakeClock, sessions: string[], logger?: object }} options
 * @returns {Promise<Map<string | null, object[]>>}
 */
export async function reloadTasksFromDisk(options) {
  const logger = options.logger ?? silentLogger();
  const configStore = createConfigStore({ root: options.root, clock: options.clock, logger });
  const stateStore = createStateStore({
    root: options.root,
    clock: options.clock,
    pluginVersion: PLUGIN_VERSION,
    logger,
  });
  const taskStorage = createTaskStorage({ configStore, stateStore, logger });
  /** @type {Map<string | null, object[]>} */
  const result = new Map();
  try {
    const diskSessions = await configStore.listSessionIds();
    const sessions = [...new Set([...options.sessions, ...diskSessions])].sort();
    for (const sessionId of [null, ...sessions]) {
      await taskStorage.openScope(sessionId);
      result.set(
        sessionId,
        [...taskStorage.getTaskIterator(sessionId)]
          .map((task) => ({ taskId: task.taskId, config: JSON.parse(JSON.stringify(task.config)) }))
          .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0)),
      );
    }
  } finally {
    await taskStorage.close();
    await stateStore.close();
    await configStore.close();
  }
  return result;
}

/**
 * 创建真实 B02 timer（用于定时器健壮性用例），clock 为 FakeClock。
 */
export function createRealTimer(options = {}) {
  return createTimer({
    clock: options.clock ?? new FakeClock(T0),
    onError: options.onError,
  });
}

// ---------------------------------------------------------------------------
// 临时目录
// ---------------------------------------------------------------------------

/**
 * 建临时目录，并在 fn 结束后递归删除（异常也清理）。
 *
 * @template T
 * @param {string} prefix
 * @param {(root: string) => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export async function withTempRoot(prefix, fn) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `${prefix}-`));
  try {
    return await fn(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 计时 / 内存 / 格式化
// ---------------------------------------------------------------------------

/** 高精度起点（纳秒 BigInt）。 */
export function nowNs() {
  return process.hrtime.bigint();
}

/**
 * @param {bigint} start
 * @returns {number} 毫秒
 */
export function elapsedMs(start) {
  return Number(process.hrtime.bigint() - start) / 1e6;
}

/**
 * 同步计时。
 *
 * @template T
 * @param {() => T} fn
 * @returns {{ value: T, ms: number }}
 */
export function timeSync(fn) {
  const start = nowNs();
  const value = fn();
  return { value, ms: elapsedMs(start) };
}

/**
 * 异步计时。
 *
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<{ value: T, ms: number }>}
 */
export async function timeAsync(fn) {
  const start = nowNs();
  const value = await fn();
  return { value, ms: elapsedMs(start) };
}

/**
 * @param {number} ops
 * @param {number} ms
 */
export function opsPerSecond(ops, ms) {
  return ms <= 0 ? Number.POSITIVE_INFINITY : (ops * 1000) / ms;
}

/** 当前内存快照（字节）。 */
export function memorySnapshot() {
  const usage = process.memoryUsage();
  return {
    rss: usage.rss,
    heapUsed: usage.heapUsed,
    external: usage.external,
  };
}

/** @param {number} bytes */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) {
    return 'n/a';
  }
  const units = ['B', 'KiB', 'MiB', 'GiB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

/** 千分位数字。 */
export function formatNumber(value) {
  if (!Number.isFinite(value)) {
    return 'n/a';
  }
  if (Math.abs(value) >= 1000) {
    return Math.round(value).toLocaleString('en-US');
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/**
 * 简单文本表格（等宽字体友好）。
 *
 * @param {string[]} headers
 * @param {(string | number)[][]} rows
 * @param {{ right?: number[] }} [options] 需要右对齐的列索引
 */
export function formatTable(headers, rows, options = {}) {
  const right = new Set(options.right ?? []);
  const all = [headers, ...rows.map((row) => row.map((cell) => String(cell)))];
  const widths = headers.map((_, index) =>
    Math.max(...all.map((row) => String(row[index] ?? '').length)),
  );
  const line = (row) =>
    row
      .map((cell, index) => {
        const text = String(cell ?? '');
        return right.has(index) ? text.padStart(widths[index]) : text.padEnd(widths[index]);
      })
      .join('  ')
      .trimEnd();
  const separator = widths.map((width) => '-'.repeat(width)).join('  ');
  return [line(headers), separator, ...rows.map(line)].join('\n');
}

/** 运行环境信息。 */
export function environmentInfo() {
  const cpus = os.cpus();
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpuCount: cpus.length,
    cpuModel: cpus[0]?.model ?? 'unknown',
    totalMemory: os.totalmem(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    pid: process.pid,
  };
}

/** 等待微任务 + setImmediate 回调。 */
export function settle() {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * 运行 fn 并收集期间的 unhandledRejection（用于关闭竞态用例）。
 *
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<{ value: T, unhandled: unknown[] }>}
 */
export async function captureUnhandledRejections(fn) {
  /** @type {unknown[]} */
  const unhandled = [];
  const handler = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', handler);
  try {
    const value = await fn();
    await settle();
    await settle();
    return { value, unhandled };
  } finally {
    process.off('unhandledRejection', handler);
  }
}

// ---------------------------------------------------------------------------
// 断言计数
// ---------------------------------------------------------------------------

/** 每条断言都计数，便于汇报“不变式断言数”。 */
export function createAssert() {
  let count = 0;
  return {
    get count() {
      return count;
    },
    ok(value, message) {
      count += 1;
      assert.ok(value, message);
    },
    equal(actual, expected, message) {
      count += 1;
      assert.equal(actual, expected, message);
    },
    notEqual(actual, expected, message) {
      count += 1;
      assert.notEqual(actual, expected, message);
    },
    deepEqual(actual, expected, message) {
      count += 1;
      assert.deepEqual(actual, expected, message);
    },
    throws(fn, matcher, message) {
      count += 1;
      return assert.throws(fn, matcher, message);
    },
    async rejects(fn, matcher, message) {
      count += 1;
      return assert.rejects(fn, matcher, message);
    },
    fail(message) {
      count += 1;
      assert.fail(message);
    },
  };
}

/**
 * 断言错误是 StoreError（name + code），返回该错误。
 *
 * @param {unknown} error
 * @param {string} [expectedCode]
 */
export function assertStoreErrorShape(error, expectedCode) {
  assert.ok(error instanceof Error, '应抛出 Error');
  assert.equal(error.name, 'StoreError', '错误类型应为 StoreError');
  assert.equal(typeof error.code, 'string', 'StoreError.code 必须是字符串');
  if (expectedCode !== undefined) {
    assert.equal(error.code, expectedCode, `错误码应为 ${expectedCode}`);
  }
  return error;
}

export { StoreError, OPT, SLOT, PLUGIN_VERSION, createInbox, createConfigStore, createStateStore, createRunStore };
