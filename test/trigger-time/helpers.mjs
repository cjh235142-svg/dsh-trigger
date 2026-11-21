/**
 * B11 trigger-time 测试辅助：假时钟、内存 timer / taskStorage 桩、记录型 logger。
 *
 * 约定与 test/trigger-core/helpers.mjs 一致：
 * - timer 桩按真实定时器语义，fire 时先移除条目再同步回调；
 * - taskStorage 只实现 TriggerContext 需要的读接口；
 * - 所有观察都走公开接口/桩的调用记录，不读取被测模块内部状态。
 */

import { createTriggerContext } from '../../src/trigger-core/index.js';

/**
 * 记录全部日志调用的 logger。
 *
 * @returns {{
 *   logger: import('../../src/contracts/index.js').Logger,
 *   entries: { level: string, args: unknown[] }[],
 *   errors: () => { level: string, args: unknown[] }[],
 *   warnings: () => { level: string, args: unknown[] }[],
 *   debugs: () => { level: string, args: unknown[] }[],
 *   text: (level: string) => string,
 * }}
 */
export function makeLogger() {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = [];
  const record = (level) => (...args) => entries.push({ level, args });
  const levelEntries = (level) => entries.filter((entry) => entry.level === level);
  return {
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
    entries,
    errors: () => levelEntries('error'),
    warnings: () => levelEntries('warn'),
    debugs: () => levelEntries('debug'),
    text: (level) =>
      levelEntries(level)
        .map((entry) => entry.args.map((arg) => String(arg)).join(' '))
        .join('\n'),
  };
}

/**
 * 假时钟：now() 可控，不真正排 setTimeout。
 *
 * @param {number} [start]
 * @returns {{
 *   now: () => number,
 *   setTimeout: (callback: () => void, delayMs: number) => number,
 *   clearTimeout: (handle: unknown) => void,
 *   set: (value: number) => number,
 *   advance: (ms: number) => number,
 * }}
 */
export function makeClock(start = 1_000_000) {
  let current = start;
  return {
    now: () => current,
    setTimeout: () => 0,
    clearTimeout: () => {},
    set: (value) => {
      current = value;
      return current;
    },
    advance: (ms) => {
      current += ms;
      return current;
    },
  };
}

/**
 * 内存定时器桩：记录 insert/delete/hasTask 调用，手动 fire。
 *
 * @param {{
 *   onInsert?: (info: { taskId: string, slot: string, at: number }) => void,
 *   onDelete?: (info: { taskId: string, slot: string }) => void,
 *   onHasTask?: (info: { taskId: string, slot: string }) => void,
 * }} [hooks]
 * @returns {object}
 */
export function makeTimer(hooks = {}) {
  /** @type {Map<string, { taskId: string, slot: string, at: number, callback: Function }>} */
  const entries = new Map();
  /** @type {{ op: string, taskId: string, slot: string, at?: number }[]} */
  const calls = [];
  const keyOf = (taskId, slot) => `${slot}:${taskId}`;

  return {
    entries,
    calls,

    insert(taskId, slot, at, callback) {
      calls.push({ op: 'insert', taskId, slot, at });
      hooks.onInsert?.({ taskId, slot, at });
      const key = keyOf(taskId, slot);
      if (entries.has(key)) {
        const error = new Error(`timer stub: 条目已存在 ${slot}/${taskId}`);
        error.code = 'timer-error';
        throw error;
      }
      entries.set(key, { taskId, slot, at, callback });
    },

    update(taskId, slot, at, callback) {
      calls.push({ op: 'update', taskId, slot, at });
      const key = keyOf(taskId, slot);
      const entry = entries.get(key);
      if (!entry) {
        const error = new Error(`timer stub: 条目不存在 ${slot}/${taskId}`);
        error.code = 'timer-error';
        throw error;
      }
      entries.set(key, { taskId, slot, at, callback });
    },

    delete(taskId, slot) {
      calls.push({ op: 'delete', taskId, slot });
      hooks.onDelete?.({ taskId, slot });
      const key = keyOf(taskId, slot);
      if (!entries.has(key)) {
        const error = new Error(`timer stub: 条目不存在 ${slot}/${taskId}`);
        error.code = 'timer-error';
        throw error;
      }
      entries.delete(key);
    },

    hasTask(taskId, slot) {
      calls.push({ op: 'hasTask', taskId, slot });
      hooks.onHasTask?.({ taskId, slot });
      return entries.has(keyOf(taskId, slot));
    },

    arm() {},
    close() {},

    has(taskId, slot = 'trigger') {
      return entries.has(keyOf(taskId, slot));
    },

    get(taskId, slot = 'trigger') {
      return entries.get(keyOf(taskId, slot));
    },

    size() {
      return entries.size;
    },

    /** 按真实定时器语义触发：先移除条目，再同步回调。 */
    fire(taskId, slot = 'trigger') {
      const key = keyOf(taskId, slot);
      const entry = entries.get(key);
      if (!entry) {
        throw new Error(`timer stub: fire 未知条目 ${slot}/${taskId}`);
      }
      entries.delete(key);
      entry.callback(entry.taskId, entry.slot, entry.at);
    },

    ops() {
      return calls.map((call) => call.op);
    },

    inserts() {
      return calls.filter((call) => call.op === 'insert');
    },

    deletes() {
      return calls.filter((call) => call.op === 'delete');
    },
  };
}

/**
 * 内存 taskStorage 桩。
 *
 * @param {{ getByIdError?: Error | null }} [options]
 * @returns {object}
 */
export function makeTaskStorage(options = {}) {
  /** @type {Map<string, object>} taskId → Task */
  const tasks = new Map();
  /** @type {{ op: string, taskId?: string }[]} */
  const calls = [];

  const storage = {
    tasks,
    calls,

    getTaskById(taskId) {
      calls.push({ op: 'getTaskById', taskId });
      if (options.getByIdError) {
        throw options.getByIdError;
      }
      return tasks.get(taskId);
    },

    getTaskIterator() {
      return [...tasks.values()][Symbol.iterator]();
    },

    listSessions() {
      return [];
    },

    putTask(task) {
      tasks.set(task.taskId, task);
      return storage;
    },

    removeTask(taskId) {
      return tasks.delete(taskId);
    },
  };

  return storage;
}

/**
 * 构造不可变 Task（形状符合 contracts.Task）。
 *
 * @param {{
 *   taskId?: string,
 *   sessionId?: string | null,
 *   triggerType?: string,
 *   triggerConfig?: object,
 *   version?: number,
 *   available?: boolean,
 * }} [options]
 * @returns {import('../../src/contracts/index.js').Task}
 */
export function makeTask(options = {}) {
  const {
    taskId = 'task-1',
    sessionId = 'session-1',
    triggerType = 'at',
    triggerConfig = { kind: triggerType },
    version = 1,
    available = true,
  } = options;

  const config = Object.freeze({
    taskId,
    available,
    triggerType,
    triggerConfig,
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
  });

  return Object.freeze({
    taskId,
    sessionId,
    config,
    version,
    compiled: Object.freeze({}),
    available,
  });
}

/**
 * sendTrigger 桩：记录消息；onSend 用于观察发送瞬间的状态。
 *
 * @param {{ onSend?: (message: object) => void }} [options]
 * @returns {((message: object) => void) & { messages: object[] }}
 */
export function makeSendTrigger(options = {}) {
  const messages = [];
  function sendTrigger(message) {
    messages.push(message);
    options.onSend?.(message);
  }
  sendTrigger.messages = messages;
  return sendTrigger;
}

/**
 * 创建一套默认依赖与 TriggerContext。
 *
 * @param {{
 *   now?: number,
 *   timeZone?: string,
 *   random?: () => number,
 *   logger?: import('../../src/contracts/index.js').Logger,
 *   timer?: object,
 *   taskStorage?: object,
 *   sendTrigger?: Function,
 *   clock?: object,
 * }} [overrides]
 * @returns {{
 *   ctx: import('../../src/contracts/index.js').TriggerContext,
 *   clock: ReturnType<typeof makeClock>,
 *   timer: ReturnType<typeof makeTimer>,
 *   taskStorage: ReturnType<typeof makeTaskStorage>,
 *   sendTrigger: ReturnType<typeof makeSendTrigger>,
 *   log: ReturnType<typeof makeLogger>,
 * }}
 */
export function makeHarness(overrides = {}) {
  const log = makeLogger();
  const clock = overrides.clock ?? makeClock(overrides.now ?? Date.UTC(2026, 0, 1, 0, 0, 0));
  const timer = overrides.timer ?? makeTimer();
  const taskStorage = overrides.taskStorage ?? makeTaskStorage();
  const sendTrigger = overrides.sendTrigger ?? makeSendTrigger();
  const ctx = createTriggerContext({
    timer,
    taskStorage,
    clock,
    random: overrides.random ?? (() => 0.5),
    timeZone: overrides.timeZone ?? 'UTC',
    logger: overrides.logger ?? log.logger,
    sendTrigger,
  });
  return { ctx, clock, timer, taskStorage, sendTrigger, log };
}

/**
 * 断言抛 StoreError('invalid-input')。
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isInvalidConfigTriggerError(error) {
  return (
    Boolean(error)
    && error.name === 'TriggerCoreError'
    && error.code === 'invalid-config'
  );
}
