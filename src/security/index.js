/**
 * B03 security：shell 沙箱执行 + 命令白名单 + web GET 白名单/SSRF + 策略持久化。
 *
 * 行为见《安全模块设计.md》。对外只暴露 createSecurity；错误统一 SecurityError，
 * 策略文件的 I/O/隔离失败用 StoreError。
 */

import { spawn as nodeSpawn } from 'node:child_process';
import dns from 'node:dns';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';

import { systemClock } from '../core/clock.js';
import { SecurityError } from './errors.js';
import { clampShellOutputBytes, clampTimeout, clampWebMaxBytes } from './limits.js';
import { createPolicyStore, validatePolicyPatch } from './policy.js';
import {
  executePipeline,
  executeSandboxed,
  matchCommand,
  minimalEnv,
  parsePipeline,
} from './shell.js';
import { matchesWebWhitelist, staticHostBlockReason, validateUrl } from './url.js';
import { performFetch } from './web.js';

const SELF_CHECK_TIMEOUT_MS = 5_000;
const SELF_CHECK_ARGS = Object.freeze([
  '--ro-bind',
  '/',
  '/',
  '--dev',
  '/dev',
  '--proc',
  '/proc',
  '--die-with-parent',
  '/bin/true',
]);

const NOOP = () => {};

const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {SecurityError}
 */
function invalidInput(message, options) {
  return new SecurityError('invalid-input', message, options);
}

function closedError() {
  return new SecurityError('storage-error', 'security 已关闭：写操作与执行不可用');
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
 * @param {unknown} clock
 * @returns {import('../contracts/index.js').Clock}
 */
function normalizeClock(clock) {
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function') {
    throw invalidInput('createSecurity: clock.now 必须是函数');
  }
  const { setTimeout: setTimeoutFn, clearTimeout: clearTimeoutFn } =
    /** @type {{ setTimeout?: Function, clearTimeout?: Function }} */ (clock);
  return {
    now: () => /** @type {{ now: () => number }} */ (clock).now(),
    setTimeout: (callback, delayMs) =>
      typeof setTimeoutFn === 'function'
        ? setTimeoutFn.call(clock, callback, delayMs)
        : systemClock.setTimeout(callback, delayMs),
    clearTimeout: (handle) =>
      typeof clearTimeoutFn === 'function'
        ? clearTimeoutFn.call(clock, handle)
        : systemClock.clearTimeout(handle),
  };
}

/**
 * 默认 request 实现工厂：协议选择可单测（注入假 http/https 模块）。
 *
 * @param {{ request: Function }} httpModule
 * @param {{ request: Function }} httpsModule
 * @returns {(options: Record<string, unknown>, callback: Function) => unknown}
 */
export function createDefaultRequest(httpModule = http, httpsModule = https) {
  return (options, callback) => {
    const module = options.protocol === 'https:' ? httpsModule : httpModule;
    return module.request(options, callback);
  };
}

const defaultRequest = createDefaultRequest();

/**
 * 创建运行时安全模块。
 *
 * @param {import('../contracts/index.js').SecurityOptions} options
 * @returns {import('../contracts/index.js').Security}
 */
export function createSecurity(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createSecurity: options 必须是对象');
  }
  const { root, clock } = options;
  if (typeof root !== 'string' || root.length === 0) {
    throw invalidInput('createSecurity: root 必须是非空字符串');
  }
  const normalizedClock = normalizeClock(clock);
  const logger = normalizeLogger(options.logger);

  const platform = options.platform ?? process.platform;
  if (typeof platform !== 'string' || platform.length === 0) {
    throw invalidInput('createSecurity: platform 必须是非空字符串');
  }
  const spawnImpl = options.spawnImpl ?? nodeSpawn;
  const dnsImpl = options.dnsImpl ?? dns.lookup.bind(dns);
  const requestImpl = options.requestImpl ?? defaultRequest;
  for (const [name, value] of [
    ['spawnImpl', spawnImpl],
    ['dnsImpl', dnsImpl],
    ['requestImpl', requestImpl],
  ]) {
    if (typeof value !== 'function') {
      throw invalidInput(`createSecurity: ${name} 必须是函数`);
    }
  }

  const policyStore = createPolicyStore({ root, clock: normalizedClock, logger });

  let opened = false;
  let closed = false;
  /** @type {'bwrap' | 'unavailable' | 'unsupported-platform'} */
  let sandboxStatus = 'unavailable';
  /** @type {Promise<void> | undefined} */
  let openPromise;
  /** @type {Promise<void> | undefined} */
  let closePromise;

  /**
   * bwrap 能力自检；失败只降级为 unavailable，不抛出（失败关闭）。
   *
   * @returns {Promise<'bwrap' | 'unavailable' | 'unsupported-platform'>}
   */
  async function selfCheck() {
    // Windows 没有 bwrap/命名空间沙箱：直接失败关闭，不再 spawn 一个不存在的程序。
    if (platform === 'win32') {
      logger.info?.('security: 当前平台不支持 bwrap 沙箱（Windows），shell 探针被禁用');
      return 'unsupported-platform';
    }
    const env = minimalEnv();
    try {
      await new Promise((resolve, reject) => {
        let settled = false;
        /** @type {unknown} */
        let timer;
        const finish = (error) => {
          if (settled) {
            return;
          }
          settled = true;
          if (timer !== undefined) {
            normalizedClock.clearTimeout(timer);
            timer = undefined;
          }
          if (error) {
            reject(error);
          } else {
            resolve(undefined);
          }
        };

        let child;
        try {
          child = spawnImpl('bwrap', [...SELF_CHECK_ARGS], {
            env,
            stdio: 'ignore',
          });
        } catch (error) {
          finish(error);
          return;
        }
        if (!child || typeof child.on !== 'function') {
          finish(new Error('spawnImpl 返回了无效子进程'));
          return;
        }

        timer = normalizedClock.setTimeout(() => {
          try {
            child.kill?.('SIGKILL');
          } catch {
            // 已经退出。
          }
          finish(new Error('bwrap 自检超时'));
        }, SELF_CHECK_TIMEOUT_MS);

        child.on('error', (error) => finish(error));
        const onExit = (code) =>
          finish(code === 0 ? null : new Error(`bwrap 自检退出码 ${String(code)}`));
        child.on('close', onExit);
        // 有的实现/测试替身只发 exit；自检不读输出，两者都可以作为结论。
        child.on('exit', onExit);
      });
      logger.debug?.('security: bwrap 沙箱自检通过');
      return 'bwrap';
    } catch (error) {
      logger.warn?.(
        `security: bwrap 沙箱不可用，shell 探针将被禁用（${/** @type {Error} */ (error).message}）`,
      );
      return 'unavailable';
    }
  }

  /**
   * @returns {Promise<void>}
   */
  function open() {
    if (closed) {
      return Promise.reject(closedError());
    }
    if (openPromise) {
      return openPromise;
    }
    const attempt = (async () => {
      await policyStore.open();
      sandboxStatus = await selfCheck();
      opened = true;
    })();
    openPromise = attempt;
    attempt.catch(() => {
      if (openPromise === attempt) {
        openPromise = undefined;
      }
    });
    return attempt;
  }


  function getPolicy() {
    return policyStore.getPolicy();
  }

  function getSandboxStatus() {
    return sandboxStatus;
  }

  /**
   * 只读预检：不执行命令，判断 runShell 是否会被白名单/沙箱拒绝。
   *
   * 供创建期拦截"注定跑不起来"的 shell 探针（B13/B16）：只做与 runShell
   * 相同的前置判定，不 spawn bwrap、不写盘、不改状态。
   * 尚未 open() 时策略快照还是空默认值，因此必然返回 not-whitelisted（fail-closed，
   * 不会返回 ok）；沙箱状态判定在 open() 完成后才生效。真实装配总在 open() 之后
   * 才会创建任务，所以线上不受影响。
   *
   * @param {{ command: string }} request
   * @returns {{ ok: true, argv: string[] }
   *   | { ok: false, code: 'not-whitelisted' | 'sandbox-unavailable' | 'unsupported-platform', message: string, argv: string[] }}
   */
  function checkShellCommand(request) {
    if (!isPlainObject(request)) {
      throw invalidInput('checkShellCommand: request 必须是对象');
    }
    const stages = parsePipeline(request.command);
    const argv = stages[0];
    const sandboxUnavailable = opened && sandboxStatus !== 'bwrap';
    const snapshot = policyStore.getCompiled();
    const unmatched = stages.findIndex((stage) => !matchCommand(stage, snapshot.shellTokens));
    if (unmatched !== -1) {
      const program = stages[unmatched][0];
      return {
        ok: false,
        code: 'not-whitelisted',
        message: stages.length === 1
          ? `命令不在 shell 白名单内: ${program}`
          : `管道第 ${unmatched + 1} 段命令不在 shell 白名单内: ${program}`,
        argv: [...argv],
        stages: stages.map((stage) => [...stage]),
        // 双重失败时把沙箱状态也带出去，避免用户按提示改完白名单才发现沙箱也不可用。
        sandboxUnavailable,
      };
    }
    if (sandboxUnavailable) {
      const unsupported = sandboxStatus === 'unsupported-platform';
      return {
        ok: false,
        code: unsupported ? 'unsupported-platform' : 'sandbox-unavailable',
        message: unsupported
          ? '当前平台不支持 shell 探针（Windows 没有 bwrap 沙箱），请改用 web 探针'
          : 'bwrap 沙箱不可用，shell 探针被禁用',
        argv: [...argv],
        sandboxUnavailable: true,
      };
    }
    return { ok: true, argv: [...argv], stages: stages.map((stage) => [...stage]) };
  }

  /**
   * 只读预检：不发起请求，判断 fetchUrl 是否会被静态检查/白名单拒绝。
   *
   * 覆盖"创建期就能确定"的部分：URL 形状、内网主机名/非公网 IP 字面量（SSRF 静态拒绝，
   * 与运行期 resolveTarget 共用 staticHostBlockReason）、web 白名单。
   * 不覆盖 DNS 解析结果与重定向逐跳校验（创建期无法预知），这些仍由运行期负责。
   * 判定顺序与运行期不同：这里先报"静态不可修复"的原因（内网地址加白名单也没用），
   * 再报白名单不命中，避免把人引向错误的白名单修改。
   *
   * @param {{ url: string }} request
   * @returns {{ ok: true, url: string }
   *   | { ok: false, code: 'blocked-url' | 'not-whitelisted', message: string, url: string }}
   */
  function checkWebUrl(request) {
    if (!isPlainObject(request)) {
      throw invalidInput('checkWebUrl: request 必须是对象');
    }
    const url = validateUrl(request.url);
    const staticReason = staticHostBlockReason(url.hostname);
    if (staticReason !== null) {
      return { ok: false, code: 'blocked-url', message: staticReason, url: url.href };
    }
    const target = `${url.origin}${url.pathname}`;
    const snapshot = policyStore.getCompiled();
    if (!matchesWebWhitelist(url, snapshot.webEntries)) {
      return {
        ok: false,
        code: 'not-whitelisted',
        message: `URL 不在 web 白名单内: ${target}`,
        url: url.href,
      };
    }
    return { ok: true, url: url.href };
  }

  /**
   * @param {unknown} request
   */
  function validateShellRequest(request) {
    if (!isPlainObject(request)) {
      throw invalidInput('runShell: request 必须是对象');
    }
    const stages = parsePipeline(request.command);
    if (request.cwd !== undefined && typeof request.cwd !== 'string') {
      throw invalidInput('runShell: cwd 必须是字符串');
    }
    return {
      stages,
      argv: stages[0],
      cwd: /** @type {string | undefined} */ (request.cwd),
      timeoutMs: clampTimeout(request.timeoutMs),
      maxOutputBytes: clampShellOutputBytes(request.maxOutputBytes),
    };
  }

  /**
   * @param {string | undefined} cwd
   * @returns {Promise<string>}
   */
  async function resolveCwd(cwd) {
    const value = cwd ?? '/';
    if (typeof value !== 'string' || !path.isAbsolute(value)) {
      throw invalidInput('runShell: cwd 必须是绝对路径');
    }
    // 沙箱把 /tmp 挂成空 tmpfs，宿主 /tmp 下的子目录在沙箱内不可见。
    if (value === '/tmp' || value.startsWith('/tmp/')) {
      throw invalidInput('runShell: cwd 不能在 /tmp 下（沙箱用 tmpfs 遮蔽这个目录）');
    }
    let info;
    try {
      info = await fs.stat(value);
    } catch (error) {
      throw invalidInput(`runShell: cwd 不存在: ${value}`, { cause: error });
    }
    if (!info.isDirectory()) {
      throw invalidInput(`runShell: cwd 不是目录: ${value}`);
    }
    return value;
  }

  /**
   * @param {{ command: string, cwd?: string, timeoutMs?: number, maxOutputBytes?: number }} request
   * @returns {Promise<import('../contracts/index.js').ShellResult>}
   */
  async function runShell(request) {
    if (closed) {
      throw closedError();
    }
    const parsed = validateShellRequest(request);
    if (!opened) {
      await open();
      if (closed) {
        throw closedError();
      }
    }

    const snapshot = policyStore.getCompiled();
    const unmatched = parsed.stages.findIndex(
      (stage) => !matchCommand(stage, snapshot.shellTokens),
    );
    if (unmatched !== -1) {
      const program = parsed.stages[unmatched][0];
      throw new SecurityError(
        'not-whitelisted',
        parsed.stages.length === 1
          ? `命令不在 shell 白名单内: ${program}`
          : `管道第 ${unmatched + 1} 段命令不在 shell 白名单内: ${program}`,
      );
    }
    if (sandboxStatus !== 'bwrap') {
      throw new SecurityError(
        'sandbox-unavailable',
        sandboxStatus === 'unsupported-platform'
          ? '当前平台不支持 shell 探针（Windows 没有 bwrap 沙箱）'
          : 'bwrap 沙箱不可用，shell 探针被禁用',
      );
    }

    const cwd = await resolveCwd(parsed.cwd);
    if (parsed.stages.length === 1) {
      return executeSandboxed({
        spawnImpl,
        clock: normalizedClock,
        argv: parsed.stages[0],
        cwd,
        timeoutMs: parsed.timeoutMs,
        maxOutputBytes: parsed.maxOutputBytes,
        lang: process.env.LANG,
      });
    }
    return executePipeline({
      spawnImpl,
      clock: normalizedClock,
      stages: parsed.stages,
      cwd,
      timeoutMs: parsed.timeoutMs,
      maxOutputBytes: parsed.maxOutputBytes,
      lang: process.env.LANG,
    });
  }

  /**
   * @param {unknown} request
   */
  function validateWebRequest(request) {
    if (!isPlainObject(request)) {
      throw invalidInput('fetchUrl: request 必须是对象');
    }
    const url = validateUrl(request.url);
    return {
      url: url.href,
      timeoutMs: clampTimeout(request.timeoutMs),
      maxBytes: clampWebMaxBytes(request.maxBytes),
    };
  }

  /**
   * @param {{ url: string, timeoutMs?: number, maxBytes?: number }} request
   * @returns {Promise<import('../contracts/index.js').WebResult>}
   */
  async function fetchUrl(request) {
    if (closed) {
      throw closedError();
    }
    const parsed = validateWebRequest(request);
    if (!opened) {
      await open();
      if (closed) {
        throw closedError();
      }
    }
    const snapshot = policyStore.getCompiled();
    return performFetch({
      url: parsed.url,
      timeoutMs: parsed.timeoutMs,
      maxBytes: parsed.maxBytes,
      snapshot,
      clock: normalizedClock,
      dnsImpl,
      requestImpl,
    });
  }

  /**
   * @param {{ shellWhitelist?: string[], webWhitelist?: string[], fakeIpCidrs?: string[] }} patch
   * @returns {Promise<void>}
   */
  function updatePolicy(patch) {
    if (closed) {
      return Promise.reject(closedError());
    }
    let normalized;
    try {
      normalized = validatePolicyPatch(patch);
    } catch (error) {
      return Promise.reject(error);
    }
    if (opened) {
      return policyStore.updatePolicy(normalized);
    }
    return (async () => {
      await open();
      if (closed) {
        throw closedError();
      }
      await policyStore.updatePolicy(normalized);
    })();
  }

  function flush() {
    return policyStore.flush();
  }

  function close() {
    if (closePromise) {
      return closePromise;
    }
    closed = true;
    closePromise = policyStore.flush();
    return closePromise;
  }

  const security = {
    open,
    getPolicy,
    updatePolicy,
    runShell,
    fetchUrl,
    checkShellCommand,
    checkWebUrl,
    getSandboxStatus,
    flush,
    close,
  };
  return /** @type {import('../contracts/index.js').Security} */ (Object.freeze(security));
}
