/**
 * Deterministic fixture data for client-side tests.
 *
 * Shapes follow `docs/frontend/前后端接口契约.md` §3. Timestamps are local
 * wall-clock values so calendar bucketing is timezone-independent.
 */

/** Local midnight/noon helper. */
function at(year, month, day, hour = 0, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
}

export const FIXED_NOW = at(2026, 11, 22, 9, 30)

export const SESSION_A = 'sess-alpha-0001'
export const SESSION_B = 'sess-bravo-0002'

export const TASKS = Object.freeze([
  {
    taskId: 'task-aaaaaaaa-1111',
    sessionId: SESSION_A,
    name: 'Morning report',
    available: true,
    version: 3,
    triggerType: 'cron',
    triggerEvents: [],
    filterConfig: null,
    actionConfig: 'sendPrompt("report")',
    delayConfig: null,
    limitConfig: { maxPerDay: 1, maxTotal: null },
    state: { executedToday: 1, executedTotal: 12, lastActionTime: at(2026, 11, 22, 9) },
    nextAt: at(2026, 11, 23, 9),
    nextApproximate: false,
  },
  {
    taskId: 'task-bbbbbbbb-2222',
    sessionId: SESSION_A,
    name: 'Ping service',
    available: true,
    version: 1,
    triggerType: 'periodic',
    triggerEvents: [],
    filterConfig: null,
    actionConfig: 'sendEvent("ping")',
    delayConfig: null,
    limitConfig: null,
    state: { executedToday: 3, executedTotal: 30, lastActionTime: at(2026, 11, 22, 9, 20) },
    nextAt: at(2026, 11, 22, 10),
    nextApproximate: false,
  },
  {
    taskId: 'task-cccccccc-3333',
    sessionId: null,
    name: 'Global cleanup',
    available: false,
    version: 2,
    triggerType: 'random',
    triggerEvents: [],
    filterConfig: 'true',
    actionConfig: 'sendPrompt("cleanup")',
    delayConfig: { delayMs: 5000 },
    limitConfig: { maxPerDay: null, maxTotal: 100 },
    state: { executedToday: 0, executedTotal: 7, lastActionTime: at(2026, 11, 21, 18) },
    nextAt: at(2026, 11, 22, 12),
    nextApproximate: true,
  },
  {
    taskId: 'task-dddddddd-4444',
    sessionId: SESSION_B,
    name: 'Wait for mail',
    available: true,
    version: 1,
    triggerType: 'after',
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: { delayMs: 60000 },
    limitConfig: null,
    state: { executedToday: 1, executedTotal: 1, lastActionTime: at(2026, 11, 22, 9, 10) },
    nextAt: at(2026, 11, 22, 11),
    nextApproximate: false,
  },
])

export const OCCURRENCES = Object.freeze([
  {
    taskId: 'task-aaaaaaaa-1111',
    sessionId: SESSION_A,
    name: 'Morning report',
    triggerType: 'cron',
    at: at(2026, 11, 22, 9),
    kind: 'cron',
    approximate: false,
  },
  {
    taskId: 'task-bbbbbbbb-2222',
    sessionId: SESSION_A,
    name: 'Ping service',
    triggerType: 'periodic',
    at: at(2026, 11, 22, 10),
    kind: 'periodic',
    approximate: false,
  },
  {
    taskId: 'task-bbbbbbbb-2222',
    sessionId: SESSION_A,
    name: 'Ping service',
    triggerType: 'periodic',
    at: at(2026, 11, 22, 11),
    kind: 'periodic',
    approximate: false,
  },
  {
    taskId: 'task-cccccccc-3333',
    sessionId: null,
    name: 'Global cleanup',
    triggerType: 'random',
    at: at(2026, 11, 22, 12),
    kind: 'random',
    approximate: true,
  },
  {
    taskId: 'task-aaaaaaaa-1111',
    sessionId: SESSION_A,
    name: 'Morning report',
    triggerType: 'cron',
    at: at(2026, 11, 23, 9),
    kind: 'cron',
    approximate: false,
  },
])

export const DELAYS = Object.freeze([
  {
    taskId: 'task-dddddddd-4444',
    sessionId: SESSION_B,
    name: 'Wait for mail',
    fireAt: at(2026, 11, 22, 11),
  },
  {
    taskId: 'task-cccccccc-3333',
    sessionId: null,
    name: 'Global cleanup',
    fireAt: at(2026, 11, 22, 12),
  },
])

export const NEXT_RUNS = Object.freeze([
  {
    taskId: 'task-bbbbbbbb-2222',
    sessionId: SESSION_A,
    name: 'Ping service',
    triggerType: 'periodic',
    nextAt: at(2026, 11, 22, 10),
    nextApproximate: false,
  },
  {
    taskId: 'task-dddddddd-4444',
    sessionId: SESSION_B,
    name: 'Wait for mail',
    triggerType: 'after',
    nextAt: at(2026, 11, 22, 11),
    nextApproximate: false,
  },
  {
    taskId: 'task-cccccccc-3333',
    sessionId: null,
    name: 'Global cleanup',
    triggerType: 'random',
    nextAt: at(2026, 11, 22, 12),
    nextApproximate: true,
  },
  {
    taskId: 'task-aaaaaaaa-1111',
    sessionId: SESSION_A,
    name: 'Morning report',
    triggerType: 'cron',
    nextAt: at(2026, 11, 23, 9),
    nextApproximate: false,
  },
])

export const STATS = Object.freeze({
  total: 4,
  active: 3,
  paused: 1,
  executedToday: 5,
  executedTotal: 50,
  byTriggerType: { after: 1, cron: 1, periodic: 1, random: 1 },
  sessions: 2,
})

export const DASHBOARD = Object.freeze({
  occurrences: OCCURRENCES,
  delays: DELAYS,
  nextRuns: NEXT_RUNS,
  stats: STATS,
})

export const CATALOG_SESSIONS = Object.freeze({
  items: [
    { sessionId: SESSION_A, total: 2, active: 2, nextAt: at(2026, 11, 22, 10) },
    { sessionId: SESSION_B, total: 1, active: 1, nextAt: at(2026, 11, 22, 11) },
  ],
  global: { total: 1, active: 0, nextAt: at(2026, 11, 22, 12) },
})

export const TASK_DETAIL = Object.freeze({
  ...TASKS[0],
  triggerConfig: { kind: 'cron', expression: '0 9 * * *' },
})

export const HISTORY_RECORDS = Object.freeze([
  {
    v: 1,
    pluginVersion: '0.1.0',
    time: at(2026, 11, 22, 9),
    taskId: 'task-aaaaaaaa-1111',
    result: 'executed',
    detail: {
      round: 1,
      trigger: { kind: 'task', taskId: 'task-aaaaaaaa-1111', eventName: null, triggerUtcTime: at(2026, 11, 22, 9), isDelayWake: false },
      prompts: 1,
    },
  },
  {
    v: 1,
    pluginVersion: '0.2.1',
    time: at(2026, 11, 22, 8),
    taskId: 'task-aaaaaaaa-1111',
    result: 'executed',
    simulated: true,
    detail: {
      round: 1,
      simulated: true,
      simulationId: 'sim-preview-0001',
      simulationAt: at(2026, 11, 22, 8),
      simulationRoot: {
        taskId: 'task-aaaaaaaa-1111',
        triggerType: 'periodic',
        forcedUnavailable: false,
      },
      trigger: { kind: 'task', taskId: 'task-aaaaaaaa-1111', eventName: null, triggerUtcTime: at(2026, 11, 22, 8), isDelayWake: false },
      prompts: 0,
    },
  },
  {
    v: 1,
    pluginVersion: '0.1.0',
    time: at(2026, 11, 22, 8),
    taskId: 'task-bbbbbbbb-2222',
    result: 'skipped',
    detail: {
      round: 2,
      trigger: { kind: 'task', taskId: 'task-bbbbbbbb-2222', eventName: null, triggerUtcTime: at(2026, 11, 22, 8), isDelayWake: false },
      reason: 'filter',
    },
  },
])

export const VARIABLES = Object.freeze({
  items: [
    { name: 'enabled', value: true, scope: 'session' },
    { name: 'counter', value: 3, scope: 'global' },
    { name: 'note', value: 'hello', scope: 'session' },
  ],
  sessionId: SESSION_A,
})

export const KV = Object.freeze({
  items: [
    { key: 'counter', value: 3, scope: 'global', updatedAt: 1760000000000 },
    { key: 'note', value: 'hello', scope: 'session', updatedAt: 1760000001000 },
  ],
  sessionId: SESSION_A,
})

export const POOLS = Object.freeze({
  prompts: [{ name: 'snippets', entries: 3, weightSum: 6, revision: 2 }],
  events: [{ name: 'signals', entries: 1, weightSum: 1, revision: 1 }],
  revisions: { prompts: 2, events: 1 },
})

export const POOL_VIEW = Object.freeze({
  name: 'snippets',
  revision: 2,
  weightSum: 6,
  entries: [
    { id: 'e1', value: 'first', weight: 1 },
    { id: 'e2', value: 'second', weight: 2 },
    { id: 'e3', value: 'third', weight: 3 },
  ],
})

export const SECURITY = Object.freeze({
  shellWhitelist: ['ls', 'cat'],
  webWhitelist: ['https://example.com/*'],
  fakeIpCidrs: ['198.18.0.0/15'],
  sandbox: 'unavailable',
})

export const RUNTIME_INFO = Object.freeze({
  version: '0.1.0',
  storageRoot: '/tmp/dsh-trigger',
  timeZone: 'UTC',
  maxRounds: 8,
  inboxQueueSize: 0,
  sandbox: 'unavailable',
})

/** Deep clone helper so fake callers cannot mutate fixtures. */
export function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}
