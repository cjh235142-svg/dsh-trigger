/**
 * B00 共享作用域引用解析。
 *
 * 变量（B09）和显式 KV（B22）只有 segment 规则不同，前缀解析、读回退顺序和
 * 写权限矩阵必须完全一致；这里只放纯函数，不依赖任务模型或 key-store。
 *
 * 解析结果：
 * - `{ kind: 'bare', sessionId: null, segment, fullName: segment }`
 * - `{ kind: 'sys', sessionId: null, segment, fullName: 'sys/<segment>' }`
 * - `{ kind: 'global', sessionId: null, segment, fullName: 'global/<segment>' }`
 * - `{ kind: 'session', sessionId, segment, fullName: '<sid>/<segment>' }`
 *
 * `allowVarEvent` 为真时，带前缀的 `var:<segment>` 额外返回 `varEvent: true`。
 */

import { ERROR_CODE } from '../contracts/index.js';
import { StoreError } from './errors.js';

/** 作用域前缀（`global` / `sys` / sessionId）；sessionId 不含 `/` 与 `:`。 */
const SCOPE_LABEL_PATTERN = /^[A-Za-z0-9_][0-9A-Za-z_.-]*$/;
const MAX_SCOPE_LABEL = 256;
const VAR_EVENT_MARKER = 'var:';
const NAME_PATTERN = /^[A-Za-z_][0-9A-Za-z._]*$/;

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message);
}

/**
 * @param {unknown} label
 * @returns {boolean}
 */
export function isValidScopeLabel(label) {
  return (
    typeof label === 'string'
    && label.length > 0
    && label.length <= MAX_SCOPE_LABEL
    && SCOPE_LABEL_PATTERN.test(label)
  );
}

/**
 * 变量名 / KV key segment 共用规则：首字符字母或下划线，其余字母数字点下划线；
 * 不允许结尾点、连续点。`-` / `:` / 空白/控制字符自然被拒绝。
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isValidNameSegment(name) {
  if (typeof name !== 'string' || name.length === 0) {
    return false;
  }
  if (!NAME_PATTERN.test(name)) {
    return false;
  }
  return !name.endsWith('.') && !name.includes('..');
}

/**
 * 解析裸名/完整名；segment 合法性由调用方传入。
 *
 * @param {unknown} rawName
 * @param {{
 *   validateSegment: (segment: string) => boolean,
 *   allowVarEvent?: boolean,
 * }} options
 * @returns {{
 *   kind: 'bare' | 'sys' | 'global' | 'session',
 *   sessionId: string | null,
 *   segment: string,
 *   fullName: string,
 *   varEvent?: boolean,
 * }}
 */
export function parseScopedRef(rawName, options) {
  if (rawName === null || rawName === undefined || typeof rawName !== 'string' || rawName.length === 0) {
    throw invalidInput('变量/键名必须是非空字符串');
  }
  if (options === null || typeof options !== 'object' || typeof options.validateSegment !== 'function') {
    throw invalidInput('parseScopedRef: validateSegment 必须是函数');
  }
  const { validateSegment, allowVarEvent = false } = options;

  const slash = rawName.indexOf('/');
  if (slash === -1) {
    if (!validateSegment(rawName)) {
      throw invalidInput(`非法名字: ${rawName}`);
    }
    return { kind: 'bare', sessionId: null, segment: rawName, fullName: rawName };
  }

  const label = rawName.slice(0, slash);
  const rest = rawName.slice(slash + 1);
  if (!isValidScopeLabel(label)) {
    throw invalidInput(`非法作用域前缀: ${label}`);
  }
  if (rest.length === 0) {
    throw invalidInput(`作用域前缀后缺少名字: ${rawName}`);
  }

  let segment = rest;
  let varEvent = false;
  if (allowVarEvent && rest.startsWith(VAR_EVENT_MARKER)) {
    segment = rest.slice(VAR_EVENT_MARKER.length);
    varEvent = true;
    if (!validateSegment(segment)) {
      throw invalidInput(`非法变量变更事件名: ${rawName}`);
    }
  } else if (!validateSegment(rest)) {
    throw invalidInput(`非法名字: ${rawName}`);
  }

  const fullName = varEvent ? `${label}/${VAR_EVENT_MARKER}${segment}` : rawName;
  if (label === 'sys') {
    return { kind: 'sys', sessionId: null, segment, fullName, ...(varEvent ? { varEvent } : {}) };
  }
  if (label === 'global') {
    return { kind: 'global', sessionId: null, segment, fullName, ...(varEvent ? { varEvent } : {}) };
  }
  return { kind: 'session', sessionId: label, segment, fullName, ...(varEvent ? { varEvent } : {}) };
}

/**
 * 读候选完整名，按变量现有语义排序：
 * - 会话裸名：自己会话 → global；
 * - 全局裸名：global；
 * - 显式 global / session：只该作用域；
 * - sys：空数组（由调用方决定是否拒绝）。
 *
 * @param {{ kind: string, sessionId: string | null, segment: string }} ref
 * @param {string | null} sessionId
 * @returns {string[]}
 */
export function readCandidates(ref, sessionId) {
  if (ref === null || typeof ref !== 'object') {
    throw invalidInput('readCandidates: ref 必须是对象');
  }
  if (ref.kind === 'bare') {
    return sessionId === null
      ? [`global/${ref.segment}`]
      : [`${sessionId}/${ref.segment}`, `global/${ref.segment}`];
  }
  if (ref.kind === 'global') {
    return [`global/${ref.segment}`];
  }
  if (ref.kind === 'session') {
    return [`${ref.sessionId}/${ref.segment}`];
  }
  return [];
}

/**
 * 统一写目标 + 权限矩阵。
 *
 * @param {{ kind: string, sessionId: string | null, segment: string, varEvent?: boolean }} ref
 * @param {string | null} sessionId
 * @param {{ reserved?: ReadonlySet<string> | null }} [options]
 * @returns {string}
 */
export function writeTarget(ref, sessionId, options = {}) {
  if (ref === null || typeof ref !== 'object') {
    throw invalidInput('writeTarget: ref 必须是对象');
  }
  if (ref.varEvent === true) {
    throw invalidInput('变量变更事件名不能作为写入目标');
  }
  const reserved = options.reserved ?? null;

  if (ref.kind === 'bare') {
    if (reserved !== null && reserved.has(ref.segment)) {
      throw invalidInput(`任务作用域变量只读，禁止写入: ${ref.segment}`);
    }
    return sessionId === null ? `global/${ref.segment}` : `${sessionId}/${ref.segment}`;
  }
  if (ref.kind === 'sys') {
    throw invalidInput(`sys/ 作用域只读，禁止写入: ${ref.fullName}`);
  }
  if (ref.kind === 'global') {
    if (sessionId !== null) {
      throw invalidInput(`会话任务不能写全局变量: ${ref.fullName}`);
    }
    return `global/${ref.segment}`;
  }
  if (sessionId !== null && ref.sessionId !== sessionId) {
    throw invalidInput(`会话任务不能写其他会话的变量: ${ref.fullName}`);
  }
  return `${ref.sessionId}/${ref.segment}`;
}
