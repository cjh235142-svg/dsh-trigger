/**
 * P1 §6 查询测试夹具：真实 B09 + 内存 B04/B05 fake + 可控 nextAt 的 B10 桩。
 *
 * 查询不 openScope、不写盘；这里通过 `configStore.opens` 与任务数观察副作用。
 */

import { createTaskStorage } from '../../src/task-model/index.js'
import { createTaskQueries } from '../../src/lifecycle/query.js'
import { T0, makeClock, makeConfigStore, makeLogger, makeStateStore } from './helpers.mjs'

/**
 * 构造一份 canonical TaskConfig（B09 envelope 全字段）。
 *
 * @param {{
 *   taskId: string,
 *   name?: string,
 *   available?: boolean,
 *   triggerType?: string,
 *   triggerConfig?: object,
 * }} [options]
 * @returns {Record<string, unknown>}
 */
export function makeTaskConfig(options = {}) {
  const {
    taskId,
    name,
    available = true,
    triggerType = 'after',
    triggerConfig,
  } = options
  return {
    taskId,
    ...(name === undefined ? {} : { name }),
    available,
    triggerType,
    triggerConfig: triggerConfig ?? { kind: triggerType },
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
  }
}

/**
 * 装配查询夹具。
 *
 * @param {{ now?: number, timeZone?: string }} [options]
 */
export function makeQueryHarness(options = {}) {
  const logger = makeLogger()
  const clock = makeClock(options.now ?? T0)
  const timeZone = options.timeZone ?? 'UTC'
  const configStore = makeConfigStore()
  const stateStore = makeStateStore()
  const taskStorage = createTaskStorage({
    configStore,
    stateStore,
    logger: logger.logger,
  })

  /** @type {Map<string, number | null>} */
  const nextAtValues = new Map()
  /** @type {string[]} */
  const nextAtCalls = []
  const triggerManager = {
    getNextAt(taskId) {
      nextAtCalls.push(taskId)
      return nextAtValues.has(taskId) ? nextAtValues.get(taskId) : null
    },
  }

  const queries = createTaskQueries({
    taskStorage,
    triggerManager,
    clock,
    timeZone,
    logger: logger.logger,
  })

  /**
   * 打开 scope 并写入一条任务。
   *
   * @param {string | null} sessionId
   * @param {ReturnType<typeof makeTaskConfig>} config
   * @param {{ nextAt?: number | null }} [extra]
   */
  async function seed(sessionId, config, extra = {}) {
    await taskStorage.openScope(sessionId)
    const task = taskStorage.insertTask(sessionId, config)
    if (extra.nextAt !== undefined) {
      nextAtValues.set(config.taskId, extra.nextAt)
    }
    return task
  }

  return {
    logger,
    clock,
    timeZone,
    configStore,
    stateStore,
    taskStorage,
    triggerManager,
    nextAtValues,
    nextAtCalls,
    queries,
    seed,
  }
}

/**
 * 纯内存 taskStorage 桩：每个 scope 直接给一份任务数组，允许不同 scope 出现同一 taskId。
 *
 * 真实 B09 的全局索引不允许跨 scope 同 taskId；这里专门构造「会话项遮蔽全局项」的场景。
 *
 * @param {Map<string | null, object[]>} scopes
 */
export function makeStaticTaskStorage(scopes) {
  const tasksFor = (sessionId) => scopes.get(sessionId) ?? []
  return {
    scopes,
    getTaskIterator(sessionId) {
      // 快照语义：迭代期间的变更不影响本轮。
      return [...tasksFor(sessionId)][Symbol.iterator]()
    },
    getTask(sessionId, taskId) {
      return tasksFor(sessionId).find((task) => task.taskId === taskId)
    },
    getTaskById(taskId) {
      for (const list of scopes.values()) {
        const found = list.find((task) => task.taskId === taskId)
        if (found !== undefined) {
          return found
        }
      }
      return undefined
    },
  }
}

/**
 * 用静态 taskStorage 装配查询；nextAt 由 taskId → 时刻的 Map 控制。
 *
 * @param {Map<string | null, object[]>} scopes
 * @param {{ now?: number, timeZone?: string, nextAt?: Map<string, number | null> }} [options]
 */
export function makeStaticQueryHarness(scopes, options = {}) {
  const logger = makeLogger()
  const clock = makeClock(options.now ?? T0)
  const taskStorage = makeStaticTaskStorage(scopes)
  const nextAtValues = options.nextAt ?? new Map()
  const triggerManager = {
    getNextAt(taskId) {
      return nextAtValues.has(taskId) ? nextAtValues.get(taskId) : null
    },
  }
  const queries = createTaskQueries({
    taskStorage,
    triggerManager,
    clock,
    timeZone: options.timeZone ?? 'UTC',
    logger: logger.logger,
  })
  return { logger, clock, taskStorage, triggerManager, nextAtValues, queries }
}

/**
 * 断言 fn 抛 StoreError('invalid-input')。
 *
 * @param {() => unknown} fn
 * @param {string} [label]
 */
export function assertInvalidInput(fn, label) {
  let thrown
  try {
    fn()
  } catch (error) {
    thrown = error
  }
  if (thrown === undefined) {
    throw new Error(`${label ?? 'assertInvalidInput'}: 预期抛错，但没有抛`)
  }
  if (thrown?.name !== 'StoreError' || thrown.code !== 'invalid-input') {
    throw new Error(
      `${label ?? 'assertInvalidInput'}: 应为 StoreError('invalid-input')，实际 ${thrown?.name}/${thrown?.code}`,
    )
  }
}
