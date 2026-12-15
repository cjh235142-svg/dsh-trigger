/**
 * B12 系统事件：哪些宿主事件被转发、映射到什么作用域事件，以及按需订阅的引用计数。
 *
 * 设计（《触发器设计.md》§6.3）：
 * - 支持列表与映射**只在本文件内部配置**，B19 只提供宿主事件源 `hostEvents.subscribe`；
 * - 会话级事件：`<payload.sessionId>/<name>`（事件名自带会话作用域，不增加消息字段）；
 * - 系统级事件：`sys/<name>`；
 * - 按需订阅：event 触发器 listen 时检查任务是否监听对应事件，第一个监听者出现才订阅宿主事件，
 *   最后一个监听者移除才退订；任务修改由 B10 先 remove 旧 Task 再 listen 新 Task，天然对称。
 * - 不转发 `session/created`：创建时该会话还没有任务注册监听，没有消费者。
 */

import {
  INTEROP_EVENT_NAME_MAX,
  INTEROP_IN_EVENT,
  INTEROP_IN_PREFIX,
} from '../contracts/index.js';
import { isValidNameSegment } from '../core/scoped-ref.js';
import { expandTriggerEventName } from '../task-model/index.js';
import { eventVarsOf } from './event-vars.js';

/**
 * 内置支持列表（只在这里加/改）。
 *
 * - `scope: 'session'` → 事件全名 `<payload.sessionId>/<name>`
 * - `scope: 'sys'`     → 事件全名 `sys/<name>`
 *
 * @type {ReadonlyArray<Readonly<{ host: string, scope: 'session' | 'sys', name: string }>>}
 */
export const SYSTEM_EVENTS = Object.freeze([
  Object.freeze({ host: 'session/disposed', scope: 'session', name: 'session.stopped' }),
  Object.freeze({ host: 'agent/error', scope: 'session', name: 'agent.error' }),
]);

/**
 * 动态控制事件：固定宿主事件 → 由 payload.name 决定目标事件名。
 *
 * 与 SYSTEM_EVENTS 分开，因为它们的 fire 逻辑不同：
 * - SYSTEM_EVENTS 目标名固定；
 * - CONTROL_EVENTS 目标名 = prefix + payload.name。
 *
 * @type {ReadonlyArray<Readonly<{ host: string, prefix: string }>>}
 */
export const CONTROL_EVENTS = Object.freeze([
  Object.freeze({ host: INTEROP_IN_EVENT, prefix: INTEROP_IN_PREFIX }),
]);

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 宿主事件 payload → 会话 id。B19 的适配器保证会话级事件的 payload 至少带 `sessionId`。
 *
 * @param {unknown} payload
 * @returns {string | null}
 */
export function sessionIdOfPayload(payload) {
  if (!isPlainObject(payload)) {
    return null;
  }
  const sessionId = payload.sessionId;
  return typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : null;
}

/**
 * 某条映射在给定会话上下文下的完整事件名。
 *
 * @param {{ scope: 'session' | 'sys', name: string }} entry
 * @param {string | null} sessionId
 * @returns {string | null} session 作用域但无 sessionId 时返回 null
 */
export function systemEventFullName(entry, sessionId) {
  if (entry.scope === 'sys') {
    return `sys/${entry.name}`;
  }
  return sessionId === null ? null : `${sessionId}/${entry.name}`;
}

/**
 * 控制事件的目标全名。
 *
 * @param {{ prefix: string }} control
 * @param {string} name
 * @returns {string}
 */
export function controlEventFullName(control, name) {
  return `${control.prefix}${name}`;
}

/**
 * 入站事件裸名是否合法。
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isValidControlEventName(name) {
  return (
    typeof name === 'string'
    && name.length > 0
    && name.length <= INTEROP_EVENT_NAME_MAX
    && !name.includes('/')
    && !name.startsWith('var:')
    && isValidNameSegment(name)
  );
}

/**
 * 监听名 `listener` 是否可能命中该映射未来产生的事件。
 *
 * 会话级事件的完整名依赖 payload 里的 sessionId，无法在 listen 时精确算出所有候选，
 * 因此按"作用域后的剩余部分"做点分前缀匹配：
 *   监听 `<anySid>/session` 可能命中 `<sid>/session.stopped`。
 *
 * @param {string} listener 任务配置里的完整监听名
 * @param {{ scope: 'session' | 'sys', name: string }} entry
 * @returns {boolean}
 */
function listenerMayMatch(listener, entry) {
  if (typeof listener !== 'string') {
    return false;
  }
  if (entry.scope === 'sys') {
    return listener === `sys/${entry.name}` || `sys/${entry.name}`.startsWith(`${listener}.`);
  }
  const slash = listener.indexOf('/');
  if (slash === -1) {
    return false;
  }
  const remainder = listener.slice(slash + 1);
  return remainder === entry.name || entry.name.startsWith(`${remainder}.`);
}

/**
 * 任务是否监听该系统事件。
 *
 * 配置里的监听名可以是裸名（= 任务所属作用域）或完整名；先用
 * `expandTriggerEventName(task.sessionId, name)` 展开成完整名，再做原有的
 * 「本会话精确名 / sys 精确名 / 点分前缀」匹配（否则裸名 `session.stopped` 不会被订阅）。
 *
 * @param {object} task
 * @param {{ scope: 'session' | 'sys', name: string }} entry
 * @returns {boolean}
 */
export function taskListensToSystemEvent(task, entry) {
  const events = task?.config?.triggerEvents;
  if (!Array.isArray(events)) {
    return false;
  }
  const sessionId = task?.sessionId ?? null;
  const listeners = [];
  for (const name of events) {
    try {
      listeners.push(expandTriggerEventName(sessionId, name));
    } catch {
      // 非法配置不应让订阅判定抛错；创建/加载期已由 B09 校验。
    }
  }
  if (entry.scope === 'session') {
    const expected = systemEventFullName(entry, sessionId);
    if (expected !== null && listeners.includes(expected)) {
      return true;
    }
  }
  return listeners.some((listener) => listenerMayMatch(listener, entry));
}

/**
 * 任务是否监听某个控制事件下的目标事件。
 *
 * 任务的事件名会先按任务 scope 展开；只要任一完整名以 control.prefix 开头即命中。
 *
 * @param {object} task
 * @param {{ prefix: string }} control
 * @returns {boolean}
 */
export function taskListensToControlEvent(task, control) {
  const events = task?.config?.triggerEvents;
  if (!Array.isArray(events)) {
    return false;
  }
  const sessionId = task?.sessionId ?? null;
  for (const name of events) {
    try {
      const full = expandTriggerEventName(sessionId, name);
      if (full.startsWith(control.prefix)) {
        return true;
      }
    } catch {
      // 非法配置由创建/加载期校验；这里只跳过。
    }
  }
  return false;
}

/**
 * 构造宿主事件中心：按引用计数订阅 `hostEvents`，把宿主事件转发成触发消息。
 *
 * @param {{
 *   hostEvents: { subscribe: (hostName: string, handler: (payload: unknown) => void) => () => void },
 *   logger?: object,
 * }} options
 */
export function createHostEventHub(options) {
  if (!isPlainObject(options) || !isPlainObject(options.hostEvents)) {
    throw new TypeError('createHostEventHub: hostEvents 必须是对象');
  }
  const { hostEvents } = options;
  if (typeof hostEvents.subscribe !== 'function') {
    throw new TypeError('createHostEventHub: hostEvents.subscribe 必须是函数');
  }
  const entries = options.entries ?? SYSTEM_EVENTS;
  if (!Array.isArray(entries)) {
    throw new TypeError('createHostEventHub: entries 必须是数组');
  }
  const controls = options.controls ?? CONTROL_EVENTS;
  if (!Array.isArray(controls)) {
    throw new TypeError('createHostEventHub: controls 必须是数组');
  }
  const logger = /** @type {object} */ (options.logger ?? {});

  /** @type {Map<string, { count: number, unsubscribe: (() => void) | null, ctx: any }>} */
  const subscriptions = new Map();
  /** @type {Map<string, string[]>} taskId → 已登记的 host 列表 */
  const taskHosts = new Map();

  /** @param {string} host @param {...unknown} args */
  function warn(host, ...args) {
    try {
      logger.warn?.(`trigger-event: ${host}`, ...args);
    } catch {
      /* 日志失败不影响事件链 */
    }
  }

  /** @param {string} host @param {...unknown} args */
  function logError(host, ...args) {
    try {
      logger.error?.(`trigger-event: ${host}`, ...args);
    } catch {
      /* 日志失败不影响事件链 */
    }
  }

  /**
   * 构造并投递一次触发消息（同步、try/catch）。
   *
   * @param {{ host: string, scope: 'session' | 'sys', name: string }} entry
   * @param {any} ctx
   * @param {unknown} payload
   */
  function fire(entry, ctx, payload) {
    try {
      const sessionId = sessionIdOfPayload(payload);
      const eventName = systemEventFullName(entry, sessionId);
      if (eventName === null) {
        warn(entry.host, '会话级事件缺少 payload.sessionId，丢弃');
        return;
      }
      ctx.sendTrigger({
        opt: 'trigger',
        eventName,
        sessionId: null,
        taskVersion: null,
        triggerUtcTime: ctx.clock.now(),
        isSingleTask: false,
        isDelayWake: false,
      });
    } catch (error) {
      logError(entry.host, '投递系统事件失败', error);
    }
  }

  /**
   * 控制事件：payload.name → `prefix + name`，payload.data → event.*。
   *
   * @param {{ host: string, prefix: string }} control
   * @param {any} ctx
   * @param {unknown} payload
   */
  function fireControl(control, ctx, payload) {
    try {
      if (!isPlainObject(payload)) {
        warn(control.host, '入站 payload 必须是对象，丢弃');
        return;
      }
      if (!isValidControlEventName(payload.name)) {
        warn(control.host, `入站 name 非法或缺失，丢弃（${String(payload.name)}）`);
        return;
      }
      let vars;
      try {
        vars = eventVarsOf(payload.data);
      } catch (error) {
        warn(control.host, '入站 payload.data 非法，丢弃', error);
        return;
      }
      const message = {
        opt: 'trigger',
        eventName: controlEventFullName(control, payload.name),
        sessionId: null,
        taskVersion: null,
        triggerUtcTime: ctx.clock.now(),
        isSingleTask: false,
        isDelayWake: false,
      };
      if (vars !== null) {
        message.vars = vars;
      }
      ctx.sendTrigger(message);
    } catch (error) {
      logError(control.host, '投递入站事件失败', error);
    }
  }

  /**
   * 确保某宿主事件已订阅；第一个监听者出现时订阅一次。
   *
   * @param {{ host: string, scope: 'session' | 'sys', name: string }} entry
   * @param {any} ctx
   * @returns {((payload: unknown) => void) | null}
   */
  function subscribeEntry(entry, ctx, control = null) {
    const host = control === null ? entry.host : control.host;
    const current = subscriptions.get(host);
    if (current) {
      current.count += 1;
      current.ctx = ctx;
      return null;
    }
    const record = { count: 1, unsubscribe: null, ctx };
    subscriptions.set(host, record);
    const handler = control === null
      ? (payload) => fire(entry, record.ctx, payload)
      : (payload) => fireControl(control, record.ctx, payload);
    try {
      const unsubscribe = hostEvents.subscribe(host, handler);
      record.unsubscribe = typeof unsubscribe === 'function' ? unsubscribe : null;
    } catch (error) {
      subscriptions.delete(host);
      warn(host, '订阅宿主事件失败', error);
    }
    return handler;
  }

  /**
   * 登记一个任务对系统事件的监听（幂等：同一 taskId 重复登记只计一次）。
   *
   * @param {any} ctx
   * @param {object} task
   * @returns {void}
   */
  function addTask(ctx, task) {
    const taskId = task?.taskId;
    if (typeof taskId !== 'string' || taskId.length === 0 || taskHosts.has(taskId)) {
      return;
    }
    const hosts = new Set();
    const subscribed = new Set();
    for (const entry of entries) {
      if (!taskListensToSystemEvent(task, entry)) {
        continue;
      }
      if (!subscribed.has(entry.host)) {
        subscribeEntry(entry, ctx);
        subscribed.add(entry.host);
      }
      hosts.add(entry.host);
    }
    for (const control of controls) {
      if (!taskListensToControlEvent(task, control)) {
        continue;
      }
      if (!subscribed.has(control.host)) {
        subscribeEntry(control, ctx, control);
        subscribed.add(control.host);
      }
      hosts.add(control.host);
    }
    if (hosts.size > 0) {
      taskHosts.set(taskId, [...hosts]);
    }
  }

  /**
   * 释放一个任务的引用计数；最后一个引用释放时退订。
   *
   * @param {object} task
   * @returns {void}
   */
  function removeTask(task) {
    const taskId = task?.taskId;
    if (typeof taskId !== 'string') {
      return;
    }
    const hosts = taskHosts.get(taskId);
    if (!hosts) {
      return;
    }
    taskHosts.delete(taskId);
    for (const host of hosts) {
      const record = subscriptions.get(host);
      if (!record) {
        continue;
      }
      record.count -= 1;
      if (record.count > 0) {
        continue;
      }
      subscriptions.delete(host);
      try {
        record.unsubscribe?.();
      } catch (error) {
        warn(host, '退订宿主事件失败', error);
      }
    }
  }

  /** 释放全部订阅（manager.close 时调用）。 */
  function close() {
    for (const [host, record] of subscriptions) {
      try {
        record.unsubscribe?.();
      } catch (error) {
        warn(host, '退订宿主事件失败', error);
      }
    }
    subscriptions.clear();
    taskHosts.clear();
  }

  return {
    addTask,
    removeTask,
    close,
    /** 测试/诊断：当前各宿主事件引用计数。 */
    getRefCounts() {
      /** @type {Record<string, number>} */
      const counts = {};
      for (const [host, record] of subscriptions) {
        counts[host] = record.count;
      }
      return Object.freeze(counts);
    },
  };
}
