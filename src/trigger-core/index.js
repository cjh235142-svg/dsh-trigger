/**
 * B10 trigger-core：Trigger 类型注册表 + 生命周期管理器。
 *
 * 只认识 Trigger 接口与 B02 timer / B09 taskStorage 的读接口，不认识具体触发类型。
 * 装配期错误（createTriggerManager / register）抛 TriggerCoreError；
 * 运行时方法（listenTask/removeTask/updateTask/listenAll）永不抛错，只 log。
 */

import { SLOT } from '../contracts/index.js';
import { buildTriggerMessage, createTriggerContext, scheduleGuarded } from './context.js';
import { TriggerCoreError } from './errors.js';

export { TriggerCoreError };
export { buildTriggerMessage, createTriggerContext, scheduleGuarded };

/**
 * 日志失败不能破坏 manager 的 no-throw 契约。
 *
 * @param {import('../contracts/index.js').Logger} logger
 * @param {'debug' | 'info' | 'warn' | 'error'} level
 * @param {...unknown} args
 */
function logSafely(logger, level, ...args) {
  try {
    const method = logger[level];
    if (typeof method === 'function') {
      method(...args);
    }
  } catch {
    // 注入 logger 自身抛错时静默丢弃。
  }
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function describeError(error) {
  if (error instanceof Error) {
    return error.message || error.name || 'unknown error';
  }
  return String(error);
}

/**
 * @param {unknown} task
 * @returns {task is import('../contracts/index.js').Task}
 */
function isTaskLike(task) {
  return (
    task !== null &&
    typeof task === 'object' &&
    typeof task.taskId === 'string' &&
    task.taskId.length > 0
  );
}

/**
 * @param {string | null} sessionId
 * @returns {string}
 */
function scopeLabel(sessionId) {
  return sessionId === null ? 'global' : sessionId;
}

/**
 * 创建触发器管理器。
 *
 * @param {{
 *   timer: import('../contracts/index.js').Timer,
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   clock: import('../contracts/index.js').Clock,
 *   random?: () => number,
 *   timeZone?: string,
 *   logger?: import('../contracts/index.js').Logger,
 *   sendTrigger: (message: import('../contracts/index.js').TriggerMessage) => void,
 * }} options
 * @returns {import('../contracts/index.js').TriggerManager}
 */
export function createTriggerManager(options = {}) {
  const ctx = createTriggerContext(options);
  const { timer, taskStorage, logger } = ctx;

  /** @type {Map<string, import('../contracts/index.js').Trigger>} triggerType → trigger */
  const registry = new Map();
  /** @type {Map<string, import('../contracts/index.js').Task>} 已 listen 的 taskId → 当时的 Task */
  const listened = new Map();
  let closed = false;

  /**
   * 只清 timer 的 trigger 槽（不调用子类 remove）。用作 updateTask 的安全网。
   *
   * @param {string} taskId
   */
  function clearTriggerSlot(taskId) {
    try {
      if (timer.hasTask(taskId, SLOT.TRIGGER)) {
        timer.delete(taskId, SLOT.TRIGGER);
      }
    } catch (error) {
      logSafely(
        logger,
        'error',
        `trigger-core: 清理 trigger 槽失败（taskId=${taskId}）`,
        error,
      );
    }
  }

  /**
   * 注册触发器；只在 B19 装配期调用。
   *
   * @param {import('../contracts/index.js').Trigger} trigger
   * @returns {void}
   */
  function register(trigger) {
    if (closed) {
      throw new TriggerCoreError('invalid-input', 'trigger-manager 已关闭：register 不可用');
    }
    if (trigger === null || typeof trigger !== 'object' || Array.isArray(trigger)) {
      throw new TriggerCoreError('invalid-input', 'register: trigger 必须是对象');
    }
    if (typeof trigger.getSupportTriggerType !== 'function') {
      throw new TriggerCoreError(
        'invalid-input',
        'register: getSupportTriggerType 必须是函数',
      );
    }

    let types;
    try {
      types = trigger.getSupportTriggerType();
    } catch (error) {
      throw new TriggerCoreError(
        'invalid-input',
        `register: getSupportTriggerType 抛错（${describeError(error)}）`,
      );
    }

    if (!Array.isArray(types) || types.length === 0) {
      throw new TriggerCoreError(
        'invalid-input',
        'register: getSupportTriggerType() 必须返回非空字符串数组',
      );
    }

    const seen = new Set();
    for (const type of types) {
      if (typeof type !== 'string' || type.length === 0) {
        throw new TriggerCoreError(
          'invalid-input',
          `register: 非法 triggerType ${String(type)}（必须是非空字符串）`,
        );
      }
      if (seen.has(type)) {
        throw new TriggerCoreError(
          'invalid-input',
          `register: trigger 重复声明 triggerType ${type}`,
        );
      }
      if (registry.has(type)) {
        throw new TriggerCoreError(
          'invalid-input',
          `register: triggerType 已注册 ${type}`,
        );
      }
      seen.add(type);
    }

    // 全部校验通过后再写表，保证 register 原子性。
    for (const type of types) {
      registry.set(type, trigger);
    }
  }

  /**
   * @param {string} triggerType
   * @returns {import('../contracts/index.js').Trigger | undefined}
   */
  function getTriggerType(triggerType) {
    return registry.get(triggerType);
  }

  /**
   * 按 task.config.triggerType 分派 listen；任何失败只 log，不排期。
   *
   * @param {import('../contracts/index.js').Task} task
   * @returns {void}
   */
  function listenTask(task) {
    if (closed) {
      logSafely(logger, 'debug', 'trigger-core: manager 已关闭，忽略 listenTask');
      return;
    }

    try {
      if (!isTaskLike(task)) {
        logSafely(logger, 'error', 'trigger-core: listenTask 收到非法 task', task);
        return;
      }
      if (!task.available) {
        logSafely(
          logger,
          'debug',
          `trigger-core: 任务不可用，跳过 listen（taskId=${task.taskId}）`,
        );
        return;
      }

      const triggerType = task.config?.triggerType;
      const trigger = registry.get(triggerType);
      if (trigger === undefined) {
        logSafely(
          logger,
          'error',
          `trigger-core: 未知 triggerType ${String(triggerType)}（taskId=${task.taskId}）`,
        );
        return;
      }

      try {
        trigger.validateConfig(task.config?.triggerConfig);
      } catch (error) {
        logSafely(
          logger,
          'error',
          `trigger-core: 配置校验失败 triggerType=${String(triggerType)}（taskId=${task.taskId}）`,
          error,
        );
        return;
      }

      try {
        trigger.listen(ctx, task);
      } catch (error) {
        // 半成功：可能已插槽但后续抛错；best-effort 回滚子类状态与 trigger 槽。
        logSafely(
          logger,
          'error',
          `trigger-core: listenTask 失败，回滚 trigger 槽（taskId=${task.taskId}）`,
          error,
        );
        try {
          trigger.remove(ctx, task);
        } catch (cleanupError) {
          logSafely(logger, 'warn', 'trigger-core: listen 失败后 remove 清理也失败', cleanupError);
        }
        try {
          if (timer.hasTask(task.taskId, SLOT.TRIGGER)) {
            timer.delete(task.taskId, SLOT.TRIGGER);
          }
        } catch (cleanupError) {
          logSafely(logger, 'warn', 'trigger-core: listen 失败后清理 timer 槽失败', cleanupError);
        }
        return;
      }
      listened.set(task.taskId, task);
    } catch (error) {
      logSafely(
        logger,
        'error',
        `trigger-core: listenTask 失败（taskId=${isTaskLike(task) ? task.taskId : 'unknown'}）`,
        error,
      );
    }
  }

  /**
   * 删除 trigger 槽；子类 remove 抛错只 log。
   *
   * @param {import('../contracts/index.js').Task} task
   * @returns {void}
   */
  function removeTask(task) {
    if (closed) {
      logSafely(logger, 'debug', 'trigger-core: manager 已关闭，忽略 removeTask');
      return;
    }

    try {
      if (!isTaskLike(task)) {
        logSafely(logger, 'error', 'trigger-core: removeTask 收到非法 task', task);
        return;
      }

      const triggerType = task.config?.triggerType;
      const trigger = registry.get(triggerType);
      if (trigger === undefined) {
        logSafely(
          logger,
          'error',
          `trigger-core: 未知 triggerType ${String(triggerType)}（taskId=${task.taskId}）`,
        );
        listened.delete(task.taskId);
        return;
      }

      try {
        trigger.remove(ctx, task);
      } catch (error) {
        logSafely(
          logger,
          'error',
          `trigger-core: remove 失败 triggerType=${String(triggerType)}（taskId=${task.taskId}）`,
          error,
        );
      }
      listened.delete(task.taskId);
    } catch (error) {
      logSafely(
        logger,
        'error',
        `trigger-core: removeTask 失败（taskId=${isTaskLike(task) ? task.taskId : 'unknown'}）`,
        error,
      );
    }
  }

  /**
   * 先移除旧 trigger 槽，再按 B09 最新 Task 重建；只由 B16 调用。
   *
   * @param {string} taskId
   * @returns {void}
   */
  function updateTask(taskId) {
    if (closed) {
      logSafely(logger, 'debug', 'trigger-core: manager 已关闭，忽略 updateTask');
      return;
    }

    try {
      const previous = listened.get(taskId);
      if (previous !== undefined) {
        // 旧闭包可能还在跑：先按旧 Task 走子类 remove（删槽/递增 epoch）。
        removeTask(previous);
      } else {
        // 没记录过旧 Task（例如尚未 listenAll）时仍清一次槽，避免陈旧排期。
        clearTriggerSlot(taskId);
      }

      let current;
      try {
        current = taskStorage.getTaskById(taskId);
      } catch (error) {
        logSafely(
          logger,
          'error',
          `trigger-core: updateTask 读取任务失败（taskId=${String(taskId)}）`,
          error,
        );
        return;
      }

      if (current === undefined || current === null) {
        logSafely(
          logger,
          'debug',
          `trigger-core: updateTask 任务不存在（taskId=${String(taskId)}）`,
        );
        return;
      }
      if (!current.available) {
        logSafely(
          logger,
          'debug',
          `trigger-core: updateTask 任务不可用（taskId=${String(taskId)}）`,
        );
        return;
      }

      listenTask(current);
    } catch (error) {
      logSafely(
        logger,
        'error',
        `trigger-core: updateTask 失败（taskId=${String(taskId)}）`,
        error,
      );
    }
  }

  /**
   * 启动：遍历 global + 全部 session 的 available 任务；逐 scope / 逐任务隔离失败。
   *
   * @returns {void}
   */
  function listenAll() {
    if (closed) {
      logSafely(logger, 'debug', 'trigger-core: manager 已关闭，忽略 listenAll');
      return;
    }

    /** @type {(string | null)[]} */
    const scopes = [null];
    try {
      const sessions = taskStorage.listSessions();
      for (const sessionId of sessions) {
        scopes.push(sessionId);
      }
    } catch (error) {
      logSafely(logger, 'error', 'trigger-core: listenAll 读取 session 列表失败', error);
    }

    for (const sessionId of scopes) {
      let iterator;
      try {
        iterator = taskStorage.getTaskIterator(sessionId);
      } catch (error) {
        logSafely(
          logger,
          'error',
          `trigger-core: listenAll 读取任务迭代器失败（${scopeLabel(sessionId)}）`,
          error,
        );
        continue;
      }

      try {
        for (const task of iterator) {
          // 逐个任务隔离：单个任务（或其 getter）抛错不能影响同 scope 后续任务。
          try {
            if (!isTaskLike(task)) {
              logSafely(logger, 'error', 'trigger-core: listenAll 跳过非法 task', task);
              continue;
            }
            if (!task.available) {
              continue;
            }
            listenTask(task);
          } catch (error) {
            logSafely(
              logger,
              'error',
              `trigger-core: listenAll 处理任务失败（${scopeLabel(sessionId)}）`,
              error,
            );
          }
        }
      } catch (error) {
        logSafely(
          logger,
          'error',
          `trigger-core: listenAll 遍历任务失败（${scopeLabel(sessionId)}）`,
          error,
        );
      }
    }
  }

  /**
   * 只读真实 trigger 槽的排期时刻（不调用子类 nextAt，避免查询漂移）。
   * 运行时方法 no-throw：未知/未 listen/已关闭/参数非法 → null。
   *
   * @param {string} taskId
   * @returns {number | null}
   */
  function getNextAt(taskId) {
    try {
      if (closed) {
        return null;
      }
      if (typeof taskId !== 'string' || taskId.length === 0) {
        return null;
      }
      if (!listened.has(taskId)) {
        return null;
      }
      return timer.getNextAt(taskId, SLOT.TRIGGER);
    } catch {
      return null;
    }
  }

  /** 清空类型表与内部 per-task 状态；不碰 timer（B19 先关 timer 再 close）。 */
  function close() {
    if (closed) {
      return;
    }
    closed = true;
    // 先让子类释放资源（如 B12 的宿主事件订阅），再清注册表。
    for (const trigger of new Set(registry.values())) {
      if (typeof trigger.close !== 'function') {
        continue;
      }
      try {
        trigger.close(ctx);
      } catch (error) {
        logSafely(logger, 'warn', 'trigger-core: 触发器 close 失败', error);
      }
    }
    registry.clear();
    listened.clear();
  }

  return {
    register,
    getTriggerType,
    listenTask,
    removeTask,
    updateTask,
    listenAll,
    getNextAt,
    close,
  };
}
