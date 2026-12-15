/**
 * B19 宿主适配器（《入口装配设计》§7）。
 *
 * 只把宿主能力收敛成内部约定：
 * - 宿主事件 payload → `{ sessionId, ... }`（多参数事件 `session/event` 用参数数组适配）；
 * - `ctx.sessions.list()` → 会话 id 数组；
 * - `ctx.on('tools/pre-execute', handler)` → disposer。
 *
 * 宿主 `ctx.on` 抛错或返回非函数时退化为 no-op + log，绝不把异常抛给调用方。
 * 本文件不 import 任何宿主包，可在仓库内单测。
 */

import { StoreError } from '../core/errors.js';

const NOOP = () => {};

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} logger
 * @returns {{ warn: Function, error: Function }}
 */
function resolveLogger(logger) {
  if (logger === undefined || logger === null) {
    return { warn: NOOP, error: NOOP };
  }
  // Cordis 的 ctx.logger 是 callable object（typeof === 'function'），function 与 object 都接受。
  if (typeof logger !== 'function' && (typeof logger !== 'object' || Array.isArray(logger))) {
    throw new StoreError('invalid-input', 'createHostEvents: logger 必须是对象或省略');
  }
  const pick = (level) =>
    typeof logger[level] === 'function'
      ? (...args) => {
          try {
            logger[level](...args);
          } catch {
            // 日志失败不影响宿主事件链。
          }
        }
      : NOOP;
  return { warn: pick('warn'), error: pick('error') };
}

/**
 * @param {unknown} host
 * @returns {Record<string, any>}
 */
function requireHost(host) {
  if (host === null || typeof host !== 'object' || Array.isArray(host) || typeof host.on !== 'function') {
    throw new StoreError('invalid-input', 'host-bridge: host.on 必须是函数');
  }
  return host;
}

/**
 * @param {Record<string, any>} host
 * @param {string} event
 * @param {Function} handler
 * @param {{ warn: Function, error: Function }} logger
 * @returns {() => void}
 */
function subscribeHostEvent(host, event, handler, logger) {
  let off;
  try {
    off = host.on(event, handler);
  } catch (error) {
    logger.error(`host-bridge: 订阅宿主事件失败（${event}）`, error);
    return NOOP;
  }
  if (typeof off !== 'function') {
    logger.warn(`host-bridge: 宿主事件 ${event} 未返回 disposer，降级为 no-op`);
    return NOOP;
  }
  return off;
}

/**
 * 宿主事件 payload → 内部约定。
 *
 * @param {string} hostName
 * @param {unknown} payload
 * @returns {unknown}
 */
export function adaptHostPayload(hostName, payload) {
  if (hostName === 'session/event') {
    const session = Array.isArray(payload) ? payload[0] : null;
    const event = Array.isArray(payload) ? payload[1] : undefined;
    const sessionId = isPlainObject(session) ? session.id : undefined;
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw new StoreError('invalid-input', 'host-bridge: session/event 缺少 session.id');
    }
    if (event === undefined || event === null) {
      throw new StoreError('invalid-input', 'host-bridge: session/event 缺少 event');
    }
    return { sessionId, session, event };
  }
  if (hostName === 'session/disposed') {
    const sessionId = isPlainObject(payload) ? payload.id : undefined;
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw new StoreError('invalid-input', 'host-bridge: session/disposed 缺少 payload.id');
    }
    return { sessionId };
  }
  if (hostName === 'agent/error') {
    const sessionId = isPlainObject(payload)
      ? payload.agent?.session?.id
      : undefined;
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw new StoreError('invalid-input', 'host-bridge: agent/error 缺少 agent.session.id');
    }
    return { sessionId, error: payload.error };
  }
  return payload;
}

/**
 * @param {Record<string, any>} host
 * @returns {{ subscribe: (hostName: string, handler: (payload: unknown) => void) => () => void }}
 */
export function createHostEvents(host) {
  const resolved = requireHost(host);
  const logger = resolveLogger(resolved.logger);

  /**
   * @param {string} hostName
   * @param {(payload: unknown) => void} handler
   * @returns {() => void}
   */
  function subscribe(hostName, handler) {
    if (typeof hostName !== 'string' || hostName.length === 0) {
      throw new StoreError('invalid-input', 'host-bridge: 宿主事件名必须是非空字符串');
    }
    if (typeof handler !== 'function') {
      throw new StoreError('invalid-input', 'host-bridge: 事件 handler 必须是函数');
    }
    return subscribeHostEvent(
      resolved,
      hostName,
      (...args) => {
        // Cordis 事件可能传多个参数：session/event 是 (session, event)；
        // 单参数事件保持原 payload，避免改变既有适配器的形状。
        const payload = args.length === 1 ? args[0] : args;
        let adapted;
        try {
          adapted = adaptHostPayload(hostName, payload);
        } catch (error) {
          logger.warn(`host-bridge: 丢弃无法适配的宿主事件 ${hostName}`, error);
          return;
        }
        try {
          handler(adapted);
        } catch (error) {
          logger.error(`host-bridge: 宿主事件 ${hostName} 的 handler 抛错（已隔离）`, error);
        }
      },
      logger,
    );
  }

  return Object.freeze({ subscribe });
}

/**
 * @param {Record<string, any>} host
 * @returns {() => string[]}
 */
export function createListHostSessions(host) {
  if (
    host === null
    || typeof host !== 'object'
    || Array.isArray(host)
    || typeof host.sessions !== 'object'
    || host.sessions === null
    || typeof host.sessions.list !== 'function'
  ) {
    throw new StoreError('invalid-input', 'host-bridge: host.sessions.list 必须是函数');
  }
  const sessions = host.sessions;
  return () => {
    const list = sessions.list();
    if (!Array.isArray(list)) {
      throw new StoreError('storage-error', 'host-bridge: host.sessions.list() 必须返回数组');
    }
    return list.map((session) => (isPlainObject(session) ? session.id : undefined));
  };
}

/**
 * B17 `onPreExecute` 注册器：构造 authorizer 时传入，按需注册 waterfall 监听。
 *
 * @param {Record<string, any>} host
 * @returns {(handler: Function) => () => void}
 */
export function createPreExecuteRegistrar(host) {
  const resolved = requireHost(host);
  const logger = resolveLogger(resolved.logger);
  return (handler) => {
    if (typeof handler !== 'function') {
      throw new StoreError('invalid-input', 'host-bridge: tools/pre-execute handler 必须是函数');
    }
    return subscribeHostEvent(resolved, 'tools/pre-execute', handler, logger);
  };
}
