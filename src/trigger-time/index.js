/**
 * B11 time-triggers 入口：创建并注册 at / after / periodic / random / cron 五种 Trigger。
 *
 * B19 装配期：
 *   for (const trigger of createTimeTriggers()) manager.register(trigger);
 */

import { AfterTrigger, AtTrigger } from './at.js';
import { CronTrigger } from './cron.js';
import { PeriodicTrigger, RandomTrigger } from './periodic.js';

export { AfterTrigger, AtTrigger } from './at.js';
export { CronTrigger, nextCron, parseCronExpression } from './cron.js';
export { PeriodicTrigger, RandomTrigger, computePeriodicDelay } from './periodic.js';
export {
  DAY_MS,
  HOUR_MS,
  MINUTE_MS,
  SECOND_MS,
  epochToLocal,
  localToEpoch,
  parseLocalDateTime,
} from './time.js';

/**
 * 返回 5 个独立的 Trigger 实例（每个实例是新的，避免跨 manager 共享状态）。
 *
 * @returns {import('../contracts/index.js').Trigger[]}
 */
export function createTimeTriggers() {
  return Object.freeze([
    new AtTrigger(),
    new AfterTrigger(),
    new PeriodicTrigger(),
    new RandomTrigger(),
    new CronTrigger(),
  ]);
}

/**
 * triggerType → Trigger 的映射（诊断/装配辅助）。
 *
 * @returns {Map<string, import('../contracts/index.js').Trigger>}
 */
export function createTimeTriggerMap() {
  /** @type {Map<string, import('../contracts/index.js').Trigger>} */
  const map = new Map();
  for (const trigger of createTimeTriggers()) {
    for (const type of trigger.getSupportTriggerType()) {
      map.set(type, trigger);
    }
  }
  return map;
}
