/**
 * B11 time-triggers 共享工具：
 * - 本地 wall-clock ↔ UTC epoch（Intl 显式 IANA 时区，处理 DST gap/overlap）；
 * - 触发配置的严格校验 helper（非法一律 TriggerCoreError('invalid-config')）；
 * - 单发/循环触发器共享的 onFire（先 rearm 再发信号）与 trigger 槽清理。
 *
 * 纯计算函数不读 ctx；只有最后三个 helper 接触 TriggerContext。
 */

import { SLOT } from '../contracts/index.js';
import { TriggerCoreError } from '../trigger-core/errors.js';
import { localTimeParts } from '../core/time.js';
import { buildTriggerMessage, scheduleGuarded } from '../trigger-core/index.js';

export const SECOND_MS = 1_000;
export const MINUTE_MS = 60 * SECOND_MS;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** 与 paths.isValidDateString 对齐的年份下界。 */
const MIN_YEAR = 1000;

const LOCAL_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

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
 * 解析本地 wall-clock `YYYY-MM-DDTHH:mm:ss`；非法返回 null。
 *
 * 只做日历合法性校验，不做时区换算。
 *
 * @param {unknown} value
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number } | null}
 */
export function parseLocalDateTime(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const match = LOCAL_DATETIME_PATTERN.exec(value);
  if (match === null) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (
    year < MIN_YEAR ||
    month < 1 ||
    month > 12 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }

  // Date.UTC 会把 2 月 30 日滚到 3 月；回读字段保证日历合法（含闰年）。
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day, hour, minute, second };
}

/**
 * @param {{ year: number, month: number, day: number, hour: number, minute: number, second: number }} parts
 * @returns {string}
 */
export function formatLocalDateTime(parts) {
  const pad = (value, width = 2) => String(value).padStart(width, '0');
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`;
}

/**
 * 某一 UTC 瞬间在目标时区的偏移（本地时间 - UTC，毫秒；东区为正）。
 *
 * @param {number} epochMs
 * @param {string | undefined} timeZone
 * @returns {number}
 */
function timeZoneOffsetMs(epochMs, timeZone) {
  const parts = localTimeParts(epochMs, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - epochMs;
}

/**
 * @param {{ year: number, month: number, day: number, hour: number, minute: number, second: number }} a
 * @param {{ year: number, month: number, day: number, hour: number, minute: number, second: number }} b
 * @returns {boolean}
 */
function sameLocalDateTime(a, b) {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second
  );
}

/**
 * 本地 wall-clock → UTC epoch（毫秒）。
 *
 * DST 规则：
 * - spring-forward gap（本地时间不存在）→ 返回 null；
 * - fall-back overlap（同一本地时间对应两个瞬间）→ 返回较早的 UTC 瞬间。
 *
 * 实现用 Intl 计算目标时区在候选瞬间的偏移，不依赖宿主时区，也不用
 * `new Date(localString)`（那会按宿主时区解析，跨时区会错）。
 *
 * @param {string} localDateTime `YYYY-MM-DDTHH:mm:ss`
 * @param {string | undefined} timeZone IANA；undefined = 宿主时区
 * @returns {number | null}
 */
export function localToEpoch(localDateTime, timeZone) {
  const parts = parseLocalDateTime(localDateTime);
  if (parts === null) {
    throw new TypeError(`trigger-time: 非法本地时间 ${String(localDateTime)}`);
  }

  const target = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );

  // 候选偏移取目标日前后各两天，覆盖 DST 跳变日的两种偏移。
  const offsets = new Set();
  for (const delta of [-2 * DAY_MS, -DAY_MS, 0, DAY_MS, 2 * DAY_MS]) {
    offsets.add(timeZoneOffsetMs(target + delta, timeZone));
  }

  const candidates = [];
  for (const offset of offsets) {
    const epoch = target - offset;
    if (!Number.isFinite(epoch)) {
      continue;
    }
    if (sameLocalDateTime(localTimeParts(epoch, timeZone), parts)) {
      candidates.push(epoch);
    }
  }

  if (candidates.length === 0) {
    return null;
  }
  return Math.min(...candidates);
}

/**
 * UTC epoch（毫秒）→ 目标时区本地 wall-clock `YYYY-MM-DDTHH:mm:ss`。
 *
 * @param {number} epochMs
 * @param {string | undefined} timeZone
 * @returns {string}
 */
export function epochToLocal(epochMs, timeZone) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) {
    throw new TypeError('trigger-time: epochToLocal 需要有限数字（UNIX 毫秒）');
  }
  return formatLocalDateTime(localTimeParts(epochMs, timeZone));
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
