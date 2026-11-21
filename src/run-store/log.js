/**
 * B06 内部日志辅助：logger 可选，且日志本身永远不能打断存储操作。
 */

/**
 * @param {import('../contracts/index.js').Logger | undefined} logger
 * @param {'debug' | 'info' | 'warn' | 'error'} level
 * @param {...unknown} args
 */
export function logSafe(logger, level, ...args) {
  const method = logger?.[level];
  if (typeof method !== 'function') {
    return;
  }
  try {
    method.call(logger, ...args);
  } catch {
    // 日志 sink 抛错不应影响存储语义
  }
}
