/**
 * B19 插件间只读 Service：dshTrigger。
 *
 * 只暴露变量/KV 读；不写 store、不产生事件、不触发触发器。
 * 设计见 docs/backend/插件联动接口设计.md §3。
 */

import {
  ERROR_CODE,
  INTEROP_API_VERSION,
  INTEROP_SERVICE_NAME,
} from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import { assertSessionIdStorable } from '../core/paths.js';
import { readKeyCandidates } from '../key-store/keys.js';

const NOOP = () => {};
const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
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
function normalizeLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw new StoreError(ERROR_CODE.INVALID_INPUT, 'interop: logger 必须是对象或省略');
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? (...args) => logger[level](...args) : NOOP;
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  });
}

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, `interop: ${message}`);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function requireString(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput(`${label} 必须是非空字符串`);
  }
  return value;
}

/**
 * scope: undefined/null/'global' → null（全局）；其它非空字符串 → 会话 id。
 *
 * @param {unknown} value
 * @returns {string | null}
 */
function resolveScope(value) {
  if (value === undefined || value === null || value === 'global') {
    return null;
  }
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput('scope 必须是 global 或非空会话 id');
  }
  if (value.trim() === '') {
    throw invalidInput('scope 不能是空白字符串');
  }
  try {
    assertSessionIdStorable(value);
  } catch (error) {
    throw invalidInput(error instanceof Error ? error.message : String(error));
  }
  return value;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function resolveIncludeGlobal(value) {
  if (value === undefined) {
    return true;
  }
  if (typeof value !== 'boolean') {
    throw invalidInput('includeGlobal 必须是 boolean');
  }
  return value;
}

/**
 * 创建只读 Service，并在提供方 ctx 上注册。
 *
 * @param {{
 *   lifecycle: { ensureScope: (sessionId: string | null) => Promise<unknown> },
 *   taskStorage: {
 *     getVarFullNameRd: Function,
 *     getVar: Function,
 *     getVarIterator: Function,
 *   },
 *   keyStore?: { get: Function, getScope: Function } | null,
 *   provide?: ((name: string, value: object) => unknown) | null,
 *   pluginVersion: string,
 *   logger?: import('../contracts/index.js').Logger,
 * }} options
 * @returns {{ api: object | null, close: () => Promise<void>, provided: boolean }}
 */
export function createInterop(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createInterop: options 必须是对象');
  }
  const { lifecycle, taskStorage, keyStore, provide, pluginVersion } = options;
  if (
    lifecycle === null
    || typeof lifecycle !== 'object'
    || typeof lifecycle.ensureScope !== 'function'
  ) {
    throw invalidInput('createInterop: lifecycle.ensureScope 必须是函数');
  }
  if (
    taskStorage === null
    || typeof taskStorage !== 'object'
    || typeof taskStorage.getVarFullNameRd !== 'function'
    || typeof taskStorage.getVar !== 'function'
    || typeof taskStorage.getVarIterator !== 'function'
  ) {
    throw invalidInput('createInterop: taskStorage 读方法不完整');
  }
  if (
    keyStore !== undefined
    && keyStore !== null
    && (
      typeof keyStore !== 'object'
      || typeof keyStore.get !== 'function'
      || typeof keyStore.getScope !== 'function'
    )
  ) {
    throw invalidInput('createInterop: keyStore.get/getScope 必须是函数');
  }
  if (typeof pluginVersion !== 'string' || pluginVersion.length === 0) {
    throw invalidInput('createInterop: pluginVersion 必须是非空字符串');
  }
  const logger = normalizeLogger(options.logger);

  let closed = false;
  /** @type {unknown} */
  let dispose = null;

  /** @returns {void} */
  function assertOpen() {
    if (closed) {
      throw new StoreError(ERROR_CODE.INTEROP_CLOSED, 'interop: dshTrigger 已关闭');
    }
  }

  /**
   * @param {string | null} scopeId
   * @param {boolean} includeGlobal
   * @returns {Promise<void>}
   */
  async function ensureScopes(scopeId, includeGlobal) {
    await lifecycle.ensureScope(scopeId);
    if (scopeId !== null && includeGlobal) {
      await lifecycle.ensureScope(null);
    }
  }

  /**
   * @param {unknown} request
   * @returns {Record<string, any>}
   */
  function requireRequest(request) {
    if (request === undefined || request === null) {
      return {};
    }
    if (!isPlainObject(request)) {
      throw invalidInput('request 必须是对象');
    }
    return request;
  }

  /**
   * @param {unknown} request
   * @returns {Promise<{ name: string, value: import('../contracts/index.js').VarValue } | null>}
   */
  async function getVariable(request) {
    assertOpen();
    const req = requireRequest(request);
    const scopeId = resolveScope(req.scope);
    const name = requireString(req.name, 'name');
    await ensureScopes(scopeId, true);
    const fullName = taskStorage.getVarFullNameRd(scopeId, null, name);
    if (fullName === null || fullName === undefined) {
      return null;
    }
    const value = taskStorage.getVar(scopeId, null, name);
    if (value === undefined) {
      return null;
    }
    return { name: fullName, value };
  }

  /**
   * @param {unknown} request
   * @returns {Promise<ReadonlyArray<{ name: string, value: import('../contracts/index.js').VarValue }>>}
   */
  async function listVariables(request) {
    assertOpen();
    const req = requireRequest(request);
    const scopeId = resolveScope(req.scope);
    const includeGlobal = resolveIncludeGlobal(req.includeGlobal);
    await ensureScopes(scopeId, includeGlobal);
    const entries = taskStorage.getVarIterator(scopeId, { includeGlobal });
    return Object.freeze([...entries]);
  }

  /**
   * @param {unknown} request
   * @returns {Promise<{ key: string, value: import('../contracts/index.js').VarValue } | null>}
   */
  async function getKV(request) {
    assertOpen();
    const req = requireRequest(request);
    const scopeId = resolveScope(req.scope);
    const key = requireString(req.key, 'key');
    if (keyStore === undefined || keyStore === null) {
      throw new StoreError(ERROR_CODE.STORAGE, 'interop: keyStore 未装配');
    }
    await ensureScopes(scopeId, true);
    const candidates = readKeyCandidates(scopeId, key);
    for (const fullKey of candidates) {
      const value = keyStore.get(fullKey);
      if (value !== undefined) {
        return { key: fullKey, value };
      }
    }
    return null;
  }

  /**
   * @param {unknown} request
   * @returns {Promise<ReadonlyArray<{ key: string, value: import('../contracts/index.js').VarValue }>>}
   */
  async function listKV(request) {
    assertOpen();
    const req = requireRequest(request);
    const scopeId = resolveScope(req.scope);
    if (keyStore === undefined || keyStore === null) {
      throw new StoreError(ERROR_CODE.STORAGE, 'interop: keyStore 未装配');
    }
    await ensureScopes(scopeId, false);
    const scope = keyStore.getScope(scopeId);
    if (scope === undefined || scope === null) {
      return Object.freeze([]);
    }
    const prefix = scopeId === null ? 'global/' : `${scopeId}/`;
    const entries = scope.list()
      .map(({ key, value }) => ({ key, value }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ key, value }) => Object.freeze({
        key: `${prefix}${key}`,
        value,
      }));
    return Object.freeze(entries);
  }

  /** @type {object} */
  const api = Object.freeze({
    apiVersion: INTEROP_API_VERSION,
    pluginVersion,
    capabilities: Object.freeze(['variables.read', 'kv.read']),
    getVariable,
    listVariables,
    getKV,
    listKV,
  });

  if (typeof provide !== 'function') {
    logger.info('interop: 宿主未提供 ctx.provide，跳过 dshTrigger 注册');
    return {
      api: null,
      provided: false,
      async close() {
        closed = true;
      },
    };
  }

  try {
    dispose = provide(INTEROP_SERVICE_NAME, api);
  } catch (error) {
    logger.error('interop: 注册 dshTrigger 失败（可能重名），跳过', error);
    return {
      api: null,
      provided: false,
      async close() {
        closed = true;
      },
    };
  }

  let closePromise = null;
  return {
    api,
    provided: true,
    close() {
      if (closePromise !== null) {
        return closePromise;
      }
      closePromise = (async () => {
        closed = true;
        const disposer = dispose;
        dispose = null;
        if (typeof disposer === 'function') {
          await disposer();
        }
      })();
      return closePromise;
    },
  };
}
