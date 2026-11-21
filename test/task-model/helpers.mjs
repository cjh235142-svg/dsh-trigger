/**
 * B09 task-model 测试辅助：内存 configStore / stateStore 桩、记录型 logger、配置与状态构造。
 *
 * 只在测试里使用；不 import 被测模块的实现细节，保证测试走公共接口。
 */

/**
 * 记录所有日志调用的 logger。
 */
export function makeLogger() {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = [];
  const record = (level) => (...args) => entries.push({ level, args });
  return {
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
    entries,
    errors: () => entries.filter((entry) => entry.level === 'error'),
    warnings: () => entries.filter((entry) => entry.level === 'warn'),
  };
}

/**
 * @param {string | null} sessionId
 */
export function scopeKey(sessionId) {
  return sessionId === null ? 'global' : `session:${sessionId}`;
}

/**
 * 内存配置存储桩。
 *
 * `seeds`: Map<sessionId|null, config[]>；`failQueue`: Map<key, Error[]>，每次 open 消费一个。
 *
 * @param {{ seeds?: Map<string | null, object[]>, failQueue?: Map<string, Error[]> }} [options]
 */
export function makeConfigStore({ seeds = new Map(), failQueue = new Map() } = {}) {
  /** @type {(string | null)[]} */
  const opens = [];
  /** @type {Map<string, object>} */
  const scopes = new Map();

  /**
   * @param {string | null} sessionId
   * @param {object[]} tasks
   */
  function buildScope(sessionId, tasks) {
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
      async insertTask() {
        throw new Error('configStore stub: insertTask 未实现');
      },
      async updateTask() {
        throw new Error('configStore stub: updateTask 未实现');
      },
      async deleteTask() {
        throw new Error('configStore stub: deleteTask 未实现');
      },
      async flush() {},
    });
  }

  return {
    opens,
    async openScope(sessionId) {
      opens.push(sessionId);
      const key = scopeKey(sessionId);
      const queued = failQueue.get(key);
      if (queued && queued.length > 0) {
        throw queued.shift();
      }
      let scope = scopes.get(key);
      if (!scope) {
        scope = buildScope(sessionId, seeds.get(sessionId) ?? []);
        scopes.set(key, scope);
      }
      return scope;
    },
    async listSessionIds() {
      return [...scopes.keys()]
        .filter((key) => key !== 'global')
        .map((key) => key.slice('session:'.length));
    },
    async deleteSession() {},
    async close() {},
  };
}

/**
 * 内存状态存储桩。
 *
 * `states`: Map<sessionId|null, Map<taskId, state>>；`failQueue` 同 configStore 桩。
 *
 * @param {{ states?: Map<string | null, Map<string, object>>, failQueue?: Map<string, Error[]> }} [options]
 */
export function makeStateStore({ states = new Map(), failQueue = new Map() } = {}) {
  /** @type {(string | null)[]} */
  const opens = [];
  /** @type {Map<string, object>} */
  const scopes = new Map();

  /**
   * @param {string | null} sessionId
   * @param {Map<string, object>} entries
   */
  function buildScope(sessionId, entries) {
    return Object.freeze({
      sessionId,
      getState(taskId) {
        return entries.get(taskId);
      },
      listStates() {
        return Object.freeze(
          [...entries].map(([taskId, state]) => Object.freeze({ taskId, state })),
        );
      },
      async setState(taskId, state) {
        entries.set(taskId, Object.freeze({ ...state }));
      },
      async deleteTask(taskId) {
        entries.delete(taskId);
      },
      async flush() {},
    });
  }

  return {
    opens,
    async openScope(sessionId) {
      opens.push(sessionId);
      const key = scopeKey(sessionId);
      const queued = failQueue.get(key);
      if (queued && queued.length > 0) {
        throw queued.shift();
      }
      let scope = scopes.get(key);
      if (!scope) {
        scope = buildScope(sessionId, states.get(sessionId) ?? new Map());
        scopes.set(key, scope);
      }
      return scope;
    },
    async flush() {},
    async close() {},
  };
}

/**
 * 构造合法任务配置；`overrides` 覆盖顶层字段（用于构造非法配置）。
 *
 * @param {Record<string, unknown>} [overrides]
 */
export function makeConfig(overrides = {}) {
  return {
    taskId: 'task-a',
    triggerType: 'manual',
    triggerConfig: {},
    triggerEvents: [],
    ...overrides,
  };
}

/**
 * 构造任务状态。
 *
 * @param {Record<string, unknown>} [overrides]
 */
export function makeState(overrides = {}) {
  return Object.freeze({
    executedToday: 0,
    executedTotal: 0,
    lastActionTime: null,
    ...overrides,
  });
}

/**
 * 只实现 now() 的假时钟（B04/B05 契约里实际用到的部分）。
 *
 * @param {number} [start]
 */
export function makeClock(start = 1_763_730_000_000) {
  let value = start;
  return {
    now: () => value,
    set(next) {
      value = next;
    },
    advance(ms) {
      value += ms;
      return value;
    },
  };
}
