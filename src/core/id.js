/**
 * B00 ID 生成。
 *
 * 任务 ID 在整个 dsh 实例中唯一；默认使用 UUID v4。
 */

import { randomUUID } from 'node:crypto';

/**
 * 生成一个 UUID。
 *
 * @returns {string}
 */
export function newId() {
  return randomUUID();
}

/**
 * 生成任务 ID。任务 ID 本身就是 UUID，不加业务前缀。
 *
 * @returns {string}
 */
export function newTaskId() {
  return randomUUID();
}
