/**
 * B13 probe-triggers：shell / web 轮询触发器。
 *
 * 设计要点（触发器设计 §7）：
 * - 异步执行：定时回调里发起 B03 探针，**Promise settle 后才 rearm**；
 *   执行期间 timer 的 trigger 槽为空，同一任务最多一个探针在飞（单飞）。
 * - per-task epoch：listen/remove 递增；await 返回后校验存在性/available/
 *   version/epoch，任一不符就丢弃结果（不发送、不 rearm）。
 * - 命中后默认继续轮询；burst 窗口内用更短间隔，窗口每次命中刷新；
 *   `once=true` 命中后不 rearm（消息 isSingleTask=true，由 B15 删除任务）。
 * - 探针失败/超时只 log + rearm，不发送。
 *
 * 本模块不直接摸 timer/taskStorage：排期走 B10 `scheduleGuarded`，
 * 消息走 B10 `buildTriggerMessage`。
 */

import { StoreError } from '../core/errors.js';
import { TriggerCoreError } from '../trigger-core/errors.js';
import { clampTimeout } from '../security/limits.js';
import { compile, evaluate } from '../expression/index.js';
import { describeExpressionError } from '../expression/errors.js';
import { resolveTimeSnapshot } from '../core/snapshot.js';
import { SLOT } from '../contracts/index.js';
import { buildTriggerMessage, scheduleGuarded } from '../trigger-core/index.js';
import {
  createConditionCache,
  createConditionContext,
  defaultConditionMet,
} from './condition.js';
import { normalizeProbe, probeToVars } from './normalize.js';
import {
  SHELL_TRIGGER_TYPE,
  checkShellRunnable,
  executeShellProbe,
  validateShellFields,
} from './shell.js';
import {
  WEB_TRIGGER_TYPE,
  checkWebRunnable,
  executeWebProbe,
  validateWebFields,
} from './web.js';

const MIN_INTERVAL_MS = 1_000;
const MAX_INTERVAL_MS = 24 * 60 * 60 * 1_000;
const DEFAULT_INTERVAL_MS = 60_000;
const MIN_BURST_INTERVAL_MS = 1_000;
const DEFAULT_BURST_WINDOW_MS = 5 * 60 * 1_000;

const SHELL_FIELDS = Object.freeze([
  'kind',
  'command',
  'cwd',
  'intervalMs',
  'timeoutMs',
  'condition',
  'once',
  'burst',
]);
const WEB_FIELDS = Object.freeze([
  'kind',
  'url',
  'intervalMs',
  'timeoutMs',
  'maxBytes',
  'condition',
  'once',
  'burst',
]);
const BURST_FIELDS = Object.freeze(['intervalMs', 'windowMs']);

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {string} message
 * @param {unknown} [cause]
 * @returns {TriggerCoreError}
 */
function invalidConfig(message, cause) {
  return new TriggerCoreError('invalid-config', message, cause === undefined ? {} : { cause });
}

/**
 * @param {string} message
 * @param {unknown} [cause]
 * @returns {StoreError}
 */
function invalidInput(message, cause) {
  return new StoreError('invalid-input', message, cause === undefined ? {} : { cause });
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * @param {unknown} value
 * @param {string} name
 * @param {number} fallback
 * @returns {number}
 */
function positiveInteger(value, name, fallback) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw invalidConfig(`${name} 必须是正整数`);
  }
  return value;
}

/**
 * 解析 intervalMs / once / condition / timeoutMs / burst。
 *
 * 只做形状与范围校验，不编译 condition（编译在创建期 validateConfig 与
 * 求值缓存里做）。
 *
 * @param {'shell' | 'web'} kind
 * @param {unknown} config
 * @returns {{
 *   intervalMs: number,
 *   once: boolean,
 *   condition: string | undefined,
 *   burstEnabled: boolean,
 *   burstIntervalMs: number,
 *   burstWindowMs: number,
 * }}
 */
function parseBaseConfig(kind, config) {
  if (!isPlainObject(config)) {
    throw invalidConfig(`${kind} 探针: triggerConfig 必须是对象`);
  }
  if (config.kind !== kind) {
    throw invalidConfig(`${kind} 探针: kind 必须是 "${kind}"`);
  }

  const allowed = kind === SHELL_TRIGGER_TYPE ? SHELL_FIELDS : WEB_FIELDS;
  const allowedSet = new Set(allowed);
  for (const field of Object.keys(config)) {
    if (!allowedSet.has(field)) {
      throw invalidConfig(`${kind} 探针: 未知字段 ${field}`);
    }
  }

  const rawInterval = positiveInteger(config.intervalMs, 'intervalMs', DEFAULT_INTERVAL_MS);
  const intervalMs = clamp(rawInterval, MIN_INTERVAL_MS, MAX_INTERVAL_MS);

  if (config.once !== undefined && typeof config.once !== 'boolean') {
    throw invalidConfig('once 必须是 boolean');
  }
  const once = config.once === true;

  if (config.condition !== undefined && typeof config.condition !== 'string') {
    throw invalidConfig('condition 必须是字符串');
  }
  const condition =
    typeof config.condition === 'string' ? config.condition : undefined;

  if (config.timeoutMs !== undefined) {
    try {
      clampTimeout(config.timeoutMs);
    } catch (error) {
      throw invalidConfig(
        `timeoutMs 非法（${/** @type {Error} */ (error).message}）`,
        error,
      );
    }
  }

  /** @type {boolean} */
  let burstEnabled = false;
  let burstIntervalMs = intervalMs;
  let burstWindowMs = 0;

  if (config.burst !== undefined && config.burst !== false) {
    if (!isPlainObject(config.burst)) {
      throw invalidConfig('burst 必须是对象或 false');
    }
    const burstAllowed = new Set(BURST_FIELDS);
    for (const field of Object.keys(config.burst)) {
      if (!burstAllowed.has(field)) {
        throw invalidConfig(`burst: 未知字段 ${field}`);
      }
    }

    burstEnabled = true;
    const defaultBurstInterval = Math.max(
      MIN_BURST_INTERVAL_MS,
      Math.floor(intervalMs / 4),
    );
    const rawBurstInterval = positiveInteger(
      config.burst.intervalMs,
      'burst.intervalMs',
      defaultBurstInterval,
    );
    burstIntervalMs = clamp(rawBurstInterval, MIN_BURST_INTERVAL_MS, intervalMs);

    const rawWindow = positiveInteger(
      config.burst.windowMs,
      'burst.windowMs',
      DEFAULT_BURST_WINDOW_MS,
    );
    burstWindowMs = clamp(rawWindow, MIN_INTERVAL_MS, MAX_INTERVAL_MS);
  }

  return { intervalMs, once, condition, burstEnabled, burstIntervalMs, burstWindowMs };
}

/**
 * @param {import('../contracts/index.js').Logger} logger
 * @param {'debug' | 'info' | 'warn' | 'error'} level
 * @param {...unknown} args
 */
function logSafely(logger, level, ...args) {
  try {
    const method = logger?.[level];
    if (typeof method === 'function') {
      method(...args);
    }
  } catch {
    // 注入 logger 自身抛错时静默丢弃。
  }
}

/**
 * 创建一个探针触发器（shell/web 共用轮询引擎）。
 *
 * @param {{
 *   kind: 'shell' | 'web',
 *   security: object,
 *   expression: { compile: Function, evaluate: Function },
 *   resolveSnapshot: (triggerUtcTime: number, timeZone?: string) => Readonly<object>,
 *   validateFields: (config: Record<string, unknown>) => void,
 *   execute: (security: object, config: Record<string, unknown>) => Promise<object>,
 *   preflight: (security: object, config: Record<string, unknown>) => null | object,
 *   onProbeFailure?: (task: import('../contracts/index.js').Task, error: unknown, triggerUtcTime: number) => void,
 * }} options
 * @returns {import('../contracts/index.js').Trigger}
 */
function createProbeTrigger(options) {
  const {
    kind,
    security,
    expression,
    resolveSnapshot,
    validateFields,
    execute,
    preflight,
    onProbeFailure,
  } = options;
  if (typeof preflight !== 'function') {
    throw invalidInput('createProbeTrigger: preflight 必须是函数');
  }
  if (onProbeFailure !== undefined && typeof onProbeFailure !== 'function') {
    throw invalidInput('createProbeTrigger: onProbeFailure 必须是函数或省略');
  }

  /**
   * per-task 内存状态。
   *
   * @type {Map<string, {
   *   epoch: number,
   *   burstUntil: number,
   *   nextAt: number | null,
   *   failureNotified: boolean,
   *   conditionErrorNotified: boolean,
   * }>}
   */
  const states = new Map();

  /**
   * 跨 listen/remove 的单飞标记：taskId → 本次 in-flight token。
   *
   * 必须独立于 `states`：remove 会删除 state（并递增 epoch），但旧探针 Promise
   * 仍在飞；若把标记放在 state 里，重新 listen 后的新 state 会以为没有在飞，
   * 从而并发第二个探针。标记由 probe settle 时按 token 清理（避免误清新探针）。
   *
   * @type {Map<string, symbol>}
   */
  const inFlightTokens = new Map();
  const conditionCache = createConditionCache(expression);

  /**
   * @param {string} taskId
   * @returns {{
   *   epoch: number,
   *   burstUntil: number,
   *   nextAt: number | null,
   *   failureNotified: boolean,
   *   lastProbe: import('../contracts/index.js').ProbeInfo | null,
   * }}
   */
  function ensureState(taskId) {
    let state = states.get(taskId);
    if (state === undefined) {
      state = {
        epoch: 0,
        burstUntil: 0,
        nextAt: null,
        failureNotified: false,
        conditionErrorNotified: false,
        lastProbe: null,
      };
      states.set(taskId, state);
    }
    return state;
  }

  /**
   * 探针失败可见性（E2E D-11）：同一失败连续段只上报一次，成功一次后重置。
   *
   * 回调异常只 log，绝不影响 rearm（探针链必须继续）。
   *
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @param {unknown} error
   * @param {number} triggerUtcTime
   * @returns {void}
   */
  function notifyFailure(ctx, task, error, triggerUtcTime) {
    const state = states.get(task.taskId);
    if (state === undefined || state.failureNotified) {
      return;
    }
    state.failureNotified = true;
    if (typeof onProbeFailure !== 'function') {
      return;
    }
    try {
      onProbeFailure(task, error, triggerUtcTime);
    } catch (notifyError) {
      logSafely(
        ctx.logger,
        'warn',
        `B13: 上报探针失败异常（kind=${kind} taskId=${task.taskId}）`,
        notifyError,
      );
    }
  }

  /**
   * 条件求值/编译错误：每个连续错误段只上报一次（成功求值一次后重置）。
   *
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @param {unknown} error
   * @param {number} triggerUtcTime
   * @returns {void}
   */
  function notifyConditionFailure(ctx, task, error, triggerUtcTime) {
    const state = states.get(task.taskId);
    if (state === undefined || state.conditionErrorNotified) {
      return;
    }
    state.conditionErrorNotified = true;
    if (typeof onProbeFailure !== 'function') {
      return;
    }
    try {
      onProbeFailure(task, error, triggerUtcTime, 'condition-error');
    } catch (notifyError) {
      logSafely(
        ctx.logger,
        'warn',
        `B13: 上报探针条件错误异常（kind=${kind} taskId=${task.taskId}）`,
        notifyError,
      );
    }
  }

  /**
   * @param {string} taskId
   * @param {symbol} token
   */
  function clearInFlight(taskId, token) {
    if (inFlightTokens.get(taskId) === token) {
      inFlightTokens.delete(taskId);
    }
  }

  /**
   * @param {{ burstUntil: number }} state
   * @param {{ intervalMs: number, burstIntervalMs: number }} policy
   * @param {number} now
   * @returns {number}
   */
  function nextDelay(state, policy, now) {
    return now < state.burstUntil ? policy.burstIntervalMs : policy.intervalMs;
  }

  /**
   * 用 scheduleGuarded 排下一次；记录 nextAt 供 nextAt() 查询。
   *
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @param {{ nextAt: number | null }} state
   * @param {number} at
   */
  function scheduleNext(ctx, task, state, at) {
    state.nextAt = at;
    scheduleGuarded(ctx, task, at, (current) => {
      runPoll(ctx, current);
    });
  }

  /**
   * 异步轮询入口：永不向定时器回调抛出。
   *
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} current
   */
  function runPoll(ctx, current) {
    void onPoll(ctx, current).catch((error) => {
      logSafely(ctx.logger, 'error', `B13: 探针轮询异常（kind=${kind}）`, error);
    });
  }

  /**
   * await 之后重新校验：任务仍在、available、version 一致、epoch 未变。
   *
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} current
   * @param {{ epoch: number }} state
   * @param {number} epoch
   * @returns {import('../contracts/index.js').Task | null}
   */
  function readFreshTask(ctx, current, state, epoch) {
    let fresh;
    try {
      fresh = ctx.taskStorage.getTaskById(current.taskId);
    } catch (error) {
      logSafely(
        ctx.logger,
        'warn',
        `B13: 读取任务失败，丢弃探针结果（taskId=${current.taskId}）`,
        error,
      );
      return null;
    }
    if (
      !fresh ||
      !fresh.available ||
      fresh.version !== current.version ||
      state.epoch !== epoch
    ) {
      return null;
    }
    return fresh;
  }

  /**
   * 条件求值：缺省 = probe.ok；编译失败视为永不命中，求值异常按未命中处理。
   *
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @param {{ condition: string | undefined }} policy
   * @param {import('../contracts/index.js').ProbeInfo} probe 本轮归一化输出
   * @param {ReadonlyMap<string, import('../contracts/index.js').VarValue>} vars
   *   本轮触发期变量（`probe.*` / `lastProbe.*` 平铺）
   * @param {number} now
   * @returns {boolean}
   */
  function isConditionMet(ctx, task, policy, probe, vars, now) {
    if (policy.condition === undefined) {
      return defaultConditionMet(probe);
    }

    const entry = conditionCache.get(task.taskId, task.version, policy.condition);
    if (entry.program === null) {
      if (!entry.failedLogged) {
        entry.failedLogged = true;
        logSafely(
          ctx.logger,
          'error',
          `B13: 探针条件编译失败（taskId=${task.taskId}）`,
          entry.compileError,
        );
      }
      notifyConditionFailure(ctx, task, entry.compileError, now);
      return false;
    }

    try {
      const snapshot = resolveSnapshot(now, ctx.timeZone);
      const context = createConditionContext({ vars, task, timeSnapshot: snapshot });
      const met = expression.evaluate(entry.program, context) === true;
      // 成功求值（无论命中与否）结束当前错误连续段。
      const state = states.get(task.taskId);
      if (state !== undefined) {
        state.conditionErrorNotified = false;
      }
      return met;
    } catch (error) {
      logSafely(
        ctx.logger,
        'warn',
        `B13: 探针条件求值失败（taskId=${task.taskId}）`,
        error,
      );
      notifyConditionFailure(ctx, task, error, now);
      return false;
    }
  }

  /**
   * 一次轮询：异步执行 → 校验 → 条件 → 发送 / rearm。
   *
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} current
   * @returns {Promise<void>}
   */
  async function onPoll(ctx, current) {
    const taskId = current.taskId;
    const state = states.get(taskId);
    if (state === undefined) {
      return;
    }

    const epoch = state.epoch;

    let policy;
    try {
      policy = parseBaseConfig(kind, current.config?.triggerConfig);
    } catch (error) {
      logSafely(
        ctx.logger,
        'error',
        `B13: 探针配置非法，停止轮询（taskId=${taskId}）`,
        error,
      );
      notifyFailure(ctx, current, error, ctx.clock.now());
      return;
    }

    // 单飞按 taskId 跨 remove/listen 生效：正常模型下执行期间没有下一次排期；
    // 但 update/re-listen 会插入新排期，若旧探针仍在飞，这里不能启动第二个，
    // 也不能直接 return（否则轮询链永久停摆），必须重新排下一次。
    if (inFlightTokens.has(taskId)) {
      logSafely(
        ctx.logger,
        'warn',
        `B13: 探针执行中，跳过重复触发并重新排期（taskId=${taskId}）`,
      );
      const now = ctx.clock.now();
      scheduleNext(ctx, current, state, now + nextDelay(state, policy, now));
      return;
    }

    state.nextAt = null;
    const token = Symbol(taskId);
    inFlightTokens.set(taskId, token);

    let result;
    try {
      result = await execute(security, current.config.triggerConfig);
    } catch (error) {
      clearInFlight(taskId, token);
      const fresh = readFreshTask(ctx, current, state, epoch);
      if (fresh === null) {
        return;
      }
      logSafely(
        ctx.logger,
        'warn',
        `B13: 探针执行失败（kind=${kind} taskId=${taskId}）`,
        error,
      );
      const failureAt = ctx.clock.now();
      notifyFailure(ctx, fresh, error, failureAt);
      scheduleNext(ctx, fresh, state, failureAt + nextDelay(state, policy, failureAt));
      return;
    }

    clearInFlight(taskId, token);

    const fresh = readFreshTask(ctx, current, state, epoch);
    if (fresh === null) {
      return;
    }

    // 本轮探针成功：失败连续段结束，下次失败可再次上报。
    state.failureNotified = false;

    const probe = normalizeProbe(kind, result);
    const lastProbe = state.lastProbe;
    // 本轮结果先存为「上一次」，再求值条件：条件里 lastProbe.* 永远是上一轮的值。
    state.lastProbe = probe;
    const vars = probeToVars(probe, lastProbe);
    const now = ctx.clock.now();

    if (isConditionMet(ctx, fresh, policy, probe, vars, now)) {
      ctx.sendTrigger(
        buildTriggerMessage(fresh, {
          triggerUtcTime: now,
          vars,
          isSingleTask: policy.once,
        }),
      );

      if (policy.once) {
        // 单次：不 rearm；B15 执行后删除任务。
        return;
      }

      if (policy.burstEnabled) {
        state.burstUntil = now + policy.burstWindowMs;
        scheduleNext(ctx, fresh, state, now + policy.burstIntervalMs);
      } else {
        scheduleNext(ctx, fresh, state, now + policy.intervalMs);
      }
      return;
    }

    scheduleNext(ctx, fresh, state, now + nextDelay(state, policy, now));
  }

  return {
    getSupportTriggerType() {
      return [kind];
    },

    /**
     * @param {unknown} config
     * @returns {void}
     */
    validateConfig(config) {
      const policy = parseBaseConfig(kind, config);
      validateFields(/** @type {Record<string, any>} */ (config));

      if (policy.condition !== undefined) {
        try {
          expression.compile(policy.condition, { mode: 'filter', strictCalls: true });
        } catch (error) {
          const detail = describeExpressionError(error, policy.condition);
          throw invalidConfig(
            detail === null
              ? `条件编译失败（${/** @type {Error} */ (error).message}）`
              : `condition 条件表达式错误：${detail}`,
            error,
          );
        }
      }
    },

    /**
     * 创建期可运行性预检（B16 创建/修改命令管线调用；启动恢复不调用）。
     *
     * 返回 null = 当前安全策略下能跑；否则 `{ code, message, suggestion }`，
     * 由 B16 转成带"去配置白名单"指引的 invalid-config 错误。只读，不执行探针；
     * 安全边界仍在运行期（这里是提前提示，不是替运行期放行）。
     *
     * @param {unknown} config
     * @returns {null | { code: string, message: string, suggestion: string }}
     */
    checkRunnable(config) {
      if (!isPlainObject(config)) {
        return null;
      }
      try {
        return preflight(security, /** @type {Record<string, any>} */ (config));
      } catch (error) {
        // 预检只应在配置已通过 validateConfig 后调用；真抛错（未来其它实现/怪输入）
        // 时转成 issue，避免把裸 SecurityError 抛给 B16/模型。
        return {
          code: 'preflight-error',
          message: `探针可运行性预检失败（${/** @type {Error} */ (error)?.message ?? String(error)}）`,
          suggestion: '',
          cause: error,
        };
      }
    },

    /**
     * 模拟运行钩子（B21 调用）：给定参数返回通用触发上下文。
     *
     * - 有 `probe`：复用 simulateProbe 求值条件；未命中 → `kind:'none'`；
     * - 无 `probe`：按“直接命中”模拟并给 warning（不评估条件）。
     *
     * @param {{ task: object, params?: object, vars?: Map<string, import('../contracts/index.js').VarValue>,
     *   now: number, timeZone?: string, logger?: import('../contracts/index.js').Logger }} options
     * @returns {object}
     */
    simulateTrigger(options = {}) {
      const params = isPlainObject(options.params) ? options.params : {};
      const baseVars = options.vars instanceof Map ? new Map(options.vars) : new Map();
      if (params.probe === undefined || params.probe === null) {
        return {
          kind: 'task',
          vars: baseVars,
          warnings: ['未提供 probe：按“直接命中”模拟，未评估探针条件'],
        };
      }
      const result = this.simulateProbe({
        task: options.task,
        probe: params.probe,
        lastProbe: params.lastProbe ?? null,
        vars: baseVars,
        now: options.now,
        timeZone: options.timeZone,
        logger: options.logger,
      });
      if (result.fire !== true) {
        return {
          kind: 'none',
          fire: false,
          skippedReason: 'condition',
          recordTriggerKind: 'probe',
          vars: result.vars,
          warnings: [],
        };
      }
      return { kind: 'task', vars: result.vars, once: result.once === true, warnings: [] };
    },

    /**
     * 模拟运行专用：给定探针结果与触发期变量，复用运行期条件求值判断“是否会命中”，
     * 并返回归一化结果与合并后的 `probe.*` / `lastProbe.*` 变量。
     *
     * 只读：不执行探针、不进 onPoll、不 rearm、不读不写 B13 的 `states`。
     *
     * @param {{
     *   task: import('../contracts/index.js').Task,
     *   probe: unknown,
     *   lastProbe?: unknown,
     *   vars?: Map<string, import('../contracts/index.js').VarValue> | null,
     *   now: number,
     *   timeZone?: string,
     * }} options
     * @returns {{ fire: boolean, probe: import('../contracts/index.js').ProbeInfo,
     *   vars: Map<string, import('../contracts/index.js').VarValue>, once: boolean }}
     */
    simulateProbe(options = {}) {
      const task = options.task;
      if (!isPlainObject(task)) {
        throw invalidConfig(`${kind} 探针: simulateProbe 需要 task`);
      }
      const policy = parseBaseConfig(kind, task.config?.triggerConfig);
      const normalized = normalizeProbe(kind, options.probe);
      const baseVars = probeToVars(normalized, options.lastProbe ?? null);
      /** @type {Map<string, import('../contracts/index.js').VarValue>} */
      const merged = new Map(baseVars);
      if (options.vars instanceof Map) {
        for (const [name, value] of options.vars) {
          merged.set(name, value);
        }
      }
      const now = typeof options.now === 'number' && Number.isFinite(options.now)
        ? options.now
        : Date.now();
      const ctxLogger = options.logger ?? {
        debug() {},
        info() {},
        warn() {},
        error() {},
      };
      const fire = isConditionMet(
        { logger: ctxLogger, timeZone: options.timeZone },
        task,
        policy,
        normalized,
        merged,
        now,
      );
      return { fire, probe: normalized, vars: merged, once: policy.once === true };
    },

    /**
     * @param {import('../contracts/index.js').Task} task
     * @returns {boolean}
     */
    isSingleShot(task) {
      return task?.config?.triggerConfig?.once === true;
    },

    /**
     * @param {import('../contracts/index.js').TriggerContext} ctx
     * @param {import('../contracts/index.js').Task} task
     * @returns {void}
     */
    listen(ctx, task) {
      const config = task?.config?.triggerConfig;

      let policy;
      try {
        policy = parseBaseConfig(kind, config);
        validateFields(/** @type {Record<string, any>} */ (config));
      } catch (error) {
        logSafely(
          ctx.logger,
          'error',
          `B13: 探针配置校验失败（kind=${kind} taskId=${String(task?.taskId)}）`,
          error,
        );
        return;
      }

      const state = ensureState(task.taskId);
      state.epoch += 1;
      state.burstUntil = 0;
      // 不重置 inFlightTokens：旧探针属于旧 epoch，settle 后自行丢弃；
      // 保留标记可让 re-listen 后的新排期在异常时序下仍保持单飞。

      const at = ctx.clock.now() + policy.intervalMs;
      scheduleNext(ctx, task, state, at);
    },

    /**
     * @param {import('../contracts/index.js').TriggerContext} ctx
     * @param {import('../contracts/index.js').Task} task
     * @returns {void}
     */
    remove(ctx, task) {
      const taskId = task?.taskId;
      if (typeof taskId !== 'string' || taskId.length === 0) {
        return;
      }

      try {
        if (ctx.timer.hasTask(taskId, SLOT.TRIGGER)) {
          ctx.timer.delete(taskId, SLOT.TRIGGER);
        }
      } catch (error) {
        logSafely(
          ctx.logger,
          'warn',
          `B13: 删除 trigger 槽失败（taskId=${taskId}）`,
          error,
        );
      }

      const state = states.get(taskId);
      if (state !== undefined) {
        state.epoch += 1;
        state.burstUntil = 0;
        state.nextAt = null;
        states.delete(taskId);
      }
      // 不清理 inFlightTokens：旧探针可能仍在飞，其 settle 时按 token 自行清理。
      conditionCache.delete(taskId);
    },

    /**
     * @param {import('../contracts/index.js').TriggerContext} ctx
     * @param {import('../contracts/index.js').Task} task
     * @returns {number | null}
     */
    nextAt(ctx, task) {
      const taskId = task?.taskId;
      if (typeof taskId !== 'string') {
        return null;
      }
      return states.get(taskId)?.nextAt ?? null;
    },
  };
}

/**
 * 创建 shell + web 两个探针触发器。
 *
 * @param {{
 *   security: {
 *     runShell: Function,
 *     fetchUrl: Function,
 *     checkShellCommand?: Function,
 *     checkWebUrl?: Function,
 *   },
 *   expression?: { compile: Function, evaluate: Function },
 *   resolveTimeSnapshot?: Function,
 *   logger?: import('../contracts/index.js').Logger,
 * }} options
 *   `checkShellCommand/checkWebUrl`（B03 只读预检）缺失时退化为不预检（旧替身/单测桩），
 *   并 warn 一次（真实装配由 createSecurity 提供）。
 * @returns {{ shell: import('../contracts/index.js').Trigger, web: import('../contracts/index.js').Trigger }}
 */
export function createProbeTriggers(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createProbeTriggers: options 必须是对象');
  }

  const { security } = options;
  if (
    !isPlainObject(security) ||
    typeof security.runShell !== 'function' ||
    typeof security.fetchUrl !== 'function'
  ) {
    throw invalidInput('createProbeTriggers: security.runShell/fetchUrl 必须是函数');
  }

  const expression = options.expression ?? { compile, evaluate };
  if (
    !isPlainObject(expression) ||
    typeof expression.compile !== 'function' ||
    typeof expression.evaluate !== 'function'
  ) {
    throw invalidInput('createProbeTriggers: expression.compile/evaluate 必须是函数');
  }

  const resolveSnapshot = options.resolveTimeSnapshot ?? resolveTimeSnapshot;
  if (typeof resolveSnapshot !== 'function') {
    throw invalidInput('createProbeTriggers: resolveTimeSnapshot 必须是函数');
  }

  const { onProbeFailure } = options;
  if (onProbeFailure !== undefined && typeof onProbeFailure !== 'function') {
    throw invalidInput('createProbeTriggers: onProbeFailure 必须是函数或省略');
  }

  // 创建期白名单预检需要 B03 的 checkShellCommand/checkWebUrl；旧替身没有时
  // 退化为不预检（运行期仍失败关闭），但记一次 warn 免得预检被无声关掉。
  if (
    typeof security.checkShellCommand !== 'function'
    || typeof security.checkWebUrl !== 'function'
  ) {
    logSafely(
      options.logger,
      'warn',
      'B13: security 缺少 checkShellCommand/checkWebUrl，探针创建期可运行性预检已禁用（退化为运行期失败关闭）',
    );
  }

  return Object.freeze([
    createProbeTrigger({
      kind: SHELL_TRIGGER_TYPE,
      security,
      expression,
      resolveSnapshot,
      validateFields: validateShellFields,
      execute: executeShellProbe,
      preflight: checkShellRunnable,
      onProbeFailure,
    }),
    createProbeTrigger({
      kind: WEB_TRIGGER_TYPE,
      security,
      expression,
      resolveSnapshot,
      validateFields: validateWebFields,
      execute: executeWebProbe,
      preflight: checkWebRunnable,
      onProbeFailure,
    }),
  ]);
}

