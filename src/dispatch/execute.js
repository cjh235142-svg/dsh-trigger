/**
 * B15 分发主循环：轮次推进、事件/任务去重、变量批量应用、变量变更事件派生。
 *
 * 一次分发（一次 `executeTask`）内的事件/任务集合都是局部的：
 *   allEvents      本分发已入队的事件（每种事件最多一次）
 *   allTasks       本分发已排入执行的任务（每个任务最多一次）
 *   taskEvents     首次命中任务的事件（triggerEvent 变量）
 *   waitFilter     预过滤未通过、等变量变更后重试的任务
 */

import { checkFilter } from './filter.js'
import { errorInfo } from './log.js'
import { runTask } from './run-task.js'

/**
 * @param {{
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   actionExecutor: import('../contracts/index.js').ActionExecutor,
 *   timer: import('../contracts/index.js').Timer,
 *   clock: import('../contracts/index.js').Clock,
 *   sendTrigger: (message: import('../contracts/index.js').TriggerMessage) => void,
 *   logger: import('../contracts/index.js').Logger,
 *   maxRounds: number,
 *   effects: {
 *     writeState: (task: import('../contracts/index.js').Task) => Promise<void>,
 *     record: (task: import('../contracts/index.js').Task, result: string, detail: object) => Promise<void>,
 *     deliverPrompts: (task: import('../contracts/index.js').Task, prompts: unknown) => Promise<void>,
 *   },
 * }} deps
 * @param {import('../contracts/index.js').ExecuteTaskOptions} [options]
 * @returns {Promise<import('../contracts/index.js').DispatchResult>}
 */
export async function executeTask(deps, options = {}) {
  const { taskStorage, actionExecutor, logger, clock, maxRounds } = deps
  const rootTask = options.rootTask ?? null
  const rootEvent = options.rootEvent ?? null
  const isDelayWake = options.isDelayWake === true
  const isSingleTask = options.isSingleTask === true
  const vars = options.vars ?? null
  const triggerUtcTime = Number.isFinite(options.triggerUtcTime)
    ? options.triggerUtcTime
    : clock.now()

  // 整次分发只生成一份 time.* 快照；快照生成失败属于装配错误，交给入口收敛成 ERROR。
  const snapshot = actionExecutor.createTimeSnapshot(triggerUtcTime)

  /** @type {Set<string>} */
  const allEvents = new Set()
  /** @type {Set<string>} */
  const allTasks = new Set()
  /** @type {Map<string, string>} */
  const taskEvents = new Map()
  /** @type {Map<string, import('../contracts/index.js').Task>} */
  const waitFilter = new Map()
  /** @type {Map<string, import('../contracts/index.js').VarValue>} */
  const varsChangeLog = new Map()
  /** @type {Map<string, import('../contracts/index.js').VarValue | null>} */
  const keyChangeLog = new Map()
  /** @type {import('../contracts/index.js').Task[]} */
  let newTasks = []
  /** @type {string[]} */
  let newEvents = []

  const stats = { executed: 0, skipped: 0, delayed: 0, errors: 0 }
  let rounds = 0
  let truncated = false
  /** @type {{ status: 'ok' | 'skipped' | 'delayed' | 'error', events: string[] } | null} */
  let rootResult = null

  /**
   * 每个任务的触发来源（记录 detail / 投递元数据用）。
   *
   * 根任务保持"任务触发"（或事件分发时的根事件）；同一分发内由事件/变量派生
   * 的候选任务必须记录**自己命中的事件**，不能沿用根触发器的 taskId/eventName，
   * 否则记录无法判断是哪个事件触发（E2E D-10）。
   *
   * @param {import('../contracts/index.js').Task} task
   * @returns {object}
   */
  function triggerFor(task) {
    if (task === rootTask) {
      return {
        kind: rootTask !== null ? 'task' : 'event',
        taskId: rootTask !== null ? rootTask.taskId : null,
        eventName: rootTask !== null ? null : rootEvent,
        triggerUtcTime,
        isDelayWake,
      }
    }
    return {
      kind: 'event',
      taskId: null,
      eventName: taskEvents.get(task.taskId) ?? null,
      triggerUtcTime,
      isDelayWake: false,
    }
  }

  /**
   * 事件入队：已入队/已分发过则丢弃（需求“每种事件最多一次”）。
   *
   * 事件在入队时就进 `allEvents`，因此同一轮里“正在分发的事件被动作再次发出”
   * 也不会在下一轮被重复分发。
   *
   * @param {unknown} name
   */
  function pushEvent(name) {
    if (typeof name !== 'string' || name.length === 0) {
      logger.warn('dispatch: 忽略非法事件名（动作输出必须是字符串）')
      return
    }
    if (allEvents.has(name)) {
      return
    }
    allEvents.add(name)
    newEvents.push(name)
  }

  if (rootTask !== null) {
    allTasks.add(rootTask.taskId)
    newTasks.push(rootTask)
  }
  if (rootEvent !== null) {
    pushEvent(rootEvent)
  }

  while (newTasks.length > 0 || newEvents.length > 0) {
    if (rounds >= maxRounds) {
      logger.error(`dispatch: 分发轮次超限（maxRounds=${maxRounds}），提前结束`)
      truncated = true
      break
    }
    rounds += 1

    // ① 执行本轮任务（根任务总在第一批）。
    const roundTasks = newTasks
    newTasks = []
    for (const task of roundTasks) {
      /** @type {{ status: 'ok' | 'skipped' | 'delayed' | 'error', events: string[] }} */
      let result
      try {
        result = await runTask(deps, task, {
          snapshot,
          triggerEvent: taskEvents.get(task.taskId) ?? null,
          vars: task === rootTask || (rootEvent !== null && taskEvents.get(task.taskId) === rootEvent)
            ? vars
            : null,
          isDelayWake: isDelayWake && task === rootTask,
          isSingleTask: task === rootTask ? isSingleTask : false,
          // 事件派生任务已在候选预检查（步骤④）求值过 filter；根任务没有预检查。
          filterPrechecked: task !== rootTask,
          round: rounds,
          trigger: triggerFor(task),
          changes: varsChangeLog,
          keyChanges: keyChangeLog,
        })
      } catch (error) {
        // runTask 内部已收口；这里是最后防线，单任务异常不能中断整次分发。
        const info = errorInfo(error)
        logger.error(
          `dispatch: 任务执行异常（taskId=${task.taskId}，round=${rounds}，code=${info.code}）：${info.message}`,
        )
        result = { status: 'error', events: [] }
      }

      if (task === rootTask) {
        rootResult = result
      }
      if (result.status === 'ok') {
        stats.executed += 1
      } else if (result.status === 'skipped') {
        stats.skipped += 1
      } else if (result.status === 'delayed') {
        stats.delayed += 1
      } else {
        stats.errors += 1
      }

      for (const eventName of result.events) {
        pushEvent(eventName)
      }
    }

    // ② 应用本轮变量修改 + 派生变量变更事件（每轮只 updateVars 一次）。
    if (varsChangeLog.size > 0) {
      let applied = true
      /** @type {string[]} */
      let appliedNames = []
      try {
        appliedNames = taskStorage.updateVars(varsChangeLog)
      } catch (error) {
        // 整调用失败：本轮变量没有应用，不能派生变更事件（否则监听者读到旧值）。
        applied = false
        const info = errorInfo(error)
        logger.error(
          `dispatch: 批量应用变量失败，跳过本轮变量变更事件（code=${info.code}）：${info.message}`,
        )
      }
      if (applied) {
        // 只对 B09 实际应用的名字派生事件：未加载作用域/非法项被跳过，不能派发。
        for (const fullName of appliedNames) {
          try {
            pushEvent(taskStorage.getVarEventFullName(fullName))
          } catch (error) {
            const info = errorInfo(error)
            logger.error(
              `dispatch: 派生变量变更事件失败（name=${fullName}，code=${info.code}）：${info.message}`,
            )
          }
        }
      }
      varsChangeLog.clear()
    }

    // ②b 提交本轮 B22 KV 修改：内存先行，append 异步；失败只 log。
    if (keyChangeLog.size > 0) {
      const changes = new Map(keyChangeLog)
      keyChangeLog.clear()
      if (typeof deps.keyStore?.commit === 'function') {
        try {
          const pending = deps.keyStore.commit(changes)
          if (pending !== null && typeof pending === 'object' && typeof pending.catch === 'function') {
            pending.catch((error) => {
              const info = errorInfo(error)
              logger.error(
                `dispatch: 提交 KV 修改失败（code=${info.code}）：${info.message}`,
              )
            })
          }
        } catch (error) {
          const info = errorInfo(error)
          logger.error(
            `dispatch: 提交 KV 修改失败（code=${info.code}）：${info.message}`,
          )
        }
      } else {
        logger.error('dispatch: keyStore 未装配，丢弃本轮 KV 修改')
      }
    }

    // ③ 事件 → 候选任务（逐事件反查，保留首次命中事件）。
    const roundEvents = newEvents
    newEvents = []
    for (const eventName of roundEvents) {
      /** @type {import('../contracts/index.js').Task[]} */
      let candidates
      try {
        candidates = taskStorage.findTaskByEvent([eventName])
      } catch (error) {
        const info = errorInfo(error)
        logger.error(
          `dispatch: 事件反查失败（eventName=${eventName}，code=${info.code}）：${info.message}`,
        )
        continue
      }
      for (const task of candidates) {
        if (allTasks.has(task.taskId) || waitFilter.has(task.taskId)) {
          continue
        }
        waitFilter.set(task.taskId, task)
        taskEvents.set(task.taskId, eventName)
      }
    }

    // ④ 候选任务过滤预检查：通过者进下一轮；未通过者留下等变量变更。
    for (const [taskId, task] of [...waitFilter]) {
      let passed
      try {
        passed = checkFilter(task, {
          actionExecutor,
          snapshot,
          triggerEvent: taskEvents.get(taskId) ?? null,
          vars: rootEvent !== null && taskEvents.get(taskId) === rootEvent ? vars : null,
        })
      } catch (error) {
        const info = errorInfo(error)
        logger.error(
          `dispatch: 候选任务预过滤失败（taskId=${taskId}，code=${info.code}）：${info.message}`,
        )
        passed = false
      }
      if (passed) {
        waitFilter.delete(taskId)
        allTasks.add(taskId)
        newTasks.push(task)
      }
    }
  }

  return {
    status: rootResult?.status ?? 'ok',
    stats,
    rounds,
    truncated,
  }
}
