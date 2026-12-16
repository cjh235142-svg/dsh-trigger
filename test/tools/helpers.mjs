/**
 * B18 tools 测试辅助：宿主能力 fake + 内存 store。
 *
 * 约定（《工具层设计》§10）：
 * - fake `defineTool` 只捕获定义（name/description/parameters/output/execute），不做参数校验；
 * - fake `tools.register` / `authorizer.registerRule` 记录注册并返回可记录的注销函数；
 * - fake `inbox` 记录 `post` 的载荷，按 responder 调 `cb(null,result)` / `cb(error)`，也可同步抛；
 * - fake `lifecycle` 记录 `ensureScope` 与命令；
 * - task/run/pool/security 用内存 fake，只实现 B18 用到的读/写接口。
 *
 * 只 import 被测模块的公共入口与 B00 错误类型；不绑定内部实现。
 */

import { StoreError } from '../../src/core/errors.js'
import { createTools } from '../../src/tools/index.js'

/** 默认调用会话 id。 */
export const SESS = 'sess-1'

/** 固定基准时刻：2026-01-01T00:00:00Z。 */
export const T0 = Date.UTC(2026, 0, 1, 0, 0, 0)

/** 12 个工具名（注册顺序）。 */
export const TOOL_NAMES = Object.freeze([
  'trigger_create',
  'trigger_delay',
  'trigger_update',
  'trigger_delete',
  'trigger_get',
  'trigger_record_list',
  'trigger_var',
  'trigger_kv',
  'trigger_pool',
  'trigger_security',
  'trigger_help',
  'trigger_simulate',
])

/**
 * 记录所有日志调用的 logger（与其它模块测试一致）。
 */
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
  }
}

/** 可设置的假时钟。 */
export function makeClock(start = T0) {
  let value = start
  return {
    now: () => value,
    set(next) {
      value = next
    },
  }
}

/** fake defineTool：捕获定义并原样返回（不做 schema 校验/推断）。 */
export function makeDefineTool() {
  /** @type {object[]} */
  const definitions = []
  function defineTool(definition) {
    const captured = {
      name: definition.name,
      description: definition.description,
      parameters: definition.parameters,
      output: definition.output,
      execute: definition.execute,
    }
    definitions.push(captured)
    return captured
  }
  return { defineTool, definitions }
}

/** fake tools 服务：记录注册/注销；可按名字注入注册失败。 */
export function makeToolsService({ throwOn = [] } = {}) {
  /** @type {object[]} */
  const registered = []
  /** @type {string[]} */
  const disposed = []
  return {
    registered,
    disposed,
    register(definition) {
      if (throwOn.includes(definition.name)) {
        throw new StoreError('invalid-input', `tools.register 注入失败: ${definition.name}`)
      }
      registered.push(definition)
      let active = true
      return () => {
        if (!active) {
          return
        }
        active = false
        disposed.push(definition.name)
      }
    },
  }
}

/**
 * fake inbox：记录 post；responder 返回结果 → cb(null,result)，抛错 → cb(error)。
 * `throwOnNextPost` 模拟队列满/关闭时 post 的同步异常。
 */
export function makeInbox({ respond = null, syncError = null } = {}) {
  /** @type {object[]} */
  const posts = []
  let responder = respond
  let throwNext = syncError

  return {
    posts,
    setResponder(fn) {
      responder = fn
    },
    throwOnNextPost(error) {
      throwNext = error
    },
    post(message) {
      posts.push(message)
      if (throwNext !== null) {
        const error = throwNext
        throwNext = null
        throw error
      }
      try {
        const result = responder === null ? {} : responder(message.command, message)
        if (typeof message.cb === 'function') {
          message.cb(null, result)
        }
      } catch (error) {
        if (typeof message.cb === 'function') {
          message.cb(error)
        } else {
          throw error
        }
      }
    },
  }
}

/** 取 inbox 收到的命令数组（断言载荷用）。 */
export function commandsOf(inbox) {
  return inbox.posts.map((message) => message.command)
}

/** fake lifecycle：记录 ensureScope / nextAt / handleCommand 调用。 */
export function makeLifecycle() {
  /** @type {(string | null)[]} */
  const ensureScopeCalls = []
  /** @type {object[]} */
  const commands = []
  /** @type {string[]} */
  const nextAtCalls = []
  /** @type {number | null} */
  let nextAtValue = null
  return {
    ensureScopeCalls,
    commands,
    nextAtCalls,
    setNextAt(value) {
      nextAtValue = value
    },
    nextAt(taskId) {
      nextAtCalls.push(taskId)
      return nextAtValue
    },
    async ensureScope(sessionId) {
      ensureScopeCalls.push(sessionId)
    },
    async handleCommand(command) {
      commands.push(command)
      return {}
    },
  }
}

/**
 * 作用域键（fake task storage 内部用）。
 *
 * @param {string | null} sessionId
 */
function scopeKey(sessionId) {
  return sessionId === null ? 'global' : `session:${sessionId}`
}

/**
 * 解析带前缀的变量名（只支持 global/<sid>）。
 *
 * @param {string} name
 */
function parseScopedName(name) {
  const index = name.indexOf('/')
  if (index <= 0) {
    return null
  }
  return { scope: name.slice(0, index), name: name.slice(index + 1) }
}

/**
 * 内存 taskStorage（B09 fake）：任务 + 变量；实现 B18 用到的读接口。
 */
export function makeTaskStorage() {
  /** @type {Map<string, object>} */
  const tasks = new Map()
  /** @type {Map<string, import('../../src/contracts/index.js').VarValue>} */
  const vars = new Map()
  /** @type {unknown[][]} */
  const calls = []

  /**
   * 写入一条任务。
   *
   * @param {object} options
   * @param {string} options.taskId
   * @param {string | null} [options.sessionId]
   * @param {object} [options.config]
   * @param {number} [options.version]
   * @param {object | undefined} [options.state]
   */
  function seedTask({ taskId, sessionId = SESS, config = {}, version = 1, state }) {
    const merged = {
      taskId,
      triggerType: 'at',
      triggerConfig: { kind: 'at', at: '2026-01-01T08:00:00' },
      triggerEvents: [],
      filterConfig: null,
      actionConfig: null,
      delayConfig: null,
      limitConfig: null,
      available: true,
      ...config,
    }
    const task = Object.freeze({
      taskId,
      sessionId,
      config: Object.freeze(merged),
      version,
      available: merged.available !== false,
      state:
        state === undefined
          ? { executedToday: 0, executedTotal: 0, lastActionTime: null }
          : state,
    })
    tasks.set(`${scopeKey(sessionId)}::${taskId}`, task)
    return task
  }

  /**
   * 解析裸名/前缀名的读取目标；未命中返回 null。
   *
   * @param {string | null} sessionId
   * @param {string} name
   * @returns {string | null}
   */
  function resolveRead(sessionId, name) {
    if (name.startsWith('sys/')) {
      return null
    }
    const scoped = parseScopedName(name)
    if (scoped !== null) {
      const fullName = `${scoped.scope}/${scoped.name}`
      return vars.has(fullName) ? fullName : null
    }
    if (sessionId !== null) {
      const own = `${sessionId}/${name}`
      if (vars.has(own)) {
        return own
      }
    }
    const global = `global/${name}`
    return vars.has(global) ? global : null
  }

  const storage = {
    calls,
    seedTask,
    setVar(fullName, value) {
      vars.set(fullName, value)
    },
    getTask(sessionId, taskId) {
      calls.push(['getTask', sessionId, taskId])
      return tasks.get(`${scopeKey(sessionId)}::${taskId}`)
    },
    getTaskIterator(sessionId) {
      calls.push(['getTaskIterator', sessionId])
      return [...tasks.values()]
        .filter((task) => task.sessionId === sessionId)
        .values()
    },
    getVar(sessionId, taskId, name) {
      calls.push(['getVar', sessionId, taskId, name])
      const fullName = resolveRead(sessionId, name)
      return fullName === null ? undefined : vars.get(fullName)
    },
    getVarFullNameRd(sessionId, taskId, name) {
      calls.push(['getVarFullNameRd', sessionId, taskId, name])
      return resolveRead(sessionId, name)
    },
    getVarIterator(sessionId, options = {}) {
      calls.push(['getVarIterator', sessionId])
      const includeGlobal = options === null || typeof options !== 'object'
        || options.includeGlobal !== false
      /** @type {{ name: string, value: unknown }[]} */
      const items = []
      for (const [fullName, value] of vars) {
        const scoped = parseScopedName(fullName)
        if (scoped === null) {
          continue
        }
        if ((includeGlobal && scoped.scope === 'global') || scoped.scope === sessionId) {
          items.push({ name: fullName, value })
        }
      }
      items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      return items
    },
  }
  return storage
}

/**
 * 内存 keyStore（B22 fake）：fullKey → { value, updatedAt }；getScope 返回 List。
 */
export function makeKeyStore() {
  /** @type {Map<string, { value: unknown, updatedAt: number }>} */
  const entries = new Map()
  return {
    entries,
    /** 预置一条（fullKey 形状：`global/k` / `<sid>/k`）。 */
    seed(fullKey, value, updatedAt = 0) {
      entries.set(fullKey, { value, updatedAt })
    },
    get(fullKey) {
      const entry = entries.get(fullKey)
      return entry === undefined ? undefined : entry.value
    },
    getScope(sessionId) {
      const prefix = sessionId === null ? 'global/' : `${sessionId}/`
      const items = [...entries]
        .filter(([fullKey]) => fullKey.startsWith(prefix))
        .map(([fullKey, entry]) => ({
          key: fullKey.slice(prefix.length),
          value: entry.value,
          updatedAt: entry.updatedAt,
        }))
      return { sessionId, list: () => items }
    },
  }
}

/** 内存 runStore（B06 fake）：记录 openScope 与查询参数，返回可配置结果。 */
export function makeRunStore() {
  /** @type {(string | null)[]} */
  const opens = []
  /** @type {object[]} */
  const reads = []
  let response = { records: [], hasMore: false }

  return {
    opens,
    reads,
    setResponse(next) {
      response = next
    },
    async openScope(sessionId) {
      opens.push(sessionId)
      return {
        sessionId,
        async read(options) {
          reads.push(options)
          return response
        },
      }
    },
  }
}

/**
 * 内存 poolStore（B07 fake）：实现 7 个 op 用到的接口。
 */
export function makePoolStore() {
  /** @type {unknown[][]} */
  const calls = []
  /** @type {Map<string, object>} */
  const pools = new Map()
  let seq = 0

  const keyOf = (kind, name) => `${kind}:${name}`

  /**
   * 预置一个池。
   *
   * @param {'prompt' | 'event'} kind
   * @param {string} name
   * @param {{ id: string, value: string, weight: number }[]} [entries]
   */
  function seed(kind, name, entries = []) {
    const frozen = entries.map((entry) => Object.freeze({ ...entry }))
    const weightSum = frozen.reduce((sum, entry) => sum + entry.weight, 0)
    const pool = Object.freeze({ name, entries: Object.freeze(frozen), revision: 1, weightSum })
    pools.set(keyOf(kind, name), pool)
    return pool
  }

  const store = {
    calls,
    seed,
    listPools(kind) {
      calls.push(['listPools', kind])
      return [...pools.keys()]
        .filter((key) => key.startsWith(`${kind}:`))
        .map((key) => key.slice(kind.length + 1))
        .sort()
    },
    getPool(kind, name) {
      calls.push(['getPool', kind, name])
      return pools.get(keyOf(kind, name))
    },
    async createPool(kind, name) {
      calls.push(['createPool', kind, name])
      if (pools.has(keyOf(kind, name))) {
        throw new StoreError('invalid-input', `池已存在: ${kind}/${name}`)
      }
      const pool = Object.freeze({ name, entries: Object.freeze([]), revision: 1, weightSum: 0 })
      pools.set(keyOf(kind, name), pool)
      return pool
    },
    async deletePool(kind, name) {
      calls.push(['deletePool', kind, name])
      if (!pools.has(keyOf(kind, name))) {
        throw new StoreError('not-found', `池不存在: ${kind}/${name}`)
      }
      pools.delete(keyOf(kind, name))
    },
    async upsertEntry(kind, name, entry) {
      calls.push(['upsertEntry', kind, name, { ...entry }])
      const pool = pools.get(keyOf(kind, name))
      if (pool === undefined) {
        throw new StoreError('not-found', `池不存在: ${kind}/${name}`)
      }
      const id = entry.id ?? `e-${(seq += 1)}`
      const existing = pool.entries.findIndex((item) => item.id === id)
      if (entry.id !== undefined && existing === -1) {
        throw new StoreError('not-found', `条目不存在: ${kind}/${name}/${id}`)
      }
      const nextEntry = Object.freeze({ id, value: entry.value, weight: entry.weight })
      const entries =
        existing === -1
          ? [...pool.entries, nextEntry]
          : pool.entries.map((item, index) => (index === existing ? nextEntry : item))
      const weightSum = entries.reduce((sum, item) => sum + item.weight, 0)
      pools.set(
        keyOf(kind, name),
        Object.freeze({ name, entries: Object.freeze(entries), revision: 2, weightSum }),
      )
      return nextEntry
    },
    async updateEntry(kind, name, entryId, patch) {
      calls.push(['updateEntry', kind, name, entryId, { ...patch }])
      const pool = pools.get(keyOf(kind, name))
      if (pool === undefined) {
        throw new StoreError('not-found', `池不存在: ${kind}/${name}`)
      }
      const index = pool.entries.findIndex((item) => item.id === entryId)
      if (index === -1) {
        throw new StoreError('not-found', `条目不存在: ${kind}/${name}/${entryId}`)
      }
      const previous = pool.entries[index]
      const nextEntry = Object.freeze({
        id: entryId,
        value: patch.value === undefined ? previous.value : patch.value,
        weight: patch.weight === undefined ? previous.weight : patch.weight,
      })
      const entries = pool.entries.map((item, position) =>
        position === index ? nextEntry : item,
      )
      const weightSum = entries.reduce((sum, item) => sum + item.weight, 0)
      pools.set(
        keyOf(kind, name),
        Object.freeze({ name, entries: Object.freeze(entries), revision: 2, weightSum }),
      )
      return nextEntry
    },
    async deleteEntry(kind, name, entryId) {
      calls.push(['deleteEntry', kind, name, entryId])
      const pool = pools.get(keyOf(kind, name))
      if (pool === undefined) {
        throw new StoreError('not-found', `池不存在: ${kind}/${name}`)
      }
      const index = pool.entries.findIndex((item) => item.id === entryId)
      if (index === -1) {
        throw new StoreError('not-found', `条目不存在: ${kind}/${name}/${entryId}`)
      }
      const entries = pool.entries.filter((item) => item.id !== entryId)
      const weightSum = entries.reduce((sum, item) => sum + item.weight, 0)
      pools.set(
        keyOf(kind, name),
        Object.freeze({ name, entries: Object.freeze(entries), revision: 2, weightSum }),
      )
    },
    draw(kind, name, count) {
      calls.push(['draw', kind, name, count])
      const pool = pools.get(keyOf(kind, name))
      if (pool === undefined) {
        return []
      }
      return pool.entries.slice(0, count)
    },
  }
  return store
}

/** 内存 security（B03 fake）：读写策略并记录 updatePolicy 入参。 */
export function makeSecurity(options = {}) {
  const initial = {
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://example.com'],
    fakeIpCidrs: ['198.18.0.0/15'],
    ...options,
  }
  /** @type {object[]} */
  const updates = []
  let policy = {
    shellWhitelist: [...initial.shellWhitelist],
    webWhitelist: [...initial.webWhitelist],
    fakeIpCidrs: [...initial.fakeIpCidrs],
  }

  return {
    updates,
    policy: () => ({
      shellWhitelist: [...policy.shellWhitelist],
      webWhitelist: [...policy.webWhitelist],
      fakeIpCidrs: [...policy.fakeIpCidrs],
    }),
    getPolicy() {
      return {
        shellWhitelist: Object.freeze([...policy.shellWhitelist]),
        webWhitelist: Object.freeze([...policy.webWhitelist]),
        fakeIpCidrs: Object.freeze([...policy.fakeIpCidrs]),
      }
    },
    async updatePolicy(patch) {
      updates.push(patch)
      for (const key of ['shellWhitelist', 'webWhitelist', 'fakeIpCidrs']) {
        if (patch[key] !== undefined) {
          policy = { ...policy, [key]: [...patch[key]] }
        }
      }
    },
  }
}

/** fake authorizer（B17 fake）：记录规则注册/注销；可按名字注入注册失败。 */
export function makeAuthorizer({ throwOn = [] } = {}) {
  /** @type {Map<string, object>} */
  const rules = new Map()
  /** @type {unknown[][]} */
  const calls = []
  /** @type {string[]} */
  const disposed = []

  return {
    rules,
    calls,
    disposed,
    registerRule(name, rule) {
      calls.push(['registerRule', name])
      if (throwOn.includes(name)) {
        throw new StoreError('invalid-input', `registerRule 注入失败: ${name}`)
      }
      rules.set(name, rule)
      let active = true
      return () => {
        if (!active) {
          return
        }
        active = false
        disposed.push(name)
        if (rules.get(name) === rule) {
          rules.delete(name)
        }
      }
    },
  }
}

/** 构造一组完整依赖（不创建 createTools）。 */
export function makeDeps(overrides = {}) {
  const kit = makeDefineTool()
  const deps = {
    defineTool: kit.defineTool,
    tools: makeToolsService(),
    inbox: makeInbox(),
    lifecycle: makeLifecycle(),
    taskStorage: makeTaskStorage(),
    keyStore: makeKeyStore(),
    runStore: makeRunStore(),
    poolStore: makePoolStore(),
    security: makeSecurity(),
    authorizer: makeAuthorizer(),
    clock: makeClock(),
    logger: makeLogger().logger,
    ...overrides,
  }
  return { deps, definitions: kit.definitions }
}

/** 构造一个已创建 tools 的测试装具（不自动 register）。 */
export function makeHarness(overrides = {}) {
  const { loggerKit: requestedLoggerKit, ...depOverrides } = overrides
  const loggerKit = requestedLoggerKit ?? makeLogger()
  const { deps, definitions } = makeDeps({
    logger: loggerKit.logger,
    ...depOverrides,
  })
  const tools = createTools(deps)
  return {
    tools,
    deps,
    definitions,
    loggerKit,
    toolsService: deps.tools,
    inbox: deps.inbox,
    lifecycle: deps.lifecycle,
    taskStorage: deps.taskStorage,
    keyStore: deps.keyStore,
    runStore: deps.runStore,
    poolStore: deps.poolStore,
    security: deps.security,
    authorizer: deps.authorizer,
    clock: deps.clock,
    get(name) {
      const definition = definitions.find((item) => item.name === name)
      if (definition === undefined) {
        throw new Error(`测试装具缺少工具定义: ${name}`)
      }
      return definition
    },
  }
}

/** 造一个宿主工具执行上下文（只含 agent.session.id）。 */
export function makeExec(sessionId = SESS) {
  return { agent: { session: { id: sessionId } } }
}

/**
 * 断言同步或异步抛 StoreError 的 code；返回抛出的错误便于进一步断言。
 *
 * @param {Function} fn
 * @param {string} code
 */
export async function assertStoreError(fn, code) {
  let thrown
  try {
    await fn()
  } catch (error) {
    thrown = error
  }
  if (thrown === undefined) {
    throw new Error(`期望抛出 StoreError(${code})，但调用成功`)
  }
  if (thrown.name !== 'StoreError') {
    throw new Error(`期望 StoreError(${code})，实际 ${thrown.name}: ${thrown.message}`)
  }
  if (thrown.code !== code) {
    throw new Error(`期望 StoreError(${code})，实际 ${thrown.code}: ${thrown.message}`)
  }
  return thrown
}
