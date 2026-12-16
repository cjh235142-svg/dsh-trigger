/**
 * P2 ui-api 测试夹具：假 RemoteError、假 TypertRemoteService 基类、数据驱动的 fake deps。
 *
 * 不 import 任何宿主包；service 通过 `createTriggerServiceClass` 注入假基类。
 */

import { createAuthorizer } from '../../src/auth/index.js'
import { applyPatch, assertPatch, specFromTask } from '../../src/tools/task-spec.js'
import { registerActionRules } from '../../src/ui-api/action-rules.js'
import { createTriggerServiceClass } from '../../src/ui-api/service.js'
import { createFakeLogger } from '../auth/helpers.mjs'

/** 测试基准时刻。 */
export const T0 = 1_700_000_000_000

/** 结构化 RemoteError（与宿主 RemoteError 同形：code/details/name/isDSHRemoteError）。 */
export class FakeRemoteError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'RemoteError'
    this.code = code
    this.details = details
    this.isDSHRemoteError = true
  }
}

/**
 * @param {string} code
 * @param {string} message
 * @param {object} [details]
 * @returns {FakeRemoteError}
 */
export function createRemoteError(code, message, details) {
  return new FakeRemoteError(code, message, details)
}

/** 假 TypertRemoteService 基类：只记录 ctx/key，不做 Cordis 注册。 */
export class FakeTypertRemoteService {
  constructor(ctx, key) {
    this.ctx = ctx
    this.name = key
    this.typertRemote = { namespace: key }
  }
}

/**
 * 构造 TaskViewWithNextAt（canonical 字段齐全，可无损 JSON）。
 *
 * @param {Record<string, any>} [overrides]
 */
export function makeTaskView(overrides = {}) {
  return {
    taskId: 'task-1',
    sessionId: 'sess-1',
    name: '任务一',
    available: true,
    version: 1,
    triggerType: 'after',
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
    state: null,
    nextAt: T0 + 60_000,
    nextApproximate: false,
    ...overrides,
  }
}

/**
 * 构造 Occurrence。
 *
 * @param {Record<string, any>} [overrides]
 */
export function makeOccurrence(overrides = {}) {
  return {
    taskId: 'task-1',
    sessionId: 'sess-1',
    name: '任务一',
    triggerType: 'after',
    at: T0 + 60_000,
    kind: 'after',
    approximate: false,
    ...overrides,
  }
}

/**
 * 构造 raw Task（B09 内存任务；写方法用）。
 *
 * @param {Record<string, any>} [overrides]
 */
export function makeRawTask(overrides = {}) {
  return {
    taskId: 'task-1',
    sessionId: 'sess-1',
    version: 1,
    available: true,
    config: {
      taskId: 'task-1',
      available: true,
      triggerType: 'after',
      triggerConfig: { kind: 'after', delayMs: 60_000 },
      triggerEvents: [],
      filterConfig: null,
      actionConfig: null,
      delayConfig: null,
      limitConfig: null,
    },
    ...overrides,
  }
}

/**
 * scope 键：global → `global`。
 *
 * @param {string | null | undefined} sessionId
 * @returns {string}
 */
export function scopeKey(sessionId) {
  return sessionId === undefined || sessionId === null ? 'global' : sessionId
}

/**
 * 构造数据驱动的 fake deps + service。
 *
 * @param {{
 *   logger?: object,
 *   authorizer?: object,
 *   registerBuiltins?: boolean,
 *   deps?: Record<string, any>,
 *   nextTaskId?: string,
 * }} [options]
 */
export function makeServiceHarness(options = {}) {
  const logger = options.logger ?? createFakeLogger()
  const calls = {
    listTasks: [],
    occurrences: [],
    taskDetail: [],
    commands: [],
    posts: [],
    openScope: [],
    history: [],
    pool: [],
    security: [],
    vars: [],
    kvScopes: [],
  }
  const data = {
    /** @type {Map<string, any[]>} */
    tasks: new Map(),
    /** @type {Map<string, any>} */
    details: new Map(),
    /** @type {Map<string, any[]>} */
    occurrences: new Map(),
    /** @type {Map<string, any>} */
    rawTasks: new Map(),
    /** @type {Map<string, any[]>} */
    variables: new Map(),
    /** @type {Map<string, any>} */
    pools: new Map(),
    /** @type {{ prompt: string[], event: string[] }} */
    poolNames: { prompt: [], event: [] },
    sessions: [],
    revision: 0,
    poolRevision: 0,
    history: { records: [], hasMore: false },
    policy: { shellWhitelist: [], webWhitelist: [], fakeIpCidrs: [] },
    sandbox: 'bwrap',
    now: T0,
    /** @type {Map<string, { value: unknown, updatedAt: number }>} fullKey → entry */
    kv: new Map(),
    nextTaskId: options.nextTaskId ?? 'task-new',
  }

  const scopeOf = (sessionId) => scopeKey(sessionId)
  const detailKey = (sessionId, taskId) => `${scopeOf(sessionId)}|${taskId}`
  const rawKey = (sessionId, taskId) => `${scopeOf(sessionId)}|${taskId}`

  const authorizer = options.authorizer ?? createAuthorizer({ logger })
  if (options.authorizer === undefined && options.registerBuiltins !== false) {
    registerActionRules(authorizer)
  }

  const changes = {
    get revision() {
      return data.revision
    },
  }

  const lifecycle = {
    listTasks(listOptions = {}) {
      calls.listTasks.push(listOptions)
      const sessionId = listOptions.sessionId === undefined ? null : listOptions.sessionId
      const includeGlobal = listOptions.includeGlobal === undefined
        ? true
        : listOptions.includeGlobal
      const scopes = sessionId !== null && includeGlobal ? [sessionId, null] : [sessionId]
      const out = []
      const seen = new Set()
      for (const scope of scopes) {
        for (const task of data.tasks.get(scopeOf(scope)) ?? []) {
          if (seen.has(task.taskId)) {
            continue
          }
          seen.add(task.taskId)
          out.push(task)
        }
      }
      return out
    },
    taskDetail(detailOptions) {
      calls.taskDetail.push(detailOptions)
      return data.details.get(detailKey(detailOptions.sessionId, detailOptions.taskId)) ?? null
    },
    occurrences(occurrenceOptions) {
      calls.occurrences.push(occurrenceOptions)
      const sessionId = occurrenceOptions.sessionId === undefined ? null : occurrenceOptions.sessionId
      const includeGlobal = occurrenceOptions.includeGlobal === true
      const scopes = sessionId !== null && includeGlobal ? [sessionId, null] : [sessionId]
      return scopes.flatMap((scope) => data.occurrences.get(scopeOf(scope)) ?? [])
    },
    async handleCommand(command) {
      calls.commands.push(command)
      return handleCommand(command, data, calls)
    },
  }

  const taskStorage = {
    getTask(sessionId, taskId) {
      return data.rawTasks.get(rawKey(sessionId, taskId))
    },
    getVarIterator(sessionId) {
      calls.vars.push(sessionId)
      return data.variables.get(scopeOf(sessionId)) ?? []
    },
    listSessions() {
      return [...data.sessions]
    },
  }

  const keyStore = {
    async openScope(sessionId) {
      calls.kvScopes.push(sessionId)
      return this.getScope(sessionId)
    },
    getScope(sessionId) {
      const prefix = sessionId === null ? 'global/' : `${sessionId}/`
      const items = [...data.kv]
        .filter(([fullKey]) => fullKey.startsWith(prefix))
        .map(([fullKey, entry]) => ({
          key: fullKey.slice(prefix.length),
          value: entry.value,
          updatedAt: entry.updatedAt,
        }))
      return { sessionId, list: () => items }
    },
    get(fullKey) {
      return data.kv.get(fullKey)?.value
    },
  }

  const runStore = {
    async openScope(sessionId) {
      calls.openScope.push(sessionId)
      return {
        async read(readOptions) {
          calls.history.push(readOptions)
          return data.history
        },
      }
    },
  }

  const poolStore = {
    listPools(kind) {
      return [...data.poolNames[kind]].sort()
    },
    getPool(kind, name) {
      calls.pool.push(['getPool', kind, name])
      return data.pools.get(`${kind}/${name}`)
    },
    getRevision(kind) {
      calls.pool.push(['getRevision', kind])
      return data.poolRevision
    },
    draw(kind, name, count) {
      calls.pool.push(['draw', kind, name, count])
      const pool = data.pools.get(`${kind}/${name}`)
      return pool ? pool.entries.slice(0, count) : []
    },
    async createPool(kind, name) {
      calls.pool.push(['createPool', kind, name])
      data.poolNames[kind].push(name)
      data.pools.set(`${kind}/${name}`, { name, revision: 1, weightSum: 0, entries: [] })
    },
    async deletePool(kind, name) {
      calls.pool.push(['deletePool', kind, name])
      data.poolNames[kind] = data.poolNames[kind].filter((item) => item !== name)
      data.pools.delete(`${kind}/${name}`)
    },
    async upsertEntry(kind, name, entry) {
      calls.pool.push(['upsertEntry', kind, name, entry])
      const pool = data.pools.get(`${kind}/${name}`)
      if (pool === undefined) {
        const error = new Error(`池不存在: ${kind}/${name}`)
        error.name = 'StoreError'
        error.code = 'not-found'
        throw error
      }
      const next = { id: 'entry-new', value: entry.value, weight: entry.weight }
      pool.entries.push(next)
      return next
    },
    async updateEntry(kind, name, id, patch) {
      calls.pool.push(['updateEntry', kind, name, id, patch])
      const pool = data.pools.get(`${kind}/${name}`)
      const entry = pool?.entries.find((item) => item.id === id)
      if (entry === undefined) {
        const error = new Error(`条目不存在: ${kind}/${name}/${id}`)
        error.name = 'StoreError'
        error.code = 'not-found'
        throw error
      }
      Object.assign(entry, patch)
      return entry
    },
    async deleteEntry(kind, name, id) {
      calls.pool.push(['deleteEntry', kind, name, id])
    },
  }

  const security = {
    getPolicy() {
      return data.policy
    },
    getSandboxStatus() {
      return data.sandbox
    },
    async updatePolicy(patch) {
      calls.security.push(patch)
      data.policy = { ...data.policy, ...patch }
    },
  }

  const inbox = {
    /**
     * 模拟 B08：`opt:'command'` 消息交给 fake lifecycle 串行执行并回调 cb；
     * `trigger` 等消息只记录（与真实 inbox 一样不解释业务字段）。
     */
    post(message) {
      calls.posts.push(message)
      if (message?.opt === 'command' && typeof message.cb === 'function') {
        const cb = message.cb
        Promise.resolve()
          .then(() => lifecycle.handleCommand(message.command))
          .then(
            (result) => {
              try {
                cb(null, result)
              } catch {
                // cb 自身异常不影响 fake 队列。
              }
            },
            (error) => {
              try {
                cb(error)
              } catch {
                // 同上。
              }
            },
          )
      }
    },
  }

  const deps = {
    lifecycle,
    taskStorage,
    keyStore,
    runStore,
    poolStore,
    security,
    inbox,
    authorizer,
    changes,
    taskSpec: options.taskSpec,
    config: {
      root: '/tmp/dsh-trigger-test',
      timeZone: undefined,
      maxRounds: 64,
      inboxQueueSize: 1000,
    },
    pluginVersion: '0.1.0-test',
    clock: { now: () => data.now },
    timeZone: undefined,
    logger,
    ...options.deps,
  }
  // taskSpec 默认用真实工具层纯函数（测试可覆盖）。
  if (deps.taskSpec === undefined) {
    deps.taskSpec = REAL_TASK_SPEC
  }

  const state = { closed: false }
  const ServiceClass = createTriggerServiceClass({
    TypertRemoteService: FakeTypertRemoteService,
    createRemoteError,
  })
  const service = new ServiceClass({}, { ...deps, isClosed: () => state.closed })

  return {
    service,
    deps,
    calls,
    data,
    logger,
    authorizer,
    state,
    /**
     * 预置某 scope 的任务视图。
     *
     * @param {string | null} sessionId
     * @param {any[]} tasks
     */
    setTasks(sessionId, tasks) {
      data.tasks.set(scopeOf(sessionId), tasks)
    },
    /**
     * 预置任务详情。
     *
     * @param {string | null} sessionId
     * @param {string} taskId
     * @param {any} detail
     */
    setDetail(sessionId, taskId, detail) {
      data.details.set(detailKey(sessionId, taskId), detail)
    },
    /**
     * 预置 raw task。
     *
     * @param {string | null} sessionId
     * @param {any} task
     */
    setRawTask(sessionId, task) {
      data.rawTasks.set(rawKey(sessionId, task.taskId), task)
    },
    /**
     * 预置某 scope 的日历排点。
     *
     * @param {string | null} sessionId
     * @param {any[]} occurrences
     */
    setOccurrences(sessionId, occurrences) {
      data.occurrences.set(scopeOf(sessionId), occurrences)
    },
    /**
     * 预置某 scope 的变量（完整名 + 值）。
     *
     * @param {string | null} sessionId
     * @param {any[]} entries
     */
    setVariables(sessionId, entries) {
      data.variables.set(scopeOf(sessionId), entries)
    },
  }
}

/**
 * fake lifecycle.handleCommand：create 生成新 taskId；其余原样成功。
 *
 * @param {Record<string, any>} command
 * @param {Record<string, any>} data
 * @param {Record<string, any>} calls
 */
async function handleCommand(command, data, calls) {
  if (command.kind === 'task.create') {
    const taskId = data.nextTaskId
    // 若测试未预置详情，按 spec 生成一个最小 TaskDetailView（可无损 JSON）。
    const key = `${scopeKey(command.sessionId)}|${taskId}`
    if (!data.details.has(key)) {
      const detail = {
        taskId,
        sessionId: command.sessionId ?? null,
        available: command.spec?.available !== false,
        version: 1,
        triggerType: command.spec?.trigger?.type ?? 'after',
        triggerEvents: command.spec?.events ?? [],
        filterConfig: command.spec?.filter ?? null,
        actionConfig: null,
        delayConfig: command.spec?.delayMs === undefined
          ? null
          : { delayMs: command.spec.delayMs },
        limitConfig: null,
        state: null,
        nextAt: null,
        nextApproximate: false,
        triggerConfig: { kind: command.spec?.trigger?.type ?? 'after' },
      }
      if (typeof command.spec?.name === 'string') {
        detail.name = command.spec.name
      }
      data.details.set(key, detail)
    }
    return { task: { taskId } }
  }
  if (command.kind === 'task.delete') {
    // 与 B16 一致：不存在的任务 → StoreError('not-found')。
    if (!data.rawTasks.has(`${scopeKey(command.sessionId)}|${command.taskId}`)) {
      const error = new Error(`任务不存在: ${command.taskId}`)
      error.name = 'StoreError'
      error.code = 'not-found'
      throw error
    }
    return { taskId: command.taskId, deleted: true }
  }
  if (command.kind === 'var.set') {
    return {
      name: `${scopeKey(command.sessionId)}/${command.name}`,
      value: command.value,
    }
  }
  if (command.kind === 'kv.set') {
    const prefix = command.sessionId === null ? 'global/' : `${command.sessionId}/`
    const fullKey = command.key.includes('/')
      ? command.key
      : `${prefix}${command.key}`
    if (command.value === null) {
      data.kv.delete(fullKey)
    } else {
      data.kv.set(fullKey, { value: command.value, updatedAt: data.now })
    }
    return {
      key: fullKey.slice(fullKey.lastIndexOf('/') + 1),
      fullKey,
      value: command.value,
    }
  }
  calls.lastCommand = command
  return { taskId: command.taskId, deleted: true }
}

/** 真实工具层 TaskSpec 纯函数。 */
const REAL_TASK_SPEC = Object.freeze({ specFromTask, assertPatch, applyPatch })
