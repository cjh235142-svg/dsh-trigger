/**
 * B00 最小日志封装。
 *
 * 不是日志框架：只保证模块有一个统一的 logger 接口，
 * 测试可以注入一个假 sink 断言输出。
 */

const LEVELS = Object.freeze({
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
});

/**
 * @param {string} scope
 * @param {{ sink?: Console | Record<string, Function>, level?: keyof typeof LEVELS }} [options]
 * @returns {import('../contracts/index.js').Logger}
 */
export function createLogger(scope, options = {}) {
  const sink = options.sink ?? console;
  const threshold = LEVELS[options.level ?? 'info'] ?? LEVELS.info;

  const emit = (level, args) => {
    if (LEVELS[level] < threshold) {
      return;
    }
    const method = sink[level] ?? sink.log;
    if (typeof method !== 'function') {
      return;
    }
    method.call(sink, `[${scope}]`, ...args);
  };

  return {
    debug: (...args) => emit('debug', args),
    info: (...args) => emit('info', args),
    warn: (...args) => emit('warn', args),
    error: (...args) => emit('error', args),
  };
}
