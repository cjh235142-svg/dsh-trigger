/**
 * B13 probe-triggers 测试辅助：假时钟、内存 timer / taskStorage、可注入 B03 桩、
 * 记录型 logger、sendTrigger 捕获器、Promise gate。
 *
 * 只用公共接口观察行为，不读取被测模块内部状态；不执行真实命令、不访问网络。
 */

import { createTriggerContext } from '../../src/trigger-core/index.js';
import { createProbeTriggers } from '../../src/trigger-probe/index.js';

/**
 * 记录所有日志调用的 logger。
 *
 * @returns {{
 *   logger: import('../../src/contracts/index.js').Logger,
 *   entries: { level: string, args: unknown[] }[],
 *   errors: () => { level: string, args: unknown[] }[],
 *   warnings: () => { level: string, args: unknown[] }[],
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
    text: (level) =>
      levelEntries(level)
        .map((entry) => entry.args.map((arg) => String(arg)).join(' '))
        .join('\n'),
  };
}

/**
 * 假时钟。
 *
 * @param {number} [start]
 * @returns {{
 *   now: () => number,
 *   setTimeout: () => number,
 *   clearTimeout: () => void,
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
 * 内存 timer 桩。`fire` 按真实定时器语义先移除条目、再同步回调。
 *
 * @returns {object}
 */
export function makeTimer() {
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
      const entry = entries.get(keyOf(taskId, slot));
      if (!entry) {
        const error = new Error(`timer stub: 条目不存在 ${slot}/${taskId}`);
        error.code = 'timer-error';
        throw error;
      }
      entry.at = at;
      entry.callback = callback;
    },

    delete(taskId, slot) {
      calls.push({ op: 'delete', taskId, slot });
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

    /** 按真实定时器语义触发（先移除条目，再同步回调）。 */
    fire(taskId, slot = 'trigger') {
      const key = keyOf(taskId, slot);
      const entry = entries.get(key);
      if (!entry) {
        throw new Error(`timer stub: fire 未知条目 ${slot}/${taskId}`);
      }
      entries.delete(key);
      entry.callback(entry.taskId, entry.slot, entry.at);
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
 * @returns {object}
 */
export function makeTaskStorage() {
  /** @type {Map<string, import('../../src/contracts/index.js').Task>} */
  const tasks = new Map();

  const storage = {
    getTaskById(taskId) {
      return tasks.get(taskId);
    },

    getTaskIterator(sessionId) {
      return [...tasks.values()]
        .filter((task) => task.sessionId === sessionId)
        [Symbol.iterator]();
    },

    listSessions() {
      return [...new Set([...tasks.values()].map((task) => task.sessionId))].filter(
        (sessionId) => sessionId !== null,
      );
    },

    /** 测试辅助：写入/替换任务（模拟 B09 updateTask 生成新版本对象）。 */
    putTask(task) {
      tasks.set(task.taskId, task);
      return storage;
    },

    /** 测试辅助：删除任务。 */
    removeTask(taskId) {
      return tasks.delete(taskId);
    },

    /** 测试辅助：读取当前任务对象。 */
    get(taskId) {
      return tasks.get(taskId);
    },

    allTasks() {
      return [...tasks.values()];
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
 *   name?: string,
 * }} [options]
 * @returns {import('../../src/contracts/index.js').Task}
 */
export function makeTask(options = {}) {
  const {
    taskId = 'task-1',
    sessionId = 'session-1',
    triggerType = 'shell',
    triggerConfig = { kind: triggerType, intervalMs: 5_000 },
    version = 1,
    available = true,
    name,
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
 * Promise gate：测试完全控制 B03 何时 settle。
 *
 * @returns {{
 *   promise: Promise<any>,
 *   resolve: (value: any) => void,
 *   reject: (error: unknown) => void,
 *   settled: () => boolean,
 * }}
 */
export function makeGate() {
  let resolve;
  let reject;
  let settled = false;
  const promise = new Promise((onResolve, onReject) => {
    resolve = (value) => {
      settled = true;
      onResolve(value);
    };
    reject = (error) => {
      settled = true;
      onReject(error);
    };
  });
  return {
    promise,
    resolve,
    reject,
    settled: () => settled,
  };
}

/** 清空微任务队列（等待异步探针 settle 后的续体执行）。 */
export function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * shell 结果样例。
 *
 * @param {object} [overrides]
 * @returns {object}
 */
export function shellResult(overrides = {}) {
  return {
    ok: true,
    exitCode: 0,
    signal: null,
    stdout: '',
    stderr: '',
    truncated: false,
    timedOut: false,
    durationMs: 3,
    sandbox: 'bwrap',
    ...overrides,
  };
}

/**
 * web 结果样例。
 *
 * @param {object} [overrides]
 * @returns {object}
 */
export function webResult(overrides = {}) {
  return {
    ok: true,
    status: 200,
    headers: {},
    body: '',
    truncated: false,
    durationMs: 4,
    finalUrl: 'https://example.com/',
    ...overrides,
  };
}

/**
 * B03 桩：记录请求；每个请求走可替换的 handler（默认成功）。
 *
 * @returns {object}
 */
export function makeSecurity() {
  /** @type {object[]} */
  const shellRequests = [];
  /** @type {object[]} */
  const webRequests = [];
  let shellHandler = async () => shellResult();
  let webHandler = async () => webResult();

  const security = {
    shellRequests,
    webRequests,

    runShell(request) {
      shellRequests.push(request);
      return shellHandler(request);
    },

    fetchUrl(request) {
      webRequests.push(request);
      return webHandler(request);
    },

    setShellHandler(handler) {
      shellHandler = handler;
      return security;
    },

    setWebHandler(handler) {
      webHandler = handler;
      return security;
    },
  };

  return security;
}

/**
 * sendTrigger 捕获器。
 *
 * @returns {((message: object) => void) & { messages: object[] }}
 */
export function makeSendTrigger() {
  /** @type {object[]} */
  const messages = [];
  function sendTrigger(message) {
    messages.push(message);
  }
  sendTrigger.messages = messages;
  return sendTrigger;
}

/**
 * 创建一套完整 harness（真实 B01 引擎 + 真实 createTriggerContext）。
 *
 * @param {{
 *   kind?: 'shell' | 'web',
 *   now?: number,
 *   taskConfig?: object,
 *   taskOptions?: object,
 *   withTask?: boolean,
 *   timeZone?: string,
 *   security?: object,
 *   onProbeFailure?: (task: object, error: unknown, triggerUtcTime: number) => void,
 * }} [options]
 * @returns {object}
 */
export function makeHarness(options = {}) {
  const kind = options.kind ?? 'shell';
  const log = makeLogger();
  const clock = makeClock(options.now ?? 1_000_000);
  const timer = makeTimer();
  const storage = makeTaskStorage();
  const send = makeSendTrigger();
  const security = options.security ?? makeSecurity();

  const triggerList = createProbeTriggers({
    security,
    ...(options.expression === undefined ? {} : { expression: options.expression }),
    ...(options.onProbeFailure === undefined
      ? {}
      : { onProbeFailure: options.onProbeFailure }),
  });
  const trigger = triggerList.find((entry) => entry.getSupportTriggerType().includes(kind));
  const triggers = Object.freeze({
    shell: triggerList.find((entry) => entry.getSupportTriggerType().includes('shell')),
    web: triggerList.find((entry) => entry.getSupportTriggerType().includes('web')),
  });
  const ctx = createTriggerContext({
    timer,
    taskStorage: storage,
    clock,
    logger: log.logger,
    sendTrigger: send,
    timeZone: options.timeZone ?? 'Asia/Shanghai',
  });

  const task = makeTask({
    taskId: options.taskOptions?.taskId ?? 'task-1',
    sessionId: options.taskOptions?.sessionId ?? 'session-1',
    triggerType: kind,
    triggerConfig: options.taskConfig ?? { kind, intervalMs: 5_000 },
    version: options.taskOptions?.version ?? 1,
    available: options.taskOptions?.available ?? true,
    name: options.taskOptions?.name ?? 'my-probe',
  });

  if (options.withTask !== false) {
    storage.putTask(task);
  }

  return {
    kind,
    trigger,
    triggers,
    ctx,
    clock,
    timer,
    storage,
    send,
    log,
    security,
    task,
  };
}

/**
 * 断言是 StoreError('invalid-input')。
 *
 * @param {unknown} error
 * @returns {true}
 */
export function isInvalidConfig(error) {
  return (
    Boolean(error)
    && error.name === 'TriggerCoreError'
    && error.code === 'invalid-config'
  );
}

export function isInvalidInput(error) {
  if (!(error instanceof Error)) {
    throw new Error(`应为 StoreError，实际不是 Error：${String(error)}`);
  }
  if (error.name !== 'StoreError') {
    throw new Error(`应为 StoreError，实际 name=${String(error.name)}`);
  }
  if (error.code !== 'invalid-input') {
    throw new Error(`错误码应为 invalid-input，实际 ${String(error.code)}`);
  }
  return true;
}

/**
 * 把触发消息的 vars Map 取成普通对象（测试断言用）。
 *
 * @param {{ vars?: ReadonlyMap<string, any>, [key: string]: any }} message
 * @returns {Record<string, any>}
 */
export function varsOf(message) {
  return Object.fromEntries(message?.vars ?? new Map());
}

/**
 * 取消息里 `probe.*` / `lastProbe.*` 平铺变量，去掉前缀成 ProbeInfo 形状。
 *
 * @param {{ vars?: ReadonlyMap<string, any>, [key: string]: any }} message
 * @param {string} [prefix]
 * @returns {Record<string, any>}
 */
export function probeOf(message, prefix = 'probe.') {
  const out = {};
  const vars = message?.vars;
  if (!(vars instanceof Map)) {
    return out;
  }
  for (const [name, value] of vars) {
    if (name.startsWith(prefix)) {
      out[name.slice(prefix.length)] = value;
    }
  }
  return out;
}
