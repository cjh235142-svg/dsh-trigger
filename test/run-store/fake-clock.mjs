/**
 * B06 测试用假时钟。
 *
 * run-store 只用 `now()`；另外补上 Clock 契约的 setTimeout/clearTimeout 形状，
 * 便于把同一个时钟直接传给 createRunStore。`set()` / `advance()` 可设置与推进时间，
 * 用来模拟跨天追加与保留窗口轮换。
 */

export class FakeClock {
  #now;

  /**
   * @param {number} [start] 初始 UNIX 毫秒
   */
  constructor(start = 0) {
    assertFinite(start, 'start');
    this.#now = start;
  }

  /** @returns {number} */
  now() {
    return this.#now;
  }

  /**
   * 直接设置当前时间（可回拨）。
   *
   * @param {number} ms
   * @returns {number}
   */
  set(ms) {
    assertFinite(ms, 'ms');
    this.#now = ms;
    return this.#now;
  }

  /**
   * 向前推进。
   *
   * @param {number} ms
   * @returns {number}
   */
  advance(ms) {
    assertFinite(ms, 'ms');
    if (ms < 0) {
      throw new RangeError('FakeClock.advance: ms 不能为负；回拨请用 set');
    }
    this.#now += ms;
    return this.#now;
  }

  setTimeout() {
    throw new Error('FakeClock: run-store 不应使用 setTimeout');
  }

  clearTimeout() {}
}

/**
 * @param {unknown} value
 * @param {string} name
 */
function assertFinite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`FakeClock: ${name} 必须是有限数字`);
  }
}
