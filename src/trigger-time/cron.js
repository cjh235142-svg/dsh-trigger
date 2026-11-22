/**
 * B11 cron 触发：5 字段 Vixie 子集（分 时 日 月 周）。
 *
 * 支持：`*`、数字、范围 `a-b`、列表 `a,b`、步长（星号或范围加 `/n`）；周 0/7 = 周日。
 * 不支持：秒字段、`@reboot`、`?`、`L/W/#`、时区后缀。
 *
 * nextCron 在目标 IANA 时区里按本地 wall-clock 递增搜索：
 * - DST spring-forward gap 的候选时间不存在 → 跳过继续找；
 * - fall-back overlap → localToEpoch 取较早瞬间，且同一本地分钟不会重复触发；
 * - 搜索上限 4 年，找不到返回 null。
 */

import {
  DAY_MS,
  MINUTE_MS,
  assertConfigShape,
  assertNonEmptyString,
  clearTriggerSlot,
  invalidInput,
  localToEpoch,
  logDebugSafely,
  makeTimeTriggerOnFire,
} from './time.js';
import { localTimeParts } from '../core/time.js';
import { scheduleGuarded } from '../trigger-core/index.js';

const EXPRESSION_KEYS = Object.freeze(['kind', 'expression']);

/** 搜索上限：4 年（按 366 天/年留余量）。 */
const MAX_SEARCH_MS = 4 * 366 * DAY_MS;

/** @type {{ name: string, min: number, max: number, normalize?: (value: number) => number }[]} */
const FIELD_SPECS = Object.freeze([
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'dayOfMonth', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'dayOfWeek', min: 0, max: 7, normalize: (value) => (value === 7 ? 0 : value) },
]);

const PART_PATTERN = /^(\*|\d+|\d+-\d+)(?:\/(\d+))?$/;

/**
 * @param {number} value
 * @param {number} width
 * @returns {string}
 */
function pad(value, width = 2) {
  return String(value).padStart(width, '0');
}

/**
 * 解析单个逗号分隔项并写入 values。
 *
 * @param {string} part
 * @param {{ name: string, min: number, max: number, normalize?: (value: number) => number }} spec
 * @param {Set<number>} values
 */
function addPart(part, spec, values) {
  if (part.length === 0) {
    throw invalidInput(`cron.${spec.name} 含空项`);
  }

  const match = PART_PATTERN.exec(part);
  if (match === null) {
    throw invalidInput(`cron.${spec.name} 语法非法：'${part}'`);
  }

  const base = match[1];
  const stepText = match[2];
  const isStar = base === '*';
  const isRange = base.includes('-');

  if (stepText !== undefined && !isStar && !isRange) {
    throw invalidInput(`cron.${spec.name} 步长只能用于 '*' 或范围：'${part}'`);
  }

  let start;
  let end;
  if (isStar) {
    start = spec.min;
    end = spec.max;
  } else if (isRange) {
    const [from, to] = base.split('-').map(Number);
    start = from;
    end = to;
  } else {
    start = Number(base);
    end = start;
  }

  if (start < spec.min || end > spec.max || start > end) {
    throw invalidInput(
      `cron.${spec.name} 超出范围 [${spec.min},${spec.max}] 或区间倒置：'${part}'`,
    );
  }

  let step = 1;
  if (stepText !== undefined) {
    step = Number(stepText);
    // 步长必须为正整数且不超过字段最大值（如分钟 */60 非法）。
    if (!Number.isInteger(step) || step < 1 || step > spec.max) {
      throw invalidInput(`cron.${spec.name} 步长非法：'${part}'`);
    }
  }

  const normalize = spec.normalize ?? ((value) => value);
  for (let value = start; value <= end; value += step) {
    values.add(normalize(value));
  }
}

/**
 * 解析一个 cron 字段。
 *
 * @param {string} token
 * @param {{ name: string, min: number, max: number, normalize?: (value: number) => number }} spec
 * @returns {{ values: Set<number>, star: boolean }}
 */
function parseField(token, spec) {
  // Vixie 的 star flag 只认字面量 '*'（字段未限定）；`*/n`、`a-b/n` 都是限定字段，
  // 必须保留已解析出的集合参与 DOM/DOW 的 star/OR 判定。
  const star = token === '*';
  const parts = token.split(',');

  if (parts.length > 1 && parts.includes('*')) {
    throw invalidInput(`cron.${spec.name} 不允许把 '*' 与其他项混在列表里：'${token}'`);
  }

  const values = new Set();
  for (const part of parts) {
    addPart(part, spec, values);
  }

  if (values.size === 0) {
    throw invalidInput(`cron.${spec.name} 没有任何取值：'${token}'`);
  }

  return { values, star };
}

/**
 * 解析并编译 cron 表达式。
 *
 * @param {unknown} expression
 * @returns {{
 *   expression: string,
 *   minutes: ReadonlySet<number>,
 *   hours: ReadonlySet<number>,
 *   days: ReadonlySet<number>,
 *   months: ReadonlySet<number>,
 *   weekdays: ReadonlySet<number>,
 *   dayOfMonthStar: boolean,
 *   dayOfWeekStar: boolean,
 * }}
 */
export function parseCronExpression(expression) {
  if (typeof expression !== 'string') {
    throw invalidInput('cron.expression 必须是字符串');
  }

  const trimmed = expression.trim();
  if (trimmed.length === 0) {
    throw invalidInput('cron.expression 不能为空');
  }

  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) {
    throw invalidInput(
      `cron.expression 必须是 5 字段（分 时 日 月 周），实际 ${fields.length} 个字段`,
    );
  }

  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields.map((token, index) =>
    parseField(token, FIELD_SPECS[index]),
  );

  return Object.freeze({
    expression: trimmed,
    minutes: minute.values,
    hours: hour.values,
    days: dayOfMonth.values,
    months: month.values,
    weekdays: dayOfWeek.values,
    dayOfMonthStar: dayOfMonth.star,
    dayOfWeekStar: dayOfWeek.star,
  });
}

/**
 * Vixie 日/周语义：字段为 `*` 时不参与限定；两者都限定时取 OR。
 *
 * @param {ReturnType<typeof parseCronExpression>} compiled
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day 1-31
 * @returns {boolean}
 */
function dayMatches(compiled, year, month, day) {
  if (compiled.dayOfMonthStar && compiled.dayOfWeekStar) {
    return true;
  }

  const domMatch = compiled.days.has(day);
  const dowMatch = compiled.weekdays.has(new Date(Date.UTC(year, month - 1, day)).getUTCDay());

  if (compiled.dayOfMonthStar) {
    return dowMatch;
  }
  if (compiled.dayOfWeekStar) {
    return domMatch;
  }
  return domMatch || dowMatch;
}

/**
 * 从 fromEpoch 之后（严格大于）找下一个匹配的本地 wall-clock。
 *
 * @param {string} expression
 * @param {number} fromEpoch UNIX 毫秒
 * @param {string | undefined} timeZone IANA；undefined = 宿主时区
 * @returns {number | null}
 */
export function nextCron(expression, fromEpoch, timeZone) {
  if (typeof fromEpoch !== 'number' || !Number.isFinite(fromEpoch)) {
    throw new TypeError('trigger-time: nextCron 的 fromEpoch 必须是有限数字（UNIX 毫秒）');
  }

  const compiled = parseCronExpression(expression);
  const fromParts = localTimeParts(fromEpoch, timeZone);

  // 从 from 所在本地分钟的下一分钟开始；候选秒固定为 0，因此严格大于 from。
  let cursor =
    Date.UTC(
      fromParts.year,
      fromParts.month - 1,
      fromParts.day,
      fromParts.hour,
      fromParts.minute,
      0,
    ) + MINUTE_MS;
  const limit = cursor + MAX_SEARCH_MS;

  while (cursor <= limit) {
    const date = new Date(cursor);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const hour = date.getUTCHours();
    const minute = date.getUTCMinutes();

    if (!compiled.months.has(month)) {
      // month 是 1-based；作为 Date.UTC 的 0-based 参数正好是"下个月"。
      cursor = Date.UTC(year, month, 1, 0, 0, 0);
      continue;
    }

    if (!dayMatches(compiled, year, month, day)) {
      cursor = Date.UTC(year, month - 1, day + 1, 0, 0, 0);
      continue;
    }

    if (!compiled.hours.has(hour)) {
      cursor = Date.UTC(year, month - 1, day, hour + 1, 0, 0);
      continue;
    }

    if (!compiled.minutes.has(minute)) {
      cursor += MINUTE_MS;
      continue;
    }

    const localDateTime = `${pad(year, 4)}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00`;
    const epoch = localToEpoch(localDateTime, timeZone);
    if (epoch !== null && epoch > fromEpoch) {
      return epoch;
    }

    // gap（null）或 fall-back 中早于 from 的重复瞬间 → 继续下一分钟。
    cursor += MINUTE_MS;
  }

  return null;
}

/**
 * cron 触发器。
 */
export class CronTrigger {
  /** @returns {string[]} */
  getSupportTriggerType() {
    return ['cron'];
  }

  /**
   * @param {unknown} config
   * @returns {void}
   */
  validateConfig(config) {
    const parsed = assertConfigShape(config, 'cron', EXPRESSION_KEYS);
    assertNonEmptyString(parsed.expression, 'cron.expression');
    parseCronExpression(parsed.expression);
  }

  /**
   * @returns {boolean}
   */
  isSingleShot() {
    return false;
  }

  /**
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @returns {void}
   */
  listen(ctx, task) {
    const at = this.nextAt(ctx, task);
    if (at === null) {
      logDebugSafely(
        ctx,
        `trigger-time: cron 无下一次触发点，跳过（taskId=${task.taskId}）`,
      );
      return;
    }
    scheduleGuarded(ctx, task, at, makeTimeTriggerOnFire(ctx, this));
  }

  /**
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @returns {void}
   */
  remove(ctx, task) {
    clearTriggerSlot(ctx, task);
  }

  /**
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @returns {number | null}
   */
  nextAt(ctx, task) {
    return nextCron(task.config.triggerConfig.expression, ctx.clock.now(), ctx.timeZone);
  }
}
