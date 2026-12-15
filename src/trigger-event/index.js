/**
 * B12 event-triggers：`event` / `variable` 两个 Trigger + 系统事件/插件入站事件桥。
 *
 * - 事件/变量触发器没有 timer 槽：`listen` 只确认 `task.available` 并登记系统事件订阅引用，
 *   `remove` 释放引用、`close` 退订；`nextAt` 恒为 null，`isSingleShot` 恒为 false；
 * - `variable` 是语法糖：B16 用 `variableTriggerEventName()` 把配置展开为
 *   `<scope>/var:<name>` 事件（本模块不写任务配置）；
 * - 系统事件：静态 `SYSTEM_EVENTS` + 动态 `CONTROL_EVENTS`（`dsh-trigger.in`）只在
 *   `system-events.js` 内部配置；B19 只注入宿主事件源
 *   `{ subscribe(hostName, handler) => unsubscribe }`，按任务监听做引用计数懒订阅。
 */

import { createEventTrigger, validateEventConfig } from './event.js';
import { createHostEventHub } from './system-events.js';
import {
  createVariableTrigger,
  validateVariableConfig,
  variableTriggerEventName,
} from './variable.js';

/**
 * 创建 B12 的两个触发器（供 B19 装配期逐个 `manager.register()`）。
 *
 * @param {{
 *   hostEvents?: { subscribe: (hostName: string, handler: (payload: unknown) => void) => () => void },
 *   logger?: object,
 * }} [options]
 * @returns {ReadonlyArray<import('../contracts/index.js').Trigger>} `[event, variable]`
 */
export function createEventTriggers(options = {}) {
  const hub = options.hostEvents
    ? createHostEventHub({ hostEvents: options.hostEvents, logger: options.logger })
    : null;
  return Object.freeze([createEventTrigger({ hub }), createVariableTrigger()]);
}

export { createEventTrigger, validateEventConfig } from './event.js';
export {
  CONTROL_EVENTS,
  createHostEventHub,
  SYSTEM_EVENTS,
  controlEventFullName,
  isValidControlEventName,
  sessionIdOfPayload,
  systemEventFullName,
  taskListensToControlEvent,
  taskListensToSystemEvent,
} from './system-events.js';
export {
  createVariableTrigger,
  validateVariableConfig,
  variableTriggerEventName,
} from './variable.js';
