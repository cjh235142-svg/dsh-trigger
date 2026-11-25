/**
 * B15 副作用封装：状态写入（B05）、执行记录（B06）、提示词交付（SessionDelivery）。
 *
 * 状态/记录是派生数据：内存立即生效，落盘 promise 用 fire-and-forget；
 * 任何失败只 log，不回滚动作结果、不让任务失败。
 */

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function countOf(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isThenable(value) {
  return value !== null && typeof value === 'object' && typeof value.then === 'function'
}

/**
 * 创建副作用集合。scope 打开结果按 sessionId 缓存；打开失败不缓存，下次重试。
 *
 * @param {{
 *   stateStore: import('../contracts/index.js').StateStore,
 *   runStore: import('../contracts/index.js').RunStore,
 *   delivery: import('../contracts/index.js').SessionDelivery,
 *   clock: import('../contracts/index.js').Clock,
 *   logger: import('../contracts/index.js').Logger,
 *   onRecord?: ((info: import('../contracts/index.js').RecordEvent) => void) | null,
 * }} deps
 * @returns {{
 *   writeState: (task: import('../contracts/index.js').Task) => Promise<void>,
 *   record: (task: import('../contracts/index.js').Task, result: string, detail: object) => Promise<void>,
 *   deliverPrompts: (task: import('../contracts/index.js').Task, prompts: unknown, trigger?: object) => Promise<void>,
 * }}
 */
export function createEffects({ stateStore, runStore, delivery, clock, logger, onRecord }) {
  /** @type {Map<string, Promise<object | null>>} */
  const stateScopes = new Map()
  /** @type {Map<string, Promise<object | null>>} */
  const runScopes = new Map()

  /**
   * @param {string | null} sessionId
   * @returns {string}
   */
  function scopeKey(sessionId) {
    return sessionId === null ? 'global' : `session:${sessionId}`
  }

  /**
   * @param {{ openScope: (sessionId: string | null) => Promise<object> }} store
   * @param {Map<string, Promise<object | null>>} cache
   * @param {string | null} sessionId
   * @param {string} label
   * @returns {Promise<object | null>}
   */
  function openScope(store, cache, sessionId, label) {
    const key = scopeKey(sessionId)
    const cached = cache.get(key)
    if (cached !== undefined) {
      return cached
    }

    const promise = Promise.resolve()
      .then(() => store.openScope(sessionId))
      .catch((error) => {
        cache.delete(key)
        logger.error(
          `dispatch: ${label} openScope 失败（sessionId=${sessionId ?? 'global'}，${errorMessage(error)}）`,
        )
        return null
      })
    cache.set(key, promise)
    return promise
  }

  /**
   * 写任务状态：executedToday/executedTotal/lastActionTime；保留额外字段。
   * 打开 scope 失败或写入抛错都只 log，任务继续。
   *
   * @param {import('../contracts/index.js').Task} task
   * @returns {Promise<void>}
   */
  async function writeState(task) {
    try {
      const scope = await openScope(stateStore, stateScopes, task.sessionId, 'state-store')
      if (scope === null || scope === undefined) {
        return
      }

      const current = scope.getState(task.taskId) ?? task.state ?? {}
      const base = current !== null && typeof current === 'object' ? current : {}
      const next = {
        ...base,
        executedToday: countOf(base.executedToday) + 1,
        executedTotal: countOf(base.executedTotal) + 1,
        lastActionTime: clock.now(),
      }

      const appended = scope.setState(task.taskId, next)
      if (isThenable(appended)) {
        appended.catch((error) => {
          logger.error(
            `dispatch: 状态写入失败（taskId=${task.taskId}，${errorMessage(error)}）`,
          )
        })
      }
    } catch (error) {
      logger.error(`dispatch: 状态写入失败（taskId=${task.taskId}，${errorMessage(error)}）`)
    }
  }

  /**
   * 写一条执行记录；append 的 promise 不 await。
   *
   * @param {import('../contracts/index.js').Task} task
   * @param {string} result
   * @param {object} detail
   * @returns {Promise<void>}
   */
  async function record(task, result, detail) {
    try {
      const scope = await openScope(runStore, runScopes, task.sessionId, 'run-store')
      if (scope === null || scope === undefined) {
        return
      }

      // 执行记录快照：任务名与触发器类型随记录落盘，任务删除后仍可审计（E2E 需求 2/3）。
      const snapshot = { ...detail }
      const taskName = task.config?.name
      if (typeof taskName === 'string' && taskName !== '') {
        snapshot.taskName = taskName
      }
      const triggerType = task.config?.triggerType
      if (typeof triggerType === 'string' && triggerType !== '') {
        snapshot.triggerType = triggerType
      }

      const appended = scope.append({ taskId: task.taskId, result, detail: snapshot })
      if (isThenable(appended)) {
        appended.catch((error) => {
          logger.error(
            `dispatch: 执行记录写入失败（taskId=${task.taskId}，${errorMessage(error)}）`,
          )
        })
      }
      // 记录已入队即通知（不等待落盘；落盘失败不回撤通知，见 P1 §13）。
      if (typeof onRecord === 'function') {
        try {
          onRecord({
            sessionId: task.sessionId,
            taskId: task.taskId,
            result,
            time: clock.now(),
          })
        } catch (error) {
          logger.warn(
            `dispatch: onRecord 回调失败（taskId=${task.taskId}，${errorMessage(error)}）`,
          )
        }
      }
    } catch (error) {
      logger.error(`dispatch: 执行记录写入失败（taskId=${task.taskId}，${errorMessage(error)}）`)
    }
  }

  /**
   * 按序交付提示词；每条带同一份来源元数据；单条失败只 log，继续下一条。
   *
   * @param {import('../contracts/index.js').Task} task
   * @param {unknown} prompts
   * @param {object} [trigger]
   * @returns {Promise<void>}
   */
  async function deliverPrompts(task, prompts, trigger) {
    if (!Array.isArray(prompts)) {
      return
    }

    /** @type {import('../contracts/index.js').DeliveryMeta} */
    const meta = {
      taskId: task.taskId,
      triggerType: task.config?.triggerType,
      firedAt: Number.isFinite(trigger?.triggerUtcTime) ? trigger.triggerUtcTime : clock.now(),
      isDelayWake: trigger?.isDelayWake === true,
    }
    if (typeof task.config?.name === 'string' && task.config.name.length > 0) {
      meta.taskName = task.config.name
    }

    // 任务级开关（缺省 true）：true = 围栏注明“触发器投递”，false = 原文投递。
    const framing = task.config?.deliveryHint !== false

    for (const prompt of prompts) {
      if (typeof prompt !== 'string') {
        continue
      }
      try {
        await delivery.sendPrompt(task.sessionId, prompt, meta, { framing })
      } catch (error) {
        logger.error(
          `dispatch: 提示词交付失败（taskId=${task.taskId}，${errorMessage(error)}）`,
        )
      }
    }
  }

  return { writeState, record, deliverPrompts }
}
