/**
 * B17 auth 测试辅助：假 logger、假宿主 waterfall、exec 构造与断言工具。
 *
 * 只放辅助函数；不带 .test 后缀，不会被 node --test 当成用例。
 */

import assert from 'node:assert/strict';

import { StoreError } from '../../src/core/errors.js';

/** 记录所有调用的假 logger；不访问 console。 */
export function createFakeLogger() {
  /** @type {Array<{ level: string, args: unknown[] }>} */
  const entries = [];
  const record = (level) => (...args) => {
    entries.push({ level, args });
  };
  const levelEntries = (level) => entries.filter((entry) => entry.level === level);
  return {
    entries,
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    errors: () => levelEntries('error'),
    warnings: () => levelEntries('warn'),
    debugs: () => levelEntries('debug'),
    infos: () => levelEntries('info'),
    text: (level) =>
      levelEntries(level)
        .map((entry) => entry.args.map((arg) => (arg instanceof Error ? `${arg.name}: ${arg.message}` : String(arg))).join(' '))
        .join('\n'),
  };
}

/** 捕获同步异常；没有异常则失败。 */
export function capture(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail('expected an error');
}

/** 断言抛出 StoreError 且 code 匹配，返回该错误。 */
export function assertStoreError(fn, code) {
  const error = capture(fn);
  assert.ok(error instanceof StoreError, `应为 StoreError，实际是 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  assert.ok(error.message.length > 0);
  return error;
}

/**
 * 构造工具调用 exec。
 *
 * `sessionId` 传 `undefined` 表示没有调用者会话；`args` 传 `undefined` 表示没有 arguments。
 *
 * @param {{ name?: string, args?: unknown, sessionId?: string | undefined }} [options]
 */
export function makeExec(options = {}) {
  const name = options.name === undefined ? 'trigger_task' : options.name;
  const args = 'args' in options ? options.args : {};
  const sessionId = 'sessionId' in options ? options.sessionId : 'session-caller';
  /** @type {Record<string, unknown>} */
  const exec = { name };
  if (args !== undefined) {
    exec.arguments = args;
  }
  if (sessionId !== undefined) {
    exec.agent = { session: { id: sessionId } };
  }
  return exec;
}

/**
 * 假宿主：收集 `tools/pre-execute` handler，按注册顺序模拟 waterfall。
 *
 * `run` 传入一个 exec 和一个终止决策，从第一个 handler 开始跑；
 * 任意 handler 不调用 `next()` 即短路，调用 `next()` 则继续下一个。
 */
export function createFakeHost() {
  /** @type {Array<(exec: object, next: () => Promise<object>) => Promise<object>>} */
  const handlers = [];
  const disposed = [];

  /** @param {(exec: object, next: () => Promise<object>) => Promise<object>} handler */
  const onPreExecute = (handler) => {
    handlers.push(handler);
    let removed = false;
    return () => {
      if (removed) {
        return;
      }
      removed = true;
      disposed.push(handler);
      const index = handlers.indexOf(handler);
      if (index >= 0) {
        handlers.splice(index, 1);
      }
    };
  };

  /**
   * @param {object} exec
   * @param {() => Promise<object>} [terminal]
   * @returns {Promise<object>}
   */
  const run = async (exec, terminal = async () => ({ kind: 'allow' })) => {
    let index = -1;
    const next = async () => {
      index += 1;
      if (index >= handlers.length) {
        return terminal();
      }
      return handlers[index](exec, next);
    };
    return next();
  };

  return { onPreExecute, handlers, disposed, run };
}

/** 返回固定决策的 next 桩，并记录调用次数。 */
export function createNext(decision = { kind: 'allow' }) {
  let calls = 0;
  const next = async () => {
    calls += 1;
    return decision;
  };
  next.calls = () => calls;
  return next;
}
