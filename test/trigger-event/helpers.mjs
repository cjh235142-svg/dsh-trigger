/**
 * B12 trigger-event 测试辅助：记录型 timer / logger / sendTrigger、假时钟、内存 taskStorage、Task 构造。
 *
 * 只在测试里使用；通过公共接口观察行为，不读取被测模块内部状态。
 */

/**
 * 记录所有日志调用的 logger。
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
 * 假时钟：now() 可控。
 *
 * @param {number} [start]
 */
export function makeClock(start = 1_700_000_000_000) {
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
 * 记录型 timer 桩：任何方法被调用都会记入 calls（B12 不应调用 timer）。
 *
 * @returns {{
 *   calls: { op: string, args: unknown[] }[],
 *   count: () => number,
 *   ops: () => string[],
 *   insert: Function,
 *   update: Function,
 *   delete: Function,
 *   hasTask: Function,
 *   arm: Function,
 *   close: Function,
 * }}
 */
export function makeTimer() {
  /** @type {{ op: string, args: unknown[] }[]} */
  const calls = [];
  const record = (op) =>
    (...args) => {
      calls.push({ op, args });
    };
  const unimplemented = (op) =>
    (...args) => {
      calls.push({ op, args });
      throw new Error(`timer stub: ${op} 不应被 B12 调用`);
    };

  return {
    calls,
    count: () => calls.length,
    ops: () => calls.map((call) => call.op),
    insert: unimplemented('insert'),
    update: unimplemented('update'),
    delete: unimplemented('delete'),
    hasTask: unimplemented('hasTask'),
    arm: record('arm'),
    close: record('close'),
  };
}

/**
 * 记录型 taskStorage 桩：B12 的 listen/remove 不应查询任务表；
 * `scopes` 供 B10 manager 的 listenAll 集成测试使用。
 *
 * @returns {{
 *   scopes: Map<string | null, object[]>,
 *   calls: { op: string, args: unknown[] }[],
 *   count: () => number,
 *   getTaskById: Function,
 *   getTaskIterator: Function,
 *   listSessions: Function,
 * }}
 */
export function makeTaskStorage() {
  /** @type {Map<string | null, object[]>} */
  const scopes = new Map();
  /** @type {{ op: string, args: unknown[] }[]} */
  const calls = [];
  const record = (op) =>
    (...args) => {
      calls.push({ op, args });
    };
  return {
    scopes,
    calls,
    count: () => calls.length,
    getTaskById(taskId) {
      record('getTaskById')(taskId);
      return [...scopes.values()].flat().find((task) => task.taskId === taskId);
    },
    getTaskIterator(sessionId) {
      record('getTaskIterator')(sessionId);
      return [...(scopes.get(sessionId) ?? [])][Symbol.iterator]();
    },
    listSessions() {
      record('listSessions')();
      return [...scopes.keys()].filter((sessionId) => sessionId !== null);
    },
  };
}

/**
 * sendTrigger 桩：记录投递的消息；可切换为抛错。
 *
 * @param {{ error?: Error | null }} [options]
 * @returns {((message: object) => void) & { messages: object[], failWith: (error: Error | null) => void }}
 */
export function makeSendTrigger(options = {}) {
  /** @type {object[]} */
  const messages = [];
  let failure = options.error ?? null;

  function sendTrigger(message) {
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
 * 构造完整 TriggerContext 形状的依赖集合（只用于直接调用 listen/remove/nextAt）。
 *
 * @param {{
 *   timer?: object,
 *   taskStorage?: object,
 *   clock?: object,
 *   logger?: object,
 *   sendTrigger?: Function,
 * }} [deps]
 */
export function makeContext(deps = {}) {
  const log = deps.logger ? { logger: deps.logger } : makeLogger();
  return {
    timer: deps.timer ?? makeTimer(),
    taskStorage: deps.taskStorage ?? makeTaskStorage(),
    clock: deps.clock ?? makeClock(),
    random: () => 0.5,
    logger: log.logger,
    sendTrigger: deps.sendTrigger ?? makeSendTrigger(),
  };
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
    sessionId = null,
    triggerType = 'event',
    triggerConfig = { kind: triggerType },
    version = 1,
    available = true,
    triggerEvents = [],
  } = options;

  const config = Object.freeze({
    taskId,
    available,
    triggerType,
    triggerConfig,
    triggerEvents, 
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
 * 断言错误是 TriggerCoreError 且 code 匹配（供 assert.throws predicate 使用）。
 *
 * @param {unknown} error
 * @param {string} code
 * @returns {true}
 */
export function isTriggerError(error, code) {
  if (!(error instanceof Error)) {
    throw new Error(`应为 TriggerCoreError，实际不是 Error：${String(error)}`);
  }
  if (error.name !== 'TriggerCoreError') {
    throw new Error(`应为 TriggerCoreError，实际 name=${String(error.name)}`);
  }
  if (error.code !== code) {
    throw new Error(`错误码应为 ${code}，实际 ${String(error.code)}`);
  }
  return true;
}
