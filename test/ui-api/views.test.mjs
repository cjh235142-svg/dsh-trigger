/**
 * P2 §8-4：B20 只读视图（dashboard/catalog/catalogSessions/task/occurrences/
 * history/variables/pools/poolView/poolPreview/security/runtimeInfo/changes）。
 *
 * 只读方法也经 B17 动作规则（内置规则全部 allow），所以夹具里注册了内置规则。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { DASHBOARD_LIMIT_MAX, POOL_PREVIEW_LIMIT_MAX } from '../../src/ui-api/views.js'
import { ACTION } from '../../src/ui-api/action-rules.js'
import { MAX_OCCURRENCE_SPAN_MS } from '../../src/lifecycle/query.js'
import {
  T0,
  makeOccurrence,
  makeServiceHarness,
  makeTaskView,
} from './helpers.mjs'

/** 断言 RemoteError code。 */
async function assertCode(fn, code) {
  await assert.rejects(fn, (error) => {
    assert.equal(error.name, 'RemoteError')
    assert.equal(error.code, code)
    return true
  })
}

/** 深度检查无 undefined（无损 JSON 的显式子集）。 */
function assertNoUndefined(value, path = 'result') {
  if (value === null || typeof value !== 'object') {
    assert.notEqual(value, undefined, `${path} 不应是 undefined`)
    return
  }
  for (const [key, child] of Object.entries(value)) {
    assert.notEqual(child, undefined, `${path}.${key} 不应是 undefined`)
    assertNoUndefined(child, `${path}.${key}`)
  }
}

/** 断言 JSON 往返无损。 */
function assertLossless(value) {
  assert.deepEqual(JSON.parse(JSON.stringify(value)), value)
  assertNoUndefined(value)
}

/**
 * 构造 dashboard 夹具：session 有 1 条 after；global 有 cron + event。
 */
function makeDashboardHarness() {
  const h = makeServiceHarness()
  h.setTasks('sess-1', [
    makeTaskView({
      taskId: 'task-session-after',
      sessionId: 'sess-1',
      name: '喝水',
      triggerType: 'after',
      nextAt: T0 + 30_000,
      state: { executedToday: 2, executedTotal: 5, lastActionTime: T0 - 1_000 },
    }),
  ])
  h.setTasks(null, [
    makeTaskView({
      taskId: 'task-global-cron',
      sessionId: null,
      name: '日报',
      triggerType: 'cron',
      nextAt: T0 + 10_000,
      state: { executedToday: 1, executedTotal: 9, lastActionTime: null },
    }),
    makeTaskView({
      taskId: 'task-global-event',
      sessionId: null,
      name: '事件任务',
      triggerType: 'event',
      nextAt: null,
      available: false,
      nextApproximate: false,
    }),
  ])
  h.setOccurrences('sess-1', [
    makeOccurrence({ taskId: 'task-session-after', sessionId: 'sess-1', at: T0 + 30_000 }),
  ])
  h.setOccurrences(null, [
    makeOccurrence({
      taskId: 'task-global-cron',
      sessionId: null,
      triggerType: 'cron',
      kind: 'cron',
      at: T0 + 10_000,
    }),
    makeOccurrence({
      taskId: 'task-global-cron',
      sessionId: null,
      triggerType: 'cron',
      kind: 'cron',
      at: T0 + 20_000,
    }),
  ])
  return h
}

test('dashboard(session): 只统计本会话（P9 精确 scope，不合并 global）', async () => {
  const h = makeDashboardHarness()
  const from = T0
  const to = T0 + 3_600_000
  const result = await h.service.dashboard({ scope: 'session', sessionId: 'sess-1', from, to, limit: 5 })

  assert.deepEqual(
    h.calls.occurrences.map((options) => options.sessionId),
    ['sess-1'],
  )
  const [occurrencesCall] = h.calls.occurrences
  assert.equal(occurrencesCall.includeGlobal, false)
  assert.equal(occurrencesCall.from, from)
  assert.equal(occurrencesCall.to, to)

  assert.deepEqual(
    result.occurrences.map((occurrence) => [occurrence.taskId, occurrence.at]),
    [['task-session-after', T0 + 30_000]],
  )
  assert.deepEqual(result.delays, [
    { taskId: 'task-session-after', sessionId: 'sess-1', name: '喝水', fireAt: T0 + 30_000 },
  ])
  assert.deepEqual(
    result.nextRuns.map((item) => [item.taskId, item.nextAt, item.nextApproximate]),
    [['task-session-after', T0 + 30_000, false]],
  )
  assert.deepEqual(result.stats, {
    total: 1,
    active: 1,
    paused: 0,
    executedToday: 2,
    executedTotal: 5,
    byTriggerType: { after: 1 },
    sessions: 1,
  })
  assertLossless(result)
})

test('dashboard(global): 只统计全局任务（P9 精确 scope，不聚合会话）', async () => {
  const h = makeDashboardHarness()
  h.data.sessions = ['sess-2', 'sess-1']
  h.setTasks('sess-2', [
    makeTaskView({
      taskId: 'task-session-2',
      sessionId: 'sess-2',
      name: '会话二任务',
      triggerType: 'periodic',
      nextAt: T0 + 5_000,
      nextApproximate: true,
    }),
  ])
  h.setOccurrences('sess-2', [
    makeOccurrence({ taskId: 'task-session-2', sessionId: 'sess-2', at: T0 + 5_000, kind: 'periodic', triggerType: 'periodic', approximate: true }),
  ])

  const result = await h.service.dashboard({
    scope: 'global',
    from: T0,
    to: T0 + 3_600_000,
  })

  assert.deepEqual(
    h.calls.listTasks.map((options) => options.sessionId),
    [null],
  )
  assert.equal(result.stats.total, 2)
  assert.equal(result.stats.sessions, 2, '已加载会话数仍统计（供汇总页使用）')
  assert.deepEqual(result.stats.byTriggerType, { cron: 1, event: 1 })
  assert.deepEqual(
    result.nextRuns.map((item) => item.taskId),
    ['task-global-cron'],
  )
  assert.equal(result.occurrences.every((occurrence) => occurrence.sessionId === null), true)
  assertLossless(result)
})

test('dashboard.stats.sessions: session scope 恒 1；global 含零任务会话', async () => {
  // session scope：即使没有任何任务，参与的会话数仍是 1。
  const sessionHarness = makeServiceHarness()
  const sessionResult = await sessionHarness.service.dashboard({
    scope: 'session',
    sessionId: 'sess-1',
    from: T0,
    to: T0 + 1_000,
  })
  assert.equal(sessionResult.stats.total, 0)
  assert.equal(sessionResult.stats.sessions, 1)

  // global scope：listSessions 中的零任务会话也计入。
  const globalHarness = makeServiceHarness()
  globalHarness.data.sessions = ['sess-empty', 'sess-1']
  globalHarness.setTasks('sess-1', [makeTaskView({ taskId: 'task-1', sessionId: 'sess-1' })])
  const globalResult = await globalHarness.service.dashboard({
    scope: 'global',
    from: T0,
    to: T0 + 1_000,
  })
  assert.equal(globalResult.stats.total, 0, 'global 精确 scope 不包含会话任务')
  assert.equal(globalResult.stats.sessions, 2, '已加载会话数仍计入 sessions（含零任务会话）')
  assertLossless(globalResult)
})

test('dashboard: from/to/limit 校验（62 天、from<=to、limit 非法）', async () => {
  const h = makeServiceHarness()
  const base = { scope: 'session', sessionId: 'sess-1' }

  for (const request of [
    base,
    { ...base, from: 0 },
    { ...base, to: 10 },
    { ...base, from: 'x', to: 10 },
    { ...base, from: 10, to: 5 },
    { ...base, from: 0, to: MAX_OCCURRENCE_SPAN_MS + 1 },
  ]) {
    await assertCode(() => h.service.dashboard(request), 'trigger/invalid-input')
  }

  for (const limit of [-1, 1.5, '10']) {
    await assertCode(
      () => h.service.dashboard({ ...base, from: 0, to: 10, limit }),
      'trigger/invalid-input',
    )
  }
  // limit 超过上限被 clamp（不报错、不越界）。
  const ok = await h.service.dashboard({ ...base, from: 0, to: 10, limit: 10_000 })
  assert.ok(DASHBOARD_LIMIT_MAX >= 0)
  assert.deepEqual(ok.delays, [])
})

test('dashboard: 排点总数超过 2000 时截断（保留最早）', async () => {
  const h = makeServiceHarness()
  const occurrences = []
  for (let index = 0; index < 2_001; index += 1) {
    occurrences.push(
      makeOccurrence({
        taskId: `task-${index}`,
        at: T0 + index,
        kind: 'at',
        triggerType: 'at',
      }),
    )
  }
  h.setOccurrences('sess-1', occurrences)
  const result = await h.service.dashboard({
    scope: 'session',
    sessionId: 'sess-1',
    from: T0,
    to: T0 + 100_000,
  })
  assert.equal(result.occurrences.length, 2000)
  assert.equal(result.occurrences[0].at, T0)
  assert.equal(result.occurrences.at(-1).at, T0 + 1_999)
  assertLossless(result)
})

test('catalog: 会话默认含 global；includeGlobal=false 只给会话；global scope 只给全局', async () => {
  const h = makeDashboardHarness()

  const sessionItems = await h.service.catalog({ scope: 'session', sessionId: 'sess-1' })
  assert.deepEqual(
    sessionItems.items.map((item) => item.taskId),
    ['task-session-after', 'task-global-cron', 'task-global-event'],
  )
  assert.equal(h.calls.listTasks.at(-1).includeGlobal, true)

  const onlySession = await h.service.catalog({
    scope: 'session',
    sessionId: 'sess-1',
    includeGlobal: false,
  })
  assert.deepEqual(onlySession.items.map((item) => item.taskId), ['task-session-after'])

  const global = await h.service.catalog({ scope: 'global' })
  assert.deepEqual(global.items.map((item) => item.taskId), ['task-global-cron', 'task-global-event'])

  await assertCode(
    () => h.service.catalog({ scope: 'session', sessionId: 'sess-1', includeGlobal: 'yes' }),
    'trigger/invalid-input',
  )
  // scope 省略 = session：缺 sessionId → invalid-input（P2 §4.1）。
  await assertCode(() => h.service.catalog({}), 'trigger/invalid-input')
  assertLossless(sessionItems)
})

test('catalogSessions: 已加载会话摘要 + global 摘要', async () => {
  const h = makeDashboardHarness()
  h.data.sessions = ['sess-2', 'sess-1']
  h.setTasks('sess-2', [
    makeTaskView({ taskId: 'sess2-a', sessionId: 'sess-2', nextAt: T0 + 9_000 }),
    makeTaskView({ taskId: 'sess2-b', sessionId: 'sess-2', available: false, nextAt: null }),
  ])

  const result = await h.service.catalogSessions()
  assert.deepEqual(result.items, [
    { sessionId: 'sess-1', total: 1, active: 1, nextAt: T0 + 30_000 },
    { sessionId: 'sess-2', total: 2, active: 1, nextAt: T0 + 9_000 },
  ])
  assert.deepEqual(result.global, { total: 2, active: 1, nextAt: T0 + 10_000 })
  assertLossless(result)
})

test('task: 返回 TaskDetailView；不存在 → trigger/not-found', async () => {
  const h = makeServiceHarness()
  const detail = {
    ...makeTaskView({ taskId: 'task-1' }),
    triggerConfig: { kind: 'after', delayMs: 60_000 },
  }
  h.setDetail('sess-1', 'task-1', detail)

  const result = await h.service.task({ scope: 'session', sessionId: 'sess-1', taskId: 'task-1' })
  assert.deepEqual(result, detail)
  assertLossless(result)

  await assertCode(
    () => h.service.task({ scope: 'session', sessionId: 'sess-1', taskId: 'missing' }),
    'trigger/not-found',
  )
  await assertCode(
    () => h.service.task({ scope: 'session', sessionId: 'sess-1' }),
    'trigger/invalid-input',
  )

  // global scope 用 sessionId:null 查详情。
  h.setDetail(null, 'global-1', { ...detail, taskId: 'global-1', sessionId: null })
  const global = await h.service.task({ scope: 'global', taskId: 'global-1' })
  assert.equal(global.taskId, 'global-1')
  assert.equal(h.calls.taskDetail.at(-1).sessionId, null)
})

test('occurrences: 透传 scope/from/to/taskIds（includeGlobal=false）', async () => {
  const h = makeServiceHarness()
  h.setOccurrences('sess-1', [makeOccurrence({ taskId: 'a' })])
  const result = await h.service.occurrences({
    scope: 'session',
    sessionId: 'sess-1',
    from: T0,
    to: T0 + 1_000,
    taskIds: ['a'],
  })
  assert.deepEqual(result.items, [makeOccurrence({ taskId: 'a' })])
  const options = h.calls.occurrences[0]
  assert.equal(options.sessionId, 'sess-1')
  assert.equal(options.includeGlobal, false)
  assert.deepEqual(options.taskIds, ['a'])
  assertLossless(result)

  await assertCode(
    () => h.service.occurrences({ scope: 'session', sessionId: 'sess-1', from: T0, to: T0, taskIds: [1] }),
    'trigger/invalid-input',
  )
  await assertCode(
    () => h.service.occurrences({ scope: 'session', sessionId: 'sess-1', from: T0 }),
    'trigger/invalid-input',
  )
})

test('occurrences: includeGlobal=true 时 session scope 合并全局排点（默认 false）', async () => {
  const h = makeServiceHarness()
  h.setOccurrences('sess-1', [makeOccurrence({ taskId: 'a' })])
  h.setOccurrences(null, [makeOccurrence({ taskId: 'g', sessionId: null })])

  const merged = await h.service.occurrences({
    scope: 'session',
    sessionId: 'sess-1',
    from: T0,
    to: T0 + 1_000,
    includeGlobal: true,
  })
  assert.deepEqual(merged.items.map((item) => item.taskId), ['a', 'g'])
  assert.equal(h.calls.occurrences.at(-1).includeGlobal, true)

  const onlySession = await h.service.occurrences({
    scope: 'session',
    sessionId: 'sess-1',
    from: T0,
    to: T0 + 1_000,
  })
  assert.deepEqual(onlySession.items.map((item) => item.taskId), ['a'])
  assert.equal(h.calls.occurrences.at(-1).includeGlobal, false)

  await assertCode(
    () =>
      h.service.occurrences({
        scope: 'session',
        sessionId: 'sess-1',
        from: T0,
        to: T0 + 1_000,
        includeGlobal: 'yes',
      }),
    'trigger/invalid-input',
  )
})

test('history: 透传 scope/taskId/result/simulated/from/to/limit/offset，返回 records+hasMore', async () => {
  const h = makeServiceHarness()
  const record = {
    v: 1,
    pluginVersion: '0.1.0-test',
    time: T0,
    taskId: 'task-1',
    result: 'executed',
    detail: { status: 'ok' },
  }
  h.data.history = { records: [record], hasMore: true }

  const result = await h.service.history({
    scope: 'session',
    sessionId: 'sess-1',
    taskId: 'task-1',
    result: 'executed',
    simulated: true,
    from: T0 - 1_000,
    to: T0 + 1_000,
    limit: 10,
    offset: 5,
  })
  assert.deepEqual(result, { records: [record], hasMore: true })
  assert.deepEqual(h.calls.openScope, ['sess-1'])
  assert.deepEqual(h.calls.history[0], {
    taskId: 'task-1',
    result: 'executed',
    simulated: true,
    from: T0 - 1_000,
    to: T0 + 1_000,
    limit: 10,
    offset: 5,
  })
  assertLossless(result)

  for (const bad of ['unknown', 'ok', 1]) {
    await assertCode(
      () => h.service.history({ scope: 'session', sessionId: 'sess-1', result: bad }),
      'trigger/invalid-input',
    )
  }
  for (const bad of ['true', 1, 0]) {
    await assertCode(
      () => h.service.history({ scope: 'session', sessionId: 'sess-1', simulated: bad }),
      'trigger/invalid-input',
    )
  }
  await assertCode(
    () => h.service.history({ scope: 'session', sessionId: 'sess-1', limit: 0 }),
    'trigger/invalid-input',
  )
})

test('variables: session 合并 global（session 优先）、裸名、prefix 过滤', async () => {
  const h = makeServiceHarness()
  h.data.variables.set('sess-1', [
    { name: 'global/g1', value: 1 },
    { name: 'global/shared', value: 'global' },
    { name: 'sess-1/s1', value: 2 },
    { name: 'sess-1/shared', value: 'session' },
  ])

  const all = await h.service.variables({ scope: 'session', sessionId: 'sess-1' })
  assert.equal(all.sessionId, 'sess-1')
  assert.deepEqual(all.items, [
    { name: 'g1', value: 1, scope: 'global' },
    { name: 's1', value: 2, scope: 'session' },
    { name: 'shared', value: 'session', scope: 'session' },
  ])

  const filtered = await h.service.variables({
    scope: 'session',
    sessionId: 'sess-1',
    prefix: 'sh',
  })
  assert.deepEqual(filtered.items, [{ name: 'shared', value: 'session', scope: 'session' }])
  assertLossless(filtered)

  // global scope 只看全局变量。
  h.data.variables.set('global', [{ name: 'global/g1', value: 1 }])
  const global = await h.service.variables({ scope: 'global' })
  assert.equal(global.sessionId, null)
  assert.deepEqual(global.items, [{ name: 'g1', value: 1, scope: 'global' }])

  await assertCode(
    () => h.service.variables({ scope: 'session', sessionId: 'sess-1', prefix: 5 }),
    'trigger/invalid-input',
  )
})

test('pools/poolView/poolPreview: 摘要、单池、加权抽样 & count clamp', async () => {
  const h = makeServiceHarness()
  h.data.poolRevision = 7
  h.data.poolNames.prompt = ['alpha']
  h.data.pools.set('prompt/alpha', {
    name: 'alpha',
    revision: 3,
    weightSum: 5,
    entries: [
      { id: 'e1', value: '你好', weight: 2 },
      { id: 'e2', value: '世界', weight: 3 },
    ],
  })

  const pools = await h.service.pools()
  assert.deepEqual(pools.prompts, [{ name: 'alpha', entries: 2, weightSum: 5, revision: 3 }])
  assert.deepEqual(pools.events, [])
  assert.deepEqual(pools.revisions, { prompts: 7, events: 7 })
  assertLossless(pools)

  const view = await h.service.poolView({ kind: 'prompt', name: 'alpha' })
  assert.deepEqual(view.entries, [
    { id: 'e1', value: '你好', weight: 2 },
    { id: 'e2', value: '世界', weight: 3 },
  ])
  assertLossless(view)

  const preview = await h.service.poolPreview({ kind: 'prompt', name: 'alpha' })
  assert.equal(preview.entries.length, 1)
  assert.equal(h.calls.pool.at(-1)[3], 1, '默认 count = 1')

  const clamped = await h.service.poolPreview({ kind: 'prompt', name: 'alpha', count: 999 })
  assert.ok(clamped.entries.length <= POOL_PREVIEW_LIMIT_MAX)
  assert.equal(h.calls.pool.at(-1)[3], POOL_PREVIEW_LIMIT_MAX)
  assertLossless(clamped)

  await assertCode(
    () => h.service.poolPreview({ kind: 'prompt', name: 'alpha', count: 'x' }),
    'trigger/invalid-input',
  )
  await assertCode(
    () => h.service.poolView({ kind: 'prompt', name: 'missing' }),
    'trigger/not-found',
  )
  await assertCode(
    () => h.service.poolPreview({ kind: 'prompt', name: 'missing' }),
    'trigger/not-found',
  )
  await assertCode(() => h.service.poolView({ kind: 'other', name: 'alpha' }), 'trigger/invalid-input')
})

test('security: 返回策略副本与沙箱状态（修改副本不影响内部策略）', async () => {
  const h = makeServiceHarness()
  h.data.policy = {
    shellWhitelist: ['git'],
    webWhitelist: ['https://example.com'],
    fakeIpCidrs: ['198.18.0.0/15'],
  }
  h.data.sandbox = 'unavailable'

  const result = await h.service.security()
  assert.deepEqual(result, {
    shellWhitelist: ['git'],
    webWhitelist: ['https://example.com'],
    fakeIpCidrs: ['198.18.0.0/15'],
    sandbox: 'unavailable',
  })
  result.shellWhitelist.push('rm')
  assert.deepEqual(h.data.policy.shellWhitelist, ['git'])
  assertLossless(result)
})

test('runtimeInfo: 只读 config + 版本 + 沙箱状态', async () => {
  const h = makeServiceHarness()
  const result = await h.service.runtimeInfo()
  assert.deepEqual(result, {
    version: '0.1.0-test',
    storageRoot: '/tmp/dsh-trigger-test',
    timeZone: '(host)',
    maxRounds: 64,
    inboxQueueSize: 1000,
    sandbox: 'bwrap',
  })
  assertLossless(result)

  h.deps.config.timeZone = 'Asia/Shanghai'
  const withZone = await h.service.runtimeInfo()
  assert.equal(withZone.timeZone, 'Asia/Shanghai')
})

test('changes: revision 轮询与 since 校验', async () => {
  const h = makeServiceHarness()
  h.data.revision = 5

  assert.deepEqual(await h.service.changes({ since: 4 }), { revision: 5, changed: true })
  assert.deepEqual(await h.service.changes({ since: 5 }), { revision: 5, changed: false })
  assert.deepEqual(await h.service.changes({}), { revision: 5, changed: true })
  assert.deepEqual(await h.service.changes(), { revision: 5, changed: true })

  for (const since of [-1, 1.5, '3', null]) {
    if (since === null) {
      continue // null 视为省略
    }
    await assertCode(() => h.service.changes({ since }), 'trigger/invalid-input')
  }
})

test('只读方法统一：scope 省略 = session 且必须给 sessionId', async () => {
  const h = makeServiceHarness()
  for (const call of [
    () => h.service.dashboard({ from: 0, to: 10 }),
    () => h.service.catalog({}),
    () => h.service.occurrences({ from: 0, to: 10 }),
    () => h.service.history({}),
    () => h.service.variables({}),
    () => h.service.task({ taskId: 'x' }),
  ]) {
    await assertCode(call, 'trigger/invalid-input')
  }

  await assertCode(
    () => h.service.dashboard({ scope: 'other', sessionId: 'sess-1', from: 0, to: 10 }),
    'trigger/invalid-input',
  )
})

test('读方法均先经 authorizer.evaluateAction（动作可记录）', async () => {
  /** @type {string[]} */
  const seen = []
  const authorizer = {
    evaluateAction(request) {
      seen.push(request.action)
      return { kind: 'allow' }
    },
  }
  const h = makeServiceHarness({ authorizer })
  h.setDetail('sess-1', 'task-1', {
    ...makeTaskView({ taskId: 'task-1' }),
    triggerConfig: {},
  })
  h.data.poolNames.prompt = ['alpha']
  h.data.pools.set('prompt/alpha', {
    name: 'alpha',
    revision: 1,
    weightSum: 1,
    entries: [{ id: 'e1', value: 'x', weight: 1 }],
  })

  const base = { scope: 'session', sessionId: 'sess-1' }
  await h.service.dashboard({ ...base, from: T0, to: T0 + 1_000 })
  await h.service.catalog(base)
  await h.service.catalogSessions()
  await h.service.task({ ...base, taskId: 'task-1' })
  await h.service.occurrences({ ...base, from: T0, to: T0 + 1_000 })
  await h.service.history(base)
  await h.service.variables(base)
  await h.service.pools()
  await h.service.poolView({ kind: 'prompt', name: 'alpha' })
  await h.service.poolPreview({ kind: 'prompt', name: 'alpha' })
  await h.service.security()
  await h.service.runtimeInfo()
  await h.service.changes({ since: 0 })

  assert.deepEqual(seen, [
    ACTION.TASK_READ,
    ACTION.TASK_READ,
    ACTION.TASK_READ,
    ACTION.TASK_READ,
    ACTION.TASK_READ,
    ACTION.RECORD_READ,
    ACTION.VARIABLE_READ,
    ACTION.POOL_READ,
    ACTION.POOL_READ,
    ACTION.POOL_READ,
    ACTION.SECURITY_READ,
    ACTION.RUNTIME_READ,
    ACTION.RUNTIME_READ,
  ])
})
