/**
 * B19 SessionDelivery（《入口装配设计》§6）。
 *
 * B15 只依赖 `sendPrompt(sessionId, text, meta?, options?)`：把提示词作为新的用户消息排队给 Agent，
 * 然后尽力把会话落盘。找不到 Agent 抛 not-found（B15 已 catch 并 log）。
 * `meta` 只按白名单写进消息 `source`（kind='trigger'），防止把任务配置/变量值带进会话日志；
 * `options.framing`（缺省 true）给正文加“触发器投递”围栏，格式对齐官方 schedule 插件
 * （固定标题 + 一行来源说明 + JSON 转义的动态字段），任务可用 `config.deliveryHint=false` 关掉。
 */

import { StoreError } from '../core/errors.js';

/** 围栏标题（模型可见的固定标记，对齐官方 schedule 插件的 `[SCHEDULE REMINDER]`）。 */
export const DELIVERY_FRAMING_HEADER = '[TRIGGER DELIVERY]';

/** 围栏来源说明：明确“自动化投递、不是用户刚输入的”。 */
export const DELIVERY_FRAMING_ORIGIN =
  "This is an automated message from the user's trigger task, not typed by the user.";

/**
 * 给投递正文加围栏：标题 + 来源说明 + JSON 转义的动态字段 + prompt_json 正文。
 *
 * 动态字段只取 `meta` 白名单；没有的值直接省略（不输出 `null` 噪音）。
 * 正文用 JSON 字符串保存，换行/引号不会破坏围栏边界（与官方 schedule 插件一致）。
 *
 * @param {string} text
 * @param {import('../contracts/index.js').DeliveryMeta | null | undefined} meta
 * @returns {string}
 */
export function framePrompt(text, meta) {
  const lines = [DELIVERY_FRAMING_HEADER, DELIVERY_FRAMING_ORIGIN];
  if (typeof meta?.taskId === 'string' && meta.taskId !== '') {
    lines.push(`task_id_json: ${JSON.stringify(meta.taskId)}`);
  }
  if (typeof meta?.taskName === 'string' && meta.taskName !== '') {
    lines.push(`task_name_json: ${JSON.stringify(meta.taskName)}`);
  }
  if (typeof meta?.triggerType === 'string' && meta.triggerType !== '') {
    lines.push(`trigger_type: ${JSON.stringify(meta.triggerType)}`);
  }
  if (Number.isFinite(meta?.firedAt)) {
    lines.push(`fired_at: ${JSON.stringify(new Date(meta.firedAt).toISOString())}`);
  }
  if (meta?.isDelayWake === true) {
    lines.push('delay_wake: true');
  }
  lines.push(`prompt_json: ${JSON.stringify(text)}`);
  return lines.join('\n');
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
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

  /**
   * @param {unknown} meta
   * @returns {Record<string, unknown>}
   */
  function buildSource(meta) {
    /** @type {Record<string, unknown>} */
    const source = { kind: 'trigger' };
    if (typeof meta?.taskId === 'string' && meta.taskId !== '') {
      source.taskId = meta.taskId;
    }
    if (typeof meta?.taskName === 'string' && meta.taskName !== '') {
      source.taskName = meta.taskName;
    }
    if (typeof meta?.triggerType === 'string' && meta.triggerType !== '') {
      source.triggerType = meta.triggerType;
    }
    if (Number.isFinite(meta?.firedAt)) {
      source.firedAt = Math.trunc(meta.firedAt);
    }
    if (meta?.isDelayWake === true) {
      source.isDelayWake = true;
    }
    return source;
  }

  /**
   * @param {string} sessionId
   * @param {string} text
   * @param {import('../contracts/index.js').DeliveryMeta | null} [meta]
   * @param {import('../contracts/index.js').SessionDeliveryOptions | null} [options]
   * @returns {Promise<void>}
   */
  async function sendPrompt(sessionId, text, meta, options) {
    if (meta !== undefined && meta !== null && !isPlainObject(meta)) {
      throw new StoreError('invalid-input', 'sendPrompt: meta 必须是 plain object 或省略');
    }
    if (options !== undefined && options !== null && !isPlainObject(options)) {
      throw new StoreError('invalid-input', 'sendPrompt: options 必须是 plain object 或省略');
    }
    if (options?.framing !== undefined && typeof options.framing !== 'boolean') {
      throw new StoreError('invalid-input', 'sendPrompt: options.framing 只允许 boolean 或省略');
    }
    const framing = options?.framing !== false;

    // 宿主当前实现是同步 get；await 兼容返回 Promise 的实现。
    const agent = await agents.get(sessionId);
    if (!agent) {
      throw new StoreError('not-found', `会话不存在或未激活: ${String(sessionId)}`);
    }
    if (typeof agent.followup !== 'function') {
      throw new StoreError('not-found', `会话没有可用的 Agent: ${String(sessionId)}`);
    }

    const message = createUserMessage({
      content: [{ type: 'text', text: framing ? framePrompt(text, meta) : text }],
      source: buildSource(meta),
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
