/**
 * B16 只读查询：任务列表/详情、下次排期、日历排点（P1 §6）。
 *
 * 只读 B09/B10 的内存快照：不 openScope、不 await 落盘、不写文件。
 * 参数非法抛 StoreError('invalid-input')；不存在返回 null/[]，不抛 not-found。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { localToEpoch } from '../core/time.js'
import { nextCron } from '../trigger-time/cron.js'
import { normalizeIntervalMs } from '../trigger-time/periodic.js'
import { toTaskView } from './commands.js'

/** occurrences 允许的最大查询跨度：62 天。 */
export const MAX_OCCURRENCE_SPAN_MS = 62 * 24 * 60 * 60 * 1000

/** occurrences 每任务排点上限。 */
export const OCCURRENCE_PER_TASK_LIMIT = 100

/** occurrences 总排点上限。 */
export const OCCURRENCE_TOTAL_LIMIT = 2000

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message)
}

/**
 * 严格 plain object：拒绝数组、null、class 实例。
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * sessionId 选项：省略/null = 全局；否则必须是非空字符串。
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {string | null}
 */
function resolveSessionOption(value, label) {
  if (value === undefined || value === null) {
    return null
  }
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput(`${label} 必须是 null 或非空字符串`)
  }
  return value
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {boolean}
 */
function resolveBooleanOption(value, label, fallback) {
  if (value === undefined) {
    return fallback
  }
  if (typeof value !== 'boolean') {
    throw invalidInput(`${label} 必须是 boolean`)
  }
  return value
}

/**
 * triggerType 过滤：省略/null = 不过滤；否则必须是非空字符串。
 *
 * @param {unknown} value
 * @returns {string | null}
 */
function resolveTriggerTypeOption(value) {
  if (value === undefined || value === null) {
    return null
  }
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput('listTasks.triggerType 必须是非空字符串或省略')
  }
  return value
}

/**
 * taskIds 过滤：省略/null 或非空字符串数组（去重）。
 *
 * @param {unknown} value
 * @returns {Set<string> | null}
 */
function resolveTaskIdsOption(value) {
  if (value === undefined || value === null) {
    return null
  }
  if (!Array.isArray(value)) {
    throw invalidInput('occurrences.taskIds 必须是非空字符串数组或省略')
  }
  /** @type {Set<string>} */
  const ids = new Set()
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0) {
      throw invalidInput('occurrences.taskIds 的每一项都必须是非空字符串')
    }
    ids.add(item)
  }
  return ids
}

/**
 * 列表查询的作用域顺序：会话优先，其次 global（includeGlobal 时）。
 *
 * @param {string | null} sessionId
 * @param {boolean} includeGlobal
 * @returns {(string | null)[]}
 */
function listScopes(sessionId, includeGlobal) {
  if (sessionId !== null && includeGlobal) {
    return [sessionId, null]
  }
  return [sessionId]
}

/**
 * 排点查询的作用域顺序（includeGlobal 默认 false）。
 *
 * @param {string | null} sessionId
 * @param {boolean} includeGlobal
 * @returns {(string | null)[]}
 */
function occurrenceScopes(sessionId, includeGlobal) {
  if (sessionId === null) {
    return [null]
  }
  return includeGlobal ? [sessionId, null] : [sessionId]
}

/**
 * 读取真实 trigger 槽；B10 no-throw，这里再兜一层防御（注入桩/关闭）。
 *
 * @param {{ getNextAt?: (taskId: string) => unknown }} triggerManager
 * @param {string} taskId
 * @param {import('../contracts/index.js').Logger} logger
 * @returns {number | null}
 */
function safeNextAt(triggerManager, taskId, logger) {
  try {
    if (typeof triggerManager.getNextAt !== 'function') {
      return null
    }
    const value = triggerManager.getNextAt(taskId)
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  } catch (error) {
    try {
      logger.debug(`lifecycle: 读取下次排期失败（taskId=${taskId}）`, error)
    } catch {
      // 日志失败不能影响只读查询。
    }
    return null
  }
}

/**
 * 稳定排序：nextAt 非 null 在前升序；null 在后；同值按 taskId。
 *
 * @param {import('../contracts/index.js').TaskViewWithNextAt} a
 * @param {import('../contracts/index.js').TaskViewWithNextAt} b
 * @returns {number}
 */
function compareViews(a, b) {
  if (a.nextAt !== null && b.nextAt !== null && a.nextAt !== b.nextAt) {
    return a.nextAt - b.nextAt
  }
  if (a.nextAt !== null && b.nextAt === null) {
    return -1
  }
  if (a.nextAt === null && b.nextAt !== null) {
    return 1
  }
  return a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0
}

/**
 * 任务的下次排期是否只是"约值"（P2 §3.1）。
 *
 * 只看 trigger 类型与配置，不看 nextAt：random、shell/web 探针、带 random/jitterMs
 * 的 periodic 不可精确预测；at/after/cron/event/variable 与固定间隔 periodic 为 false。
 *
 * @param {Readonly<Record<string, any>>} task
 * @returns {boolean}
 */
function isApproximateTrigger(task) {
  const config = task.config ?? {}
  switch (config.triggerType) {
    case 'random':
    case 'shell':
    case 'web':
      return true
    case 'periodic': {
      const triggerConfig = config.triggerConfig
      if (!isPlainObject(triggerConfig)) {
        return false
      }
      if (triggerConfig.random !== undefined) {
        return true
      }
      return typeof triggerConfig.jitterMs === 'number' && triggerConfig.jitterMs > 0
    }
    default:
      return false
  }
}

/**
 * canonical `triggerConfig` 的只读浅拷贝；缺失/非对象 → `{}`（P2 §3.1）。
 *
 * @param {Readonly<Record<string, any>>} config
 * @returns {Record<string, any>}
 */
function shallowTriggerConfig(config) {
  const triggerConfig = config?.triggerConfig
  return isPlainObject(triggerConfig) ? { ...triggerConfig } : {}
}

/**
 * 排点排序：at 升序；同 at 按 taskId；再按 kind。
 *
 * @param {import('../contracts/index.js').Occurrence} a
 * @param {import('../contracts/index.js').Occurrence} b
 * @returns {number}
 */
function compareOccurrences(a, b) {
  if (a.at !== b.at) {
    return a.at - b.at
  }
  if (a.taskId !== b.taskId) {
    return a.taskId < b.taskId ? -1 : 1
  }
  return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0
}

/**
 * 创建只读查询集合。
 *
 * @param {{
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   triggerManager: import('../contracts/index.js').TriggerManager,
 *   clock: import('../contracts/index.js').Clock,
 *   timeZone?: string,
 *   logger: import('../contracts/index.js').Logger,
 * }} options
 */
export function createTaskQueries(options = {}) {
  if (!isPlainObject(options)) {
    throw invalidInput('createTaskQueries: options 必须是 plain object')
  }
  const { taskStorage, triggerManager, clock, timeZone } = options
  const logger = options.logger ?? {
    debug() {},
    info() {},
    warn() {},
    error() {},
  }
  if (
    taskStorage === null
    || typeof taskStorage !== 'object'
    || typeof taskStorage.getTaskIterator !== 'function'
    || typeof taskStorage.getTask !== 'function'
    || typeof taskStorage.getTaskById !== 'function'
  ) {
    throw invalidInput(
      'createTaskQueries: taskStorage 必须包含 getTaskIterator/getTask/getTaskById',
    )
  }
  if (
    triggerManager === null
    || typeof triggerManager !== 'object'
    || typeof triggerManager.getNextAt !== 'function'
  ) {
    throw invalidInput('createTaskQueries: triggerManager.getNextAt 必须是函数')
  }
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function') {
    throw invalidInput('createTaskQueries: clock.now 必须是函数')
  }

  /**
   * @param {Readonly<Record<string, any>>} task
   * @returns {import('../contracts/index.js').TaskViewWithNextAt}
   */
  function withNextAt(task) {
    const view = toTaskView(task)
    return {
      ...view,
      nextAt: safeNextAt(triggerManager, task.taskId, logger),
      nextApproximate: isApproximateTrigger(task),
    }
  }

  /**
   * @param {Record<string, unknown>} [rawOptions]
   * @returns {import('../contracts/index.js').TaskViewWithNextAt[]}
   */
  function listTasks(rawOptions) {
    if (rawOptions !== undefined && !isPlainObject(rawOptions)) {
      throw invalidInput('listTasks: options 必须是 plain object 或省略')
    }
    const optionsValue = rawOptions ?? {}
    const sessionId = resolveSessionOption(optionsValue.sessionId, 'listTasks.sessionId')
    const includeGlobal = resolveBooleanOption(
      optionsValue.includeGlobal,
      'listTasks.includeGlobal',
      true,
    )
    const availableOnly = resolveBooleanOption(
      optionsValue.availableOnly,
      'listTasks.availableOnly',
      false,
    )
    const triggerType = resolveTriggerTypeOption(optionsValue.triggerType)

    /** @type {import('../contracts/index.js').TaskViewWithNextAt[]} */
    const views = []
    /** @type {Set<string>} */
    const seen = new Set()

    for (const scope of listScopes(sessionId, includeGlobal)) {
      for (const task of taskStorage.getTaskIterator(scope)) {
        // 先过滤再判重：被过滤掉的会话项不能遮蔽同 taskId 的全局项（会话优先）。
        if (availableOnly && task.available === false) {
          continue
        }
        if (triggerType !== null && task.config?.triggerType !== triggerType) {
          continue
        }
        if (seen.has(task.taskId)) {
          continue
        }
        seen.add(task.taskId)
        views.push(withNextAt(task))
      }
    }
    return views.sort(compareViews)
  }

  /**
   * @param {unknown} rawOptions
   * @returns {import('../contracts/index.js').TaskDetailView | null}
   */
  function taskDetail(rawOptions) {
    if (!isPlainObject(rawOptions)) {
      throw invalidInput('taskDetail: options 必须是 plain object')
    }
    const { taskId } = rawOptions
    if (typeof taskId !== 'string' || taskId.length === 0) {
      throw invalidInput('taskDetail.taskId 必须是非空字符串')
    }
    const sessionId = resolveSessionOption(rawOptions.sessionId, 'taskDetail.sessionId')
    const task = taskStorage.getTask(sessionId, taskId)
    if (task === undefined || task === null) {
      return null
    }
    return { ...withNextAt(task), triggerConfig: shallowTriggerConfig(task.config) }
  }

  /**
   * @param {unknown} taskId
   * @returns {number | null}
   */
  function nextAt(taskId) {
    if (typeof taskId !== 'string' || taskId.length === 0) {
      throw invalidInput('nextAt: taskId 必须是非空字符串')
    }
    const task = taskStorage.getTaskById(taskId)
    if (task === undefined || task === null) {
      return null
    }
    return safeNextAt(triggerManager, taskId, logger)
  }

  /**
   * @param {Record<string, any>} rawOptions
   * @returns {import('../contracts/index.js').Occurrence[]}
   */
  function occurrences(rawOptions) {
    if (!isPlainObject(rawOptions)) {
      throw invalidInput('occurrences: options 必须是 plain object')
    }
    const { from, to } = rawOptions
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
      throw invalidInput('occurrences.from/to 必须是安全整数（epoch ms）')
    }
    if (from > to) {
      throw invalidInput('occurrences.from 不能大于 to')
    }
    if (to - from > MAX_OCCURRENCE_SPAN_MS) {
      throw invalidInput('occurrences 查询跨度不能超过 62 天')
    }

    const sessionId = resolveSessionOption(rawOptions.sessionId, 'occurrences.sessionId')
    const includeGlobal = resolveBooleanOption(
      rawOptions.includeGlobal,
      'occurrences.includeGlobal',
      false,
    )
    const taskIds = resolveTaskIdsOption(rawOptions.taskIds)
    const scopes = occurrenceScopes(sessionId, includeGlobal)

    /** @type {import('../contracts/index.js').Occurrence[]} */
    const occurrencesList = []
    /** @type {Set<string>} */
    const seen = new Set()

    outer: for (const scope of scopes) {
      for (const task of taskStorage.getTaskIterator(scope)) {
        if (taskIds !== null && !taskIds.has(task.taskId)) {
          continue
        }
        if (task.available === false) {
          continue
        }
        // 先过滤再判重：被过滤掉的会话项不能遮蔽同 taskId 的全局项（会话优先）。
        if (seen.has(task.taskId)) {
          continue
        }
        seen.add(task.taskId)

        const config = task.config ?? {}
        const triggerType = config.triggerType
        const triggerConfig = config.triggerConfig ?? {}
        const name = config.name ?? null

        /** @type {import('../contracts/index.js').Occurrence[]} */
        const taskOccurrences = []

        /**
         * @param {number | null} at
         * @param {import('../contracts/index.js').Occurrence['kind']} kind
         * @param {boolean} approximate
         * @returns {boolean} false = 达到上限，停止该任务
         */
        const add = (at, kind, approximate) => {
          if (typeof at !== 'number' || !Number.isFinite(at)) {
            return true
          }
          if (at < from || at > to) {
            return true
          }
          if (
            taskOccurrences.length >= OCCURRENCE_PER_TASK_LIMIT
            || occurrencesList.length + taskOccurrences.length >= OCCURRENCE_TOTAL_LIMIT
          ) {
            return false
          }
          taskOccurrences.push({
            taskId: task.taskId,
            sessionId: task.sessionId ?? null,
            name,
            triggerType,
            at,
            kind,
            approximate,
          })
          return true
        }

        switch (triggerType) {
          case 'at': {
            /** @type {number | null} */
            let at = null
            try {
              at = localToEpoch(triggerConfig.at, timeZone)
            } catch {
              at = null
            }
            add(at, 'at', false)
            break
          }
          case 'after': {
            add(safeNextAt(triggerManager, task.taskId, logger), 'after', false)
            break
          }
          case 'cron': {
            let cursor = from - 1
            for (;;) {
              let at
              try {
                at = nextCron(triggerConfig.expression, cursor, timeZone)
              } catch {
                break
              }
              if (at === null || at > to) {
                break
              }
              if (!add(at, 'cron', false)) {
                break
              }
              cursor = at
            }
            break
          }
          case 'periodic': {
            const next = safeNextAt(triggerManager, task.taskId, logger)
            if (next === null) {
              break
            }
            const hasRandom = triggerConfig.random !== undefined
            const hasJitter = typeof triggerConfig.jitterMs === 'number' && triggerConfig.jitterMs > 0
            if (hasRandom || hasJitter) {
              add(next, 'periodic', true)
              break
            }
            const rawInterval = triggerConfig.intervalMs
            if (
              typeof rawInterval !== 'number'
              || !Number.isFinite(rawInterval)
              || rawInterval <= 0
            ) {
              add(next, 'periodic', false)
              break
            }
            // 与 B11 排期一致：intervalMs 在 listen 时经 normalizeIntervalMs clamp（1s–365d），
            // 外推必须用同一个值，否则日历排点与实际排期不一致。
            const interval = Math.max(1, Math.round(normalizeIntervalMs(rawInterval)))
            let at = next
            if (at < from) {
              at += Math.ceil((from - at) / interval) * interval
            }
            while (at <= to) {
              if (!add(at, 'periodic', false)) {
                break
              }
              at += interval
            }
            break
          }
          case 'random': {
            add(safeNextAt(triggerManager, task.taskId, logger), 'random', true)
            break
          }
          case 'shell':
          case 'web': {
            add(safeNextAt(triggerManager, task.taskId, logger), 'probe', true)
            break
          }
          default:
            // event/variable/未知类型：没有时间排点。
            break
        }

        occurrencesList.push(...taskOccurrences)
        if (occurrencesList.length >= OCCURRENCE_TOTAL_LIMIT) {
          break outer
        }
      }
    }

    return occurrencesList.sort(compareOccurrences)
  }

  return { listTasks, taskDetail, nextAt, occurrences }
}
