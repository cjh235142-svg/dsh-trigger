/**
 * B11 周期触发：
 * - periodic：固定 interval（可叠加 jitter，或用 RandomSpec 每次重新采样）；
 * - random：periodic 的随机分布特化类型，要求 RandomSpec，intervalMs 作采样失败兜底。
 *
 * 两者都不是单发：每次回调先 rearm（now + 采样 delay）再发信号。
 */

import {
  DAY_MS,
  SECOND_MS,
  assertConfigShape,
  assertNonNegativeSafeInteger,
  assertPositiveSafeInteger,
  clamp,
  clearTriggerSlot,
  invalidInput,
  makeTimeTriggerOnFire,
} from './time.js';
import {
  applyJitter,
  sampleRandomDelay,
  validateRandomSpec,
} from './random.js';
import { scheduleGuarded } from '../trigger-core/index.js';

const PERIODIC_KEYS = Object.freeze(['kind', 'intervalMs', 'jitterMs', 'random']);

const MIN_INTERVAL_MS = SECOND_MS;
const MAX_INTERVAL_MS = DAY_MS;

/**
 * intervalMs clamp 到 [1s, 24h]。
 *
 * @param {number} intervalMs
 * @returns {number}
 */
export function normalizeIntervalMs(intervalMs) {
  return clamp(intervalMs, MIN_INTERVAL_MS, MAX_INTERVAL_MS);
}

/**
 * 校验 periodic / random 共享字段。
 *
 * @param {unknown} config
 * @param {'periodic' | 'random'} kind
 * @returns {Record<string, unknown>}
 */
function validatePeriodicConfig(config, kind) {
  const parsed = assertConfigShape(config, kind, PERIODIC_KEYS);
  const intervalMs = assertPositiveSafeInteger(parsed.intervalMs, `${kind}.intervalMs`);

  if (parsed.jitterMs !== undefined) {
    assertNonNegativeSafeInteger(parsed.jitterMs, `${kind}.jitterMs`);
    if (parsed.jitterMs > normalizeIntervalMs(intervalMs)) {
      throw invalidInput(`${kind}.jitterMs 不能大于 intervalMs`);
    }
  }

  if (parsed.random !== undefined) {
    validateRandomSpec(parsed.random);
  }

  return parsed;
}

/**
 * 计算一次 rearm 的 delay：
 * - 有 RandomSpec → 采样；否则用 interval；
 * - 采样非有限/<=0 → interval 兜底；
 * - 有 jitter → 在结果上叠加 uniform(-jitter,+jitter)；
 * - 最终取整并保证 >= 1ms。
 *
 * @param {{
 *   intervalMs: number,
 *   jitterMs?: number,
 *   random?: object,
 * }} config
 * @param {() => number} random
 * @returns {number}
 */
export function computePeriodicDelay(config, random) {
  const intervalMs = normalizeIntervalMs(config.intervalMs);
  let delay = intervalMs;

  if (config.random !== undefined) {
    delay = sampleRandomDelay(config.random, random, intervalMs);
  }

  if (config.jitterMs !== undefined && config.jitterMs > 0) {
    delay = applyJitter(delay, config.jitterMs, random);
  }

  if (!Number.isFinite(delay) || delay <= 0) {
    delay = intervalMs;
  }

  return Math.max(1, Math.round(delay));
}

/**
 * 周期触发的公共实现（listen/remove/nextAt 一致）。
 */
class BasePeriodicTrigger {
  /**
   * @param {import('../contracts/index.js').TriggerContext} ctx
   * @param {import('../contracts/index.js').Task} task
   * @returns {void}
   */
  listen(ctx, task) {
    const delay = computePeriodicDelay(task.config.triggerConfig, ctx.random);
    scheduleGuarded(ctx, task, ctx.clock.now() + delay, makeTimeTriggerOnFire(ctx, this));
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
   * @returns {number}
   */
  nextAt(ctx, task) {
    return (
      ctx.clock.now() + computePeriodicDelay(task.config.triggerConfig, ctx.random)
    );
  }

  /**
   * @returns {boolean}
   */
  isSingleShot() {
    return false;
  }
}

/**
 * periodic：固定间隔 / 抖动 / 可选随机分布。
 */
export class PeriodicTrigger extends BasePeriodicTrigger {
  /** @returns {string[]} */
  getSupportTriggerType() {
    return ['periodic'];
  }

  /**
   * @param {unknown} config
   * @returns {void}
   */
  validateConfig(config) {
    validatePeriodicConfig(config, 'periodic');
  }
}

/**
 * random：RandomSpec 驱动的周期触发；intervalMs 是采样失败兜底。
 */
export class RandomTrigger extends BasePeriodicTrigger {
  /** @returns {string[]} */
  getSupportTriggerType() {
    return ['random'];
  }

  /**
   * @param {unknown} config
   * @returns {void}
   */
  validateConfig(config) {
    const parsed = validatePeriodicConfig(config, 'random');
    if (parsed.random === undefined) {
      throw invalidInput('random.triggerConfig.random 必填');
    }
  }
}
