/**
 * B16 lifecycle 测试辅助：真实 B09 + 真实 B01 + 真实 B10 的装配，
 * B04/B05/B06 用内存 fake（contract 形状），以及可记录的触发器/宿主事件桩。
 *
 * 只 import 被测模块的公共入口；不绑定内部实现细节。
 */

import { createExpressionEngine } from '../../src/expression/index.js'
import { createInbox } from '../../src/inbox/index.js'
import { StoreError } from '../../src/core/errors.js'
import { createTaskStorage } from '../../src/task-model/index.js'
import { createTriggerManager } from '../../src/trigger-core/index.js'
import { createLifecycle } from '../../src/lifecycle/index.js'

/** 固定基准时刻：2026-01-01T00:00:00Z。 */
export const T0 = Date.UTC(2026, 0, 1, 0, 0, 0)

/** 内置触发类型（测试用；B16 只做形状转发）。 */
export const ALL_TRIGGER_TYPES = Object.freeze([
  'at',
  'after',
  'periodic',
  'random',
  'cron',
  'event',
  'variable',
  'keyword',
  'shell',
  'web',
])

/** 记录所有日志调用的 logger。 */
export function makeLogger() {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = []
  const record = (level) => (...args) => entries.push({ level, args })
  return {
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
    entries,
    errors: () => entries.filter((entry) => entry.level === 'error'),
    warnings: () => entries.filter((entry) => entry.level === 'warn'),
    /** 拼接某级别的日志文本，便于断言。 */
    text: (level) =>
      entries
        .filter((entry) => entry.level === level)
        .map((entry) => entry.args.map((arg) => String(arg)).join(' '))
        .join('\n'),
  }
}

/** 可推进的假时钟（只实现 B16/B10 用到的 now）。 */
export function makeClock(start = T0) {
  let value = start
  return {
    now: () => value,
    set(next) {
      value = next
    },
    advance(ms) {
      value += ms
      return value
    },
  }
}

/**
 * 内存配置存储（B04 fake）：可写、可注入一次性失败、记录所有写调用。
 *
 * @param {{ seeds?: Map<string | null, object[]>, ops?: string[] }} [options]
 */
export function makeConfigStore({ seeds = new Map(), ops = [] } = {}) {
  /** @type {(string | null)[]} */
  const opens = []
  /** @type {Map<string, object>} */
  const scopes = new Map()
  /** 已存在的会话目录（含尚未 open 的 seed）。 */
  const knownSessions = new Set(
    [...seeds.keys()].filter((sessionId) => sessionId !== null),
  )
  /** @type {{ sessionId: string | null, config: object }[]} */
  const inserted = []
  /** @type {{ sessionId: string | null, taskId: string, config: object }[]} */
  const updated = []
  /** @type {{ sessionId: string | null, taskId: string }[]} */
  const deleted = []
  /** @type {string[]} */
  const deletedSessions = []
  /** @type {Map<string, Error[]>} */
  const failQueue = new Map()
  /** @type {{ deleteTask: ((sessionId: string | null, taskId: string) => void) | null }} */
  const hooks = { deleteTask: null }

  const key = (sessionId) => (sessionId === null ? 'global' : `session:${sessionId}`)

  function consumeFailure(name) {
    const queued = failQueue.get(name)
    if (queued && queued.length > 0) {
      throw queued.shift()
    }
  }

  function buildScope(sessionId, tasks) {
    const scopeKey = key(sessionId)
    return Object.freeze({
      sessionId,
      get size() {
        return tasks.length
      },
      getTask(taskId) {
        return tasks.find((task) => task.taskId === taskId)
      },
      listTasks() {
        return Object.freeze([...tasks])
      },
      async insertTask(config) {
        consumeFailure(`${scopeKey}:insertTask`)
        if (tasks.some((task) => task.taskId === config.taskId)) {
          throw new StoreError('invalid-input', `taskId 已存在: ${config.taskId}`)
        }
        inserted.push({ sessionId, config })
        ops.push(`config.insert:${config.taskId}`)
        tasks.push(config)
      },
      async updateTask(taskId, config) {
        consumeFailure(`${scopeKey}:updateTask`)
        const index = tasks.findIndex((task) => task.taskId === taskId)
        if (index === -1) {
          throw new StoreError('not-found', `任务不存在: ${taskId}`)
        }
        updated.push({ sessionId, taskId, config })
        ops.push(`config.update:${taskId}`)
        tasks[index] = config
      },
      async deleteTask(taskId) {
        consumeFailure(`${scopeKey}:deleteTask`)
        const index = tasks.findIndex((task) => task.taskId === taskId)
        if (index === -1) {
          throw new StoreError('not-found', `任务不存在: ${taskId}`)
        }
        deleted.push({ sessionId, taskId })
        ops.push(`config.delete:${taskId}`)
        if (typeof hooks.deleteTask === 'function') {
          hooks.deleteTask(sessionId, taskId)
        }
        tasks.splice(index, 1)
      },
      async flush() {},
    })
  }

  const store = {
    opens,
    inserted,
    updated,
    deleted,
    deletedSessions,
    hooks,
    scopes,
    /**
     * 注入一次性失败：name 形如 `session:s1:openScope` 或 `session:s1:insertTask`。
     *
     * @param {string} name
     * @param {Error} error
     */
    failNext(name, error) {
      const queued = failQueue.get(name) ?? []
      queued.push(error)
      failQueue.set(name, queued)
    },
    async openScope(sessionId) {
      consumeFailure(`${key(sessionId)}:openScope`)
      opens.push(sessionId)
      if (sessionId !== null) {
        knownSessions.add(sessionId)
      }
      let scope = scopes.get(key(sessionId))
      if (!scope) {
        scope = buildScope(sessionId, [...(seeds.get(sessionId) ?? [])])
        scopes.set(key(sessionId), scope)
      }
      return scope
    },
    async listSessionIds() {
      return [...knownSessions].sort()
    },
    async deleteSession(sessionId) {
      consumeFailure(`session:${sessionId}:deleteSession`)
      deletedSessions.push(sessionId)
      ops.push(`config.deleteSession:${sessionId}`)
      knownSessions.delete(sessionId)
      scopes.delete(key(sessionId))
      // 同时清 seeds：否则清理后再次 openScope 会用旧 seed 复活任务，掩盖清理漏洞。
      seeds.delete(sessionId)
    },
    async close() {},
  }
  return store
}

/** 内存状态存储（B05 fake）：记录 tombstone 与打开顺序。 */
export function makeStateStore({ ops = [] } = {}) {
  /** @type {(string | null)[]} */
  const opens = []
  /** @type {Map<string, Map<string, object>>} */
  const states = new Map()
  /** @type {{ sessionId: string | null, taskId: string }[]} */
  const tombstones = []

  const key = (sessionId) => (sessionId === null ? 'global' : `session:${sessionId}`)

  return {
    opens,
    states,
    tombstones,
    async openScope(sessionId) {
      opens.push(sessionId)
      const map = states.get(key(sessionId)) ?? new Map()
      states.set(key(sessionId), map)
      return Object.freeze({
        sessionId,
        getState(taskId) {
          return map.get(taskId)
        },
        listStates() {
          return Object.freeze(
            [...map].map(([taskId, state]) => Object.freeze({ taskId, state })),
          )
        },
        async setState(taskId, state) {
          map.set(taskId, Object.freeze({ ...state }))
        },
        async deleteTask(taskId) {
          map.delete(taskId)
          tombstones.push({ sessionId, taskId })
          ops.push(`state.tombstone:${taskId}`)
        },
        async flush() {},
      })
    },
    async flush() {},
    async close() {},
  }
}

/** 记录型假定时器（只满足 B10 context 校验与槽检查）。 */
export function makeTimer() {
  /** @type {Map<string, { slot: string, at: number }>} */
  const entries = new Map()
  return {
    entries,
    insert(taskId, slot, at) {
      entries.set(`${taskId}:${slot}`, { slot, at })
    },
    update(taskId, slot, at) {
      entries.set(`${taskId}:${slot}`, { slot, at })
    },
    delete(taskId, slot) {
      entries.delete(`${taskId}:${slot}`)
    },
    hasTask(taskId, slot) {
      return entries.has(`${taskId}:${slot}`)
    },
    getNextAt(taskId, slot) {
      return entries.get(`${taskId}:${slot}`)?.at ?? null
    },
    arm() {},
    close() {
      entries.clear()
    },
  }
}

/**
 * 假触发器：声明一组类型、可注入 validateConfig、记录 listen/remove。
 *
 * @param {{
 *   types?: readonly string[],
 *   validate?: (config: object) => void,
 *   calls?: { listened: string[], removed: string[], listenedTasks: object[], removedTasks: object[] },
 *   ops?: string[],
 * }} [options]
 */
export function makeFakeTrigger({ types = ALL_TRIGGER_TYPES, validate, calls, ops } = {}) {
  const record = calls ?? {
    listened: [],
    removed: [],
    listenedTasks: [],
    removedTasks: [],
  }
  return {
    getSupportTriggerType: () => [...types],
    validateConfig(config) {
      if (typeof validate === 'function') {
        validate(config)
      }
    },
    listen(ctx, task) {
      record.listened.push(task.taskId)
      record.listenedTasks.push(task)
      ops?.push(`trigger.listen:${task.taskId}`)
    },
    remove(ctx, task) {
      record.removed.push(task.taskId)
      record.removedTasks.push(task)
      ops?.push(`trigger.remove:${task.taskId}`)
    },
    nextAt() {
      return null
    },
  }
}

/** 记录型触发器管理器（用于验证 B16 的调用与注入失败）。 */
export function makeFakeTriggerManager({ triggers = new Map(), throwOnListen = false } = {}) {
  /** @type {string[]} */
  const listened = []
  /** @type {string[]} */
  const removed = []
  /** @type {string[]} */
  const updated = []
  let listenAllCalls = 0
  return {
    listened,
    removed,
    updated,
    listenAllCalls: () => listenAllCalls,
    getTriggerType(type) {
      return triggers.get(type)
    },
    listenTask(task) {
      if (throwOnListen) {
        throw new StoreError('storage-error', 'listenTask 爆炸')
      }
      listened.push(task.taskId)
    },
    removeTask(task) {
      removed.push(task.taskId)
    },
    updateTask(taskId) {
      updated.push(taskId)
    },
    getNextAt() {
      return null
    },
    listenAll() {
      listenAllCalls += 1
    },
    close() {},
  }
}

/** 记录型宿主事件源：subscribe 返回退订函数；emit 驱动 handler。 */
export function makeHostEvents() {
  /** @type {Map<string, Set<Function>>} */
  const handlers = new Map()
  /** @type {string[]} */
  const subscribes = []
  return {
    subscribes,
    subscribe(name, handler) {
      subscribes.push(name)
      const set = handlers.get(name) ?? new Set()
      set.add(handler)
      handlers.set(name, set)
      return () => {
        set.delete(handler)
      }
    },
    emit(name, payload) {
      for (const handler of handlers.get(name) ?? []) {
        handler(payload)
      }
    },
    count(name) {
      return (handlers.get(name) ?? new Set()).size
    },
  }
}

/**
 * 记录 commit 的最小 key-store 桩（B22 的真实实现另测）。
 *
 * @returns {{ commits: Map<string, unknown>[], commit: (changes: Map<string, unknown>) => Promise<void> }}
 */
export function makeKeyStore() {
  /** @type {Map<string, unknown>[]} */
  const commits = []
  return {
    commits,
    async commit(changes) {
      commits.push(changes)
    },
  }
}

/**
 * 装配 T0 时刻的 lifecycle 测试栈。
 *
 * @param {{
 *   seeds?: Map<string | null, object[]>,
 *   now?: number,
 *   timeZone?: string,
 *   triggerTypes?: readonly string[],
 *   validateTriggerConfig?: (config: object) => void,
 *   registerTriggers?: (manager: object) => void,
 *   sendTrigger?: (message: object) => void,
 *   triggerManager?: object,
 *   hostEvents?: object | null,
 *   listHostSessions?: () => string[] | Promise<string[]>,
 *   getDispatcher?: (() => object) | null,
 *   functions?: object,
 *   keyStore?: { commit: (changes: Map<string, unknown>) => Promise<void> },
 * }} [options]
 */
export function makeHarness(options = {}) {
  const logger = makeLogger()
  const clock = makeClock(options.now ?? T0)
  /** @type {string[]} 统一的操作顺序轨迹。 */
  const ops = []
  const configStore = makeConfigStore({ seeds: options.seeds, ops })
  const stateStore = makeStateStore({ ops })
  const taskStorage = createTaskStorage({
    configStore,
    stateStore,
    logger: logger.logger,
  })
  const keyStore = options.keyStore ?? makeKeyStore()
  const expressionEngine = createExpressionEngine(
    options.functions === undefined ? {} : { functions: options.functions },
  )
  const timer = makeTimer()
  const triggerCalls = {
    listened: [],
    removed: [],
    listenedTasks: [],
    removedTasks: [],
  }
  const triggerManager =
    options.triggerManager ??
    createTriggerManager({
      timer,
      taskStorage,
      clock,
      logger: logger.logger,
      sendTrigger: options.sendTrigger ?? (() => {}),
      ...(options.timeZone === undefined ? {} : { timeZone: options.timeZone }),
    })
  if (options.triggerManager === undefined) {
    if (typeof options.registerTriggers === 'function') {
      options.registerTriggers(triggerManager)
    } else {
      triggerManager.register(
        makeFakeTrigger({
          types: options.triggerTypes ?? ALL_TRIGGER_TYPES,
          validate: options.validateTriggerConfig,
          calls: triggerCalls,
          ops,
        }),
      )
    }
  }

  const inbox = createInbox({ logger: logger.logger })
  const hostEvents =
    options.hostEvents === undefined ? makeHostEvents() : options.hostEvents
  /** @type {string[]} */
  const delayCancels = []
  /** @type {object[]} */
  const dispatcherCalls = []

  // B15 的假实现：只做存在性/版本/可用性判定，够验证 lifecycle 的版本护栏。
  const dispatcher = {
    async handleTrigger(message) {
      dispatcherCalls.push(message)
      if (typeof message?.eventName === 'string') {
        return 'ok'
      }
      const task = taskStorage.getTaskById(message?.taskId)
      if (!task) {
        return 'not-found'
      }
      if (task.version !== message.taskVersion) {
        return 'version-mismatch'
      }
      return task.available ? 'ok' : 'skipped'
    },
  }

  const lifecycle = createLifecycle({
    inbox,
    configStore,
    stateStore,
    taskStorage,
    keyStore,
    triggerManager,
    cancelDelay: (taskId) => {
      delayCancels.push(taskId)
      ops.push(`delay.cancel:${taskId}`)
    },
    expressionEngine,
    clock,
    timeZone: options.timeZone ?? 'UTC',
    logger: logger.logger,
    hostEvents,
    listHostSessions: options.listHostSessions,
    getDispatcher:
      options.getDispatcher === undefined
        ? () => dispatcher
        : options.getDispatcher,
  })

  return {
    logger,
    clock,
    ops,
    configStore,
    stateStore,
    taskStorage,
    keyStore,
    expressionEngine,
    timer,
    triggerManager,
    triggerCalls,
    inbox,
    hostEvents,
    delayCancels,
    dispatcher,
    dispatcherCalls,
    lifecycle,
  }
}

/**
 * 构造一个“未来”的本地 at 字符串（UTC 时区），相对基准 T0。
 *
 * @param {number} offsetMs
 */
export function localAt(offsetMs) {
  const total = T0 + offsetMs
  const date = new Date(total)
  const pad = (value) => String(value).padStart(2, '0')
  return (
    // 用本地字段拼本地时间字符串：消费方按本地时区解析，两者必须同一个时区口径，
    // 否则在非 UTC 机器上（如 TZ=Asia/Shanghai）"未来"会被解析成过去。
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  )
}

/**
 * 最小可用 TaskSpec（未来 at 触发 + 无动作）。
 *
 * @param {Record<string, unknown>} [overrides]
 */
export function makeSpec(overrides = {}) {
  return {
    name: '测试任务',
    trigger: { type: 'at', at: localAt(60_000) },
    events: [],
    actions: [],
    ...overrides,
  }
}

/**
 * 断言错误是 StoreError 且 code 匹配；返回错误供进一步断言。
 *
 * @param {() => Promise<unknown>} fn
 * @param {string} code
 */
export async function assertStoreError(fn, code) {
  try {
    await fn()
  } catch (error) {
    if (error?.name !== 'StoreError') {
      throw new Error(`应为 StoreError，实际 ${error?.name}: ${error?.message}`)
    }
    if (error.code !== code) {
      throw new Error(`错误码应为 ${code}，实际 ${error.code}: ${error.message}`)
    }
    return error
  }
  throw new Error('预期抛错，但没有抛')
}
