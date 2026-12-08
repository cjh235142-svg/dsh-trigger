/**
 * B03 安全策略存储：`<root>/security.json`。
 *
 * 设计文档 §2：
 * - `formatVersion` 只接受 1；不匹配 → StoreError('format-version')，不改文件；
 * - JSON 坏/形状非法 → 隔离为 `<file>.corrupt-<clock.now()>` + 空策略 + logger.error；
 * - 缺文件 → 空策略（fakeIpCidrs 用默认值），不是错误；
 * - 单写者队列 + COW：写盘成功后才换内存快照；
 * - updatePolicy 只做 shape 校验，不判断"是否安全"。
 */

import { promises as fs } from 'node:fs';

import { writeFileAtomic } from '../core/atomic.js';
import { StoreError } from '../core/errors.js';
import { renameWithRetry } from '../core/platform.js';
import { securityFile } from '../core/paths.js';
import { SecurityError } from './errors.js';
import { parseCidr } from './ip.js';
import { parseShellWhitelist } from './shell.js';
import { compileWebWhitelist, validateUrl } from './url.js';

export const SECURITY_FORMAT_VERSION = 1;

/** 常见 fake-ip 代理（Clash 等）默认段。 */
export const DEFAULT_FAKE_IP_CIDRS = Object.freeze(['198.18.0.0/15']);

const NOOP = () => {};

const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

const PATCH_KEYS = new Set(['shellWhitelist', 'webWhitelist', 'fakeIpCidrs']);

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {StoreError}
 */
function storageError(message, options) {
  return new StoreError('storage-error', message, options);
}

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {SecurityError}
 */
function invalidInput(message, options) {
  return new SecurityError('invalid-input', message, options);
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
function normalizeLogger(logger) {
  if (logger === null || logger === undefined) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw invalidInput('createSecurity: logger 必须是对象');
  }
  /** @type {Record<string, (...args: unknown[]) => void>} */
  const normalized = {};
  for (const level of ['debug', 'info', 'warn', 'error']) {
    const method = /** @type {Record<string, unknown>} */ (logger)[level];
    normalized[level] =
      typeof method === 'function' ? (...args) => method.apply(logger, args) : NOOP;
  }
  return /** @type {import('../contracts/index.js').Logger} */ (normalized);
}

/**
 * @param {string} target
 * @returns {Promise<boolean>}
 */
async function pathExists(target) {
  try {
    await fs.stat(target);
    return true;
  } catch (error) {
    if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeShellWhitelist(value) {
  if (!Array.isArray(value)) {
    throw invalidInput('shell.whitelist 必须是数组');
  }
  const entries = value.map((entry) => {
    if (typeof entry !== 'string' || entry.length === 0) {
      throw invalidInput('shell.whitelist 项必须是非空字符串');
    }
    return entry;
  });
  // 同一解析器校验可执行性；不合法项视作策略形状非法。
  parseShellWhitelist(entries);
  return entries;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeWebWhitelist(value) {
  if (!Array.isArray(value)) {
    throw invalidInput('web.whitelist 必须是数组');
  }
  const entries = value.map((entry) => {
    if (typeof entry !== 'string' || entry.length === 0) {
      throw invalidInput('web.whitelist 项必须是非空字符串');
    }
    validateUrl(entry);
    return entry;
  });
  compileWebWhitelist(entries);
  return entries;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeFakeIpCidrs(value) {
  if (!Array.isArray(value)) {
    throw invalidInput('web.fakeIpCidrs 必须是数组');
  }
  return value.map((entry) => {
    if (typeof entry !== 'string' || entry.length === 0) {
      throw invalidInput('web.fakeIpCidrs 项必须是非空字符串');
    }
    const cidr = parseCidr(entry);
    if (!cidr) {
      throw invalidInput(`web.fakeIpCidrs 项不是合法 CIDR: ${entry}`);
    }
    if (cidr.prefix === 0) {
      throw invalidInput(
        `web.fakeIpCidrs 不能包含 /0（会让整个 SSRF 检查失效）: ${entry}`,
      );
    }
    return entry;
  });
}

/**
 * 解析 security.json 文本。返回 ok / corrupt / version，不抛解析错误。
 *
 * @param {string} text
 * @returns {{ kind: 'ok', shellWhitelist: string[], webWhitelist: string[], fakeIpCidrs: string[], updatedAt: number }
 *   | { kind: 'corrupt', reason: string }
 *   | { kind: 'version' }}
 */
export function parsePolicyText(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { kind: 'corrupt', reason: `JSON 解析失败: ${/** @type {Error} */ (error).message}` };
  }
  if (!isPlainObject(data)) {
    return { kind: 'corrupt', reason: '顶层不是 plain object' };
  }
  if (!Object.prototype.hasOwnProperty.call(data, 'formatVersion')) {
    return { kind: 'corrupt', reason: '缺少 formatVersion' };
  }
  if (data.formatVersion !== SECURITY_FORMAT_VERSION) {
    return { kind: 'version' };
  }

  try {
    if (!isPlainObject(data.shell)) {
      throw invalidInput('shell 必须是 plain object');
    }
    if (!isPlainObject(data.web)) {
      throw invalidInput('web 必须是 plain object');
    }
    const shellWhitelist = normalizeShellWhitelist(data.shell.whitelist);
    const webWhitelist = normalizeWebWhitelist(data.web.whitelist);
    const fakeIpCidrs =
      data.web.fakeIpCidrs === undefined
        ? [...DEFAULT_FAKE_IP_CIDRS]
        : normalizeFakeIpCidrs(data.web.fakeIpCidrs);
    const updatedAt =
      typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt)
        ? data.updatedAt
        : 0;
    return { kind: 'ok', shellWhitelist, webWhitelist, fakeIpCidrs, updatedAt };
  } catch (error) {
    return { kind: 'corrupt', reason: /** @type {Error} */ (error).message };
  }
}

/**
 * 校验 updatePolicy 的 patch；只做 shape 校验。
 *
 * @param {unknown} patch
 * @returns {{ shellWhitelist?: string[], webWhitelist?: string[], fakeIpCidrs?: string[] }}
 */
export function validatePolicyPatch(patch) {
  if (!isPlainObject(patch)) {
    throw invalidInput('updatePolicy: patch 必须是 plain object');
  }
  for (const key of Object.keys(patch)) {
    if (!PATCH_KEYS.has(key)) {
      throw invalidInput(`updatePolicy: 未知字段 ${key}`);
    }
  }
  /** @type {{ shellWhitelist?: string[], webWhitelist?: string[], fakeIpCidrs?: string[] }} */
  const normalized = {};
  if (patch.shellWhitelist !== undefined) {
    normalized.shellWhitelist = normalizeShellWhitelist(patch.shellWhitelist);
  }
  if (patch.webWhitelist !== undefined) {
    normalized.webWhitelist = normalizeWebWhitelist(patch.webWhitelist);
  }
  if (patch.fakeIpCidrs !== undefined) {
    normalized.fakeIpCidrs = normalizeFakeIpCidrs(patch.fakeIpCidrs);
  }
  return normalized;
}

/**
 * @param {{ shellWhitelist: string[], webWhitelist: string[], fakeIpCidrs: string[] }} policy
 * @returns {import('../contracts/index.js').SecurityPolicy}
 */
function freezePolicy(policy) {
  return Object.freeze({
    shellWhitelist: Object.freeze([...policy.shellWhitelist]),
    webWhitelist: Object.freeze([...policy.webWhitelist]),
    fakeIpCidrs: Object.freeze([...policy.fakeIpCidrs]),
  });
}

/**
 * @param {{ shellWhitelist: string[], webWhitelist: string[], fakeIpCidrs: string[] }} policy
 */
function createSnapshot(policy) {
  const frozenPolicy = freezePolicy(policy);
  return Object.freeze({
    policy: frozenPolicy,
    shellTokens: parseShellWhitelist(frozenPolicy.shellWhitelist),
    webEntries: compileWebWhitelist(frozenPolicy.webWhitelist),
    fakeCidrs: Object.freeze(
      frozenPolicy.fakeIpCidrs.map((cidr) => parseCidr(cidr)).filter(Boolean),
    ),
    updatedAt: 0,
  });
}

/**
 * @param {{ shellWhitelist: string[], webWhitelist: string[], fakeIpCidrs: string[] }} policy
 * @param {number} updatedAt
 * @returns {string}
 */
export function serializePolicy(policy, updatedAt) {
  return `${JSON.stringify(
    {
      formatVersion: SECURITY_FORMAT_VERSION,
      updatedAt,
      shell: { whitelist: [...policy.shellWhitelist] },
      web: {
        whitelist: [...policy.webWhitelist],
        fakeIpCidrs: [...policy.fakeIpCidrs],
      },
    },
    null,
    2,
  )}\n`;
}

/**
 * 创建策略存储（由 createSecurity 持有生命周期）。
 *
 * @param {{ root: string, clock: import('../contracts/index.js').Clock, logger?: unknown }} options
 */
export function createPolicyStore(options) {
  const { root, clock } = options;
  const logger = normalizeLogger(options.logger);
  const file = securityFile(root);

  let snapshot = createSnapshot({
    shellWhitelist: [],
    webWhitelist: [],
    fakeIpCidrs: [...DEFAULT_FAKE_IP_CIDRS],
  });
  /** @type {Promise<void> | undefined} */
  let openPromise;
  /** @type {Promise<void>} */
  let queue = Promise.resolve();

  /**
   * 把损坏文件改名隔离；重名时追加 -1、-2…
   *
   * @param {string} reason
   */
  async function quarantine(reason) {
    const suffix = String(clock.now());
    let target = `${file}.corrupt-${suffix}`;
    let index = 1;
    try {
      while (await pathExists(target)) {
        target = `${file}.corrupt-${suffix}-${index}`;
        index += 1;
      }
      await renameWithRetry(file, target);
    } catch (error) {
      logger.error(`security: 隔离损坏策略失败 ${file}`, error);
      throw storageError(`隔离损坏策略失败: ${file}`, { cause: error });
    }
    logger.error(`security: 策略文件损坏，已隔离到 ${target}（${reason}）`);
  }

  async function load() {
    let text;
    try {
      text = await fs.readFile(file, 'utf8');
    } catch (error) {
      if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
        snapshot = createSnapshot({
          shellWhitelist: [],
          webWhitelist: [],
          fakeIpCidrs: [...DEFAULT_FAKE_IP_CIDRS],
        });
        return;
      }
      throw storageError(`读取安全策略失败: ${file}`, { cause: error });
    }

    const parsed = parsePolicyText(text);
    if (parsed.kind === 'version') {
      throw new StoreError(
        'format-version',
        `不支持的 security.json 格式版本（只接受 ${SECURITY_FORMAT_VERSION}）: ${file}`,
      );
    }
    if (parsed.kind === 'corrupt') {
      await quarantine(parsed.reason);
      snapshot = createSnapshot({
        shellWhitelist: [],
        webWhitelist: [],
        fakeIpCidrs: [...DEFAULT_FAKE_IP_CIDRS],
      });
      return;
    }
    snapshot = createSnapshot({
      shellWhitelist: parsed.shellWhitelist,
      webWhitelist: parsed.webWhitelist,
      fakeIpCidrs: parsed.fakeIpCidrs,
    });
  }

  function open() {
    if (openPromise) {
      return openPromise;
    }
    const attempt = load();
    const tracked = attempt.then(() => undefined);
    openPromise = tracked;
    tracked.catch(() => {
      if (openPromise === tracked) {
        openPromise = undefined;
      }
    });
    return tracked;
  }

  function getPolicy() {
    return snapshot.policy;
  }

  function getCompiled() {
    return snapshot;
  }

  /**
   * @param {{ shellWhitelist?: string[], webWhitelist?: string[], fakeIpCidrs?: string[] }} patch
   * @returns {Promise<void>}
   */
  function updatePolicy(patch) {
    let normalized;
    try {
      normalized = validatePolicyPatch(patch);
    } catch (error) {
      return Promise.reject(error);
    }

    const run = queue.then(async () => {
      const current = snapshot.policy;
      const nextPolicy = {
        shellWhitelist:
          normalized.shellWhitelist !== undefined
            ? [...normalized.shellWhitelist]
            : [...current.shellWhitelist],
        webWhitelist:
          normalized.webWhitelist !== undefined
            ? [...normalized.webWhitelist]
            : [...current.webWhitelist],
        fakeIpCidrs:
          normalized.fakeIpCidrs !== undefined
            ? [...normalized.fakeIpCidrs]
            : [...current.fakeIpCidrs],
      };
      const updatedAt = clock.now();
      let payload;
      try {
        payload = serializePolicy(nextPolicy, updatedAt);
      } catch (error) {
        throw storageError(`序列化安全策略失败: ${file}`, { cause: error });
      }
      try {
        await writeFileAtomic(file, payload);
      } catch (error) {
        throw storageError(`写入安全策略失败: ${file}`, { cause: error });
      }
      snapshot = Object.freeze({
        ...createSnapshot(nextPolicy),
        updatedAt,
      });
    });
    queue = run.catch(NOOP);
    return run;
  }

  function flush() {
    return queue;
  }

  return { open, getPolicy, getCompiled, updatePolicy, flush };
}
