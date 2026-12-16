/**
 * B20 只读视图组装（P2 §5）。
 *
 * 只读快照：除 `history` 会 `runStore.openScope`（建目录并触发 B06 保留清理）外，
 * 其余视图只读内存、不 openScope、不写盘、不 await 落盘：
 * - dashboard/catalog/catalogSessions/task/occurrences ← B16 查询；
 * - history ← B06；variables ← B09；pools ← B07；security ← B03；changes ← B19 revision。
 *
 * 参数非法一律抛 StoreError('invalid-input')，由 service 的 `mapError` 翻译成
 * `trigger/*`；视图本身不构造 RemoteError。
 *
 * 所有返回值必须无损 JSON（无 undefined）：缺省字段用 null 而不是省略/undefined。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import {
  MAX_OCCURRENCE_SPAN_MS,
  OCCURRENCE_TOTAL_LIMIT,
} from '../lifecycle/query.js'
import {
  RUN_RESULTS,
  invalidInput,
  optionalSafeInteger,
  requireRequest,
  requireSafeInteger,
  requirePoolKind,
} from './errors.js'

/** dashboard 的 delays/nextRuns 条数上限（避免无界返回）。 */
export const DASHBOARD_LIMIT_MAX = 200

/** 默认 dashboard 条数。 */
export const DASHBOARD_LIMIT_DEFAULT = 20

/** poolPreview 的 count 上限（P2 §4.1）。 */
export const POOL_PREVIEW_LIMIT_MAX = 20

/**
 * @param {number | null} a
 * @param {number | null} b
 * @returns {number}
 */
function minNextAt(a, b) {
  if (a === null) {
    return b
  }
  if (b === null) {
    return a
  }
  return a < b ? a : b
}

/**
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
 * nextAt 升序；同值按 taskId（null 不参与排序时调用方已过滤）。
 *
 * @param {{ nextAt: number, taskId: string }} a
 * @param {{ nextAt: number, taskId: string }} b
 * @returns {number}
 */
function compareNextAt(a, b) {
  if (a.nextAt !== b.nextAt) {
    return a.nextAt - b.nextAt
  }
  return a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function stateNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/**
 * 创建只读视图集合。
 *
 * @param {{
 *   lifecycle: object,
 *   taskStorage: object,
 *   runStore: object,
 *   poolStore: object,
 *   keyStore: { openScope: Function, getScope: Function },
 *   security: object,
 *   changes: { revision: number },
 *   config: object,
 *   pluginVersion: string,
 *   clock: { now: () => number },
 *   timeZone?: string,
 * }} deps
 */
export function createViews(deps) {
  const { lifecycle, taskStorage, runStore, poolStore, keyStore, security, changes, config } = deps

  /**
   * from/to：安全整数、from <= to、跨度 <= 62 天（沿用 B16）。
   *
   * @param {Record<string, unknown>} request
   * @returns {{ from: number, to: number }}
   */
  function resolveRange(request) {
    const from = requireSafeInteger(request.from, 'from')
    const to = requireSafeInteger(request.to, 'to')
    if (from > to) {
      throw invalidInput('from 不能大于 to')
    }
    if (to - from > MAX_OCCURRENCE_SPAN_MS) {
      throw invalidInput('查询跨度不能超过 62 天')
    }
    return { from, to }
  }

  /**
   * dashboard 的 limit：默认 20，clamp 到 0..200。
   *
   * @param {unknown} value
   * @returns {number}
   */
  function resolveDashboardLimit(value) {
    if (value === undefined || value === null) {
      return DASHBOARD_LIMIT_DEFAULT
    }
    if (!Number.isSafeInteger(value) || value < 0) {
      throw invalidInput('limit 必须是 >= 0 的安全整数')
    }
    return Math.min(value, DASHBOARD_LIMIT_MAX)
  }

  /**
   * 看板目标 scope：P9 起看板只统计当前 scope 自身（session = 该会话，global = 仅全局任务）。
   * session 与会话列表的合并统计由 `catalogSessions`/前端汇总页负责，不再混入看板。
   *
   * @param {{ kind: 'session' | 'global', sessionId: string | null }} scope
   * @returns {(string | null)[]}
   */
  function dashboardScopes(scope) {
    return scope.kind === 'global' ? [null] : [scope.sessionId]
  }

  /**
   * 汇总看板（P2 §5.1；P9 起精确 scope，不再跨 scope 聚合）。
   *
   * @param {{ scope: { kind: 'session' | 'global', sessionId: string | null }, request: Record<string, unknown> }} input
   */
  function dashboard({ scope, request }) {
    const { from, to } = resolveRange(request)
    const limit = resolveDashboardLimit(request.limit)
    const scopes = dashboardScopes(scope)

    /** @type {import('../contracts/index.js').Occurrence[]} */
    const occurrences = []
    /** @type {import('../contracts/index.js').TaskViewWithNextAt[]} */
    const tasks = []
    const seen = new Set()

    for (const sessionId of scopes) {
      occurrences.push(
        ...lifecycle.occurrences({ sessionId, includeGlobal: false, from, to }),
      )
      for (const task of lifecycle.listTasks({ sessionId, includeGlobal: false })) {
        if (seen.has(task.taskId)) {
          continue
        }
        seen.add(task.taskId)
        tasks.push(task)
      }
    }

    const sortedOccurrences = occurrences
      .sort(compareOccurrences)
      .slice(0, OCCURRENCE_TOTAL_LIMIT)

    const scheduled = tasks.filter((task) => task.nextAt !== null)
    const delays = scheduled
      .filter((task) => task.triggerType === 'after')
      .sort(compareNextAt)
      .slice(0, limit)
      .map((task) => ({
        taskId: task.taskId,
        sessionId: task.sessionId ?? null,
        name: typeof task.name === 'string' ? task.name : null,
        fireAt: task.nextAt,
      }))

    const nextRuns = scheduled
      .sort(compareNextAt)
      .slice(0, limit)
      .map((task) => ({
        taskId: task.taskId,
        sessionId: task.sessionId ?? null,
        name: typeof task.name === 'string' ? task.name : null,
        triggerType: task.triggerType,
        nextAt: task.nextAt,
        nextApproximate: task.nextApproximate === true,
      }))

    let active = 0
    let executedToday = 0
    let executedTotal = 0
    /** @type {Map<string, number>} */
    const typeCounts = new Map()

    for (const task of tasks) {
      if (task.available) {
        active += 1
      }
      const state = task.state
      executedToday += stateNumber(state?.executedToday)
      executedTotal += stateNumber(state?.executedTotal)
      typeCounts.set(task.triggerType, (typeCounts.get(task.triggerType) ?? 0) + 1)
    }

    const total = tasks.length
    // `sessions` 仍保留为“已加载会话数”统计（P9 页面不用它；汇总页后续可能用）：
    // session scope 恒为 1；global scope = listSessions().length（含零任务会话）。
    const loadedSessions = taskStorage.listSessions()
    const sessionCount = scope.kind === 'global'
      ? (Array.isArray(loadedSessions) ? loadedSessions.length : 0)
      : 1
    const stats = {
      total,
      active,
      paused: total - active,
      executedToday,
      executedTotal,
      byTriggerType: Object.fromEntries(
        [...typeCounts.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      ),
      sessions: sessionCount,
    }

    return {
      occurrences: sortedOccurrences,
      delays,
      nextRuns,
      stats,
    }
  }

  /**
   * 任务目录（P2 §5.2）。
   *
   * @param {{ scope: { kind: 'session' | 'global', sessionId: string | null }, request: Record<string, unknown> }} input
   */
  function catalog({ scope, request }) {
    const includeGlobal = request.includeGlobal
    if (includeGlobal !== undefined && typeof includeGlobal !== 'boolean') {
      throw invalidInput('includeGlobal 必须是 boolean 或省略')
    }
    if (scope.kind === 'global') {
      return { items: lifecycle.listTasks({ sessionId: null }) }
    }
    return {
      items: lifecycle.listTasks({
        sessionId: scope.sessionId,
        includeGlobal: includeGlobal !== false,
      }),
    }
  }

  /**
   * 会话摘要（P2 §5.2）：不返回会话标题（Remote 无宿主会话信息）。
   *
   * @param {import('../contracts/index.js').TaskViewWithNextAt[]} items
   */
  function summarizeTasks(items) {
    let active = 0
    /** @type {number | null} */
    let nextAt = null
    for (const task of items) {
      if (task.available) {
        active += 1
      }
      if (task.nextAt !== null) {
        nextAt = minNextAt(nextAt, task.nextAt)
      }
    }
    return { total: items.length, active, nextAt }
  }

  /** 全局看板的会话选择摘要。 */
  function catalogSessions() {
    const sessions = taskStorage.listSessions()
    const sorted = Array.isArray(sessions) ? [...sessions].sort() : []
    const items = sorted.map((sessionId) => ({
      sessionId,
      ...summarizeTasks(lifecycle.listTasks({ sessionId, includeGlobal: false })),
    }))
    return {
      items,
      global: summarizeTasks(lifecycle.listTasks({ sessionId: null })),
    }
  }

  /**
   * 任务详情；不存在返回 null（service 转 not-found）。
   *
   * @param {{ scope: { kind: 'session' | 'global', sessionId: string | null }, request: Record<string, unknown> }} input
   */
  function task({ scope, request }) {
    const taskId = request.taskId
    if (typeof taskId !== 'string' || taskId.trim() === '') {
      throw invalidInput('taskId 必须是非空字符串')
    }
    return lifecycle.taskDetail({ sessionId: scope.sessionId, taskId })
  }

  /** 日历排点（`includeGlobal:true` 时 session scope 合并全局排点）。 */
  function occurrences({ scope, request }) {
    const { from, to } = resolveRange(request)
    const includeGlobal = request.includeGlobal
    if (includeGlobal !== undefined && includeGlobal !== null && typeof includeGlobal !== 'boolean') {
      throw invalidInput('includeGlobal 必须是 boolean 或省略')
    }
    const taskIds = request.taskIds
    if (
      taskIds !== undefined
      && taskIds !== null
      && !(Array.isArray(taskIds) && taskIds.every((id) => typeof id === 'string' && id !== ''))
    ) {
      throw invalidInput('taskIds 必须是非空字符串数组或省略')
    }
    const items = lifecycle.occurrences({
      sessionId: scope.sessionId,
      includeGlobal: includeGlobal === true,
      from,
      to,
      ...(taskIds === undefined || taskIds === null ? {} : { taskIds }),
    })
    return { items }
  }

  /** 执行记录（B06 read 原样 + hasMore）。 */
  async function history({ scope, request }) {
    const result = request.result
    if (result !== undefined && result !== null && !RUN_RESULTS.includes(result)) {
      throw invalidInput(`result 只允许 ${RUN_RESULTS.join('/')}`)
    }
    const simulated = request.simulated
    if (simulated !== undefined && simulated !== null && typeof simulated !== 'boolean') {
      throw invalidInput('simulated 必须是布尔值或省略')
    }
    const options = {}
    if (request.taskId !== undefined && request.taskId !== null) {
      if (typeof request.taskId !== 'string' || request.taskId.trim() === '') {
        throw invalidInput('taskId 必须是非空字符串或省略')
      }
      options.taskId = request.taskId
    }
    if (result !== undefined && result !== null) {
      options.result = result
    }
    if (simulated !== undefined && simulated !== null) {
      options.simulated = simulated
    }
    const from = optionalSafeInteger(request.from, 'from')
    const to = optionalSafeInteger(request.to, 'to')
    if (from !== undefined) {
      options.from = from
    }
    if (to !== undefined) {
      options.to = to
    }
    if (request.limit !== undefined && request.limit !== null) {
      options.limit = requireSafeInteger(request.limit, 'limit', { min: 1 })
    }
    if (request.offset !== undefined && request.offset !== null) {
      options.offset = requireSafeInteger(request.offset, 'offset', { min: 0 })
    }

    const scopeRuns = await runStore.openScope(scope.sessionId)
    const page = await scopeRuns.read(options)
    return { records: page.records, hasMore: page.hasMore === true }
  }

  /** 变量视图：session 时合并 global（session 优先），name 为裸名。 */
  function variables({ scope, request }) {
    const prefix = request.prefix
    if (prefix !== undefined && prefix !== null && typeof prefix !== 'string') {
      throw invalidInput('prefix 必须是字符串或省略')
    }
    const sessionId = scope.kind === 'global' ? null : scope.sessionId
    const entries = taskStorage.getVarIterator(sessionId)
    // 同名去重：session 覆盖 global（B09 的正常输出已合并，这里对"只读视图"再做一层防御）。
    /** @type {Map<string, { name: string, value: unknown, scope: 'session' | 'global' }>} */
    const merged = new Map()
    for (const entry of entries) {
      const slash = entry.name.indexOf('/')
      if (slash <= 0 || slash === entry.name.length - 1) {
        continue
      }
      const name = entry.name.slice(slash + 1)
      if (typeof prefix === 'string' && prefix !== '' && !name.startsWith(prefix)) {
        continue
      }
      const itemScope = entry.name.slice(0, slash) === 'global' ? 'global' : 'session'
      const existing = merged.get(name)
      if (existing === undefined || itemScope === 'session') {
        merged.set(name, { name, value: entry.value, scope: itemScope })
      }
    }
    const items = [...merged.values()]
    items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return { items, sessionId }
  }

  /** 池摘要。 */
  function poolSummary(kind, name) {
    const pool = poolStore.getPool(kind, name)
    return {
      name,
      entries: pool.entries.length,
      weightSum: pool.weightSum,
      revision: pool.revision,
    }
  }

  /**
   * KV 视图：session 时合并 global（session 优先），key 为裸 key。
   *
   * 与 variables 视图不同：KV 是持久数据，会话作用域重启后尚未加载时内存为空，
   * 所以这里必须 `openScope` 才能看到磁盘内容（只读；可能触发低频 compaction）。
   *
   * @param {{ kind: 'session' | 'global', sessionId: string | null }} scope
   * @param {Record<string, unknown>} request
   * @returns {Promise<{ items: object[], sessionId: string | null }>}
   */
  async function kv({ scope, request }) {
    const prefix = request.prefix
    if (prefix !== undefined && prefix !== null && typeof prefix !== 'string') {
      throw invalidInput('prefix 必须是字符串或省略')
    }
    const sessionId = scope.kind === 'global' ? null : scope.sessionId
    await keyStore.openScope(sessionId)
    if (sessionId !== null) {
      await keyStore.openScope(null)
    }
    /** @type {Map<string, { key: string, scope: 'global' | 'session', value: unknown, updatedAt: number | null }>} */
    const merged = new Map()
    const scopes = sessionId === null ? [null] : [null, sessionId]
    for (const scopeId of scopes) {
      const keyScope = keyStore.getScope(scopeId)
      if (keyScope === undefined || keyScope === null) {
        continue
      }
      for (const item of keyScope.list()) {
        merged.set(item.key, {
          key: item.key,
          scope: scopeId === null ? 'global' : 'session',
          value: item.value,
          updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : null,
        })
      }
    }
    const items = [...merged.values()]
      .filter((item) => typeof prefix !== 'string' || prefix === '' || item.key.startsWith(prefix))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    return { items, sessionId }
  }

  /** 池列表 + 两种 kind 的 store revision。 */
  function pools() {
    return {
      prompts: poolStore.listPools('prompt').map((name) => poolSummary('prompt', name)),
      events: poolStore.listPools('event').map((name) => poolSummary('event', name)),
      revisions: {
        prompts: poolStore.getRevision('prompt'),
        events: poolStore.getRevision('event'),
      },
    }
  }

  /** 单池视图；不存在 → not-found。 */
  function poolView(request) {
    const kind = requirePoolKind(request.kind)
    const name = request.name
    if (typeof name !== 'string' || name.trim() === '') {
      throw invalidInput('name 必须是非空字符串')
    }
    const pool = poolStore.getPool(kind, name)
    if (pool === undefined || pool === null) {
      throw new StoreError(ERROR_CODE.NOT_FOUND, `池不存在: ${kind}/${name}`)
    }
    return {
      name: pool.name,
      revision: pool.revision,
      weightSum: pool.weightSum,
      entries: pool.entries.map((entry) => ({ ...entry })),
    }
  }

  /** 加权抽样预览（只读）；count 默认 1，clamp 1..20。 */
  function poolPreview(request) {
    const kind = requirePoolKind(request.kind)
    const name = request.name
    if (typeof name !== 'string' || name.trim() === '') {
      throw invalidInput('name 必须是非空字符串')
    }
    let count = 1
    if (request.count !== undefined && request.count !== null) {
      count = requireSafeInteger(request.count, 'count')
      count = Math.min(POOL_PREVIEW_LIMIT_MAX, Math.max(1, count))
    }
    const pool = poolStore.getPool(kind, name)
    if (pool === undefined || pool === null) {
      throw new StoreError(ERROR_CODE.NOT_FOUND, `池不存在: ${kind}/${name}`)
    }
    return { entries: poolStore.draw(kind, name, count).map((entry) => ({ ...entry })) }
  }

  /** 安全策略快照（深拷贝数组）。 */
  function securityView() {
    const policy = security.getPolicy()
    return {
      shellWhitelist: [...(policy?.shellWhitelist ?? [])],
      webWhitelist: [...(policy?.webWhitelist ?? [])],
      fakeIpCidrs: [...(policy?.fakeIpCidrs ?? [])],
      sandbox: security.getSandboxStatus(),
    }
  }

  /** 设置页诊断：只读 config，不暴露 timer/inbox 内部水位。 */
  function runtimeInfo() {
    const timeZone = deps.timeZone ?? config.timeZone ?? '(host)'
    return {
      version: deps.pluginVersion,
      storageRoot: config.root,
      timeZone,
      maxRounds: config.maxRounds,
      inboxQueueSize: config.inboxQueueSize,
      sandbox: security.getSandboxStatus(),
    }
  }

  /** revision 轮询（P2 §5.5 / D-P2-3）。 */
  function changesView(request) {
    const since = request.since === undefined || request.since === null
      ? 0
      : requireSafeInteger(request.since, 'since', { min: 0 })
    const revision = changes.revision
    if (!Number.isSafeInteger(revision) || revision < 0) {
      throw new StoreError(ERROR_CODE.INTERNAL, 'ui-api: changes.revision 非法')
    }
    return { revision, changed: since !== revision }
  }

  return {
    dashboard,
    catalog,
    catalogSessions,
    task,
    occurrences,
    history,
    variables,
    kv,
    pools,
    poolView,
    poolPreview,
    security: securityView,
    runtimeInfo,
    changes: changesView,
    resolveRange,
  }
}

/**
 * 供 service 复用的请求形状校验（`{}` / plain object）。
 *
 * @param {unknown} request
 * @returns {Record<string, unknown>}
 */
export function normalizeRequest(request) {
  return requireRequest(request)
}
