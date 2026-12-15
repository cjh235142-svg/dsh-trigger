/**
 * B15 dispatch 测试辅助：内存 taskStorage / actionExecutor / stateStore / runStore / timer、
 * 假 clock、记录型 logger、假 delivery / deleteTask / sendTrigger 与装配入口。
 *
 * 全部按 contracts 的形状实现；不读取被测模块内部状态，断言只走公共接口与桩的记录。
 */

import assert from 'node:assert/strict'

import { OPT, SLOT, TASK_STATE_VAR_NAMES } from '../../src/contracts/index.js'
import { StoreError } from '../../src/core/errors.js'
import { createActionExecutor } from '../../src/action-exec/index.js'
import { createEvalFunctions } from '../../src/action-exec/functions.js'
import { createDispatcher } from '../../src/dispatch/index.js'
import { createExpressionEngine } from '../../src/expression/index.js'

/** @param {string} message */
export function invalidInput(message) {
  return new StoreError('invalid-input', message)
}

/** @param {string} message */
export function invalidConfig(message) {
  return new StoreError('invalid-config', message)
}

/** 断言 fn 抛 StoreError('invalid-config')。 */
export function assertInvalidConfig(fn, label) {
  assert.throws(
    fn,
    (error) =>
      error instanceof StoreError
      && error.name === 'StoreError'
      && error.code === 'invalid-config',
    label,
  )
}

/** 断言 fn 抛 StoreError('invalid-input')。 */
export function assertInvalidInput(fn, label) {
  assert.throws(
    fn,
    (error) =>
      error instanceof StoreError
      && error.name === 'StoreError'
      && error.code === 'invalid-input',
    label,
  )
}

/** 记录所有日志调用的 logger。 */
export function makeLogger() {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = []
  const record = (level) => (...args) => entries.push({ level, args })
  const levelEntries = (level) => entries.filter((entry) => entry.level === level)
  return {
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
    entries,
    errors: () => levelEntries('error'),
    warnings: () => levelEntries('warn'),
    infos: () => levelEntries('info'),
    text: (level) =>
      levelEntries(level)
        .map((entry) => entry.args.map((arg) => String(arg)).join(' '))
        .join('\n'),
  }
}

/** 可推进的假时钟。 */
export function makeClock(start = 1_000_000) {
  let current = start
  return {
    now: () => current,
    set(value) {
      current = value
    },
    advance(ms) {
      current += ms
      return current
    },
  }
}

/**
 * 内存定时器桩：记录操作；`fire` 按真实定时器语义先移除条目再同步回调。
 *
 * @param {{
 *   insertError?: Error | ((info: { taskId: string, slot: string, at: number }) => Error | null),
 * }} [options]
 */
export function makeTimer(options = {}) {
  /** @type {Map<string, { taskId: string, slot: string, at: number, callback: Function }>} */
  const entries = new Map()
  /** @type {{ op: string, taskId: string, slot: string, at?: number }[]} */
  const calls = []
  const keyOf = (taskId, slot) => `${slot}:${taskId}`

  return {
    entries,
    calls,

    insert(taskId, slot, at, callback) {
      calls.push({ op: 'insert', taskId, slot, at })
      const error = typeof options.insertError === 'function'
        ? options.insertError({ taskId, slot, at })
        : options.insertError ?? null
      if (error) {
        throw error
      }
      const key = keyOf(taskId, slot)
      if (entries.has(key)) {
        const duplicate = new Error(`timer stub: 条目已存在 ${slot}/${taskId}`)
        duplicate.code = 'timer-error'
        throw duplicate
      }
      entries.set(key, { taskId, slot, at, callback })
    },

    update(taskId, slot, at, callback) {
      calls.push({ op: 'update', taskId, slot, at })
      const key = keyOf(taskId, slot)
      if (!entries.has(key)) {
        const error = new Error(`timer stub: 条目不存在 ${slot}/${taskId}`)
        error.code = 'timer-error'
        throw error
      }
      entries.set(key, { taskId, slot, at, callback })
    },

    delete(taskId, slot) {
      calls.push({ op: 'delete', taskId, slot })
      const key = keyOf(taskId, slot)
      if (!entries.has(key)) {
        const error = new Error(`timer stub: 条目不存在 ${slot}/${taskId}`)
        error.code = 'timer-error'
        throw error
      }
      entries.delete(key)
    },

    hasTask(taskId, slot) {
      calls.push({ op: 'hasTask', taskId, slot })
      return entries.has(keyOf(taskId, slot))
    },

    arm() {},
    close() {},

    has(taskId, slot = SLOT.DELAY) {
      return entries.has(keyOf(taskId, slot))
    },

    get(taskId, slot = SLOT.DELAY) {
      return entries.get(keyOf(taskId, slot))
    },

    size() {
      return entries.size
    },

    /** 按真实定时器语义触发（先移除条目，再同步回调）。 */
    fire(taskId, slot = SLOT.DELAY) {
      const key = keyOf(taskId, slot)
      const entry = entries.get(key)
      if (!entry) {
        throw new Error(`timer stub: fire 未知条目 ${slot}/${taskId}`)
      }
      entries.delete(key)
      entry.callback(entry.taskId, entry.slot, entry.at)
    },

    ops() {
      return calls.map((call) => call.op)
    },

    inserts() {
      return calls.filter((call) => call.op === 'insert')
    },

    deletes() {
      return calls.filter((call) => call.op === 'delete')
    },
  }
}

/**
 * 构造不可变任务（state 为 getter，便于模拟 B05 实时视图）。
 *
 * @param {{
 *   taskId?: string,
 *   sessionId?: string | null,
 *   triggerEvents?: string[],
 *   filter?: unknown,
 *   action?: unknown,
 *   delayConfig?: object | null,
 *   limitConfig?: object | null,
 *   state?: object | (() => object | undefined),
 *   available?: boolean,
 *   version?: number,
 *   name?: string,
 * }} [options]
 */
export function makeTask({
  taskId = 'task-1',
  sessionId = 'sess-1',
  triggerEvents = [],
  filter,
  action,
  delayConfig = null,
  limitConfig = null,
  state,
  available = true,
  version = 1,
  name,
  triggerType,
  deliveryHint,
} = {}) {
  /** @type {Record<string, unknown>} */
  const compiled = {}
  if (filter !== undefined) {
    compiled.filter = filter
  }
  if (action !== undefined) {
    compiled.action = action
  }
  /** @type {Record<string, unknown>} */
  const config = {
    taskId,
    triggerEvents: [...triggerEvents],
    delayConfig,
    limitConfig,
  }
  if (name !== undefined) {
    config.name = name
  }
  if (triggerType !== undefined) {
    config.triggerType = triggerType
  }
  if (deliveryHint !== undefined) {
    config.deliveryHint = deliveryHint
  }

  return Object.freeze({
    taskId,
    sessionId,
    config: Object.freeze(config),
    version,
    compiled: Object.freeze(compiled),
    available,
    get state() {
      return typeof state === 'function' ? state() : state
    },
  })
}

/** 内存 taskStorage 桩：任务表、变量表、updateVars 调用记录。 */
export function makeTaskStorage() {
  /** @type {Map<string, object>} */
  const tasks = new Map()
  /** @type {Map<string, unknown>} */
  const vars = new Map()
  /** @type {Map<string, unknown>[]} */
  const updateVarsCalls = []
  let failUpdateVars = null

  return {
    tasks,
    vars,
    updateVarsCalls,

    add(task) {
      tasks.set(task.taskId, task)
      return task
    },

    remove(taskId) {
      tasks.delete(taskId)
    },

    /** 测试钩子：让下一次 updateVars 抛错。 */
    failNextUpdateVars(error) {
      failUpdateVars = error ?? new Error('updateVars failed')
    },

    seedVar(fullName, value) {
      vars.set(fullName, value)
    },

    getTaskById(taskId) {
      return tasks.get(taskId)
    },

    getVar(sessionId, taskId, name) {
      const slash = name.indexOf('/')
      if (slash !== -1) {
        const prefix = name.slice(0, slash)
        if (prefix === 'sys') {
          return undefined
        }
        return vars.get(name)
      }
      if (sessionId !== null && vars.has(`${sessionId}/${name}`)) {
        return vars.get(`${sessionId}/${name}`)
      }
      return vars.get(`global/${name}`)
    },

    getVarFullNameWr(sessionId, taskId, name) {
      if (TASK_STATE_VAR_NAMES.includes(name)) {
        throw invalidInput(`任务作用域变量只读: ${name}`)
      }
      const slash = name.indexOf('/')
      if (slash === -1) {
        return `${sessionId === null ? 'global' : sessionId}/${name}`
      }
      const prefix = name.slice(0, slash)
      const rest = name.slice(slash + 1)
      if (prefix === 'sys') {
        throw invalidInput(`sys/ 作用域只读: ${name}`)
      }
      if (prefix === 'global') {
        if (sessionId !== null) {
          throw invalidInput(`会话任务不能写全局变量: ${name}`)
        }
        return `global/${rest}`
      }
      if (sessionId !== null && prefix !== sessionId) {
        throw invalidInput(`会话任务不能写其他会话的变量: ${name}`)
      }
      return `${prefix}/${rest}`
    },

    getEventFullName(sessionId, name) {
      if (name.includes('/')) {
        return name
      }
      return `${sessionId === null ? 'global' : sessionId}/${name}`
    },

    findTaskByEvent(fullEventNames) {
      const wanted = new Set(fullEventNames)
      return [...tasks.values()]
        .filter(
          (task) =>
            task.available !== false
            && Array.isArray(task.config.triggerEvents)
            && task.config.triggerEvents.some((name) => wanted.has(name)),
        )
        .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))
    },

    updateVars(changes) {
      updateVarsCalls.push(new Map(changes))
      if (failUpdateVars) {
        const error = failUpdateVars
        failUpdateVars = null
        throw error
      }
      const applied = []
      for (const [key, value] of changes) {
        if (value === null) {
          vars.delete(key)
        } else {
          vars.set(key, value)
        }
        applied.push(key)
      }
      return applied
    },

    getVarEventFullName(fullVarName) {
      const slash = fullVarName.indexOf('/')
      if (slash === -1) {
        throw invalidInput(`需要完整变量名: ${fullVarName}`)
      }
      return `${fullVarName.slice(0, slash)}/var:${fullVarName.slice(slash + 1)}`
    },
  }
}

/**
 * 真实 B14 执行器（B01 引擎 + action-exec），复用内存 taskStorage。
 *
 * 只用于集成测试：验证 B15 传给 B14 的 contextOptions / 返回值形状正确。
 *
 * @param {{ taskStorage: object, clock: object, logger: object, timeZone?: string, functions?: object }} options
 * @returns {{ executor: object, engine: object }}
 */
export function makeRealExecutor({
  taskStorage,
  clock,
  logger,
  timeZone = 'Asia/Shanghai',
  functions = {},
}) {
  const poolStore = { draw: () => [] }
  const engine = createExpressionEngine({
    functions: { ...createEvalFunctions({ poolStore }), ...functions },
  })
  const executor = createActionExecutor({
    taskStorage,
    poolStore,
    expressionEngine: engine,
    clock,
    timeZone,
    logger,
  })
  return { executor, engine }
}

/**
 * 契约形状的假 actionExecutor：
 * - compiled.filter 支持 boolean / 函数 (contextOptions) => boolean；
 * - compiled.action 支持函数 (contextOptions) => ActionRunResult 或直接给结果对象。
 */
/**
 * fake filter 原始求值：函数返回原值，布尔/对象取 value，其它视为 true。
 *
 * @param {unknown} compiled
 * @param {object} contextOptions
 * @returns {unknown}
 */
function evaluateRaw(compiled, contextOptions) {
  if (typeof compiled === 'function') {
    return compiled(contextOptions)
  }
  if (typeof compiled === 'boolean') {
    return compiled
  }
  if (compiled !== null && typeof compiled === 'object' && 'value' in compiled) {
    return compiled.value
  }
  return true
}

export function makeActionExecutor() {
  const snapshotCalls = []
  const filterCalls = []
  const actionCalls = []

  return {
    snapshotCalls,
    filterCalls,
    actionCalls,

    createTimeSnapshot(triggerUtcTime) {
      snapshotCalls.push(triggerUtcTime)
      return {
        timestamp: triggerUtcTime,
        date: '2026-01-01',
        hour: 0,
        minute: 0,
        second: 0,
      }
    },

    runFilter(compiled, contextOptions = {}) {
      filterCalls.push({ compiled, options: contextOptions })
      return evaluateRaw(compiled, contextOptions) === true
    },

    evaluateFilter(compiled, contextOptions = {}) {
      filterCalls.push({ compiled, options: contextOptions })
      return evaluateRaw(compiled, contextOptions)
    },

    runAction(compiled, contextOptions = {}) {
      actionCalls.push({ compiled, options: contextOptions })
      if (typeof compiled === 'function') {
        return compiled(contextOptions)
      }
      if (compiled !== null && typeof compiled === 'object') {
        return {
          value: undefined,
          changes: new Map(),
          events: [],
          prompts: [],
          ...compiled,
        }
      }
      return { value: undefined, changes: new Map(), events: [], prompts: [] }
    },
  }
}

/**
 * 内存 stateStore 桩：openScope 缓存、内存立即生效、可注入 reject。
 *
 * @param {{ failOpen?: boolean, openError?: Error, failSetState?: boolean, setError?: Error }} [options]
 */
export function makeStateStore(options = {}) {
  /** @type {Map<string, { sessionId: string | null, states: Map<string, object> }>} */
  const scopes = new Map()
  const openCalls = []
  const setCalls = []
  const keyOf = (sessionId) => (sessionId === null ? 'global' : `session:${sessionId}`)

  function ensure(sessionId) {
    const key = keyOf(sessionId)
    let scope = scopes.get(key)
    if (!scope) {
      scope = { sessionId, states: new Map() }
      scopes.set(key, scope)
    }
    return scope
  }

  return {
    scopes,
    openCalls,
    setCalls,

    seed(sessionId, taskId, state) {
      ensure(sessionId).states.set(taskId, Object.freeze({ ...state }))
    },

    getState(sessionId, taskId) {
      return scopes.get(keyOf(sessionId))?.states.get(taskId)
    },

    async openScope(sessionId) {
      openCalls.push(sessionId)
      if (options.failOpen) {
        throw options.openError ?? new StoreError('storage-error', 'state-store openScope 失败')
      }
      const scope = ensure(sessionId)
      const states = scope.states
      return {
        sessionId,
        getState(taskId) {
          return states.get(taskId)
        },
        listStates() {
          return [...states].map(([taskId, state]) => ({ taskId, state }))
        },
        setState(taskId, state) {
          setCalls.push({ sessionId, taskId, state: { ...state } })
          states.set(taskId, Object.freeze({ ...state }))
          if (options.failSetState) {
            return Promise.reject(
              options.setError ?? new StoreError('storage-error', 'state-store 追加失败'),
            )
          }
          return Promise.resolve()
        },
        deleteTask(taskId) {
          states.delete(taskId)
          return Promise.resolve()
        },
        flush() {
          return Promise.resolve()
        },
      }
    },
  }
}

/**
 * 内存 runStore 桩：按 scope 收集 append 记录，可注入 open/append 失败。
 *
 * @param {{ failOpen?: boolean, openError?: Error, failAppend?: boolean, appendError?: Error }} [options]
 */
export function makeRunStore(options = {}) {
  /** @type {Map<string, { sessionId: string | null, records: object[] }>} */
  const scopes = new Map()
  const openCalls = []
  const keyOf = (sessionId) => (sessionId === null ? 'global' : `session:${sessionId}`)

  function ensure(sessionId) {
    const key = keyOf(sessionId)
    let scope = scopes.get(key)
    if (!scope) {
      scope = { sessionId, records: [] }
      scopes.set(key, scope)
    }
    return scope
  }

  return {
    scopes,
    openCalls,

    recordsFor(sessionId) {
      return scopes.get(keyOf(sessionId))?.records ?? []
    },

    allRecords() {
      return [...scopes.values()].flatMap((scope) =>
        scope.records.map((record) => ({ scope: scope.sessionId, ...record })),
      )
    },

    async openScope(sessionId) {
      openCalls.push(sessionId)
      if (options.failOpen) {
        throw options.openError ?? new StoreError('storage-error', 'run-store openScope 失败')
      }
      const scope = ensure(sessionId)
      const records = scope.records
      return {
        sessionId,
        append(entry) {
          records.push(entry)
          if (options.failAppend) {
            return Promise.reject(
              options.appendError ?? new StoreError('storage-error', 'run-store 追加失败'),
            )
          }
          return Promise.resolve()
        },
        flush() {
          return Promise.resolve()
        },
      }
    },
  }
}

/**
 * 假 SessionDelivery：记录顺序；`failOn` 返回真值时该条 reject。
 *
 * @param {{ failOn?: (sessionId: string, prompt: string) => boolean | Error }} [options]
 */
export function makeDelivery(options = {}) {
  const calls = []
  return {
    calls,
    async sendPrompt(sessionId, prompt, meta, deliveryOptions) {
      calls.push({ sessionId, prompt, meta, options: deliveryOptions })
      const failure = options.failOn?.(sessionId, prompt)
      if (failure) {
        throw failure instanceof Error ? failure : new Error('delivery failed')
      }
    },
  }
}

/**
 * 假 deleteTask：记录调用，可注入失败。
 *
 * @param {{ fail?: boolean, error?: Error }} [options]
 */
export function makeDeleteTask(options = {}) {
  const calls = []
  return {
    calls,
    async deleteTask(sessionId, taskId) {
      calls.push({ sessionId, taskId })
      if (options.fail) {
        throw options.error ?? new Error('deleteTask failed')
      }
    },
  }
}

/** 假 sendTrigger：记录消息，可注入同步抛错。 */
export function makeSendTrigger(options = {}) {
  const messages = []
  return {
    messages,
    sendTrigger(message) {
      messages.push(message)
      if (options.fail) {
        throw options.error ?? new Error('sendTrigger failed')
      }
    },
  }
}

/**
 * 装配被测 dispatcher 与全部桩。
 *
 * @param {{
 *   taskStorage?: object,
 *   actionExecutor?: object,
 *   timer?: object,
 *   stateStore?: object,
 *   runStore?: object,
 *   clock?: object,
 *   sendTrigger?: Function,
 *   deleteTask?: Function,
 *   delivery?: object,
 *   keyStore?: object,
 *   logger?: object,
 *   maxRounds?: number,
 * }} [overrides]
 */
export function makeDispatcher(overrides = {}) {
  const log = makeLogger()
  const clock = overrides.clock ?? makeClock(1_000_000)
  const timer = overrides.timer ?? makeTimer()
  const taskStorage = overrides.taskStorage ?? makeTaskStorage()
  const actionExecutor = overrides.actionExecutor ?? makeActionExecutor()
  const stateStore = overrides.stateStore ?? makeStateStore()
  const runStore = overrides.runStore ?? makeRunStore()
  const sendTriggerStub = makeSendTrigger()
  const deleteTaskStub = makeDeleteTask()
  const delivery = overrides.delivery ?? makeDelivery()
  const keyStore = overrides.keyStore

  const dispatcher = createDispatcher({
    taskStorage,
    ...(keyStore === undefined ? {} : { keyStore }),
    actionExecutor,
    timer,
    stateStore,
    runStore,
    clock,
    sendTrigger: overrides.sendTrigger ?? sendTriggerStub.sendTrigger,
    deleteTask: overrides.deleteTask ?? deleteTaskStub.deleteTask,
    delivery,
    logger: overrides.logger ?? log.logger,
    ...(overrides.maxRounds === undefined ? {} : { maxRounds: overrides.maxRounds }),
    ...(overrides.onRecord === undefined ? {} : { onRecord: overrides.onRecord }),
    ...(overrides.emitHostEvent === undefined ? {} : { emitHostEvent: overrides.emitHostEvent }),
  })

  return {
    dispatcher,
    log,
    clock,
    timer,
    taskStorage,
    actionExecutor,
    stateStore,
    runStore,
    delivery,
    sendTrigger: sendTriggerStub,
    deleteTask: deleteTaskStub,
  }
}

/**
 * 构造一条触发消息。
 *
 * @param {{
 *   taskId?: string | null,
 *   eventName?: string | null,
 *   sessionId?: string | null,
 *   taskVersion?: number | null,
 *   triggerUtcTime?: number,
 *   isSingleTask?: boolean,
 *   isDelayWake?: boolean,
 *   vars?: ReadonlyMap<string, import('../../src/contracts/index.js').VarValue>,
 * }} [options]
 */
export function makeTriggerMessage({
  taskId = null,
  eventName = null,
  sessionId = null,
  taskVersion = null,
  triggerUtcTime = 1_000_000,
  isSingleTask = false,
  isDelayWake = false,
  vars,
} = {}) {
  return {
    opt: OPT.TRIGGER,
    taskId,
    eventName,
    sessionId,
    taskVersion,
    triggerUtcTime,
    isSingleTask,
    isDelayWake,
    ...(vars === undefined ? {} : { vars }),
  }
}

/** 等待所有微任务与 setImmediate 回调（fire-and-forget 落盘断言用）。 */
export async function flushAsync() {
  await new Promise((resolve) => setImmediate(resolve))
}
