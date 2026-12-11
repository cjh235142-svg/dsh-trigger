/**
 * B09 变量/事件名字与作用域解析（纯函数）。
 *
 * 名字规则（《任务模型设计》§4.2 / §5.6）：
 * - 剩余部分 `[0-9A-Za-z._]`，首字符 `[a-zA-Z_]`，区分大小写；
 * - `:` 保留给 `var:` 语法，`/` 只用于作用域前缀；
 * - 事件允许点分层次，前缀匹配按 `.` 分层（不是裸字符串前缀）。
 *
 * 本模块只依赖 contracts 与 core/errors；不持有任何状态。
 */

import { ERROR_CODE, TASK_STATE_VAR_NAMES } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';

const NAME_PATTERN = /^[A-Za-z_][0-9A-Za-z._]*$/;
/**
 * 事件名比变量名多一个 `-`（用户/上游事件常用 deplo​y-done 这类写法）。
 * 变量名保持严格：表达式里 `a-b` 是减法，允许 `-` 会让裸名引用产生歧义。
 */
const EVENT_NAME_PATTERN = /^[A-Za-z_][0-9A-Za-z._-]*$/;
/** 作用域前缀（`global` / `sys` / sessionId）；sessionId 不含 `/` 与 `:`。 */
const SCOPE_LABEL_PATTERN = /^[A-Za-z0-9_][0-9A-Za-z_.-]*$/;
const VAR_EVENT_MARKER = 'var:';
const TASK_STATE_VARS = new Set(TASK_STATE_VAR_NAMES);

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 */
function invalidInput(message, options) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message, options);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidVarValue(value) {
  if (value === null) {
    return true;
  }
  switch (typeof value) {
    case 'boolean':
    case 'string':
      return true;
    case 'number':
      return Number.isFinite(value);
    default:
      return false;
  }
}

/**
 * 校验变量值：只允许 `null | boolean | number | string`（number 必须有限）。
 *
 * @param {unknown} value
 * @returns {asserts value is null | boolean | number | string}
 */
export function assertVarValue(value) {
  if (!isValidVarValue(value)) {
    throw invalidInput(`变量值只允许标量（null/boolean/number/string）: ${String(value)}`);
  }
}

/**
 * 名字剩余部分（不含作用域前缀）是否合法。
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isValidVarName(name) {
  if (typeof name !== 'string' || name.length === 0) {
    return false;
  }
  if (!NAME_PATTERN.test(name)) {
    return false;
  }
  // 点分层次不允许空段：拒绝结尾点与连续点。
  return !name.endsWith('.') && !name.includes('..');
}

/**
 * 事件名剩余部分：与变量名同样的点分层规则，但额外允许 `-`。
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isValidEventRemainder(name) {
  if (typeof name !== 'string' || name.length === 0) {
    return false;
  }
  if (!EVENT_NAME_PATTERN.test(name)) {
    return false;
  }
  return !name.endsWith('.') && !name.includes('..');
}

/**
 * @param {unknown} label
 * @returns {boolean}
 */
function isValidScopeLabel(label) {
  return (
    typeof label === 'string' &&
    label.length > 0 &&
    label.length <= 256 &&
    SCOPE_LABEL_PATTERN.test(label)
  );
}

/**
 * sessionId 必须是 null 或非空字符串。
 *
 * @param {unknown} sessionId
 * @returns {asserts sessionId is string | null}
 */
export function assertSessionId(sessionId) {
  if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
    throw invalidInput('sessionId 必须是 null 或非空字符串');
  }
}

/**
 * 作用域标签：全局任务为 `global`，会话任务为 sessionId。
 *
 * @param {string | null} sessionId
 * @returns {string}
 */
function scopeLabel(sessionId) {
  return sessionId === null ? 'global' : sessionId;
}

/**
 * 解析完整名/裸名。
 *
 * 返回：
 * - `{ kind: 'bare', name }`
 * - `{ kind: 'sys', name }`
 * - `{ kind: 'global', name }`
 * - `{ kind: 'session', sessionId, name }`
 *
 * `allowVarEvent` 为真时，剩余部分额外接受 `var:<合法变量名>`（运行期变量变更事件）。
 * `eventRemainder` 为真时，非 `var:` 的剩余部分按事件名规则校验（额外允许 `-`）。
 *
 * @param {unknown} rawName
 * @param {{ allowVarEvent?: boolean, eventRemainder?: boolean }} [options]
 * @returns {{ kind: 'bare' | 'sys' | 'global' | 'session', sessionId: string | null, name: string, fullName: string }}
 */
export function parseScopedName(rawName, options = {}) {
  const { allowVarEvent = false, eventRemainder = false } = options;
  const isValidRemainder = eventRemainder ? isValidEventRemainder : isValidVarName;
  if (typeof rawName !== 'string' || rawName.length === 0) {
    throw invalidInput('变量/事件名必须是非空字符串');
  }
  const slash = rawName.indexOf('/');
  if (slash === -1) {
    if (!isValidRemainder(rawName)) {
      throw invalidInput(`非法名字: ${rawName}`);
    }
    return { kind: 'bare', sessionId: null, name: rawName, fullName: rawName };
  }

  const label = rawName.slice(0, slash);
  const rest = rawName.slice(slash + 1);
  if (!isValidScopeLabel(label)) {
    throw invalidInput(`非法作用域前缀: ${label}`);
  }
  if (rest.length === 0) {
    throw invalidInput(`作用域前缀后缺少名字: ${rawName}`);
  }

  let name = rest;
  if (allowVarEvent && rest.startsWith(VAR_EVENT_MARKER)) {
    name = rest.slice(VAR_EVENT_MARKER.length);
    if (!isValidVarName(name)) {
      throw invalidInput(`非法变量变更事件名: ${rawName}`);
    }
  } else if (!isValidRemainder(rest)) {
    throw invalidInput(`非法名字: ${rawName}`);
  }

  if (label === 'sys') {
    return { kind: 'sys', sessionId: null, name, fullName: rawName };
  }
  if (label === 'global') {
    return { kind: 'global', sessionId: null, name, fullName: rawName };
  }
  return { kind: 'session', sessionId: label, name, fullName: rawName };
}

/**
 * 校验“配置里的事件名”必须是完整名（`sys/`、`global/`、`<sid>/`）。
 *
 * @param {unknown} name
 * @returns {void}
 */
export function validateEventFullName(name) {
  const parsed = parseScopedName(name, { eventRemainder: true });
  if (parsed.kind === 'bare') {
    throw invalidInput(`事件名必须带作用域前缀: ${String(name)}`);
  }
}

/**
 * 是否是变量变更事件全名（`<scope>/var:<name>`）。
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isVarEventFullName(name) {
  if (typeof name !== 'string') {
    return false;
  }
  const slash = name.indexOf('/');
  return slash !== -1 && name.slice(slash + 1).startsWith('var:');
}

/**
 * 校验任务配置里的触发事件名（§3.2/§5.6）。接受：
 *
 * - 裸事件名（`[0-9A-Za-z._]`、首字符字母/下划线）= 任务所属作用域；
 * - 裸 `var:<name>`（变量变更事件）= 任务所属作用域；
 * - 完整事件名（`sys/…`、`global/…`、`<sid>/…`）；
 * - 完整变量变更事件名（`<global|sid>/var:<name>`）。
 *
 * 拒绝：`sys/var:<name>`（系统变量只读）、非法字符、`:` 出现在非 `var:` 段。
 * 裸名不补前缀；建索引时用 `expandTriggerEventName` 按 scope 展开。
 *
 * @param {unknown} name
 * @returns {void}
 */
export function validateTriggerEventName(name) {
  if (typeof name !== 'string' || name.length === 0) {
    throw invalidInput('触发事件名必须是非空字符串');
  }
  if (!name.includes('/')) {
    if (name.startsWith(VAR_EVENT_MARKER)) {
      if (!isValidVarName(name.slice(VAR_EVENT_MARKER.length))) {
        throw invalidInput(`非法变量变更事件名: ${name}`);
      }
      return;
    }
    if (!isValidEventRemainder(name)) {
      throw invalidInput(`非法触发事件名: ${name}`);
    }
    return;
  }
  const parsed = parseScopedName(name, { allowVarEvent: true, eventRemainder: true });
  if (isVarEventFullName(name) && parsed.kind === 'sys') {
    throw invalidInput(`sys/ 变量为只读，不会产生变更事件: ${String(name)}`);
  }
}

/**
 * 把配置里的触发事件名展开成运行时完整名（`《任务模型设计》§5.1`）：
 *
 * - 名字含 `/` = 调用方已给完整名，原样返回（不校验、不改写）；
 * - 裸名 / 裸 `var:<name>` = 任务所属作用域 → `<global|sessionId>/<name>`。
 *
 * 纯函数；B09 建事件索引与 B12 判断宿主事件订阅共用。
 *
 * @param {string | null} sessionId null = 全局作用域
 * @param {unknown} name 裸名、裸 var:<name> 或完整名
 * @returns {string}
 */
export function expandTriggerEventName(sessionId, name) {
  assertSessionId(sessionId);
  if (typeof name !== 'string' || name.length === 0) {
    throw invalidInput('触发事件名必须是非空字符串');
  }
  if (name.includes('/')) {
    return name;
  }
  if (name.startsWith(VAR_EVENT_MARKER)) {
    const varName = name.slice(VAR_EVENT_MARKER.length);
    if (!isValidVarName(varName)) {
      throw invalidInput(`非法变量变更事件名: ${name}`);
    }
    return `${scopeLabel(sessionId)}/${VAR_EVENT_MARKER}${varName}`;
  }
  if (!isValidEventRemainder(name)) {
    throw invalidInput(`非法触发事件名: ${name}`);
  }
  return `${scopeLabel(sessionId)}/${name}`;
}

/**
 * 非抛出版本；供 B16/测试使用。
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isTriggerEventName(name) {
  try {
    validateTriggerEventName(name);
    return true;
  } catch {
    return false;
  }
}

/**
 * 非抛出版本；供 B16/测试使用。
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isEventFullName(name) {
  try {
    validateEventFullName(name);
    return true;
  } catch {
    return false;
  }
}

/**
 * 事件的各级祖先名（含自身），供“监听名 N 匹配事件 E”反查：
 *
 *   global/weather.rain → ['global/weather.rain', 'global/weather']
 *
 * 监听名必须非空，所以不会产出 `global/` 这样的祖先。
 *
 * @param {string} fullName 已校验的完整事件名
 * @returns {string[]}
 */
export function eventAncestorNames(fullName) {
  const slash = fullName.indexOf('/');
  if (slash === -1) {
    return [fullName];
  }
  const prefix = fullName.slice(0, slash + 1);
  let rest = fullName.slice(slash + 1);
  const names = [fullName];
  if (rest.startsWith('var:')) {
    // 变量名是精确标识，不做点分层次前缀匹配（a 不应命中 a.b 的变更）。
    return names;
  }
  while (true) {
    const dot = rest.lastIndexOf('.');
    if (dot <= 0) {
      break;
    }
    rest = rest.slice(0, dot);
    names.push(prefix + rest);
  }
  return names;
}

/**
 * 写目标解析与权限矩阵（§4.4）：
 *
 * | 任务 | 裸名 | global/x | ownSid/x | otherSid/x | sys/x |
 * |---|---|---|---|---|---|
 * | 全局（null） | global/名 | ✅ | ✅ | ✅ | ❌ |
 * | 会话（s） | s/名 | ❌ | ✅ | ❌ | ❌ |
 *
 * 裸名命中任务只读状态名（TASK_STATE_VAR_NAMES）时静态拒绝。
 *
 * @param {string | null} sessionId 发起写入的任务所在 scope（null = 全局任务）
 * @param {unknown} name
 * @returns {string} 完整写目标名
 */
export function resolveWriteTarget(sessionId, name) {
  assertSessionId(sessionId);
  const parsed = parseScopedName(name);

  if (parsed.kind === 'bare') {
    if (TASK_STATE_VARS.has(parsed.name)) {
      throw invalidInput(`任务作用域变量只读，禁止写入: ${parsed.name}`);
    }
    return sessionId === null ? `global/${parsed.name}` : `${sessionId}/${parsed.name}`;
  }
  if (parsed.kind === 'sys') {
    throw invalidInput(`sys/ 作用域只读，禁止写入: ${parsed.fullName}`);
  }
  if (parsed.kind === 'global') {
    if (sessionId !== null) {
      throw invalidInput(`会话任务不能写全局变量: ${parsed.fullName}`);
    }
    return `global/${parsed.name}`;
  }
  if (sessionId !== null && parsed.sessionId !== sessionId) {
    throw invalidInput(`会话任务不能写其他会话的变量: ${parsed.fullName}`);
  }
  return `${parsed.sessionId}/${parsed.name}`;
}

/**
 * 只校验写目标（§6.5 的 validateWriteTarget）：非法/越权抛 invalid-input，无返回值。
 *
 * @param {string | null} sessionId
 * @param {unknown} name
 * @returns {void}
 */
export function validateWriteTarget(sessionId, name) {
  resolveWriteTarget(sessionId, name);
}

/**
 * 变量变更事件全名：`global/x` → `global/var:x`，`s/x` → `s/var:x`。
 *
 * @param {unknown} fullVarName
 * @returns {string}
 */
export function makeVarEventFullName(fullVarName) {
  const parsed = parseScopedName(fullVarName);
  if (parsed.kind === 'bare') {
    throw invalidInput(`变量变更事件需要完整变量名: ${String(fullVarName)}`);
  }
  if (parsed.kind === 'sys') {
    throw invalidInput(`sys/ 变量不允许写，没有变更事件: ${parsed.fullName}`);
  }
  const prefix = parsed.kind === 'global' ? 'global' : parsed.sessionId;
  return `${prefix}/${VAR_EVENT_MARKER}${parsed.name}`;
}
