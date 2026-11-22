/**
 * B19 SessionDelivery（《入口装配设计》§6）。
 *
 * B15 只依赖 `sendPrompt(sessionId, text)`：把提示词作为新的用户消息排队给 Agent，
 * 然后尽力把会话落盘。找不到 Agent 抛 not-found（B15 已 catch 并 log）。
 */

import { StoreError } from '../core/errors.js';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function resolveLogger(logger) {
  const noop = () => {};
  if (logger === undefined || logger === null) {
    return { debug: noop, info: noop, warn: noop, error: noop };
  }
  // Cordis 的 ctx.logger 是 callable object（typeof === 'function'）；function 与 object 都接受。
  if (typeof logger !== 'function' && (typeof logger !== 'object' || Array.isArray(logger))) {
    throw new StoreError('invalid-input', 'createSessionDelivery: logger 必须是对象或省略');
  }
  const pick = (level) => {
    const method = logger[level];
    if (typeof method !== 'function') {
      return noop;
    }
    return (...args) => {
      try {
        method.call(logger, ...args);
      } catch {
        // 日志实现自身异常不影响交付。
      }
    };
  };
  return { debug: pick('debug'), info: pick('info'), warn: pick('warn'), error: pick('error') };
}

/**
 * @param {object} options
 * @param {{ get: (sessionId: string) => unknown }} options.agents
 * @param {{ flush?: (session: unknown) => unknown }} options.sessions
 * @param {Function} options.createUserMessage
 * @param {import('../contracts/index.js').Logger} [options.logger]
 * @returns {import('../contracts/index.js').SessionDelivery}
 */
export function createSessionDelivery(options = {}) {
  if (!isPlainObject(options)) {
    throw new StoreError('invalid-input', 'createSessionDelivery: options 必须是对象');
  }
  const { agents, sessions, createUserMessage } = options;
  if (typeof agents !== 'object' || agents === null || typeof agents.get !== 'function') {
    throw new StoreError('invalid-input', 'createSessionDelivery: agents.get 必须是函数');
  }
  if (typeof createUserMessage !== 'function') {
    throw new StoreError('invalid-input', 'createSessionDelivery: createUserMessage 必须是函数');
  }
  if (
    sessions !== undefined
    && sessions !== null
    && (typeof sessions !== 'object' || Array.isArray(sessions))
  ) {
    throw new StoreError(
      'invalid-input',
      'createSessionDelivery: sessions 必须是对象或省略',
    );
  }
  const logger = resolveLogger(options.logger);

  /** @param {string} sessionId @param {string} text @returns {Promise<void>} */
  async function sendPrompt(sessionId, text) {
    // 宿主当前实现是同步 get；await 兼容返回 Promise 的实现。
    const agent = await agents.get(sessionId);
    if (!agent) {
      throw new StoreError('not-found', `会话不存在或未激活: ${String(sessionId)}`);
    }
    if (typeof agent.followup !== 'function') {
      throw new StoreError('not-found', `会话没有可用的 Agent: ${String(sessionId)}`);
    }

    const message = createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'trigger' },
    });
    agent.followup(message);

    if (sessions !== undefined && sessions !== null && typeof sessions.flush === 'function') {
      try {
        await sessions.flush(agent.session);
      } catch (error) {
        logger.warn(`delivery: 会话落盘失败（尽力而为，sessionId=${String(sessionId)}）`, error);
      }
    }
  }

  return Object.freeze({ sendPrompt });
}
