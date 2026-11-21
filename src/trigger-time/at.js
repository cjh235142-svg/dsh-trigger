/**
 * B11 单次时间触发：
 * - at：绝对本地 wall-clock（`YYYY-MM-DDTHH:mm:ss`），排期时按 ctx.timeZone 转 UTC；
 * - after：配置保存相对 delay，listen 时转 `now + delayMs`（重启重新计时）。
 *
 * 两者都是单发：触发后不 rearm，消息 isSingleTask=true。
 */

import {
  DAY_MS,
  SECOND_MS,
  assertConfigShape,
  assertPositiveSafeInteger,
  clamp,
  clearTriggerSlot,
  invalidInput,
  localToEpoch,
  logDebugSafely,
  makeTimeTriggerOnFire,
  parseLocalDateTime,
} from './time.js';
import { scheduleGuarded } from '../trigger-core/index.js';

const AT_KEYS = Object.freeze(['kind', 'at']);
const AFTER_KEYS = Object.freeze(['kind', 'delayMs']);

/** after 的延迟 clamp 区间：1s – 365d。 */
const MIN_AFTER_MS = SECOND_MS;
const MAX_AFTER_MS = 365 * DAY_MS;

/**
 * at 触发器。
 */
export class AtTrigger {
  /** @returns {string[]} */
  getSupportTriggerType() {
    return ['at'];
  }

  /**
   * @param {unknown} config
   * @returns {void}
   */
  validateConfig(config) {
    const parsed = assertConfigShape(config, 'at', AT_KEYS);
    if (parseLocalDateTime(parsed.at) === null) {
      throw invalidInput(
        "at.at 必须是合法的本地时间字符串 'YYYY-MM-DDTHH:mm:ss'（不含时区后缀）",
      );
    }
  }

  /**
   * @returns {boolean}
   */
  isSingleShot() {
    return true;
  }

  /**
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @returns {void}
   */
  listen(ctx, task) {
    const epoch = this.nextAt(ctx, task);
    if (epoch === null) {
      logDebugSafely(
        ctx,
        `trigger-time: at 无未来触发点，跳过（taskId=${task.taskId} at=${String(task.config?.triggerConfig?.at)}）`,
      );
      return;
    }
    scheduleGuarded(ctx, task, epoch, makeTimeTriggerOnFire(ctx, this));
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
    const epoch = localToEpoch(task.config.triggerConfig.at, ctx.timeZone);
    if (epoch === null) {
      // DST spring-forward gap：本地时间不存在，视为过期/跳过。
      return null;
    }
    return epoch > ctx.clock.now() ? epoch : null;
  }
}

/**
 * after 触发器。
 */
export class AfterTrigger {
  /** @returns {string[]} */
  getSupportTriggerType() {
    return ['after'];
  }

  /**
   * @param {unknown} config
   * @returns {void}
   */
  validateConfig(config) {
    const parsed = assertConfigShape(config, 'after', AFTER_KEYS);
    assertPositiveSafeInteger(parsed.delayMs, 'after.delayMs');
  }

  /**
   * @returns {boolean}
   */
  isSingleShot() {
    return true;
  }

  /**
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @returns {void}
   */
  listen(ctx, task) {
    const at = this.nextAt(ctx, task);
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
   * after 的 delay 在 listen 时刻起算；nextAt 用于诊断时同理。
   *
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @returns {number}
   */
  nextAt(ctx, task) {
    const delayMs = clamp(
      task.config.triggerConfig.delayMs,
      MIN_AFTER_MS,
      MAX_AFTER_MS,
    );
    return ctx.clock.now() + delayMs;
  }
}
