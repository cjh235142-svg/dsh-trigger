/**
 * Pure test fake for the 27-method `trigger` Remote namespace.
 *
 * Mirrors contract §3–§5 shapes and supports the two testing needs of P3:
 * - deterministic dashboard/catalog data (with scope/range filtering);
 * - one-shot error injection (`failNext`) for error-path tests.
 *
 * It never imports Host code. `calls`, `failNext`, `advance` and
 * `lastRequest` are non-enumerable so the contract test can compare the
 * enumerable method surface directly.
 */

import {
  CATALOG_SESSIONS,
  DASHBOARD,
  HISTORY_RECORDS,
  KV,
  POOL_VIEW,
  POOLS,
  RUNTIME_INFO,
  SECURITY,
  SESSION_A,
  SESSION_B,
  TASKS,
  TASK_DETAIL,
  VARIABLES,
  clone,
} from './fixtures.js'

/** Contract method order (14 reads, 13 writes). */
export const FAKE_METHODS = Object.freeze([
  'dashboard',
  'catalog',
  'catalogSessions',
  'task',
  'occurrences',
  'history',
  'variables',
  'kv',
  'pools',
  'poolView',
  'poolPreview',
  'security',
  'runtimeInfo',
  'changes',
  'createTask',
  'updateTask',
  'deleteTask',
  'setTaskAvailable',
  'runTaskNow',
  'setVariable',
  'kvSet',
  'kvDelete',
  'createPool',
  'deletePool',
  'poolEntrySet',
  'poolEntryDelete',
  'saveSecurity',
])

/**
 * @param {string} code
 * @param {string} [message]
 * @param {unknown} [details]
 */
function remoteError(code, message = '', details) {
  const error = { code, message, isDSHRemoteError: true }
  if (details !== undefined) error.details = details
  return error
}

function emptyDashboard() {
  return {
    occurrences: [],
    delays: [],
    nextRuns: [],
    stats: {
      total: 0,
      active: 0,
      paused: 0,
      executedToday: 0,
      executedTotal: 0,
      byTriggerType: {},
      sessions: 0,
    },
  }
}

/**
 * @param {{ empty?: boolean, revision?: number }} [options]
 */
export function createFakeRemote(options = {}) {
  const empty = options.empty === true
  const calls = []
  /** @type {Array<{ code: string, message: string, details?: unknown, method?: string }>} */
  const failures = []
  const state = {
    revision: Number.isSafeInteger(options.revision) ? options.revision : 0,
    detail: clone(TASK_DETAIL),
    poolView: clone(POOL_VIEW),
    security: clone(SECURITY),
  }

  function record(method, request) {
    calls.push({ method, request })
  }

  function maybeFail(method) {
    const index = failures.findIndex((failure) => failure.method === undefined || failure.method === method)
    if (index === -1) return
    const [failure] = failures.splice(index, 1)
    throw remoteError(failure.code, failure.message, failure.details)
  }

  function bump() {
    state.revision += 1
    return state.revision
  }

  function scopeMatches(request, sessionId) {
    const scope = request?.scope ?? 'session'
    if (scope === 'global') return true
    return sessionId === null || sessionId === request?.sessionId
  }

  function rangeOf(request) {
    const from = typeof request?.from === 'number' ? request.from : Number.MIN_SAFE_INTEGER
    const to = typeof request?.to === 'number' ? request.to : Number.MAX_SAFE_INTEGER
    return { from, to }
  }

  const methods = {
    async dashboard(request = {}) {
      record('dashboard', request)
      maybeFail('dashboard')
      if (empty) return emptyDashboard()
      const { from, to } = rangeOf(request)
      const limit = Number.isSafeInteger(request.limit) && request.limit >= 0
        ? Math.min(request.limit, 200)
        : 20
      const source = DASHBOARD
      return {
        occurrences: clone(
          source.occurrences.filter(
            (item) => item.at >= from && item.at <= to && scopeMatches(request, item.sessionId),
          ),
        ).slice(0, 2000),
        delays: clone(
          source.delays.filter((item) => scopeMatches(request, item.sessionId)),
        ).slice(0, limit),
        nextRuns: clone(
          source.nextRuns.filter((item) => scopeMatches(request, item.sessionId)),
        ).slice(0, limit),
        stats: {
          ...clone(source.stats),
          sessions: (request?.scope ?? 'session') === 'global' ? 2 : 1,
        },
      }
    },

    async catalog(request = {}) {
      record('catalog', request)
      maybeFail('catalog')
      if (empty) return { items: [] }
      const scope = request?.scope ?? 'session'
      const includeGlobal = request?.includeGlobal !== false
      const items = TASKS.filter((task) => {
        if (scope === 'global') return true
        if (task.sessionId === request?.sessionId) return true
        return includeGlobal && task.sessionId === null
      })
      return { items: clone(items) }
    },

    async catalogSessions(request = {}) {
      record('catalogSessions', request)
      maybeFail('catalogSessions')
      return empty ? { items: [], global: { total: 0, active: 0, nextAt: null } } : clone(CATALOG_SESSIONS)
    },

    async task(request = {}) {
      record('task', request)
      maybeFail('task')
      if (empty) throw remoteError('trigger/not-found', 'task not found')
      const taskId = request?.taskId
      const source = TASKS.find((task) => task.taskId === taskId)
      if (source === undefined) throw remoteError('trigger/not-found', `task not found: ${taskId}`)
      return clone({
        ...source,
        triggerConfig: state.detail.taskId === taskId ? state.detail.triggerConfig : {},
      })
    },

    async occurrences(request = {}) {
      record('occurrences', request)
      maybeFail('occurrences')
      if (empty) return { items: [] }
      const { from, to } = rangeOf(request)
      const taskIds = Array.isArray(request.taskIds) ? new Set(request.taskIds) : null
      const includeGlobal = request.includeGlobal === true
      const scope = request?.scope ?? 'session'
      const items = DASHBOARD.occurrences.filter((item) => {
        if (item.at < from || item.at > to) return false
        if (scope === 'session' && !includeGlobal && item.sessionId !== request?.sessionId) return false
        if (scope === 'session' && includeGlobal && item.sessionId !== null && item.sessionId !== request?.sessionId) return false
        if (taskIds !== null && !taskIds.has(item.taskId)) return false
        return true
      })
      return { items: clone(items) }
    },

    async history(request = {}) {
      record('history', request)
      maybeFail('history')
      if (empty) return { records: [], hasMore: false }
      const limit = Number.isSafeInteger(request.limit) && request.limit > 0 ? request.limit : 50
      const offset = Number.isSafeInteger(request.offset) && request.offset >= 0 ? request.offset : 0
      const filtered = HISTORY_RECORDS.filter((recordItem) => {
        if (request.taskId !== undefined && recordItem.taskId !== request.taskId) return false
        if (request.result !== undefined && recordItem.result !== request.result) return false
        if (
          request.simulated !== undefined
          && (recordItem.simulated === true) !== request.simulated
        ) {
          return false
        }
        if (request.from !== undefined && recordItem.time < request.from) return false
        if (request.to !== undefined && recordItem.time > request.to) return false
        return true
      })
      return {
        records: clone(filtered.slice(offset, offset + limit)),
        hasMore: offset + limit < filtered.length,
      }
    },

    async variables(request = {}) {
      record('variables', request)
      maybeFail('variables')
      if (empty) {
        return { items: [], sessionId: request?.scope === 'global' ? null : (request?.sessionId ?? null) }
      }
      const prefix = typeof request?.prefix === 'string' ? request.prefix : ''
      return {
        items: clone(VARIABLES.items.filter((item) => item.name.startsWith(prefix))),
        sessionId: request?.scope === 'global' ? null : (request?.sessionId ?? SESSION_A),
      }
    },

    async kv(request = {}) {
      record('kv', request)
      maybeFail('kv')
      if (empty) {
        return { items: [], sessionId: request?.scope === 'global' ? null : (request?.sessionId ?? null) }
      }
      const prefix = typeof request?.prefix === 'string' ? request.prefix : ''
      return {
        items: clone(KV.items.filter((item) => item.key.startsWith(prefix))),
        sessionId: request?.scope === 'global' ? null : (request?.sessionId ?? SESSION_A),
      }
    },

    async pools(request = {}) {
      record('pools', request)
      maybeFail('pools')
      return empty ? { prompts: [], events: [], revisions: { prompts: 0, events: 0 } } : clone(POOLS)
    },

    async poolView(request = {}) {
      record('poolView', request)
      maybeFail('poolView')
      if (empty || request?.name !== state.poolView.name) {
        throw remoteError('trigger/not-found', `pool not found: ${request?.name}`)
      }
      return clone(state.poolView)
    },

    async poolPreview(request = {}) {
      record('poolPreview', request)
      maybeFail('poolPreview')
      if (empty || request?.name !== state.poolView.name) {
        throw remoteError('trigger/not-found', `pool not found: ${request?.name}`)
      }
      const count = Number.isSafeInteger(request.count) && request.count > 0
        ? Math.min(request.count, 20)
        : 1
      return { entries: clone(state.poolView.entries.slice(0, count)) }
    },

    async security(request = {}) {
      record('security', request)
      maybeFail('security')
      return empty
        ? { shellWhitelist: [], webWhitelist: [], fakeIpCidrs: [], sandbox: 'unavailable' }
        : clone(state.security)
    },

    async runtimeInfo(request = {}) {
      record('runtimeInfo', request)
      maybeFail('runtimeInfo')
      return empty
        ? {
            version: '0.0.0',
            storageRoot: '',
            timeZone: null,
            maxRounds: 0,
            inboxQueueSize: 0,
            sandbox: 'unavailable',
          }
        : clone(RUNTIME_INFO)
    },

    async changes(request = {}) {
      record('changes', request)
      maybeFail('changes')
      const since = Number.isSafeInteger(request?.since) ? request.since : 0
      return { revision: state.revision, changed: since !== state.revision }
    },

    async createTask(request = {}) {
      record('createTask', request)
      maybeFail('createTask')
      const spec = request?.spec ?? {}
      const task = {
        ...clone(state.detail),
        taskId: 'task-new-0001',
        sessionId: request?.scope === 'global' ? null : (request?.sessionId ?? SESSION_A),
        name: spec.name ?? null,
        available: spec.available !== false,
        version: 1,
        triggerType: spec.trigger?.type ?? 'after',
        nextAt: null,
      }
      state.detail = clone(task)
      bump()
      return { task: clone(task) }
    },

    async updateTask(request = {}) {
      record('updateTask', request)
      maybeFail('updateTask')
      stableOrThrow();
      const patch = request?.patch ?? {}
      const task = {
        ...clone(state.detail),
        ...('name' in patch ? { name: patch.name } : {}),
        ...('available' in patch ? { available: patch.available } : {}),
        ...('trigger' in patch ? { triggerType: patch.trigger?.type ?? state.detail.triggerType } : {}),
        version: state.detail.version + 1,
      }
      state.detail = clone(task)
      bump()
      return { task: clone(task) }
    },

    async deleteTask(request = {}) {
      record('deleteTask', request)
      maybeFail('deleteTask')
      stableOrThrow();
      bump()
      return { taskId: request?.taskId, deleted: true }
    },

    async setTaskAvailable(request = {}) {
      record('setTaskAvailable', request)
      maybeFail('setTaskAvailable')
      stableOrThrow();
      const task = {
        ...clone(state.detail),
        available: request?.available === true,
        version: state.detail.version + 1,
      }
      state.detail = clone(task)
      bump()
      return { task: clone(task) }
    },

    async runTaskNow(request = {}) {
      record('runTaskNow', request)
      maybeFail('runTaskNow')
      stableOrThrow();
      bump()
      return { queued: true, taskId: request?.taskId }
    },

    async setVariable(request = {}) {
      record('setVariable', request)
      maybeFail('setVariable')
      bump()
      const rawName = typeof request?.name === 'string' ? request.name : ''
      const name = rawName.includes('/') ? rawName.slice(rawName.indexOf('/') + 1) : rawName
      return { name, value: request?.value ?? null }
    },

    async kvSet(request = {}) {
      record('kvSet', request)
      maybeFail('kvSet')
      bump()
      const raw = typeof request?.key === 'string' ? request.key : ''
      const key = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw
      const prefix = raw.includes('/')
        ? raw.slice(0, raw.lastIndexOf('/'))
        : (request?.scope === 'global' ? 'global' : (request?.sessionId ?? SESSION_A))
      return { key, fullKey: `${prefix}/${key}`, value: request?.value ?? null }
    },

    async kvDelete(request = {}) {
      record('kvDelete', request)
      maybeFail('kvDelete')
      bump()
      const key = typeof request?.key === 'string' ? request.key : ''
      const prefix = request?.scope === 'global' ? 'global' : (request?.sessionId ?? SESSION_A)
      return { key, fullKey: `${prefix}/${key}`, deleted: true }
    },

    async createPool(request = {}) {
      record('createPool', request)
      maybeFail('createPool')
      bump()
      return { kind: request?.kind, name: request?.name }
    },

    async deletePool(request = {}) {
      record('deletePool', request)
      maybeFail('deletePool')
      bump()
      return { kind: request?.kind, name: request?.name, deleted: true }
    },

    async poolEntrySet(request = {}) {
      record('poolEntrySet', request)
      maybeFail('poolEntrySet')
      bump()
      return {
        entry: {
          id: request?.id ?? 'entry-new',
          value: request?.value ?? '',
          weight: Number.isSafeInteger(request?.weight) ? request.weight : 1,
        },
      }
    },

    async poolEntryDelete(request = {}) {
      record('poolEntryDelete', request)
      maybeFail('poolEntryDelete')
      bump()
      return { deleted: true, id: request?.id }
    },

    async saveSecurity(request = {}) {
      record('saveSecurity', request)
      maybeFail('saveSecurity')
      const patch = request?.patch ?? {}
      state.security = {
        ...state.security,
        ...(Array.isArray(patch.shellWhitelist) ? { shellWhitelist: [...patch.shellWhitelist] } : {}),
        ...(Array.isArray(patch.webWhitelist) ? { webWhitelist: [...patch.webWhitelist] } : {}),
        ...(Array.isArray(patch.fakeIpCidrs) ? { fakeIpCidrs: [...patch.fakeIpCidrs] } : {}),
      }
      bump()
      return {
        policy: {
          shellWhitelist: [...state.security.shellWhitelist],
          webWhitelist: [...state.security.webWhitelist],
          fakeIpCidrs: [...state.security.fakeIpCidrs],
        },
        sandbox: state.security.sandbox,
      }
    },
  }

  function stableOrThrow() {
    if (empty) throw remoteError('trigger/not-found', 'task not found')
  }

  const fake = {}
  for (const method of FAKE_METHODS) fake[method] = methods[method]

  Object.defineProperties(fake, {
    calls: { value: calls, enumerable: false },
    failNext: {
      enumerable: false,
      value(code, failureOptions = {}) {
        failures.push({
          code,
          message: failureOptions.message ?? code,
          details: failureOptions.details,
          method: failureOptions.method,
        })
        return fake
      },
    },
    advance: {
      enumerable: false,
      value(by = 1) {
        state.revision += by
        return state.revision
      },
    },
    getRevision: { value: () => state.revision, enumerable: false },
    lastRequest: {
      enumerable: false,
      value(method) {
        for (let index = calls.length - 1; index >= 0; index -= 1) {
          if (calls[index].method === method) return calls[index].request
        }
        return undefined
      },
    },
  })

  return fake
}
