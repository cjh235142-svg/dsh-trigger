/**
 * B21 模拟运行：只读覆盖层与模拟端口。
 *
 * 这里把「真实存储」包一层，模拟期间的读取走覆盖层（自定义优先），写入只进覆盖层；
 * 唯一的真实写入是 run-store 的执行记录（带 simulated 标记）。
 *
 * 设计见 docs/backend/模拟运行设计.md §5.4 / §5.2.1。
 */

import { SLOT } from '../contracts/index.js'

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {string | null} sessionId
 * @returns {string}
 */
function scopeLabel(sessionId) {
  return sessionId === null ? 'global' : sessionId
}

/**
 * 变量名解析：完整名原样；裸名按目标会话作用域补全（与 B14 的写目标一致）。
 *
 * @param {string} name
 * @param {string | null} sessionId
 * @returns {string}
 */
function resolveVarFullName(name, sessionId) {
  return name.includes('/') ? name : `${scopeLabel(sessionId)}/${name}`
}

/**
 * 创建模拟覆盖层。
 *
 * @param {{
 *   rootTask: import('../contracts/index.js').Task,
 *   taskStorage: import('../contracts/index.js').TaskStorage,
 *   stateStore: import('../contracts/index.js').StateStore,
 *   runStore: import('../contracts/index.js').RunStore,
 *   variables?: Record<string, unknown> | null,
 *   state?: Record<string, unknown> | null,
 *   simulationId: string,
 *   simulationAt: number,
 *   logger: import('../contracts/index.js').Logger,
 * }} options
 * @returns {{
 *   rootTask: import('../contracts/index.js').Task,
 *   taskStorage: object,
 *   stateStore: object,
 *   runStore: object,
 *   records: object[],
 *   deleted: Set<string>,
 *   setRootEvent: (name: string | null) => void,
 *   markDeleted: (taskId: string) => void,
 *   getTaskById: (taskId: string) => import('../contracts/index.js').Task | null,
 *   appendRecord: (task: import('../contracts/index.js').Task, result: string, detail: object) => Promise<void>,
 * }}
 */
export function createOverlay(options) {
  const {
    rootTask,
    taskStorage: realTaskStorage,
    stateStore: realStateStore,
    runStore: realRunStore,
    variables,
    state,
    simulationId,
    simulationAt,
    logger,
  } = options

  /** @type {Map<string, import('../contracts/index.js').VarValue>} */
  const overlayVars = new Map()
  /** @type {Map<string, Record<string, unknown>>} */
  const overlayState = new Map()
  /** @type {Set<string>} 模拟视角里已删除的任务 */
  const deleted = new Set()
  /** @type {object[]} 本次模拟写入的记录（已带标记） */
  const records = []
  /** @type {string | null} 待收敛的根事件（只对第一次反查生效） */
  let pendingRootEvent = null
  /** @type {Map<string, Promise<{ getState: Function, setState: Function, flush: Function }>>} */
  const stateScopes = new Map()
  /** @type {Map<string, Promise<{ append: Function, flush: Function }>>} */
  const runScopes = new Map()

  /**
   * 把参数里的自定义变量写入覆盖层。
   *
   * @param {Record<string, unknown> | null | undefined} seed
   * @returns {void}
   */
  function seedVariables(seed) {
    if (!isPlainObject(seed)) {
      return
    }
    for (const [name, value] of Object.entries(seed)) {
      overlayVars.set(resolveVarFullName(name, rootTask.sessionId), value)
    }
  }
  seedVariables(variables)

  /**
   * 合并任务状态：自定义优先。
   *
   * @param {unknown} base
   * @param {unknown} custom
   * @returns {Record<string, unknown>}
   */
  function mergeState(base, custom) {
    const merged = { ...(isPlainObject(base) ? base : {}) }
    if (isPlainObject(custom)) {
      Object.assign(merged, custom)
    }
    return merged
  }
  overlayState.set(rootTask.taskId, mergeState(rootTask.state, state))

  /**
   * 读取任务当前模拟状态（覆盖层优先）。
   *
   * @param {import('../contracts/index.js').Task} task
   * @returns {Record<string, unknown>}
   */
  function stateOf(task) {
    return overlayState.has(task.taskId)
      ? /** @type {Record<string, unknown>} */ (overlayState.get(task.taskId))
      : /** @type {Record<string, unknown>} */ (task.state ?? {})
  }

  /**
   * 生成任务的只读副本（换掉 state，保留 compiled/version）。
   *
   * @param {import('../contracts/index.js').Task} task
   * @returns {import('../contracts/index.js').Task}
   */
  function copyTask(task) {
    return /** @type {import('../contracts/index.js').Task} */ ({
      ...task,
      state: stateOf(task),
    })
  }

  /** @returns {import('../contracts/index.js').Task | null} */
  function getTaskById(taskId) {
    if (deleted.has(taskId)) {
      return null
    }
    const task = realTaskStorage.getTaskById(taskId)
    if (task === null || task === undefined) {
      return null
    }
    return copyTask(task)
  }

  /** @type {object} */
  const taskStorage = {
    getTaskById,
    getTask: getTaskById,
    findTaskByEvent(fullEventNames) {
      if (
        pendingRootEvent !== null &&
        Array.isArray(fullEventNames) &&
        fullEventNames.length === 1 &&
        fullEventNames[0] === pendingRootEvent
      ) {
        pendingRootEvent = null
        return [copyTask(rootTask)]
      }
      const matched = realTaskStorage.findTaskByEvent(fullEventNames)
      if (!Array.isArray(matched)) {
        return []
      }
      return matched.filter((task) => !deleted.has(task.taskId)).map(copyTask)
    },
    updateVars(changes) {
      if (!(changes instanceof Map)) {
        return []
      }
      const applied = []
      for (const [key, value] of changes) {
        if (typeof key !== 'string' || !key.includes('/') || key.startsWith('sys/')) {
          logger.warn(`simulation: 跳过非法变量写入 ${String(key)}`)
          continue
        }
        overlayVars.set(key, /** @type {import('../contracts/index.js').VarValue} */ (value))
        applied.push(key)
      }
      return applied
    },
    getVar(sessionId, _taskId, name) {
      if (typeof name !== 'string' || name.length === 0) {
        return undefined
      }
      const fullName = resolveVarFullName(name, sessionId)
      if (overlayVars.has(fullName)) {
        return overlayVars.get(fullName)
      }
      return realTaskStorage.getVar(sessionId, _taskId, name)
    },
    getVarFullNameRd(sessionId, taskId, name) {
      return realTaskStorage.getVarFullNameRd(sessionId, taskId, name)
    },
    getVarFullNameWr(sessionId, taskId, name) {
      return realTaskStorage.getVarFullNameWr(sessionId, taskId, name)
    },
    getEventFullName(sessionId, name) {
      return realTaskStorage.getEventFullName(sessionId, name)
    },
    getVarEventFullName(name) {
      return realTaskStorage.getVarEventFullName(name)
    },
  }

  /**
   * @param {string | null} sessionId
   * @returns {Promise<object>}
   */
  function fakeStateScope(sessionId) {
    const key = scopeLabel(sessionId)
    let cached = stateScopes.get(key)
    if (cached === undefined) {
      cached = Promise.resolve()
        .then(() => realStateStore.openScope(sessionId))
        .then((realScope) => ({
          getState(taskId) {
            if (overlayState.has(taskId)) {
              return overlayState.get(taskId)
            }
            return realScope.getState(taskId)
          },
          setState(taskId, next) {
            overlayState.set(taskId, next)
            return Promise.resolve()
          },
          flush() {
            return Promise.resolve()
          },
        }))
      stateScopes.set(key, cached)
    }
    return cached
  }

  /**
   * @param {string | null} sessionId
   * @returns {Promise<object>}
   */
  function fakeRunScope(sessionId) {
    const key = scopeLabel(sessionId)
    let cached = runScopes.get(key)
    if (cached === undefined) {
      cached = Promise.resolve()
        .then(() => realRunStore.openScope(sessionId))
        .then((realScope) => ({
          append(entry) {
            const detail = isPlainObject(entry?.detail) ? entry.detail : {}
            const marked = {
              taskId: entry.taskId,
              result: entry.result,
              // 顶层来源字段：GUI/工具/裸 JSONL 不解析 detail 也能区分模拟记录。
              simulated: true,
              detail: {
                ...detail,
                simulated: true,
                simulationId,
                simulationAt,
                simulationRoot: {
                  taskId: rootTask.taskId,
                  triggerType: rootTask.config?.triggerType ?? null,
                  forcedUnavailable: rootTask.available === false,
                },
              },
            }
            records.push(marked)
            return realScope.append(marked)
          },
          flush() {
            return Promise.resolve()
          },
        }))
      runScopes.set(key, cached)
    }
    return cached
  }

  /**
   * @param {string | null} sessionId
   * @returns {Promise<object>}
   */
  async function stateScope(sessionId) {
    return fakeStateScope(sessionId)
  }

  /**
   * @param {string | null} sessionId
   * @returns {Promise<object>}
   */
  async function runScope(sessionId) {
    return fakeRunScope(sessionId)
  }

  return {
    rootTask: copyTask(rootTask),
    taskStorage,
    stateStore: { openScope: stateScope },
    runStore: { openScope: runScope },
    records,
    deleted,
    setRootEvent(name) {
      pendingRootEvent = typeof name === 'string' && name.length > 0 ? name : null
    },
    markDeleted(taskId) {
      deleted.add(taskId)
    },
    getTaskById,
    appendRecord(task, result, detail) {
      return runScope(task.sessionId).then((scope) => scope.append({ taskId: task.taskId, result, detail }))
    },
  }
}

export { SLOT }
