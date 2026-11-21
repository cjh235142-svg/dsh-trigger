/**
 * B08 inbox 测试辅助：假 logger、延迟闸门、同步异常捕获与邮箱错误断言。
 *
 * 只放辅助函数；不带 .test 后缀，不会被 node --test 当成用例。
 */

import assert from 'node:assert/strict';

import { InboxError } from '../../src/inbox/errors.js';

/** 捕获同步异常；没有异常则失败。 */
export function capture(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail('expected an error');
}

/** 断言抛出 InboxError 且 code 匹配，返回该错误。 */
export function assertInboxError(fn, code) {
  const error = capture(fn);
  assert.ok(error instanceof InboxError, `应为 InboxError，实际是 ${error?.constructor?.name}`);
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'InboxError');
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  assert.ok(error.message.length > 0);
  return error;
}

/** 可从外部 resolve/reject 的 Promise，用来卡住 handler。 */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 记录所有调用的假 logger；不访问 console。 */
export function createFakeLogger() {
  /** @type {Array<{ level: string, args: unknown[] }>} */
  const entries = [];
  const record = (level) => (...args) => {
    entries.push({ level, args });
  };
  return {
    entries,
    errors: () => entries.filter((entry) => entry.level === 'error'),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  };
}

/** 让已排队的微任务全部跑完（pump 是 Promise 驱动，setImmediate 足够）。 */
export function settle() {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** 断言 promise 在若干轮事件循环后仍未 settle。 */
export async function expectPending(promise, label) {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await settle();
  assert.equal(settled, false, `${label} 不应提前 settle`);
}
