/**
 * B10 trigger-core 测试辅助：内存 timer / taskStorage 桩、假时钟、记录型 logger、Trigger 桩。
 *
 * 只在测试里使用；通过公共接口观察行为，不读取被测模块内部状态。
 */

import { createTriggerManager } from '../../src/trigger-core/index.js';

/**
 * 记录所有日志调用的 logger。
 *
 * @returns {{
 *   logger: import('../../src/contracts/index.js').Logger,
 *   entries: { level: string, args: unknown[] }[],
 *   errors: () => { level: string, args: unknown[] }[],
 *   warnings: () => { level: string, args: unknown[] }[],
 *   debugs: () => { level: string, args: unknown[] }[],
 *   infos: () => { level: string, args: unknown[] }[],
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
    infos: () => levelEntries('info'),
    text: (level) =>
      levelEntries(level)
        .map((entry) => entry.args.map((arg) => String(arg)).join(' '))
        .join('\n'),
  };
}

/**
 * 假时钟：now() 可控。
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
 * 内存定时器桩。
 *
 * 记录 insert/delete/hasTask 调用与顺序；`fire` 按真实定时器语义先移除条目再同步回调。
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

    getNextAt(taskId, slot) {
      calls.push({ op: 'getNextAt', taskId, slot });
      return entries.get(keyOf(taskId, slot))?.at ?? null;
    },

    arm() {},
    close() {},

    /** 测试辅助：条目是否存在。 */
    has(taskId, slot = 'trigger') {
      return entries.has(keyOf(taskId, slot));
    },

    /** 测试辅助：读取条目（不存在返回 undefined）。 */
    get(taskId, slot = 'trigger') {
      return entries.get(keyOf(taskId, slot));
    },

    /** 测试辅助：条目数量。 */
    size() {
      return entries.size;
    },

    /** 测试辅助：按真实定时器语义触发（先移除条目，再同步回调）。 */
    fire(taskId, slot = 'trigger') {
      const key = keyOf(taskId, slot);
      const entry = entries.get(key);
      if (!entry) {
        throw new Error(`timer stub: fire 未知条目 ${slot}/${taskId}`);
      }
      entries.delete(key);
      entry.callback(entry.taskId, entry.slot, entry.at);
    },

    /** 测试辅助：操作序列。 */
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
 * @param {{
 *   scopes?: Map<string | null, object[]>,
 *   listSessionsError?: Error | null,
 *   getByIdError?: Error | null,
 *   iteratorErrors?: Map<string, Error>,
 *   onGetTaskById?: (taskId: string) => void,
 *   onGetTaskIterator?: (sessionId: string | null) => void,
 *   onListSessions?: () => void,
 * }} [options]
 * @returns {object}
 */
export function makeTaskStorage(options = {}) {
  const scopes = options.scopes ?? new Map();
  const iteratorErrors = options.iteratorErrors ?? new Map();
  /** @type {{ op: string, taskId?: string, sessionId?: string | null }[]} */
  const calls = [];
  const keyOf = (sessionId) => (sessionId === null ? 'global' : `session:${sessionId}`);
  const tasksFor = (sessionId) => scopes.get(sessionId) ?? [];
  const allTasks = () => [...scopes.values()].flat();

  const storage = {
    scopes,
    calls,

    getTask(sessionId, taskId) {
      calls.push({ op: 'getTask', taskId, sessionId });
      return tasksFor(sessionId).find((task) => task.taskId === taskId);
    },

    getTaskById(taskId) {
      calls.push({ op: 'getTaskById', taskId });
      options.onGetTaskById?.(taskId);
      if (options.getByIdError) {
        throw options.getByIdError;
      }
      return allTasks().find((task) => task.taskId === taskId);
    },

    getTaskIterator(sessionId) {
      calls.push({ op: 'getTaskIterator', sessionId });
      options.onGetTaskIterator?.(sessionId);
      const error = iteratorErrors.get(keyOf(sessionId));
      if (error) {
        throw error;
      }
      // 快照语义：迭代期间的变更不影响本轮。
      return [...tasksFor(sessionId)][Symbol.iterator]();
    },

    listSessions() {
      calls.push({ op: 'listSessions' });
      options.onListSessions?.();
      if (options.listSessionsError) {
        throw options.listSessionsError;
      }
      return [...scopes.keys()].filter((sessionId) => sessionId !== null);
    },

    /** 测试辅助：覆盖某个作用域的任务数组。 */
    setTasks(sessionId, tasks) {
      scopes.set(sessionId, [...tasks]);
      return storage;
    },

    /** 测试辅助：按 taskId 全表替换（模拟 updateTask 后的新 Task 对象）。 */
    putTask(task) {
      for (const list of scopes.values()) {
        const index = list.findIndex((entry) => entry.taskId === task.taskId);
        if (index !== -1) {
          list.splice(index, 1);
        }
      }
      if (!scopes.has(task.sessionId)) {
        scopes.set(task.sessionId, []);
      }
      scopes.get(task.sessionId).push(task);
      return storage;
    },

    /** 测试辅助：按 taskId 删除（模拟 B09 deleteTask）。 */
    removeTask(taskId) {
      for (const list of scopes.values()) {
        const index = list.findIndex((entry) => entry.taskId === taskId);
        if (index !== -1) {
          list.splice(index, 1);
          return true;
        }
      }
      return false;
    },

    /** 测试辅助：当前全部任务。 */
    allTasks,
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
 *   name?: string,
 *   configOverrides?: object,
 * }} [options]
 * @returns {import('../../src/contracts/index.js').Task}
 */
export function makeTask(options = {}) {
  const {
    taskId = 'task-1',
    sessionId = null,
    triggerType = 'at',
    triggerConfig = { kind: triggerType },
    version = 1,
    available = true,
    name,
    configOverrides = {},
  } = options;

  const config = Object.freeze({
    taskId,
    ...(name === undefined ? {} : { name }),
    available,
    triggerType,
    triggerConfig,
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
    ...configOverrides,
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
 * 构造 Trigger 桩。默认记录全部调用；行为可用 onXxx / xError 覆盖。
 *
 * @param {{
 *   types?: string[],
 *   typesError?: Error | null,
 *   validateError?: Error | null,
 *   listenError?: Error | null,
 *   removeError?: Error | null,
 *   singleShot?: boolean | ((task: object) => boolean),
 *   nextAtValue?: number | null,
 *   onValidate?: (config: object) => void,
 *   onListen?: (ctx: object, task: object) => void,
 *   onRemove?: (ctx: object, task: object) => void,
 * }} [options]
 * @returns {object}
 */
export function makeTrigger(options = {}) {
  const {
    types = ['at'],
    typesError = null,
    validateError = null,
    listenError = null,
    removeError = null,
    singleShot = false,
    nextAtValue = null,
    onValidate = null,
    onListen = null,
    onRemove = null,
  } = options;

  const calls = {
    order: [],
    getSupportTriggerType: [],
    validateConfig: [],
    listen: [],
    remove: [],
    isSingleShot: [],
    nextAt: [],
  };

  return {
    calls,

    getSupportTriggerType() {
      calls.order.push('getSupportTriggerType');
      calls.getSupportTriggerType.push(undefined);
      if (typesError) {
        throw typesError;
      }
      return types;
    },

    validateConfig(config) {
      calls.order.push('validateConfig');
      calls.validateConfig.push(config);
      if (onValidate) {
        return onValidate(config);
      }
      if (validateError) {
        throw validateError;
      }
    },

    isSingleShot(task) {
      calls.order.push('isSingleShot');
      calls.isSingleShot.push(task);
      return typeof singleShot === 'function' ? singleShot(task) : singleShot;
    },

    listen(ctx, task) {
      calls.order.push('listen');
      calls.listen.push({ ctx, task });
      if (onListen) {
        return onListen(ctx, task);
      }
      if (listenError) {
        throw listenError;
      }
    },

    remove(ctx, task) {
      calls.order.push('remove');
      calls.remove.push({ ctx, task });
      if (onRemove) {
        return onRemove(ctx, task);
      }
      if (removeError) {
        throw removeError;
      }
    },

    nextAt(ctx, task) {
      calls.order.push('nextAt');
      calls.nextAt.push({ ctx, task });
      return nextAtValue;
    },
  };
}

/**
 * sendTrigger 桩：记录消息；可切换为抛错模拟队列满/关闭。
 *
 * @param {{ error?: Error | null, onSend?: (message: object) => void }} [options]
 * @returns {((message: object) => void) & { messages: object[], failWith: (error: Error | null) => void }}
 */
export function makeSendTrigger(options = {}) {
  const messages = [];
  let failure = options.error ?? null;

  function sendTrigger(message) {
    options.onSend?.(message);
    if (failure) {
      throw failure;
    }
    messages.push(message);
  }

  sendTrigger.messages = messages;
  sendTrigger.failWith = (error) => {
    failure = error;
  };
  return sendTrigger;
}

/**
 * 创建 manager 与一套默认桩。
 *
 * @param {{
 *   timer?: object,
 *   taskStorage?: object,
 *   clock?: object,
 *   sendTrigger?: Function,
 *   logger?: object,
 *   random?: () => number,
 *   timeZone?: string,
 * }} [deps]
 */
export function makeManager(deps = {}) {
  const log = makeLogger();
  const timer = deps.timer ?? makeTimer();
  const taskStorage = deps.taskStorage ?? makeTaskStorage();
  const clock = deps.clock ?? makeClock();
  const sendTrigger = deps.sendTrigger ?? makeSendTrigger();
  const manager = createTriggerManager({
    timer,
    taskStorage,
    clock,
    random: deps.random ?? (() => 0.25),
    timeZone: deps.timeZone ?? 'Asia/Shanghai',
    logger: deps.logger ?? log.logger,
    sendTrigger,
  });
  return { manager, timer, taskStorage, clock, sendTrigger, log };
}

/**
 * 断言是 TriggerCoreError 且 code 匹配。
 *
 * @param {unknown} error
 * @param {string} code
 * @returns {true}
 */
export function isTriggerCoreError(error, code) {
  assertTriggerCoreError(error, code);
  return true;
}

/**
 * 不做断言的检查版本（供 assert.throws predicate 使用）。
 *
 * @param {unknown} error
 * @param {string} code
 */
function assertTriggerCoreError(error, code) {
  if (!(error instanceof Error)) {
    throw new Error(`应为 TriggerCoreError，实际不是 Error：${String(error)}`);
  }
  if (error.name !== 'TriggerCoreError') {
    throw new Error(`应为 TriggerCoreError，实际 name=${String(error.name)}`);
  }
  if (error.code !== code) {
    throw new Error(`错误码应为 ${code}，实际 ${String(error.code)}`);
  }
}
