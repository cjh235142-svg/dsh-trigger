/**
 * 测试平台适配helper。
 *
 * 这些用例验证的是"平台语义"，不是实现细节：
 * - POSIX 文件 mode（0700/0600）在 Windows 上无意义（chmod/mkdir mode 被忽略）；
 * - 用 chmod 制造"不可读/不可写"的故障注入在 Windows 上不生效；
 * - 真实 bwrap 沙箱只在 POSIX 上存在。
 *
 * 用法：
 * ```js
 * import { posixOnly, assertMode } from '../helpers/platform.mjs'
 *
 * test('...', async (t) => {
 *   if (posixOnly(t, 'chmod 在 Windows 上不产生不可写目录')) return
 *   ...
 *   assertMode((await stat(file)).mode, 0o600, '文件应为 0600')
 * })
 * ```
 */

import assert from 'node:assert/strict';

/**
 * 当前进程是否按 Windows 语义跑测试。
 *
 * 真实 Windows 上是 `process.platform === 'win32'`；本地想验证平台化改动时可用
 * `DSH_TEST_PLATFORM=win32 npm test` 模拟（仅影响测试里的 skip/mode 断言）。
 */
export const isWindows =
  process.platform === 'win32' || process.env.DSH_TEST_PLATFORM === 'win32';

/**
 * 标记「只在 POSIX 上有意义的用例」。返回 true 时调用方应立即 return。
 *
 * @param {import('node:test').TestContext} t
 * @param {string} why 跳过原因（会出现在测试输出里）
 * @returns {boolean}
 */
export function posixOnly(t, why) {
  if (!isWindows) {
    return false;
  }
  t.skip(`仅 POSIX 有意义：${why}`);
  return true;
}

/**
 * POSIX 下断言文件/目录 mode；Windows 上跳过（mode 恒为 0o666 且无意义）。
 *
 * @param {number} actual `stat().mode`
 * @param {number} expected 例如 0o600
 * @param {string} [message]
 */
export function assertMode(actual, expected, message) {
  if (isWindows) {
    return;
  }
  assert.equal(actual & 0o777, expected, message);
}
