/**
 * B03 security 测试辅助。
 *
 * 只用真实临时目录 + 注入的假 clock / spawn / dns / request；
 * 不访问真实网络，也不真的执行外部命令。
 */

import { EventEmitter } from 'node:events';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { securityFile } from '../../src/core/paths.js';

import { createSecurity as createSecurityReal } from '../../src/security/index.js';

/** test createSecurity wrapper: 测试默认模拟 POSIX（bwrap 存在）；Windows 语义显式传 platform: 'win32'。 */
export function createSecurity(options = {}) {
  return createSecurityReal({ platform: 'linux', ...options });
}

export const DEFAULT_FAKE_IP_CIDRS = Object.freeze(['198.18.0.0/15']);
export const SELF_CHECK_ARGS = Object.freeze([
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

/**
 * @param {import('node:test').TestContext} t
 * @returns {Promise<string>}
 */
export async function makeRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-trigger-b03-'));
  t.after(async () => {
    await makeTreeWritable(root);
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

async function makeTreeWritable(dir) {
  await chmod(dir, 0o700).catch(() => {});
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory()) {
      await makeTreeWritable(path.join(dir, entry.name));
    }
  }
}

/**
 * 手工推进的时钟：setTimeout 只登记，测试显式 fireAll。
 *
 * @param {number} [start]
 */
export function makeClock(start = 1_763_730_000_000) {
  let now = start;
  let nextId = 1;
  /** @type {Map<number, { delayMs: number, callback: Function }>} */
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(callback, delayMs) {
      const id = nextId;
      nextId += 1;
      timers.set(id, { delayMs, callback });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      now += ms;
      return now;
    },
    set(value) {
      now = value;
    },
    /** 当前仍挂着的定时器延迟（毫秒）。 */
    delays() {
      return [...timers.values()].map((timer) => timer.delayMs);
    },
    /** 触发所有仍挂着的定时器（先清表，回调里再登记的不受影响）。 */
    fireAll() {
      const pending = [...timers.values()];
      timers.clear();
      for (const timer of pending) {
        timer.callback();
      }
    },
  };
}

export function makeLogger() {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = [];
  const record = (level) => (...args) => entries.push({ level, args });
  const logger = {
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  };
  return {
    logger,
    entries,
    errors: () => entries.filter((entry) => entry.level === 'error'),
    warnings: () => entries.filter((entry) => entry.level === 'warn'),
  };
}

/**
 * 写 security.json；只支持测试用到的字段。
 *
 * @param {string} root
 * @param {{ formatVersion?: number, updatedAt?: number, shellWhitelist?: string[], webWhitelist?: string[], fakeIpCidrs?: string[] }} [policy]
 */
export async function writePolicyFile(root, policy = {}) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const document = {
    formatVersion: policy.formatVersion ?? 1,
    updatedAt: policy.updatedAt ?? 1_000,
    shell: { whitelist: policy.shellWhitelist ?? [] },
    web: {
      whitelist: policy.webWhitelist ?? [],
      fakeIpCidrs: policy.fakeIpCidrs ?? [...DEFAULT_FAKE_IP_CIDRS],
    },
  };
  const text = `${JSON.stringify(document, null, 2)}\n`;
  await writeFile(securityFile(root), text, { mode: 0o600 });
  return { document, text };
}

/**
 * @param {string} root
 */
export async function readPolicyFile(root) {
  return JSON.parse(await readFile(securityFile(root), 'utf8'));
}

/**
 * @param {string} root
 */
export async function readPolicyText(root) {
  return readFile(securityFile(root), 'utf8');
}

/**
 * @param {string} target
 * @returns {Promise<boolean>}
 */
export async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/**
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function listNames(dir) {
  try {
    return (await readdir(dir)).sort();
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

/** 让已排队的 microtask / setImmediate 跑完。 */
export function settle() {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * 轮询等待某个条件成立（用于真实 fs 调用后的异步 spawn）。
 *
 * @template T
 * @param {() => T | undefined | false | null} predicate
 * @param {string} [description]
 * @returns {Promise<T>}
 */
export async function waitFor(predicate, description = '条件') {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const value = predicate();
    if (value) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`等待超时: ${description}`);
}

/** @param {string[]} args */
export function isSelfCheck(args) {
  return Array.isArray(args) && args.includes('/bin/true');
}

/**
 * 假 spawn：记录每次调用，返回 EventEmitter 风格的子进程。
 *
 * 自检调用默认在下一个 microtask 以 code 0 退出；
 * 真正的命令由测试手动 emit stdout/stderr/close。
 *
 * @param {{ selfCheckCode?: number, selfCheckError?: Error, selfCheckHang?: boolean, selfCheckEvent?: 'close' | 'exit', execError?: Error, execHang?: boolean, pidStart?: number }} [options]
 */
export function createSpawnMock(options = {}) {
  /** @type {{ command: string, args: string[], options: object, child: any, killed: string[] }[]} */
  const calls = [];
  let nextPid = options.pidStart ?? 20_000;

  function spawnImpl(command, args, spawnOptions) {
    const child = new EventEmitter();
    child.pid = nextPid;
    nextPid += 1;
    child.stdout = new EventEmitter();
    child.stdout.destroy = () => {};
    child.stderr = new EventEmitter();
    child.stderr.destroy = () => {};
    // 管道测试需要 stdin：记录写入内容，便于断言上一段 stdout 被转发。
    child.stdin = new EventEmitter();
    child.stdin.chunks = [];
    child.stdin.write = (chunk) => {
      child.stdin.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    };
    child.stdin.end = () => {
      child.stdin.ended = true;
    };
    const record = { command, args, options: spawnOptions, child, killed: [] };
    child.kill = (signal) => {
      record.killed.push(signal);
      queueMicrotask(() => child.emit('close', null, signal));
      return true;
    };
    calls.push(record);

    queueMicrotask(() => {
      if (isSelfCheck(args)) {
        if (options.selfCheckError) {
          child.emit('error', options.selfCheckError);
        } else if (!options.selfCheckHang) {
          child.emit(
            options.selfCheckEvent === 'exit' ? 'exit' : 'close',
            options.selfCheckCode ?? 0,
            null,
          );
        }
        return;
      }
      if (options.execError) {
        child.emit('error', options.execError);
      }
    });
    return child;
  }

  spawnImpl.calls = calls;
  spawnImpl.selfChecks = () => calls.filter((call) => isSelfCheck(call.args));
  spawnImpl.execs = () => calls.filter((call) => !isSelfCheck(call.args));
  return spawnImpl;
}

/**
 * 假 dns.lookup(host, { all: true }, cb)。
 *
 * table[host] 可以是地址数组、Function、Error、Promise；缺省为 ENOTFOUND。
 *
 * @param {Record<string, any>} table
 */
export function createDnsMock(table = {}) {
  const calls = [];
  function dnsImpl(hostname, lookupOptions, callback) {
    calls.push({ hostname, options: lookupOptions });
    const value =
      typeof table[hostname] === 'function' ? table[hostname](hostname) : table[hostname];
    const fail = (error) => callback(error);
    const succeed = (addresses) => callback(null, normalizeAddresses(addresses));

    if (value === undefined) {
      fail(Object.assign(new Error(`ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' }));
      return;
    }
    if (value instanceof Error) {
      fail(value);
      return;
    }
    if (value && typeof value.then === 'function') {
      value.then(succeed, fail);
      return;
    }
    succeed(value);
  }
  dnsImpl.calls = calls;
  return dnsImpl;
}

function normalizeAddresses(addresses) {
  return addresses.map((entry) =>
    typeof entry === 'string'
      ? { address: entry, family: entry.includes(':') ? 6 : 4 }
      : entry,
  );
}

/**
 * 假 http(s).request(options, callback)。
 *
 * handlers 按请求顺序消费；handler(call) 里用 respondWith()。
 * 没有 handler 时请求保持 pending（用于超时测试）。
 *
 * @param {((call: any) => void)[]} [handlers]
 */
export function createRequestMock(handlers = []) {
  const calls = [];
  let index = 0;

  function requestImpl(options, callback) {
    const req = new EventEmitter();
    const call = {
      options,
      callback,
      req,
      destroyed: false,
      destroyedWith: null,
      ended: false,
    };
    req.destroy = (error) => {
      call.destroyed = true;
      call.destroyedWith = error ?? null;
      if (error) {
        queueMicrotask(() => req.emit('error', error));
      }
    };
    req.end = () => {
      call.ended = true;
      const handler = handlers[index];
      index += 1;
      if (handler) {
        queueMicrotask(() => handler(call));
      }
    };
    req.setTimeout = () => req;
    calls.push(call);
    return req;
  }

  requestImpl.calls = calls;
  return requestImpl;
}

/**
 * 在 request mock 上产生一个响应。
 *
 * @param {any} call
 * @param {{ status?: number, headers?: Record<string, any>, body?: string | Buffer, chunks?: (string | Buffer)[], error?: Error }} [response]
 */
export function respondWith(call, response = {}) {
  const status = response.status ?? 200;
  const headers = response.headers ?? {};
  const chunks =
    response.chunks ??
    (response.body === undefined ? [] : [response.body]);

  const res = new EventEmitter();
  res.statusCode = status;
  res.headers = headers;
  res.destroyed = false;
  res.destroy = () => {
    res.destroyed = true;
  };
  call.response = res;
  res.resume = () => {};
  res.pause = () => {};

  queueMicrotask(() => {
    call.callback(res);
    queueMicrotask(() => {
      if (response.error) {
        res.emit('error', response.error);
        return;
      }
      if (res.destroyed) {
        res.emit('close');
        return;
      }
      for (const chunk of chunks) {
        if (res.destroyed) {
          return;
        }
        res.emit('data', Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      if (!res.destroyed) {
        res.emit('end');
      }
    });
  });
  return res;
}

/**
 * @param {unknown} error
 * @param {string} code
 */
export function assertSecurityError(error, code) {
  if (!(error instanceof Error)) {
    throw new Error(`应为 SecurityError，实际 ${String(error)}`);
  }
  const { name } = error;
  const actualCode = /** @type {{ code?: string }} */ (error).code;
  if (name !== 'SecurityError' || actualCode !== code) {
    throw new Error(`应为 SecurityError(${code})，实际 ${name}(${String(actualCode)})`);
  }
  return true;
}

/**
 * 断言 rejection 是 SecurityError(code)，返回该错误。
 *
 * @param {Promise<unknown>} promise
 * @param {string} code
 */
export async function rejectsWithSecurityError(promise, code) {
  let caught;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  if (caught === undefined) {
    throw new Error(`预期 reject SecurityError(${code})，实际 resolve`);
  }
  assertSecurityError(caught, code);
  return caught;
}
