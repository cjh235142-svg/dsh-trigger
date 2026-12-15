/**
 * B14 特殊函数实现：`sendEvent` / `sendHostEvent` / `sentEventPool` / `sendPrompt`。
 *
 * 这些函数只把副作用（内部事件、宿主事件、渲染后的提示词）追加到当前求值上下文的
 * `events` / `hostEvents` / `prompts` 数组，不派发、不交付、不落盘（B15 负责）。
 */

import {
  ERROR_CODE,
  INTEROP_EVENT_NAME_MAX,
  INTEROP_HOST_EVENT_MAX_BYTES,
  INTEROP_OUT_PREFIX,
} from '../contracts/index.js';
import { StoreError } from '../core/errors.js';

/** `sentEventPool` 单次最多抽的事件数（运行期 clamp 上限）。 */
export const MAX_EVENT_POOL_COUNT = 100;

/** 出站宿主事件 data 的 JSON 字节上限。 */
export const HOST_EVENT_DATA_MAX_BYTES = INTEROP_HOST_EVENT_MAX_BYTES;

/**
 * 动作特殊函数的签名（仅 action 模式；供 B01 parser 生成 call 节点时校验）。
 */
export const SPECIAL_FUNCTION_SIGNATURES = Object.freeze({
  sendPrompt: { args: ['string'], modes: ['action'] },
  sendEvent: { args: ['string'], modes: ['action'] },
  sendHostEvent: { args: ['string', 'any'], optional: 1, modes: ['action'] },
  sentEventPool: { args: ['string', 'number'], optional: 1, modes: ['action'] },
  storeKey: { args: ['string', 'any'], modes: ['action'] },
  readKey: { args: ['string', 'any'], optional: 1, modes: ['filter', 'action'] },
});

/** 作用域前缀（`global` / `sys` / sessionId）；sessionId 不含 `/` 与 `:`。 */
const SCOPE_LABEL_RE = /^[A-Za-z0-9_][0-9A-Za-z_.-]*$/;
/** 事件名剩余部分；与 B09 变量/事件名规则一致（允许点分层次）。 */
const NAME_RE = /^[A-Za-z_][0-9A-Za-z._]*$/;

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message);
}

/**
 * @param {unknown} name
 * @returns {boolean}
 */
function isValidRemainder(name) {
  return (
    typeof name === 'string'
    && NAME_RE.test(name)
    && !name.endsWith('.')
    && !name.includes('..')
  );
}

/**
 * 裸名按任务作用域补全为完整事件名；已带前缀原样返回（并做名字格式校验）。
 *
 * 运行期的补全以 B09 `getEventFullName` 为准；这个纯函数供创建期 AST 校验
 * 在没有 taskStorage 时复用，语义保持一致。
 *
 * @param {string | null} sessionId
 * @param {string} name
 * @returns {string}
 */
export function completeEventName(sessionId, name) {
  if (typeof name !== 'string' || name.length === 0) {
    throw invalidInput('事件名必须是非空字符串');
  }
  const slash = name.indexOf('/');
  if (slash === -1) {
    if (!isValidRemainder(name)) {
      throw invalidInput(`非法事件名: ${name}`);
    }
    return `${sessionId === null ? 'global' : sessionId}/${name}`;
  }

  const prefix = name.slice(0, slash);
  const rest = name.slice(slash + 1);
  if (!SCOPE_LABEL_RE.test(prefix) || !isValidRemainder(rest)) {
    throw invalidInput(`非法事件名: ${name}`);
  }
  return name;
}

/**
 * 事件**发送**权限矩阵（监听不受限，见《任务模型设计》§5）：
 *
 * | 任务 | 裸名 | global/x | ownSid/x | otherSid/x | sys/x |
 * |---|---|---|---|---|---|
 * | 全局（null） | global/x | ✅ | ✅ | ✅ | ❌ |
 * | 会话（s） | s/x | ❌ | ✅ | ❌ | ❌ |
 *
 * @param {string | null} sessionId
 * @param {string} fullName 完整事件名
 * @returns {void}
 */
export function assertEventSendPermission(sessionId, fullName) {
  if (typeof fullName !== 'string' || fullName.length === 0) {
    throw invalidInput('事件名必须是非空字符串');
  }
  const slash = fullName.indexOf('/');
  if (slash === -1) {
    throw invalidInput(`事件名缺少作用域前缀: ${fullName}`);
  }
  const prefix = fullName.slice(0, slash);
  if (prefix === 'sys') {
    throw invalidInput(`sys/ 事件只读，禁止发送: ${fullName}`);
  }
  if (sessionId !== null && prefix !== sessionId) {
    throw invalidInput(
      `会话任务只能发送自己会话的事件: ${fullName}（当前任务作用域是会话 ${sessionId}；`
        + '要发 global/ 事件请用 scope=global 创建任务并完成授权；'
        + '或改用裸名事件（自动补当前会话）',
    );
  }
}

/**
 * 创建期校验：字符串字面量事件名 → 补全 + 发送权限。
 *
 * @param {string | null} sessionId
 * @param {unknown} name
 * @returns {void}
 */
export function validateSendEventTarget(sessionId, name) {
  assertEventSendPermission(sessionId, completeEventName(sessionId, name));
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorReason(error) {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/**
 * `sendEvent(name)`：补全完整名、校验发送权限、按序追加 `events`。
 *
 * @param {{
 *   task: import('../contracts/index.js').Task,
 *   taskStorage: Pick<import('../contracts/index.js').TaskStorage, 'getEventFullName'>,
 *   events: string[],
 * }} deps
 * @param {unknown} name
 * @returns {string} 完整事件名
 */
export function sendEvent(deps, name) {
  const { task, taskStorage, events } = deps;
  if (typeof name !== 'string' || name.length === 0) {
    throw invalidInput('sendEvent: 事件名必须是非空字符串');
  }
  const fullName = taskStorage.getEventFullName(task.sessionId, name);
  assertEventSendPermission(task.sessionId, fullName);
  events.push(fullName);
  return fullName;
}

/**
 * `sentEventPool(name, count)`：从事件池抽 count 条，逐条走 sendEvent 的
 * 补全/权限；非法条目 log warn 跳过。返回实际发送条数，0 条 → None。
 *
 * @param {{
 *   task: import('../contracts/index.js').Task,
 *   taskStorage: Pick<import('../contracts/index.js').TaskStorage, 'getEventFullName'>,
 *   poolStore: Pick<import('../contracts/index.js').PoolStore, 'draw'>,
 *   events: string[],
 *   logger: import('../contracts/index.js').Logger,
 * }} deps
 * @param {unknown} name
 * @param {unknown} [count]
 * @returns {number | null}
 */
export function sentEventPool(deps, name, count) {
  const { task, taskStorage, poolStore, events, logger } = deps;
  if (typeof name !== 'string' || name.length === 0) {
    throw invalidInput('sentEventPool: 池名必须是非空字符串');
  }

  const requested = count === undefined ? 1 : count;
  if (typeof requested !== 'number' || !Number.isInteger(requested) || requested < 1) {
    throw invalidInput(`sentEventPool: count 必须是正整数: ${String(count)}`);
  }
  const limited = Math.min(requested, MAX_EVENT_POOL_COUNT);

  const entries = poolStore.draw('event', name, limited);
  if (!Array.isArray(entries) || entries.length === 0) {
    return null;
  }

  let sent = 0;
  for (const entry of entries) {
    try {
      sendEvent({ task, taskStorage, events }, entry === undefined || entry === null ? undefined : entry.value);
      sent += 1;
    } catch (error) {
      logger.warn(
        `action-exec: sentEventPool 跳过非法事件条目 ${String(entry?.value)}（${errorReason(error)}）`,
      );
    }
  }
  return sent === 0 ? null : sent;
}

/**
 * `sendPrompt(template)`：渲染模板并追加 `prompts`。全局任务（无会话）→ log + None。
 *
 * @param {{
 *   task: import('../contracts/index.js').Task,
 *   expressionEngine: Pick<object, 'render'>,
 *   context: import('../contracts/index.js').EvalContext,
 *   prompts: string[],
 *   logger: import('../contracts/index.js').Logger,
 * }} deps
 * @param {unknown} template
 * @returns {string | null}
 */
export function sendPrompt(deps, template) {
  const { task, expressionEngine, context, prompts, logger } = deps;
  if (typeof template !== 'string') {
    throw invalidInput('sendPrompt: 模板必须是字符串');
  }
  if (task.sessionId === null) {
    logger.warn('action-exec: 全局任务没有会话，sendPrompt 已忽略');
    return null;
  }

  const rendered = expressionEngine.render(template, context);
  if (rendered === '') {
    return null;
  }
  prompts.push(rendered);
  return rendered;
}


/**
 * 校验并拼出出站宿主事件全名。
 *
 * @param {unknown} name
 * @returns {string}
 */
export function normalizeHostEventName(name) {
  if (typeof name !== 'string' || name.length === 0) {
    throw invalidInput('sendHostEvent: name 必须是非空字符串');
  }
  if (name.length > INTEROP_EVENT_NAME_MAX) {
    throw invalidInput(`sendHostEvent: name 不能超过 ${INTEROP_EVENT_NAME_MAX} 字符`);
  }
  if (name.includes('/')) {
    throw invalidInput(`sendHostEvent: name 不能包含 "/": ${name}`);
  }
  if (name.startsWith('var:')) {
    throw invalidInput(`sendHostEvent: name 不能以 var: 开头: ${name}`);
  }
  if (!isValidRemainder(name)) {
    throw invalidInput(`sendHostEvent: 非法事件名: ${name}`);
  }
  return `${INTEROP_OUT_PREFIX}${name}`;
}

/**
 * 解析出站 data。
 *
 * 表达式语言目前只有标量字面量；第二个参数是字符串时按 JSON 解析，
 * 因此 `sendHostEvent("x", '{"ok":true}')` 可以发送对象。
 *
 * @param {unknown} data
 * @param {boolean} hasData
 * @returns {unknown}
 */
export function normalizeHostEventData(data, hasData) {
  if (!hasData) {
    return undefined;
  }
  let value = data;
  if (typeof data === 'string') {
    try {
      value = JSON.parse(data);
    } catch (error) {
      throw invalidInput(
        `sendHostEvent: data 字符串必须是合法 JSON（${error instanceof Error ? error.message : String(error)}）`,
      );
    }
  }
  let json;
  try {
    json = JSON.stringify(value);
  } catch (error) {
    throw invalidInput(
      `sendHostEvent: data 无法 JSON 序列化（${error instanceof Error ? error.message : String(error)}）`,
    );
  }
  if (json === undefined) {
    throw invalidInput('sendHostEvent: data 无法 JSON 序列化');
  }
  if (Buffer.byteLength(json, 'utf8') > HOST_EVENT_DATA_MAX_BYTES) {
    throw invalidInput(`sendHostEvent: data 超过 ${HOST_EVENT_DATA_MAX_BYTES} 字节`);
  }
  return value;
}

/**
 * `sendHostEvent(name, data?)`：把出站宿主事件收集到本轮副作用，不立即发送。
 *
 * @param {{ hostEvents: Array<{ name: string, data: unknown }> }} deps
 * @param {unknown} name
 * @param {unknown} [data]
 * @param {boolean} [hasData]
 * @returns {string | null}
 */
export function sendHostEvent(deps, name, data, hasData = false) {
  if (name === undefined || name === null) {
    return null;
  }
  const fullName = normalizeHostEventName(name);
  const payload = normalizeHostEventData(data, hasData);
  deps.hostEvents.push({ name: fullName, data: payload });
  return fullName;
}
