/**
 * B00 时钟。
 *
 * 生产代码用 systemClock；测试可以注入 now/setTimeout/clearTimeout。
 * 定时器等模块只依赖这个接口，不直接摸 Date/setTimeout。
 */

/** 系统时钟。 */
export const systemClock = Object.freeze({
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle),
});

/**
 * 创建时钟。
 *
 * @param {Partial<import('../contracts/index.js').Clock>} [overrides]
 * @returns {import('../contracts/index.js').Clock}
 */
export function createClock(overrides = {}) {
  return {
    now: overrides.now ?? systemClock.now,
    setTimeout: overrides.setTimeout ?? systemClock.setTimeout,
    clearTimeout: overrides.clearTimeout ?? systemClock.clearTimeout,
  };
}
