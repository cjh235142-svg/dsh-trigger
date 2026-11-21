/**
 * B09 Task：不可变任务实体 + U32 版本号 + 实时 state getter。
 *
 * 约定（《任务模型设计》§3 / §7）：
 * - Task 与 config / compiled 都 frozen；version 变化时创建新对象；
 * - `state` 是 getter，实时读 B05 scope（不复制，不缓存）；
 * - `compiled` 是 B16 传入的不透明对象，B09 不解释；
 * - U32 版本：加载 = 0，新建 = 1，更新 +1，2^32-1 之后回绕到 1。
 */

import { ERROR_CODE } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import { deepFreeze, isPlainObject } from './config.js';

/** U32 版本上限。 */
export const TASK_VERSION_MAX = 0xffffffff;
/** 启动加载时的版本号（0 只表示“刚加载”）。 */
export const TASK_VERSION_LOADED = 0;

/**
 * @param {string} message
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message);
}

/**
 * 下一个任务版本号：+1；到达 2^32-1 后回绕到 1（跳过 0）。
 *
 * @param {number} version
 * @returns {number}
 */
export function nextTaskVersion(version) {
  if (!Number.isInteger(version) || version < 0 || version > TASK_VERSION_MAX) {
    throw invalidInput(`非法任务版本号: ${String(version)}`);
  }
  return version === TASK_VERSION_MAX ? 1 : version + 1;
}

/**
 * compiled 缺省 `{}`；传入时必须是 plain object 并 deepFreeze。
 *
 * @param {unknown} compiled
 * @returns {Readonly<object>}
 */
export function normalizeCompiled(compiled) {
  if (compiled === undefined || compiled === null) {
    return Object.freeze({});
  }
  if (!isPlainObject(compiled)) {
    throw invalidInput('compiled 必须是 plain object');
  }
  return /** @type {Readonly<object>} */ (deepFreeze(compiled));
}

/**
 * 创建冻结的 Task。
 *
 * @param {object} options
 * @param {string} options.taskId
 * @param {string | null} options.sessionId
 * @param {Readonly<import('../contracts/index.js').TaskConfig>} options.config
 * @param {number} options.version
 * @param {unknown} [options.compiled]
 * @param {((taskId: string) => Readonly<import('../contracts/index.js').TaskState> | undefined) | undefined} [options.getState]
 * @returns {Readonly<import('../contracts/index.js').Task>}
 */
export function createTask({ taskId, sessionId, config, version, compiled, getState }) {
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw invalidInput('createTask: taskId 必须是非空字符串');
  }
  if (!Number.isInteger(version) || version < 0 || version > TASK_VERSION_MAX) {
    throw invalidInput(`createTask: 非法版本号 ${String(version)}`);
  }
  const frozenConfig = /** @type {Readonly<object>} */ (deepFreeze(config));
  const frozenCompiled = normalizeCompiled(compiled);

  /** @type {Record<string, unknown>} */
  const task = {
    taskId,
    sessionId,
    config: frozenConfig,
    version,
    compiled: frozenCompiled,
    available: /** @type {{ available?: boolean }} */ (frozenConfig).available !== false,
  };
  Object.defineProperty(task, 'state', {
    enumerable: true,
    configurable: false,
    get() {
      return typeof getState === 'function' ? getState(taskId) : undefined;
    },
  });
  return /** @type {Readonly<import('../contracts/index.js').Task>} */ (Object.freeze(task));
}
