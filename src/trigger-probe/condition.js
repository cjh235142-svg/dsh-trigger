/**
 * B13 探针条件：B01 filter 表达式的编译缓存与求值上下文。
 *
 * 上下文只暴露探针构造的触发期 vars（`probe.*` / `lastProbe.*`）、任务字段
 * （taskId/taskName）与本次 `time.*` 快照；其余名字一律 None
 * （undefined → B01 归一化为 null）。不访问 session/global 变量。
 */

import { TIME_SNAPSHOT_FIELDS } from '../core/snapshot.js';

const TIME_FIELD_SET = new Set(TIME_SNAPSHOT_FIELDS);
const TIME_PREFIX = 'time.';

/**
 * @param {unknown} value
 * @returns {import('../contracts/index.js').VarValue | undefined}
 */
function asVarValue(value) {
  if (value === undefined) {
    return null;
  }
  if (value === null) {
    return null;
  }
  if (typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return null;
}

/**
 * 用 B01 编译条件表达式（filter 模式）。
 *
 * 编译失败原样抛 B01 的 ExpressionError，由调用方决定包装/兜底。
 *
 * @param {{ compile: (source: string, options?: { mode?: 'filter' }) => object }} expressionEngine
 * @param {string} source
 * @returns {object}
 */
export function compileCondition(expressionEngine, source) {
  return expressionEngine.compile(source, { mode: 'filter' });
}

/**
 * 条件缓存：key = (taskId, taskVersion, condition)。
 *
 * 编译失败也写入缓存（program=null），避免每轮重复编译；日志由调用方按
 * `failedLogged` 只打一次。
 *
 * @param {{ compile: (source: string, options?: { mode?: 'filter' }) => object }} expressionEngine
 * @returns {{
 *   get: (taskId: string, version: number, source: string) => object,
 *   delete: (taskId: string) => void,
 *   clear: () => void,
 *   size: () => number,
 * }}
 */
export function createConditionCache(expressionEngine) {
  /** @type {Map<string, { version: number, source: string, program: object | null, compileError: unknown, failedLogged: boolean }>} */
  const cache = new Map();

  return {
    /**
     * @param {string} taskId
     * @param {number} version
     * @param {string} source
     * @returns {{ version: number, source: string, program: object | null, compileError: unknown, failedLogged: boolean }}
     */
    get(taskId, version, source) {
      const existing = cache.get(taskId);
      if (
        existing !== undefined &&
        existing.version === version &&
        existing.source === source
      ) {
        return existing;
      }

      /** @type {{ version: number, source: string, program: object | null, compileError: unknown, failedLogged: boolean }} */
      const entry = {
        version,
        source,
        program: null,
        compileError: null,
        failedLogged: false,
      };
      try {
        entry.program = compileCondition(expressionEngine, source);
      } catch (error) {
        entry.program = null;
        entry.compileError = error;
      }
      cache.set(taskId, entry);
      return entry;
    },

    delete(taskId) {
      cache.delete(taskId);
    },

  };
}

/**
 * 构造 B01 求值上下文（只读）。
 *
 * 读取顺序：vars（probe.* / lastProbe.*）→ taskId/taskName → time.* → None。
 * vars 里没有的 `probe.<field>` / `lastProbe.<field>` 自然落到 None。
 *
 * @param {{
 *   vars?: ReadonlyMap<string, import('../contracts/index.js').VarValue> | null,
 *   task: import('../contracts/index.js').Task,
 *   timeSnapshot?: Readonly<object> | null,
 * }} options
 * @returns {{ getVar: (name: string) => import('../contracts/index.js').VarValue | undefined }}
 */
export function createConditionContext(options = {}) {
  const { vars, task, timeSnapshot } = options;
  const snapshot = timeSnapshot ?? null;

  return {
    /**
     * @param {string} name
     * @returns {import('../contracts/index.js').VarValue | undefined}
     */
    getVar(name) {
      if (typeof name !== 'string' || name.length === 0) {
        return undefined;
      }

      if (vars !== undefined && vars !== null && vars.has(name)) {
        return asVarValue(vars.get(name));
      }

      if (name.startsWith(TIME_PREFIX)) {
        const field = name.slice(TIME_PREFIX.length);
        if (!TIME_FIELD_SET.has(field) || snapshot === null) {
          return null;
        }
        return asVarValue(snapshot[field]);
      }

      switch (name) {
        case 'taskId':
          return typeof task?.taskId === 'string' ? task.taskId : null;
        case 'taskName':
          return asVarValue(task?.config?.name);
        default:
          return undefined;
      }
    },
  };
}

/**
 * 默认条件：探针正常结束（shell exit 0 / web 2xx，均未超时）。
 *
 * @param {import('../contracts/index.js').ProbeInfo} probe
 * @returns {boolean}
 */
export function defaultConditionMet(probe) {
  return probe?.ok === true;
}
