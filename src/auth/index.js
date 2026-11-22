/**
 * B17 auth：插件工具的授权决策层。
 *
 * 行为见《授权设计.md》：
 * - 只处理 B18 注册过规则的工具；未注册工具直接 `next()`，不干预其他插件；
 * - 决策只有 allow / ask / deny 三种，`ask` 交给宿主审批（本模块不接触 `ctx.approval`）；
 * - 识别不出调用会话、规则抛错/返回未知值、已关闭 → deny（fail closed）；
 * - 规则按工具名精确匹配；重复注册覆盖并 warn，注销只删除本次注册的那条；
 * - 不读取工具参数内容，日志只打工具名与错误原因（避免提示词等敏感信息落日志）。
 *
 * P2 增补**动作级规则**（`registerActionRule` / `evaluateAction`，供 B20 Remote 使用）：
 * 与工具规则并列但互不影响（`handle` 只读工具规则，`evaluateAction` 只读动作规则），
 * 同样 fail closed（未注册/参数非法/规则抛错/关闭 → deny）。
 */

import { StoreError } from '../core/errors.js';

const INVALID_INPUT = 'invalid-input';

const NOOP = () => {};

const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/** 共享的空参数对象；不冻结调用方参数。 */
const EMPTY_ARGS = Object.freeze({});

const REASON_MISSING_CALLER = '无法识别调用会话，已拒绝（dsh-trigger）';
const REASON_RULE_ERROR = 'dsh-trigger 授权规则异常，已拒绝';
const REASON_CLOSED = 'dsh-trigger 授权模块已关闭，已拒绝';
const REASON_CHAIN = 'dsh-trigger 授权处理链异常，已拒绝';
const REASON_ACTION_INVALID = 'dsh-trigger 动作授权参数非法，已拒绝';
const REASON_ACTION_UNREGISTERED = 'dsh-trigger 未注册的动作，已拒绝';
const ASK_FALLBACK_REASON = 'dsh-trigger 需要用户授权，请确认本次操作';
const ASK_FALLBACK_DISPLAY = Object.freeze({
  en: 'dsh-trigger needs approval for this operation',
  zh: 'dsh-trigger 需要授权执行本次操作',
});
const DENY_FALLBACK_REASON = 'dsh-trigger 授权规则拒绝本次操作';

/** 动作作用域只允许这两种。 */
const SESSION_SCOPE = 'session';
const GLOBAL_SCOPE = 'global';

/** @type {Readonly<Record<string, string>>} */
const KNOWN_VERDICTS = Object.freeze({
  allow: 'allow',
  ask: 'ask',
  deny: 'deny',
});

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(INVALID_INPUT, message);
}

/**
 * 严格 plain object：字面量或 Object.create(null)；数组/类实例/Map 等一律不算。
 *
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
 * 规范化注入的 logger：缺失方法退化为 no-op，logger 本身非法则 invalid-input。
 *
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function resolveLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw invalidInput('createAuthorizer: logger 必须是对象或省略');
  }
  const pick = (level) => (typeof logger[level] === 'function' ? logger[level].bind(logger) : NOOP);
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  });
}

/**
 * 日志中的工具标识：未知时用占位符，避免把任意对象拼进日志。
 *
 * @param {unknown} toolName
 * @returns {string}
 */
function toolLabel(toolName) {
  return typeof toolName === 'string' && toolName !== '' ? toolName : '<unknown>';
}

/**
 * 日志中的动作标识：未知时用占位符。
 *
 * @param {unknown} action
 * @returns {string}
 */
function actionLabel(action) {
  return typeof action === 'string' && action !== '' ? action : '<unknown>';
}

/**
 * 规范化动作求值上下文（《P2 §3.3》）。
 *
 * 非法参数不抛错：`evaluateAction` 的契约是 fail closed（返回 deny），
 * 这里返回 null 由调用方统一拒绝。
 *
 * @param {unknown} request
 * @returns {{ action: string, scope: { kind: 'session' | 'global', sessionId: string | null }, callerSessionId: string | null } | null}
 */
function normalizeActionRequest(request) {
  if (!isPlainObject(request)) {
    return null;
  }
  const { action, scope } = request;
  if (typeof action !== 'string' || action.trim() === '') {
    return null;
  }
  if (!isPlainObject(scope)) {
    return null;
  }
  const kind = scope.kind;
  if (kind !== SESSION_SCOPE && kind !== GLOBAL_SCOPE) {
    return null;
  }
  let sessionId;
  if (kind === SESSION_SCOPE) {
    if (typeof scope.sessionId !== 'string' || scope.sessionId.trim() === '') {
      return null;
    }
    sessionId = scope.sessionId;
  } else {
    if (scope.sessionId !== undefined && scope.sessionId !== null) {
      return null;
    }
    sessionId = null;
  }
  const rawCaller = request.callerSessionId;
  let callerSessionId;
  if (rawCaller === undefined || rawCaller === null) {
    callerSessionId = null;
  } else if (typeof rawCaller === 'string' && rawCaller.trim() !== '') {
    callerSessionId = rawCaller;
  } else {
    return null;
  }
  return { action, scope: { kind, sessionId }, callerSessionId };
}

class Authorizer {
  /** @type {Map<string, { rule: import('../contracts/index.js').ToolAuthRule }>} */
  #rules = new Map();
  /** @type {Map<string, { rule: import('../contracts/index.js').ActionAuthRule }>} */
  #actionRules = new Map();
  /** @type {import('../contracts/index.js').Logger} */
  #logger;
  /** @type {(() => void) | null} */
  #dispose = null;
  #closed = false;

  /**
   * @param {object} options
   * @param {import('../contracts/index.js').Logger} options.logger 已规范化的 logger
   * @param {((handler: (exec: object, next: () => Promise<object>) => Promise<object>) => unknown) | undefined} options.onPreExecute
   */
  constructor({ logger, onPreExecute }) {
    this.#logger = logger;
    if (onPreExecute === undefined) {
      return;
    }
    const handler = (exec, next) => this.handle(exec, next);
    const disposer = onPreExecute(handler);
    if (typeof disposer !== 'function') {
      this.#safeLog('warn', 'auth: onPreExecute 未返回注销函数，close 时无法注销监听器');
      return;
    }
    this.#dispose = disposer;
  }

  /**
   * 注册/覆盖一个工具的授权规则，返回幂等注销函数。
   *
   * 注销只删除“本次注册且仍未被覆盖”的那条规则；重复注册同名规则时后者生效。
   *
   * @param {string} toolName
   * @param {import('../contracts/index.js').ToolAuthRule} rule
   * @returns {() => void}
   */
  registerRule(toolName, rule) {
    if (this.#closed) {
      throw invalidInput('authorizer.registerRule: 授权模块已关闭');
    }
    if (typeof toolName !== 'string' || toolName.trim() === '') {
      throw invalidInput('authorizer.registerRule: toolName 必须是非空字符串');
    }
    if (rule === null || typeof rule !== 'object' || typeof rule.evaluate !== 'function') {
      throw invalidInput('authorizer.registerRule: rule 必须是带 evaluate 函数的对象');
    }

    if (this.#rules.has(toolName)) {
      this.#safeLog('warn', `auth: 工具 ${toolName} 的授权规则重复注册，后者覆盖前者`);
    }

    const entry = { rule };
    this.#rules.set(toolName, entry);

    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      if (this.#rules.get(toolName) === entry) {
        this.#rules.delete(toolName);
      }
    };
  }

  /**
   * 计算一次工具调用的授权决策。
   *
   * @param {object} exec 宿主的工具执行上下文（只用 name / arguments / agent.session.id）
   * @param {() => Promise<import('../contracts/index.js').ToolAuthDecision>} next waterfall 下一环
   * @returns {Promise<import('../contracts/index.js').ToolAuthDecision>}
   */
  async handle(exec, next) {
    if (this.#closed) {
      this.#safeLog('warn', `auth: 授权模块已关闭，拒绝工具 ${toolLabel(exec?.name)}`);
      return { kind: 'deny', reason: REASON_CLOSED };
    }
    if (typeof next !== 'function') {
      this.#safeLog('error', `auth: next 不是函数，拒绝工具 ${toolLabel(exec?.name)}`);
      return { kind: 'deny', reason: REASON_CHAIN };
    }

    const toolName = exec?.name;
    const entry = typeof toolName === 'string' ? this.#rules.get(toolName) : undefined;
    if (entry === undefined) {
      return next();
    }

    const callerSessionId = exec?.agent?.session?.id;
    if (typeof callerSessionId !== 'string' || callerSessionId.trim() === '') {
      return { kind: 'deny', reason: REASON_MISSING_CALLER };
    }

    const args = isPlainObject(exec.arguments) ? exec.arguments : EMPTY_ARGS;

    /** @type {unknown} */
    let verdict;
    try {
      verdict = entry.rule.evaluate({ args, callerSessionId });
    } catch (error) {
      this.#safeLog('error', `auth: 工具 ${toolName} 的授权规则抛错，已拒绝`, error);
      return { kind: 'deny', reason: REASON_RULE_ERROR };
    }

    if (verdict === KNOWN_VERDICTS.allow) {
      return { kind: 'allow' };
    }
    if (verdict === KNOWN_VERDICTS.ask) {
      return {
        kind: 'ask',
        reason: this.#resolveReason(entry.rule, args, ASK_FALLBACK_REASON, toolName),
        displayReason: this.#resolveDisplayReason(entry.rule, args, toolName),
      };
    }
    if (verdict === KNOWN_VERDICTS.deny) {
      return {
        kind: 'deny',
        reason: this.#resolveReason(entry.rule, args, DENY_FALLBACK_REASON, toolName),
      };
    }

    this.#safeLog('error', `auth: 工具 ${toolName} 的授权规则返回未知决策，已拒绝`);
    return { kind: 'deny', reason: REASON_RULE_ERROR };
  }

  /**
   * 注册/覆盖一个动作的授权规则，返回幂等注销函数（P2 §3.3）。
   *
   * 动作规则与工具规则互不影响：这里只写 `#actionRules`，`handle` 只读 `#rules`。
   *
   * @param {string} action
   * @param {import('../contracts/index.js').ActionAuthRule} rule
   * @returns {() => void}
   */
  registerActionRule(action, rule) {
    if (this.#closed) {
      throw invalidInput('authorizer.registerActionRule: 授权模块已关闭');
    }
    if (typeof action !== 'string' || action.trim() === '') {
      throw invalidInput('authorizer.registerActionRule: action 必须是非空字符串');
    }
    if (rule === null || typeof rule !== 'object' || typeof rule.evaluate !== 'function') {
      throw invalidInput('authorizer.registerActionRule: rule 必须是带 evaluate 函数的对象');
    }

    if (this.#actionRules.has(action)) {
      this.#safeLog('warn', `auth: 动作 ${action} 的授权规则重复注册，后者覆盖前者`);
    }

    const entry = { rule };
    this.#actionRules.set(action, entry);

    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      if (this.#actionRules.get(action) === entry) {
        this.#actionRules.delete(action);
      }
    };
  }

  /**
   * 计算一次动作操作的授权决策；任何异常路径都 deny（fail closed）。
   *
   * @param {import('../contracts/index.js').ActionAuthRequest} request
   * @returns {import('../contracts/index.js').ActionAuthDecision}
   */
  evaluateAction(request) {
    if (this.#closed) {
      this.#safeLog('warn', 'auth: 授权模块已关闭，拒绝动作');
      return { kind: 'deny', reason: REASON_CLOSED };
    }
    const context = normalizeActionRequest(request);
    if (context === null) {
      this.#safeLog(
        'warn',
        `auth: 动作授权参数非法（action=${actionLabel(request?.action)}），已拒绝`,
      );
      return { kind: 'deny', reason: REASON_ACTION_INVALID };
    }

    const entry = this.#actionRules.get(context.action);
    if (entry === undefined) {
      this.#safeLog(
        'warn',
        `auth: 动作 ${context.action} 未注册授权规则（scope=${context.scope.kind}），已拒绝`,
      );
      return { kind: 'deny', reason: REASON_ACTION_UNREGISTERED };
    }

    /** @type {unknown} */
    let verdict;
    try {
      verdict = entry.rule.evaluate(context);
    } catch (error) {
      this.#safeLog(
        'error',
        `auth: 动作 ${context.action} 的授权规则抛错（scope=${context.scope.kind}），已拒绝`,
        error,
      );
      return { kind: 'deny', reason: REASON_RULE_ERROR };
    }

    if (verdict === KNOWN_VERDICTS.allow) {
      return { kind: 'allow' };
    }
    if (verdict === KNOWN_VERDICTS.ask) {
      return {
        kind: 'ask',
        reason: this.#resolveActionReason(entry.rule, context, ASK_FALLBACK_REASON),
      };
    }
    if (verdict === KNOWN_VERDICTS.deny) {
      return {
        kind: 'deny',
        reason: this.#resolveActionReason(entry.rule, context, DENY_FALLBACK_REASON),
      };
    }

    this.#safeLog(
      'error',
      `auth: 动作 ${context.action} 的授权规则返回未知决策（scope=${context.scope.kind}），已拒绝`,
    );
    return { kind: 'deny', reason: REASON_RULE_ERROR };
  }

  /**
   * 注销监听器并清空规则；幂等。之后 handle/evaluateAction 一律 deny，
   * registerRule/registerActionRule 抛 invalid-input。
   *
   * @returns {void}
   */
  close() {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    this.#rules.clear();
    this.#actionRules.clear();

    const dispose = this.#dispose;
    this.#dispose = null;
    if (dispose === null) {
      return;
    }
    try {
      dispose();
    } catch (error) {
      this.#safeLog('error', 'auth: 注销 tools/pre-execute 监听器失败', error);
    }
  }

  /**
   * 生成动作规则的非空 reason；规则未提供/抛错/返回值非法时用兜底文案。
   *
   * @param {import('../contracts/index.js').ActionAuthRule} rule
   * @param {import('../contracts/index.js').ActionAuthContext} context
   * @param {string} fallback
   * @returns {string}
   */
  #resolveActionReason(rule, context, fallback) {
    const build = rule.reason;
    if (typeof build !== 'function') {
      return fallback;
    }
    try {
      const value = build(context);
      if (typeof value === 'string' && value.trim() !== '') {
        return value;
      }
    } catch (error) {
      this.#safeLog(
        'warn',
        `auth: 动作 ${context.action} 的 reason 生成失败，使用兜底文案`,
        error,
      );
      return fallback;
    }
    this.#safeLog(
      'warn',
      `auth: 动作 ${context.action} 的 reason 不是非空字符串，使用兜底文案`,
    );
    return fallback;
  }

  /**
   * 生成非空 reason；规则未提供/抛错/返回值非法时用兜底文案。
   *
   * @param {import('../contracts/index.js').ToolAuthRule} rule
   * @param {Record<string, unknown>} args
   * @param {string} fallback
   * @param {string} toolName
   * @returns {string}
   */
  #resolveReason(rule, args, fallback, toolName) {
    const build = rule.reason;
    if (typeof build !== 'function') {
      return fallback;
    }
    try {
      const value = build(args);
      if (typeof value === 'string' && value.trim() !== '') {
        return value;
      }
    } catch (error) {
      this.#safeLog('warn', `auth: 工具 ${toolName} 的 reason 生成失败，使用兜底文案`, error);
      return fallback;
    }
    this.#safeLog('warn', `auth: 工具 ${toolName} 的 reason 不是非空字符串，使用兜底文案`);
    return fallback;
  }

  /**
   * 生成带 en/zh 的 displayReason；规则未提供/抛错/缺 locale 时用兜底文案。
   *
   * @param {import('../contracts/index.js').ToolAuthRule} rule
   * @param {Record<string, unknown>} args
   * @param {string} toolName
   * @returns {{ en: string, zh: string }}
   */
  #resolveDisplayReason(rule, args, toolName) {
    const build = rule.displayReason;
    if (typeof build !== 'function') {
      return { ...ASK_FALLBACK_DISPLAY };
    }
    try {
      const value = build(args);
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        // 保留其它 locale，但 en/zh 必须是非空字符串（宿主按 locale 取用）。
        const locales = Object.entries(value).filter(
          ([, text]) => typeof text === 'string' && text.trim() !== '',
        );
        /** @type {Record<string, string>} */
        const result = Object.fromEntries(locales);
        if (typeof result.en === 'string' && typeof result.zh === 'string') {
          return result;
        }
      }
    } catch (error) {
      this.#safeLog(
        'warn',
        `auth: 工具 ${toolName} 的 displayReason 生成失败，使用兜底文案`,
        error,
      );
      return { ...ASK_FALLBACK_DISPLAY };
    }
    this.#safeLog(
      'warn',
      `auth: 工具 ${toolName} 的 displayReason 缺少 en/zh，使用兜底文案`,
    );
    return { ...ASK_FALLBACK_DISPLAY };
  }

  /**
   * 日志失败不能影响授权决策。
   *
   * @param {'debug' | 'info' | 'warn' | 'error'} level
   * @param {...unknown} args
   */
  #safeLog(level, ...args) {
    try {
      this.#logger[level](...args);
    } catch {
      // 忽略日志实现自身的异常。
    }
  }
}

/**
 * 创建授权决策器。
 *
 * @param {object} [options]
 * @param {(handler: (exec: object, next: () => Promise<object>) => Promise<object>) => (() => void)} [options.onPreExecute]
 *   宿主 `tools/pre-execute` 的注册函数；传入时构造即注册，close 时注销。
 * @param {import('../contracts/index.js').Logger} [options.logger]
 * @returns {import('../contracts/index.js').Authorizer}
 */
export function createAuthorizer(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createAuthorizer: options 必须是 plain object');
  }
  if (options.onPreExecute !== undefined && typeof options.onPreExecute !== 'function') {
    throw invalidInput('createAuthorizer: onPreExecute 必须是函数或省略');
  }
  const logger = resolveLogger(options.logger);
  return new Authorizer({ logger, onPreExecute: options.onPreExecute });
}
