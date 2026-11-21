/**
 * B12 event-triggers：`event` / `variable` 两个 Trigger + 系统事件桥。
 *
 * - 事件/变量触发器没有 timer 槽：`listen` 只确认 `task.available`，`remove` 空操作，
 *   `nextAt` 恒为 null，`isSingleShot` 恒为 false；
 * - `variable` 是语法糖：B16 用 `variableTriggerEventName()` 把配置展开为
 *   `<scope>/var:<name>` 事件（本模块不写任务配置）；
 * - `createSystemEventBridge()` 把宿主事件规范化为 `sys/` 事件并直接投递。
 */

import { createEventTrigger, validateEventConfig } from './event.js';
import { createSystemEventBridge } from './system-bridge.js';
import {
  createVariableTrigger,
  validateVariableConfig,
  variableTriggerEventName,
} from './variable.js';

/**
 * 创建 B12 的两个触发器（供 B19 装配期逐个 `manager.register()`）。
 *
 * @returns {ReadonlyArray<import('../contracts/index.js').Trigger>} `[event, variable]`
 */
export function createEventTriggers() {
  return Object.freeze([createEventTrigger(), createVariableTrigger()]);
}

export {
  createEventTrigger,
  createSystemEventBridge,
  createVariableTrigger,
  validateEventConfig,
  validateVariableConfig,
  variableTriggerEventName,
};
