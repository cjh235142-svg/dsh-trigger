/**
 * B16 会话生命周期（《生命周期设计》§7）：
 * 宿主 `session/disposed` → 投递内部命令 `session.cleanup` → 在 inbox 内串行清理。
 *
 * 宿主事件回调不在 inbox 里；直接清理会与正在执行的分发/命令交错，
 * 因此这里只 post 命令，真正的清理在命令处理器里执行。
 */

import { ERROR_CODE, OPT } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'

/** 0.3.0 语义下停用（见 subscribe 注释）。 */
const AUTO_CLEANUP_ON_DISPOSE = false

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message)
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorReason(error) {
  if (error instanceof Error) {
    return error.message || error.name || 'unknown error'
  }
  const text = String(error)
  return text.length > 0 ? text : 'unknown error'
}

/**
 * 创建会话生命周期管理器。
 *
 * @param {{
 *   inbox: import('../contracts/index.js').Inbox,
 *   configStore: import('../contracts/index.js').ConfigStore,
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   triggerManager: import('../contracts/index.js').TriggerManager,
 *   cancelDelay: (taskId: string) => void,
 *   logger: import('../contracts/index.js').Logger,
 *   hostEvents?: { subscribe: (hostName: string, handler: (payload: object) => void) => unknown } | null,
 * }} options
 */
export function createSessionManager(options) {
  const { inbox, configStore, taskStorage, triggerManager, cancelDelay, logger, hostEvents } =
    options

  /** @type {null | (() => void)} */
  let unsubscribe = null
  let closed = false

  /**
   * 清理会话：删配置目录（失败即抛，其余不动）→ 删 trigger/delay 槽 → 移除内存 scope。
   * 幂等：会话不存在/已清空直接返回。
   *
   * @param {string} sessionId
   * @returns {Promise<{ sessionId: string, removedTasks: number }>}
   */
  async function cleanupSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw invalidInput('session.cleanup.sessionId 必须是非空字符串')
    }

    // 先排空 KV append 队列，再删会话目录，避免 append 与 rm 竞争。
    try {
      await taskStorage.closeKeyScope?.(sessionId)
    } catch (error) {
      logger.error(`lifecycle: 关闭 KV scope 失败（sessionId=${sessionId}）`, error)
    }

    // 磁盘是权威：先删配置目录；失败时不碰触发器/内存，避免"配置还在、排期没了"。
    try {
      await configStore.deleteSession(sessionId)
    } catch (error) {
      logger.error(`lifecycle: 删除会话配置目录失败（sessionId=${sessionId}）`, error)
      throw error
    }

    let removedTasks = 0
    for (const task of taskStorage.getTaskIterator(sessionId)) {
      try {
        triggerManager.removeTask(task)
      } catch (error) {
        logger.error(`lifecycle: 会话清理删除 trigger 槽失败（taskId=${task.taskId}）`, error)
      }
      try {
        cancelDelay(task.taskId)
      } catch (error) {
        logger.error(`lifecycle: 会话清理取消 delay 槽失败（taskId=${task.taskId}）`, error)
      }
      removedTasks += 1
    }

    taskStorage.removeScope(sessionId)
    logger.info(`lifecycle: 已清理会话（sessionId=${sessionId}，tasks=${removedTasks}）`)
    return { sessionId, removedTasks }
  }

  /**
   * 宿主 session/disposed 回调：只把清理投递成命令，不在此处清理。
   *
   * @param {unknown} payload
   * @returns {void}
   */
  function onSessionDisposed(payload) {
    if (closed) {
      return
    }
    const sessionId =
      payload !== null && typeof payload === 'object'
        ? /** @type {{ sessionId?: unknown }} */ (payload).sessionId
        : undefined
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      logger.warn('lifecycle: session/disposed 缺少合法 sessionId，忽略')
      return
    }
    try {
      inbox.post({
        opt: OPT.COMMAND,
        command: { kind: 'session.cleanup', sessionId },
      })
    } catch (error) {
      logger.error(
        `lifecycle: 投递 session.cleanup 命令失败（sessionId=${sessionId}，${errorReason(error)}）`,
      )
    }
  }

  /**
   * 订阅宿主会话删除事件（幂等）。
   *
   * ⚠ 2026-12-14：DSH 0.3.0 的 `session/disposed` 在会话「卸载」时也会触发（payload 带 `session.id`），
   * 据此删 trigger 配置会把正常会话的数据删掉。先停用自动清理，等宿主提供明确的"会话已删除"信号。
   * 手动 `session.cleanup` 命令仍然可用。
   */
  function subscribe() {
    if (!AUTO_CLEANUP_ON_DISPOSE) {
      logger?.info?.('lifecycle: session/disposed 自动清理已停用（0.3.0 语义差异）')
      return
    }
    if (closed || unsubscribe !== null) {
      return
    }
    if (!hostEvents || typeof hostEvents.subscribe !== 'function') {
      return
    }
    try {
      const off = hostEvents.subscribe('session/disposed', onSessionDisposed)
      unsubscribe = typeof off === 'function' ? off : () => {}
    } catch (error) {
      logger.error('lifecycle: 订阅 session/disposed 失败', error)
    }
  }

  /** 退订宿主事件（幂等）。 */
  function close() {
    closed = true
    if (unsubscribe === null) {
      return
    }
    const off = unsubscribe
    unsubscribe = null
    try {
      off()
    } catch (error) {
      logger.error('lifecycle: 退订 session/disposed 失败', error)
    }
  }

  return {
    subscribe,
    close,
    cleanupSession,
    isSubscribed: () => unsubscribe !== null,
    onSessionDisposed,
  }
}
