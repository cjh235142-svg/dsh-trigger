/**
 * B16 启动恢复（《生命周期设计》§6）：
 * 孤儿会话目录清理 → global scope → 会话 scope（按 id 排序）→ listenAll → 启动统计。
 *
 * 恢复不补发：过期的一次性触发、pending delay、停机期间错过的点都不补；
 * 单个 scope/任务失败只跳过并记录，只有 global scope / 基础依赖失败才让启动失败。
 */

import { localToEpoch } from '../core/time.js'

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
 * 孤儿会话目录清理：只在拿得到宿主会话列表时做（保守）。
 *
 * @param {{
 *   configStore: import('../contracts/index.js').ConfigStore,
 *   listHostSessions?: (() => string[] | Promise<string[]>) | null,
 *   logger: import('../contracts/index.js').Logger,
 * }} options
 * @returns {Promise<string[]>} 被删除的会话 id
 */
async function cleanupOrphanSessions({ configStore, taskStorage, listHostSessions, logger }) {
  if (typeof listHostSessions !== 'function') {
    return []
  }

  let hostSessions
  try {
    hostSessions = await listHostSessions()
  } catch (error) {
    logger.warn(
      `lifecycle: 获取宿主会话列表失败，跳过孤儿目录清理（${errorReason(error)}）`,
    )
    return []
  }
  if (!Array.isArray(hostSessions)) {
    logger.warn('lifecycle: 宿主会话列表不是数组，跳过孤儿目录清理')
    return []
  }
  const alive = new Set(hostSessions.filter((item) => typeof item === 'string'))

  let sessionIds
  try {
    sessionIds = await configStore.listSessionIds()
  } catch (error) {
    logger.warn(`lifecycle: 读取会话配置目录失败，跳过孤儿清理（${errorReason(error)}）`)
    return []
  }

  /** @type {string[]} */
  const removed = []
  for (const sessionId of sessionIds) {
    if (alive.has(sessionId)) {
      continue
    }
    try {
      await configStore.deleteSession(sessionId)
      // 同步移除 B09 内存 scope：否则 listenAll 仍会用旧任务排期（重启前的幽灵任务）。
      taskStorage.removeScope(sessionId)
      removed.push(sessionId)
      logger.warn(`lifecycle: 清理孤儿会话配置目录（sessionId=${sessionId}）`)
    } catch (error) {
      logger.error(
        `lifecycle: 清理孤儿会话配置目录失败（sessionId=${sessionId}，${errorReason(error)}）`,
      )
    }
  }
  return removed
}

/**
 * 统计已过期的 `at` 任务（不补发、不删除）。
 *
 * @param {{
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   sessionIds: (string | null)[],
 *   now: number,
 *   timeZone: string | undefined,
 * }} options
 * @returns {string[]} 过期/无法排期的 taskId
 */
function collectExpiredAtTasks({ taskStorage, sessionIds, now, timeZone }) {
  /** @type {string[]} */
  const expired = []
  for (const sessionId of sessionIds) {
    for (const task of taskStorage.getTaskIterator(sessionId)) {
      // 不排期的任务（available=false）不算"过期"。
      if (task.available === false || task.config.triggerType !== 'at') {
        continue
      }
      const at = task.config.triggerConfig?.at
      let epoch = null
      try {
        epoch = typeof at === 'string' ? localToEpoch(at, timeZone) : null
      } catch {
        epoch = null
      }
      if (epoch === null || epoch <= now) {
        expired.push(task.taskId)
      }
    }
  }
  return expired
}

/**
 * 执行启动恢复。
 *
 * @param {{
 *   configStore: import('../contracts/index.js').ConfigStore,
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   triggerManager: import('../contracts/index.js').TriggerManager,
 *   clock: import('../contracts/index.js').Clock,
 *   timeZone: string | undefined,
 *   logger: import('../contracts/index.js').Logger,
 *   ensureScope: (sessionId: string | null) => Promise<unknown>,
 *   listHostSessions?: (() => string[] | Promise<string[]>) | null,
 * }} options
 * @returns {Promise<{ sessionIds: string[], skipped: number, expired: number }>}
 */
export async function startLifecycle(options) {
  const {
    configStore,
    taskStorage,
    triggerManager,
    clock,
    timeZone,
    logger,
    ensureScope,
    listHostSessions,
  } = options

  // 1. 孤儿会话目录清理（可选，失败不影响启动）。
  await cleanupOrphanSessions({ configStore, taskStorage, listHostSessions, logger })

  // 2. global scope 失败 → 启动失败（宁可不起，也不要带未知状态起）。
  await ensureScope(null)

  // 3. 会话 scope：global 优先，会话按 id 排序；单会话失败跳过。
  const sessionIds = (await configStore.listSessionIds()).slice().sort()
  /** @type {{ taskId: string, reason: string }[]} */
  const skipped = []
  const loadedSessionIds = []
  for (const sessionId of sessionIds) {
    try {
      await ensureScope(sessionId)
      loadedSessionIds.push(sessionId)
      const list = taskStorage.getList(sessionId)
      if (list?.skipped?.length) {
        skipped.push(...list.skipped)
      }
    } catch (error) {
      logger.error(
        `lifecycle: 启动加载会话失败，跳过（sessionId=${sessionId}，${errorReason(error)}）`,
      )
    }
  }
  const globalList = taskStorage.getList(null)
  if (globalList?.skipped?.length) {
    skipped.push(...globalList.skipped)
  }

  // 4. 按 B09 全部 available 任务重建 trigger 槽。
  triggerManager.listenAll()

  // 5. 启动统计：跳过任务 + 过期一次性任务（保留配置，只 warn）。
  if (skipped.length > 0) {
    logger.warn(
      `lifecycle: 启动跳过的任务配置（非法/跨作用域重复等）共 ${skipped.length} 个（${skipped
        .map((item) => item.taskId)
        .join(', ')}）`,
    )
  }
  const expired = collectExpiredAtTasks({
    taskStorage,
    sessionIds: [null, ...loadedSessionIds],
    now: clock.now(),
    timeZone,
  })
  if (expired.length > 0) {
    logger.warn(
      `lifecycle: 启动发现 ${expired.length} 个过期 at 任务（不补发，保留配置；${expired.join(
        ', ',
      )}）`,
    )
  }
  logger.info(
    `lifecycle: 启动恢复完成（sessions=${loadedSessionIds.length}，skipped=${skipped.length}，expiredAt=${expired.length}）`,
  )

  return { sessionIds: loadedSessionIds, skipped: skipped.length, expired: expired.length }
}
