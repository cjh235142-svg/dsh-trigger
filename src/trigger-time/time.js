/**
 * B11 time-triggers 共享工具：
 * - 本地 wall-clock ↔ UTC epoch（已下沉到 B00 `core/time.js`，这里只 re-export）；
 * - 触发配置的严格校验 helper（非法一律 TriggerCoreError('invalid-config')）；
 * - 单发/循环触发器共享的 onFire（先 rearm 再发信号）与 trigger 槽清理。
 *
 * 纯计算函数不读 ctx；只有最后三个 helper 接触 TriggerContext。
 */

import { SLOT } from '../contracts/index.js';
import { TriggerCoreError } from '../trigger-core/errors.js';
import { buildTriggerMessage, scheduleGuarded } from '../trigger-core/index.js';

// B00 时间助手下沉（《生命周期设计》§12.7）：保持 B11 的导入路径与行为不变。
export {
  DAY_MS,
  epochToLocal,
  formatLocalDateTime,
  localToEpoch,
  parseLocalDateTime,
} from '../core/time.js';

export const SECOND_MS = 1_000;
export const MINUTE_MS = 60 * SECOND_MS;
export const HOUR_MS = 60 * MINUTE_MS;

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {string} message
 * @returns {TriggerCoreError}
 */
export function invalidInput(message) {
  return new TriggerCoreError('invalid-config', message);
}

/**
 * @param {unknown} value
 * @returns {number}
 */
export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/**
 * 校验 triggerConfig 是 plain object、kind 匹配、且没有白名单之外字段。
 *
 * @param {unknown} config
 * @param {string} kind
 * @param {readonly string[]} allowedKeys
 * @returns {Record<string, unknown>}
 */
export function assertConfigShape(config, kind, allowedKeys) {
  if (!isPlainObject(config)) {
    throw invalidInput(`triggerConfig 必须是 plain object（kind=${kind}）`);
  }
  if (config.kind !== kind) {
    throw invalidInput(`kind 必须是 '${kind}'，实际 ${String(config.kind)}`);
  }

  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(config)) {
    if (!allowed.has(key)) {
      throw invalidInput(`triggerConfig 含未知字段 '${key}'（kind=${kind}）`);
    }
  }
  return config;
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
export function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput(`${label} 必须是非空字符串`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {number}
 */
export function assertPositiveSafeInteger(value, label) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw invalidInput(`${label} 必须是正整数`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {number}
 */
export function assertNonNegativeSafeInteger(value, label) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw invalidInput(`${label} 必须是非负整数`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {number}
 */
export function assertPositiveFiniteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw invalidInput(`${label} 必须是有限正数`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {number}
 */
export function assertNonNegativeFiniteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw invalidInput(`${label} 必须是非负有限数`);
  }
  return value;
}

/**
 * 日志自身抛错不能破坏定时器回调契约。
 *
 * @param {import('../contracts/index.js').TriggerContext} ctx
 * @param {...unknown} args
 */
export function logDebugSafely(ctx, ...args) {
  try {
    ctx.logger.debug(...args);
  } catch {
    // 注入 logger 自身抛错时静默丢弃。
  }
}

/**
 * 删除任务的 trigger 槽；不存在或 timer 抛错都静默。
 *
 * @param {import('../contracts/index.js').TriggerContext} ctx
 * @param {import('../contracts/index.js').Task} task
 * @returns {void}
 */
export function clearTriggerSlot(ctx, task) {
  try {
    if (ctx.timer.hasTask(task.taskId, SLOT.TRIGGER)) {
      ctx.timer.delete(task.taskId, SLOT.TRIGGER);
    }
  } catch (error) {
    logDebugSafely(
      ctx,
      `trigger-time: 删除 trigger 槽失败（taskId=${String(task?.taskId)}）`,
      error,
    );
  }
}

/**
 * 构造定时器回调：
 * - 循环触发：先算下一次并 rearm，再发信号；
 * - 单发：只发信号；
 * - rearm 抛错时 finally 仍发信号（消费者失败不影响已排的下一次）。
 *
 * @param {import('../contracts/index.js').TriggerContext} ctx
 * @param {import('../contracts/index.js').Trigger} trigger
 * @returns {(current: import('../contracts/index.js').Task) => void}
 */
/**
 * @param {import('../contracts/index.js').TriggerContext} ctx
 * @param {string} message
 */
function logWarnSafely(ctx, message) {
  try {
    ctx?.logger?.warn?.(message);
  } catch {
    /* 日志失败不能影响触发链 */
  }
}

export function makeTimeTriggerOnFire(ctx, trigger) {
  return function onFire(current) {
    try {
      if (!trigger.isSingleShot(current)) {
        const next = trigger.nextAt(ctx, current);
        if (typeof next === 'number' && Number.isFinite(next)) {
          if (next > ctx.clock.now()) {
            scheduleGuarded(ctx, current, next, makeTimeTriggerOnFire(ctx, trigger));
          } else {
            logWarnSafely(
              ctx,
              `trigger-time: nextAt 不晚于当前时间，停止 rearm（taskId=${current.taskId}）`,
            );
          }
        } else if (next !== null) {
          logDebugSafely(
            ctx,
            `trigger-time: nextAt 返回非法值，不 rearm（taskId=${current.taskId}）`,
          );
        }
      }
    } finally {
      ctx.sendTrigger(
        buildTriggerMessage(current, {
          triggerUtcTime: ctx.clock.now(),
          isSingleTask: trigger.isSingleShot(current),
        }),
      );
    }
  };
}
