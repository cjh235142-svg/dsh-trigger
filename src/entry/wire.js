/**
 * B19 装配层（《入口装配设计》§4/§5/§10/§11）。
 *
 * `createRuntime` 只做 wiring：
 * - 按依赖顺序创建 B00–B18 实例；
 * - 用闭包解决 lifecycle ↔ dispatcher 的构造顺序环；
 * - 启动失败时逆序清理已创建资源并抛原错误；
 * - 关闭固定顺序、幂等、单步失败只 log。
 *
 * 不 import 任何宿主包；宿主能力全部来自 `host` 端口，模块实现由 `modules` 注入
 * （默认值即真实实现）。测试可整体/部分覆盖 `modules`。
 */

import {
  EVAL_FUNCTION_SIGNATURES,
  SPECIAL_FUNCTION_SIGNATURES,
  createActionExecutor,
  createEvalFunctions,
} from '../action-exec/index.js';
import { createAuthorizer } from '../auth/index.js';
import { createConfigStore } from '../config-store/index.js';
import { createCalendarStore } from '../core/calendar-sync.js';
import { systemClock } from '../core/clock.js';
import { StoreError } from '../core/errors.js';
import { createDispatcher } from '../dispatch/index.js';
import { createSimulator } from '../simulation/index.js';
import { createExpressionEngine } from '../expression/index.js';
import { createInbox } from '../inbox/index.js';
import { createInterop } from '../interop/read-service.js';
import { createKeyStore } from '../key-store/index.js';
import { createLifecycle } from '../lifecycle/index.js';
import { createPoolStore } from '../pool-store/index.js';
import { createRunStore } from '../run-store/index.js';
import { createSecurity } from '../security/index.js';
import { createStateStore } from '../state-store/index.js';
import { createTaskStorage } from '../task-model/index.js';
import { createTimer } from '../timer/index.js';
import { applyPatch, assertPatch, specFromTask } from '../tools/task-spec.js';
import { createTools } from '../tools/index.js';
import { createTriggerManager } from '../trigger-core/index.js';
import { createUiApi } from '../ui-api/index.js';
import { createEventTriggers } from '../trigger-event/index.js';
import { createKeywordTrigger } from '../trigger-keyword/index.js';
import { createProbeTriggers } from '../trigger-probe/index.js';
import { createTimeTriggers } from '../trigger-time/index.js';
import { createChangeNotifier } from './changes.js';
import { resolveRuntimeConfig } from './config.js';
import { acquireInstanceLock } from './instance-lock.js';
import { createSessionDelivery } from './delivery.js';
import {
  createHostEvents,
  createListHostSessions,
  createPreExecuteRegistrar,
} from './host-bridge.js';
import { PLUGIN_VERSION } from './version.js';

/** 真实模块工厂表；测试按工厂名覆盖。 */
const DEFAULT_MODULES = Object.freeze({
  createCalendarStore,
  createSecurity,
  createConfigStore,
  createStateStore,
  createRunStore,
  createPoolStore,
  createTaskStorage,
  createTimer,
  createEvalFunctions,
  createExpressionEngine,
  createActionExecutor,
  createTriggerManager,
  createTimeTriggers,
  createEventTriggers,
  createKeywordTrigger,
  createProbeTriggers,
  createInbox,
  createKeyStore,
  createLifecycle,
  createDispatcher,
  createAuthorizer,
  createUiApi,
  createTools,
  createInterop,
});

/**
 * calendarRefresh=false 时注入的 fetch：所有源都返回 404，B00 只会跳过，不会发网络请求，
 * 也不会产生 warn（周期刷新同时由 refreshIntervalMs=0 关闭）。
 *
 * @returns {Promise<{ ok: boolean, status: number, text: () => Promise<string> }>}
 */
async function disabledCalendarFetch() {
  return { ok: false, status: 404, text: async () => '' };
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * B16 变更原因 → `trigger/changed` 的 kind；未知原因不发通知。
 *
 * @param {unknown} reason
 * @returns {'tasks' | 'variables' | 'records' | 'session' | null}
 */
function mapReason(reason) {
  switch (reason) {
    case 'created':
    case 'updated':
    case 'deleted':
    case 'restored':
      return 'tasks';
    case 'var':
      return 'variables';
    case 'session':
      return 'session';
    default:
      return null;
  }
}

/**
 * 解析宿主 emit 端口：省略时用 no-op（并 debug），提供则必须是函数。
 *
 * @param {unknown} emit
 * @param {import('../contracts/index.js').Logger} logger
 * @returns {(eventName: string, payload: unknown) => void}
 */
function resolveHostEmit(emit, logger) {
  if (emit === undefined) {
    logger.debug('dsh-trigger: host.emit 未提供，trigger/changed 事件将被丢弃');
    return () => {};
  }
  if (typeof emit !== 'function') {
    throw new StoreError('invalid-input', 'createRuntime: host.emit 必须是函数或省略');
  }
  return (eventName, payload) => {
    emit(eventName, payload);
  };
}

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function resolveLogger(logger) {
  const noop = () => {};
  // Cordis 的 ctx.logger 是 callable object（typeof === 'function'，且带 debug/info/warn/error），
  // 所以 function 与 object 都要接受；四个级别统一包装成安全对象，供各模块使用。
  const source =
    (typeof logger === 'function' || (typeof logger === 'object' && logger !== null && !Array.isArray(logger)))
      ? logger
      : null;
  if (source === null) {
    return { debug: noop, info: noop, warn: noop, error: noop };
  }
  const pick = (level) =>
    typeof source[level] === 'function'
      ? (...args) => {
          try {
            source[level](...args);
          } catch {
            // 日志实现自身异常不影响装配。
          }
        }
      : noop;
  return { debug: pick('debug'), info: pick('info'), warn: pick('warn'), error: pick('error') };
}

/**
 * 解析宿主 typert 端口（P2 §6.5）。
 *
 * 只有 `TypertRemoteService`/`RemoteError`/`register` 三者都是函数才装配 B20；
 * 缺失/形状不完整 → log error 并跳过，不让整个插件装配失败（审计 P1）。
 *
 * @param {{ typert?: unknown }} host
 * @param {import('../contracts/index.js').Logger} logger
 * @returns {{ TypertRemoteService: Function, RemoteError: Function, register: Function } | null}
 */
function resolveTypert(host, logger) {
  const typert = host.typert;
  if (typert === undefined || typert === null) {
    logger.info('dsh-trigger: 宿主未提供 typert 服务，跳过 B20 Remote（ui-api）装配');
    return null;
  }
  if (
    typeof typert !== 'object'
    || typeof typert.TypertRemoteService !== 'function'
    || typeof typert.RemoteError !== 'function'
    || typeof typert.register !== 'function'
  ) {
    logger.error(
      'dsh-trigger: host.typert 形状不完整（需要 TypertRemoteService/RemoteError/register），跳过 B20 Remote（ui-api）装配',
    );
    return null;
  }
  return {
    TypertRemoteService: typert.TypertRemoteService,
    RemoteError: typert.RemoteError,
    register: typert.register,
  };
}

/**
 * 把运行时挂到 Cordis 插件的 effect 生命周期上（《入口装配设计》§2/§5）。
 *
 * Cordis 的 `ctx.effect(execute)` 会**立即调用** execute，并把它的返回值当 disposer；
 * 所以这里 execute 同步返回 disposer（异步装配在 disposer 里 await），而不是把
 * `runtime.close()` 直接当 body 返回（那样会在挂载时立刻关闭）。
 *
 * @param {{ effect: (execute: () => (() => unknown) | Promise<() => unknown>) => unknown }} ctx
 * @param {Parameters<typeof createRuntime>[0]} options
 * @returns {Promise<Awaited<ReturnType<typeof createRuntime>>>}
 */
export async function applyRuntime(ctx, options = {}) {
  if (ctx === null || typeof ctx !== 'object' || typeof ctx.effect !== 'function') {
    throw new StoreError('invalid-input', 'applyRuntime: ctx.effect 必须是函数');
  }
  const logger = resolveLogger(options.host?.logger);
  /** @type {Promise<Awaited<ReturnType<typeof createRuntime>>> | undefined} */
  let ready;
  ctx.effect(() => {
    ready = createRuntime(options);
    return async () => {
      try {
        const runtime = await ready;
        if (runtime !== undefined && runtime !== null && runtime.enabled !== false) {
          await runtime.close();
        }
      } catch (error) {
        logger.error('dsh-trigger: 关闭运行时失败（插件卸载时已忽略）', error);
      }
    };
  });
  // apply 等待装配完成：失败要让 Loader 看到（effect 的 disposer 会兜住已创建资源的清理）。
  return await ready;
}

/**
 * 创建插件运行时。
 *
 * @param {{
 *   host: {
 *     logger?: import('../contracts/index.js').Logger,
 *     ctx?: object,
 *     typert?: {
 *       TypertRemoteService: Function,
 *       RemoteError: Function,
 *       register: (manifest: object) => (() => unknown) | undefined,
 *     } | null,
 *     defaultRoot: string,
 *     sessions: { list: () => unknown[], flush?: (session: unknown) => unknown },
 *     agents: { get: (sessionId: string) => unknown },
 *     createUserMessage: Function,
 *     defineTool: Function,
 *     tools: { register: Function },
 *     on: (event: string, handler: Function) => unknown,
 *     emit?: (eventName: string, payload: unknown) => void,
 *     provide?: (name: string, value: object) => unknown,
 *     clock?: import('../contracts/index.js').Clock,
 *   },
 *   rawConfig?: unknown,
 *   modules?: Record<string, Function>,
 * }} options
 * @returns {Promise<{
 *   enabled: boolean,
 *   config: object,
 *   close: () => Promise<void>,
 *   uiApi: object | null,
 *   [key: string]: unknown,
 * }>}
 */
export async function createRuntime(options = {}) {
  if (!isPlainObject(options)) {
    throw new StoreError('invalid-input', 'createRuntime: options 必须是对象');
  }
  const { host } = options;
  if (host === null || typeof host !== 'object' || Array.isArray(host)) {
    throw new StoreError('invalid-input', 'createRuntime: host 必须是对象');
  }
  const modules = {
    ...DEFAULT_MODULES,
    ...(options.modules === undefined || options.modules === null ? {} : options.modules),
  };
  const config = resolveRuntimeConfig(options.rawConfig, { defaultRoot: host.defaultRoot });
  const logger = resolveLogger(host.logger);
  // 各模块的 logger 校验只接受对象；统一传归一化后的安全 logger（宿主 callable logger 不能原样下传）。
  const moduleLogger = logger;
  const clock = host.clock ?? systemClock;

  if (!config.enabled) {
    logger.info('dsh-trigger: 配置已禁用，不装配任何资源');
    return Object.freeze({
      enabled: false,
      config,
      close: async () => {},
    });
  }

  // 禁用早返回之后才校验 host.emit：disabling 不装配任何资源，也不应因端口形状失败。
  const hostEmit = resolveHostEmit(host.emit, logger);

  /** @type {{ name: string, resource: any }[]} */
  const resources = [];
  /**
   * @template T
   * @param {string} name
   * @param {T} resource
   * @returns {T}
   */
  function track(name, resource) {
    if (resource === undefined || resource === null) {
      throw new StoreError('invalid-input', `createRuntime: 模块 ${name} 返回空实例`);
    }
    resources.push({ name, resource });
    return resource;
  }

  /**
   * 装配失败时逆序清理；单个 close 失败只 log。
   *
   * @returns {Promise<void>}
   */
  async function cleanup() {
    // 先停定时器，避免清理其它资源时它继续往 inbox 投递回调。
    const ordered = [...resources].reverse();
    const timerIndex = ordered.findIndex((item) => item.name === 'timer');
    if (timerIndex > 0) {
      const [timerResource] = ordered.splice(timerIndex, 1);
      ordered.unshift(timerResource);
    }
    for (const { name, resource } of ordered) {
      if (typeof resource.close !== 'function') {
        continue;
      }
      try {
        await resource.close();
      } catch (error) {
        logger.warn(`dsh-trigger: 装配失败清理 ${name}.close 出错（已忽略）`, error);
      }
    }
  }

  logger.info(`dsh-trigger: 装配开始（root=${config.root}）`);

  try {
    // 同一 storage root 只允许一个存活实例；第二个实例在启动时直接失败，
    // 避免它的孤儿会话清理删掉另一个 profile 的会话数据。
    const instanceLock = track(
      'instanceLock',
      await acquireInstanceLock({
        root: config.root,
        clock,
        logger,
        pluginVersion: PLUGIN_VERSION,
      }),
    );
    void instanceLock;
    // B00 日历：失败只降级（无运行时节假日数据）。
    const calendar = track(
      'calendar',
      modules.createCalendarStore({
        root: config.root,
        clock,
        logger: moduleLogger,
        fetchImpl: config.calendarRefresh ? undefined : disabledCalendarFetch,
        refreshIntervalMs: config.calendarRefresh ? undefined : 0,
      }),
    );
    try {
      await calendar.open();
    } catch (error) {
      logger.warn('dsh-trigger: 日历打开失败，降级为仅使用内置节假日数据', error);
    }

    // B03 安全：失败是装配失败（探针不可静默降级）。
    const security = track(
      'security',
      modules.createSecurity({ root: config.root, clock, logger: moduleLogger }),
    );
    await security.open();

    // B04/B05/B06/B07 存储。
    const configStore = track(
      'configStore',
      modules.createConfigStore({
        root: config.root,
        clock,
        pluginVersion: PLUGIN_VERSION,
        logger: moduleLogger,
      }),
    );
    const stateStore = track(
      'stateStore',
      modules.createStateStore({
        root: config.root,
        clock,
        pluginVersion: PLUGIN_VERSION,
        logger: moduleLogger,
      }),
    );
    const runStore = track(
      'runStore',
      modules.createRunStore({
        root: config.root,
        clock,
        pluginVersion: PLUGIN_VERSION,
        logger: moduleLogger,
      }),
    );
    const poolStore = track(
      'poolStore',
      modules.createPoolStore({ root: config.root, clock, logger: moduleLogger }),
    );
    await poolStore.open();

    // B22 显式 KV：与变量/任务状态独立。
    const keyStore = track(
      'keyStore',
      modules.createKeyStore({
        root: config.root,
        clock,
        pluginVersion: PLUGIN_VERSION,
        logger: moduleLogger,
      }),
    );

    // B09 任务模型。
    const taskStorage = track(
      'taskStorage',
      modules.createTaskStorage({ configStore, stateStore, keyStore, logger: moduleLogger }),
    );

    // B02 定时器。
    const timer = track(
      'timer',
      modules.createTimer({
        clock,
        onError: (error, info) => {
          logger.error('dsh-trigger: 定时器回调失败', error, info);
        },
      }),
    );

    // B01/B14 表达式与动作执行。
    const evalFunctions = modules.createEvalFunctions({ poolStore });
    const expressionEngine = modules.createExpressionEngine({
      functions: evalFunctions,
      signatures: { ...EVAL_FUNCTION_SIGNATURES, ...SPECIAL_FUNCTION_SIGNATURES },
      strictCalls: true,
    });
    const actionExecutor = modules.createActionExecutor({
      taskStorage,
      keyStore,
      poolStore,
      expressionEngine,
      clock,
      timeZone: config.timeZone,
      calendar,
      logger: moduleLogger,
    });

    // B10 触发器管理器 + B11/B12/B13 触发器子类。
    /** @type {any} */
    let inbox;
    const triggerManager = track(
      'triggerManager',
      modules.createTriggerManager({
        timer,
        taskStorage,
        clock,
        timeZone: config.timeZone,
        logger: moduleLogger,
        sendTrigger: (message) => inbox.post(message),
      }),
    );
    for (const trigger of modules.createTimeTriggers()) {
      triggerManager.register(trigger);
    }

    const hostEvents = createHostEvents(host);
    for (const trigger of modules.createEventTriggers({ hostEvents, logger: moduleLogger })) {
      triggerManager.register(trigger);
    }
    triggerManager.register(
      modules.createKeywordTrigger({ hostEvents, logger: moduleLogger }),
    );
    for (const trigger of modules.createProbeTriggers({
      security,
      expression: expressionEngine,
      resolveTimeSnapshot: (ms) => actionExecutor.createTimeSnapshot(ms),
      logger: moduleLogger,
      // 探针失败可见性（E2E D-11）：B13 对同一失败连续段只回调一次，
      // dispatcher 记录 skipped(probe-error)；dispatcher 在下方装配，用闭包取。
      onProbeFailure: (task, error, triggerUtcTime, reason) => {
        try {
          dispatcher?.recordProbeFailure?.(task, error, triggerUtcTime, reason)?.catch?.((recordError) => {
            moduleLogger.warn?.('dsh-trigger: 探针失败记录写入异常', recordError);
          });
        } catch (recordError) {
          moduleLogger.warn?.('dsh-trigger: 探针失败记录写入异常', recordError);
        }
      },
    })) {
      triggerManager.register(trigger);
    }

    // B08 串行消息队列。
    inbox = track('inbox', modules.createInbox({ logger: moduleLogger, maxQueueSize: config.inboxQueueSize }));

    // B19 变更合并：先于 lifecycle 创建，确保命令事件一产生就能被订阅。
    const changes = track(
      'changes',
      createChangeNotifier({ emit: hostEmit, logger: moduleLogger }),
    );

    // B16 lifecycle 先于 B15 dispatcher 创建（构造顺序环），dispatcher 在下方赋值。
    /** @type {any} */
    let dispatcher;
    // B21 模拟运行：同样先声明，lifecycle 命令通过闭包延迟调用。
    /** @type {any} */
    let simulation;
    // ⚠ 2026-12-14 事故：DSH 0.3.0 的 `host.sessions.list()` 只返回「当前已装载」的会话，
    // 启动时是空数组；拿它当"宿主全量会话"做孤儿清理，会把所有会话的 trigger 配置删光
    // （升级重启后 sessions/* 全部消失）。真正的全量会话 API 还没有，先停用启动清理。
    // 手动 `session.cleanup` 命令仍然可用。
    let listHostSessions = null;
    try {
      createListHostSessions(host);
    } catch {
      // host 形状不满足也不影响插件主体（清理已停用，这里只做形状探测）。
    }
    const lifecycle = track(
      'lifecycle',
      modules.createLifecycle({
        inbox,
        configStore,
        stateStore,
        taskStorage,
        keyStore,
        triggerManager,
        cancelDelay: (taskId) => dispatcher.cancelDelay(taskId),
        expressionEngine,
        clock,
        timeZone: config.timeZone,
        logger: moduleLogger,
        hostEvents,
        listHostSessions,
        getDispatcher: () => dispatcher,
        simulate: (request) => simulation.simulate(request),
      }),
    );

    // B16 变更 → 合并窗口；命令成功/启动恢复由 lifecycle 发事件。
    lifecycle.onChanged((change) => {
      const kind = mapReason(change?.reason);
      if (kind === null) {
        return;
      }
      changes.notify({ sessionId: change.sessionId ?? null, kind });
    });

    // B15 分发引擎。
    const delivery = createSessionDelivery({
      agents: host.agents,
      sessions: host.sessions,
      createUserMessage: host.createUserMessage,
      logger: moduleLogger,
    });
    dispatcher = track(
      'dispatcher',
      modules.createDispatcher({
        taskStorage,
        keyStore,
        actionExecutor,
        timer,
        stateStore,
        runStore,
        clock,
        sendTrigger: (message) => inbox.post(message),
        deleteTask: (sessionId, taskId) => lifecycle.deleteTask(sessionId, taskId),
        delivery,
        logger: moduleLogger,
        maxRounds: config.maxRounds,
        onRecord: (record) =>
          changes.notify({ sessionId: record.sessionId ?? null, kind: 'records' }),
        emitHostEvent: (name, data) => hostEmit(name, data),
      }),
    );

    // B21 模拟运行：复用 B15 dispatcher 工厂 + 只读端口（见 docs/backend/模拟运行设计.md）。
    simulation = track(
      'simulation',
      createSimulator({
        taskStorage,
        stateStore,
        runStore,
        poolStore,
        expressionEngine,
        triggerManager,
        clock,
        timeZone: config.timeZone,
        logger: moduleLogger,
        maxRounds: config.maxRounds,
      }),
    );

    // B17 授权。
    const onPreExecute = createPreExecuteRegistrar(host);
    const authorizer = track(
      'authorizer',
      modules.createAuthorizer({ onPreExecute, logger: moduleLogger }),
    );

    // B20 Remote（ui-api）：宿主提供完整 typert 端口时才装配；headless/形状不完整 →
    // 跳过并 log error，其余功能（工具/触发）不受影响（P2 §6.5）。
    // 必须在 `lifecycle.start()` 之后创建/注册 manifest：启动恢复完成前 store 仍在恢复，
    // 提前暴露的视图会读到半恢复状态（审计 P1）。
    /** @type {any} */
    let uiApi = null;

    // B18 工具：先创建，start 成功后再注册。
    const tools = track(
      'tools',
      modules.createTools({
        defineTool: host.defineTool,
        tools: host.tools,
        inbox,
        lifecycle,
        taskStorage,
        keyStore,
        runStore,
        poolStore,
        security,
        authorizer,
        clock,
        logger: moduleLogger,
      }),
    );

    // 启动恢复（注册失败视为装配失败）。
    await lifecycle.start();

    const typert = resolveTypert(host, logger);
    if (typert !== null) {
      uiApi = track(
        'uiApi',
        modules.createUiApi({
          ctx: host.ctx,
          TypertRemoteService: typert.TypertRemoteService,
          createRemoteError: (code, message, details) => new typert.RemoteError(code, message, details ?? {}),
          registerManifest: typert.register,
          deps: {
            lifecycle,
            taskStorage,
            keyStore,
            runStore,
            poolStore,
            security,
            inbox,
            authorizer,
            changes,
            taskSpec: { specFromTask, assertPatch, applyPatch },
            config,
            pluginVersion: PLUGIN_VERSION,
            clock,
            timeZone: config.timeZone,
            logger: moduleLogger,
          },
        }),
      );
      logger.info('dsh-trigger: B20 Remote（ui-api）已装配');
    }

    tools.register();

    // B19 只读联动服务：start + 工具注册完成后才暴露，避免读到半恢复视图。
    const interop = track(
      'interop',
      modules.createInterop({
        lifecycle,
        taskStorage,
        keyStore,
        provide: host.provide,
        pluginVersion: PLUGIN_VERSION,
        logger: moduleLogger,
      }),
    );

    logger.info('dsh-trigger: 装配完成');

    /** @type {Promise<void> | undefined} */
    let closePromise;

    /** @returns {Promise<void>} */
    function close() {
      if (closePromise) {
        return closePromise;
      }
      closePromise = (async () => {
        /**
         * @param {string} label
         * @param {() => unknown} action
         * @returns {Promise<void>}
         */
        async function step(label, action) {
          try {
            await action();
          } catch (error) {
            logger.error(`dsh-trigger: 关闭 ${label} 失败（继续）`, error);
          }
        }

        // 1. 先停源：不再产生新触发消息。
        await step('timer.close', () => timer.close?.());
        // 2. drain 已入队消息（在途分发跑完；drain 期间 lifecycle/dispatcher 仍可用）。
        await step('inbox.close', () => inbox.close?.());
        // 3. 停执行入口与生命周期（拒绝新命令/退订宿主事件）。
        await step('dispatcher.close', () => dispatcher.close?.());
        await step('lifecycle.close', () => lifecycle.close?.());
        await step('changes.close', () => changes.close?.());
        // 4. 释放触发器/授权/工具。
        await step('triggerManager.close', () => triggerManager.close?.());
        await step('authorizer.close', () => authorizer.close?.());
        await step('uiApi.close', () => uiApi?.close?.());
        await step('tools.close', () => tools.close?.());
        await step('interop.close', () => interop.close?.());
        // 5. flush/close stores，最后日历与安全。
        await step('poolStore.flush', () => poolStore.flush?.());
        await step('poolStore.close', () => poolStore.close?.());
        await step('stateStore.flush', () => stateStore.flush?.());
        await step('stateStore.close', () => stateStore.close?.());
        await step('runStore.flush', () => runStore.flush?.());
        await step('runStore.close', () => runStore.close?.());
        await step('keyStore.flush', () => keyStore.flush?.());
        await step('keyStore.close', () => keyStore.close?.());
        await step('configStore.close', () => configStore.close?.());
        await step('taskStorage.close', () => taskStorage.close?.());
        await step('calendar.close', () => calendar.close?.());
        await step('security.close', () => security.close?.());
        logger.info('dsh-trigger: 已关闭');
      })();
      return closePromise;
    }

    return Object.freeze({
      enabled: true,
      config,
      close,
      // 调试句柄：便于测试与诊断，不参与外部契约。
      calendar,
      security,
      configStore,
      stateStore,
      runStore,
      poolStore,
      keyStore,
      taskStorage,
      timer,
      evalFunctions,
      expressionEngine,
      actionExecutor,
      triggerManager,
      hostEvents,
      listHostSessions,
      inbox,
      changes,
      lifecycle,
      dispatcher,
      simulation,
      authorizer,
      uiApi,
      delivery,
      tools,
      interop,
    });
  } catch (error) {
    logger.error(
      `dsh-trigger: 装配失败（root=${config.root}），开始清理已创建资源`,
      error,
    );
    await cleanup();
    throw error;
  }
}
