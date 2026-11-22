/**
 * B17 auth 内置授权规则。
 *
 * 规则是纯对象：`evaluate` 判定 allow/ask/deny，`reason` / `displayReason`
 * 只生成文案，不读写任务、变量或池。B18 在注册工具时直接用这些构造器：
 *
 * - `currentSessionTask()`：任务/变量/执行记录按 scope 判定（§5）；
 * - `askAll({ subject })`：池/白名单的任何操作都 ask；
 * - `allowAll()`：无 scope 的只读元信息工具直接放行。
 *
 * 文案只带 scope 标识（sessionId / global），不包含提示词、变量值等参数内容。
 */

/** 作用域参数缺省时表示“当前会话”。 */
const GLOBAL_SCOPE = 'global';

/** askAll 未提供 subject 时的兜底文案。 */
const DEFAULT_SUBJECT = '该资源';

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
 * 解析工具参数里的 `scope`（《授权设计》§5）。
 *
 * - 省略 / null / 空字符串 → 当前会话；
 * - `"global"` → 全局作用域；
 * - 其它字符串 → 指定会话 id；
 * - 其它类型不猜作用域，按当前会话处理（B18/B16 会拒绝非法参数）。
 *
 * @param {unknown} args 工具参数（不要求是 plain object）
 * @param {string | undefined} callerSessionId 调用者会话 id
 * @returns {{ kind: 'current', sessionId: string | undefined }
 *   | { kind: 'global' }
 *   | { kind: 'session', sessionId: string }}
 */
export function parseScope(args, callerSessionId) {
  const scope = isPlainObject(args) ? args.scope : undefined;
  if (scope === undefined || scope === null || scope === '') {
    return { kind: 'current', sessionId: callerSessionId };
  }
  if (scope === GLOBAL_SCOPE) {
    return { kind: 'global' };
  }
  if (typeof scope === 'string') {
    return { kind: 'session', sessionId: scope };
  }
  return { kind: 'current', sessionId: callerSessionId };
}

/**
 * 一次 ask 的目标描述。
 *
 * @param {unknown} args
 * @returns {{ kind: 'global', key: string, reason: string }
 *   | { kind: 'session', key: string, reason: string }}
 */
function askTarget(args) {
  const scope = parseScope(args, undefined);
  if (scope.kind === 'global') {
    return {
      kind: 'global',
      key: GLOBAL_SCOPE,
      reason: `dsh-trigger 需要用户授权：访问全局作用域（${GLOBAL_SCOPE}）的任务`,
    };
  }
  // 只有“当前会话”和“指定会话”两种；当前会话不会进入 ask。
  const sessionId = scope.sessionId === undefined ? '未知会话' : scope.sessionId;
  return {
    kind: 'session',
    key: sessionId,
    reason: `dsh-trigger 需要用户授权：访问会话 ${sessionId} 的任务`,
  };
}

/**
 * 当前会话任务/变量/记录的授权规则（《授权设计》§3、§5）。
 *
 * `scope` 缺省或等于调用者会话 → allow；`"global"` 或其它 sessionId → ask。
 *
 * @returns {import('../contracts/index.js').ToolAuthRule}
 */
export function currentSessionTask() {
  return {
    evaluate({ args, callerSessionId }) {
      const scope = parseScope(args, callerSessionId);
      if (scope.kind === 'current') {
        return 'allow';
      }
      if (scope.kind === 'session' && scope.sessionId === callerSessionId) {
        return 'allow';
      }
      return 'ask';
    },
    reason(args) {
      return askTarget(args).reason;
    },
    displayReason(args) {
      const target = askTarget(args);
      if (target.kind === 'global') {
        return {
          en: 'dsh-trigger needs approval to access tasks in the global scope',
          zh: 'dsh-trigger 需要授权访问全局作用域的任务',
        };
      }
      return {
        en: `dsh-trigger needs approval to access tasks in session ${target.key}`,
        zh: `dsh-trigger 需要授权访问会话 ${target.key} 的任务`,
      };
    },
  };
}

/**
 * 永远 ask 的规则：提示词池/事件池/安全白名单的任何操作（含查看）。
 *
 * @param {{ subject?: string }} [options] 资源名，如 `提示词池`、`安全白名单`
 * @returns {import('../contracts/index.js').ToolAuthRule}
 */
export function askAll(options = {}) {
  const raw = options !== null && typeof options === 'object' ? options.subject : undefined;
  const subject = typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : DEFAULT_SUBJECT;
  return {
    evaluate: () => 'ask',
    reason: () => `dsh-trigger 需要用户授权：访问${subject}`,
    displayReason: () => ({
      en: `dsh-trigger needs approval to access ${subject}`,
      zh: `dsh-trigger 需要授权访问${subject}`,
    }),
  };
}

/**
 * 永远放行的规则：无 scope 的只读元信息工具（如工具清单）。
 *
 * @returns {import('../contracts/index.js').ToolAuthRule}
 */
export function allowAll() {
  return {
    evaluate: () => 'allow',
  };
}
