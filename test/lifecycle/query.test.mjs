/**
 * P1 §6：B16 只读查询 listTasks / taskDetail / nextAt。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { T0 } from './helpers.mjs'
import {
  assertInvalidInput,
  makeQueryHarness,
  makeStaticQueryHarness,
  makeTaskConfig,
} from './query-helpers.mjs'
import { makeTask } from '../trigger-core/helpers.mjs'

test('listTasks: 空 scope / 不存在的 scope → [] 且不创建目录', async () => {
  const h = makeQueryHarness()
  assert.deepEqual(h.queries.listTasks(), [])
  assert.deepEqual(h.queries.listTasks({ sessionId: 'ghost' }), [])
  assert.equal(h.configStore.opens.includes('ghost'), false)
  assert.equal(h.configStore.scopes.has('session:ghost'), false)
  assert.equal(h.taskStorage.listSessions().includes('ghost'), false)
})

test('listTasks: 会话 + 全局的作用域规则（includeGlobal 默认 true）', async () => {
  const h = makeQueryHarness()
  await h.seed('sess-1', makeTaskConfig({ taskId: 'session-a', triggerType: 'after' }), {
    nextAt: T0 + 10_000,
  })
  await h.seed(null, makeTaskConfig({ taskId: 'global-a', triggerType: 'after' }), {
    nextAt: T0 + 20_000,
  })

  assert.deepEqual(
    h.queries.listTasks({ sessionId: 'sess-1' }).map((view) => view.taskId),
    ['session-a', 'global-a'],
  )
  assert.deepEqual(
    h.queries.listTasks({ sessionId: 'sess-1', includeGlobal: false }).map((view) => view.taskId),
    ['session-a'],
  )
  assert.deepEqual(
    h.queries.listTasks({ sessionId: null }).map((view) => view.taskId),
    ['global-a'],
  )
  assert.deepEqual(
    h.queries.listTasks({ includeGlobal: false }).map((view) => view.taskId),
    ['global-a'],
  )
})

test('listTasks: availableOnly / triggerType 过滤正确', async () => {
  const h = makeQueryHarness()
  await h.seed(null, makeTaskConfig({ taskId: 't-after' }), { nextAt: T0 + 1_000 })
  await h.seed(
    null,
    makeTaskConfig({ taskId: 't-cron', triggerType: 'cron', triggerConfig: { kind: 'cron', expression: '0 9 * * *' } }),
    { nextAt: T0 + 2_000 },
  )
  await h.seed(null, makeTaskConfig({ taskId: 't-off', available: false }), { nextAt: T0 + 3_000 })

  assert.deepEqual(
    h.queries.listTasks({ availableOnly: true }).map((view) => view.taskId),
    ['t-after', 't-cron'],
  )
  assert.deepEqual(
    h.queries.listTasks({ triggerType: 'cron' }).map((view) => view.taskId),
    ['t-cron'],
  )
  assert.deepEqual(
    h.queries.listTasks({ triggerType: 'event' }),
    [],
  )
})

test('listTasks: 被过滤的会话项不遮蔽同 taskId 的全局项（先过滤再判重）', () => {
  // 真实 B09 不允许跨 scope 同 taskId，这里用静态 taskStorage 构造遮蔽场景。
  const scopes = new Map([
    [
      'sess-1',
      [
        makeTask({ taskId: 'only-global-usable', sessionId: 'sess-1', available: false }),
        makeTask({ taskId: 'typed', sessionId: 'sess-1', triggerType: 'after' }),
        makeTask({ taskId: 'both', sessionId: 'sess-1', name: '会话副本' }),
      ],
    ],
    [
      null,
      [
        makeTask({ taskId: 'only-global-usable', sessionId: null }),
        makeTask({
          taskId: 'typed',
          sessionId: null,
          triggerType: 'cron',
          triggerConfig: { kind: 'cron', expression: '0 9 * * *' },
        }),
        makeTask({ taskId: 'both', sessionId: null, name: '全局副本' }),
      ],
    ],
  ])
  const nextAt = new Map([
    ['both', T0 + 1_000],
    ['typed', T0 + 2_000],
    ['only-global-usable', T0 + 3_000],
  ])
  const h = makeStaticQueryHarness(scopes, { nextAt })

  // availableOnly：会话项不可用 → 由全局项补上，不被 seen 遮蔽。
  assert.deepEqual(
    h.queries
      .listTasks({ sessionId: 'sess-1', availableOnly: true })
      .map((view) => [view.taskId, view.sessionId]),
    [
      ['both', 'sess-1'],
      ['typed', 'sess-1'],
      ['only-global-usable', null],
    ],
  )

  // triggerType：会话项类型不匹配 → 由全局 cron 项补上。
  assert.deepEqual(
    h.queries
      .listTasks({ sessionId: 'sess-1', triggerType: 'cron' })
      .map((view) => [view.taskId, view.sessionId, view.triggerType]),
    [['typed', null, 'cron']],
  )

  // 不过滤时仍然是会话优先（同 taskId 只出现会话副本）。
  const all = h.queries.listTasks({ sessionId: 'sess-1' })
  assert.deepEqual(
    all.map((view) => [view.taskId, view.sessionId]),
    [
      ['both', 'sess-1'],
      ['typed', 'sess-1'],
      ['only-global-usable', 'sess-1'],
    ],
  )
  assert.equal(all.find((view) => view.taskId === 'both').name, '会话副本')
})

test('listTasks: 每项含 canonical 字段与 nextAt，且可无损 JSON', async () => {
  const h = makeQueryHarness()
  await h.seed(
    'sess-1',
    makeTaskConfig({
      taskId: 'task-a',
      name: '喝水',
      triggerType: 'after',
      triggerConfig: { kind: 'after', delayMs: 60_000 },
    }),
    { nextAt: T0 + 60_000 },
  )
  await h.seed(null, makeTaskConfig({ taskId: 'task-b', triggerType: 'event', triggerConfig: { kind: 'event', events: ['x'] } }))

  const views = h.queries.listTasks({ sessionId: 'sess-1' })
  const [withNext, withoutNext] = views
  assert.equal(withNext.nextAt, T0 + 60_000)
  assert.equal(withoutNext.nextAt, null)
  assert.equal(withNext.taskId, 'task-a')
  assert.equal(withNext.sessionId, 'sess-1')
  assert.equal(withNext.name, '喝水')
  assert.equal(withNext.available, true)
  assert.equal(withNext.version, 1)
  assert.equal(withNext.triggerType, 'after')
  assert.deepEqual(withNext.triggerEvents, [])
  assert.equal(withNext.filterConfig, null)
  assert.equal(withNext.actionConfig, null)
  assert.equal(withNext.delayConfig, null)
  assert.equal(withNext.limitConfig, null)
  assert.equal(withNext.state, null)

  for (const view of views) {
    assert.deepEqual(JSON.parse(JSON.stringify(view)), view, '查询结果必须可无损 JSON')
    // 显式守卫：工具返回值不能含 undefined（JSON 往返相等已覆盖，这里再点名一次）。
    for (const [key, value] of Object.entries(view)) {
      assert.ok(value !== undefined, `${key} 不应是 undefined`)
    }
  }
})

test('listTasks: 排序稳定（nextAt 升序、null 最后、同值按 taskId）', async () => {
  const h = makeQueryHarness()
  await h.seed(null, makeTaskConfig({ taskId: 't-null-b', triggerType: 'event' }))
  await h.seed(null, makeTaskConfig({ taskId: 't-null-a', triggerType: 'variable' }))
  await h.seed(null, makeTaskConfig({ taskId: 't-late' }), { nextAt: T0 + 9_000 })
  await h.seed(null, makeTaskConfig({ taskId: 't-mid-b' }), { nextAt: T0 + 5_000 })
  await h.seed(null, makeTaskConfig({ taskId: 't-mid-a' }), { nextAt: T0 + 5_000 })
  await h.seed(null, makeTaskConfig({ taskId: 't-early' }), { nextAt: T0 + 1_000 })

  const expected = ['t-early', 't-mid-a', 't-mid-b', 't-late', 't-null-a', 't-null-b']
  assert.deepEqual(h.queries.listTasks().map((view) => view.taskId), expected)
  assert.deepEqual(h.queries.listTasks().map((view) => view.taskId), expected, '多次调用稳定')
})

test('taskDetail: 存在 / 不存在 / 跨作用域不回退 / nextAt 正确', async () => {
  const h = makeQueryHarness()
  await h.seed('sess-1', makeTaskConfig({ taskId: 'session-task', name: '会话任务' }), {
    nextAt: T0 + 5_000,
  })
  await h.seed(null, makeTaskConfig({ taskId: 'global-task' }))

  const detail = h.queries.taskDetail({ sessionId: 'sess-1', taskId: 'session-task' })
  assert.equal(detail.taskId, 'session-task')
  assert.equal(detail.name, '会话任务')
  assert.equal(detail.nextAt, T0 + 5_000)
  assert.deepEqual(JSON.parse(JSON.stringify(detail)), detail)

  assert.equal(h.queries.taskDetail({ sessionId: 'sess-1', taskId: 'missing' }), null)
  // 全局任务必须显式 sessionId:null 才查得到。
  assert.equal(h.queries.taskDetail({ sessionId: 'sess-1', taskId: 'global-task' }), null)
  assert.equal(h.queries.taskDetail({ sessionId: null, taskId: 'global-task' }).taskId, 'global-task')
  assert.equal(h.queries.taskDetail({ taskId: 'global-task' }).nextAt, null)
})

test('nextAt: 存在但无排期 → null；未知任务 → null；非法入参 → invalid-input', async () => {
  const h = makeQueryHarness()
  await h.seed(null, makeTaskConfig({ taskId: 'task-a' }), { nextAt: T0 + 1_000 })
  await h.seed(null, makeTaskConfig({ taskId: 'task-off' }))

  assert.equal(h.queries.nextAt('task-a'), T0 + 1_000)
  assert.equal(h.queries.nextAt('task-off'), null)
  assert.equal(h.queries.nextAt('missing'), null)
  assert.equal(h.nextAtCalls.includes('missing'), false, '未知任务不查 B10')

  for (const value of ['', null, undefined, 42, {}]) {
    assertInvalidInput(() => h.queries.nextAt(value), `nextAt(${String(value)})`)
  }
})

test('列表/详情/排期：非法参数一律 invalid-input', () => {
  const h = makeQueryHarness()
  assertInvalidInput(() => h.queries.listTasks(null))
  assertInvalidInput(() => h.queries.listTasks('x'))
  assertInvalidInput(() => h.queries.listTasks({ sessionId: 42 }))
  assertInvalidInput(() => h.queries.listTasks({ sessionId: '' }))
  assertInvalidInput(() => h.queries.listTasks({ includeGlobal: 'yes' }))
  assertInvalidInput(() => h.queries.listTasks({ availableOnly: 1 }))
  assertInvalidInput(() => h.queries.listTasks({ triggerType: 5 }))
  assertInvalidInput(() => h.queries.listTasks({ triggerType: '' }))

  assertInvalidInput(() => h.queries.taskDetail())
  assertInvalidInput(() => h.queries.taskDetail(null))
  assertInvalidInput(() => h.queries.taskDetail({ taskId: '' }))
  assertInvalidInput(() => h.queries.taskDetail({ taskId: 42 }))
  assertInvalidInput(() => h.queries.taskDetail({ taskId: 'x', sessionId: 42 }))
})

test('P2 §3.1: nextApproximate 按 trigger 类型判定（与 nextAt 是否为 null 无关）', async () => {
  const h = makeQueryHarness()
  const cases = [
    ['t-at', 'at', { kind: 'at', at: '2026-01-01T09:00:00' }, false],
    ['t-after', 'after', { kind: 'after', delayMs: 1_000 }, false],
    ['t-cron', 'cron', { kind: 'cron', expression: '0 9 * * *' }, false],
    ['t-event', 'event', { kind: 'event', events: ['x'] }, false],
    ['t-variable', 'variable', { kind: 'variable', name: 'x' }, false],
    ['t-periodic', 'periodic', { kind: 'periodic', intervalMs: 60_000 }, false],
    ['t-periodic-jitter', 'periodic', { kind: 'periodic', intervalMs: 60_000, jitterMs: 5_000 }, true],
    [
      't-periodic-random',
      'periodic',
      { kind: 'periodic', intervalMs: 60_000, random: { kind: 'uniform', minMs: 1, maxMs: 2 } },
      true,
    ],
    [
      't-random',
      'random',
      { kind: 'random', intervalMs: 60_000, random: { kind: 'uniform', minMs: 1, maxMs: 2 } },
      true,
    ],
    ['t-shell', 'shell', { kind: 'shell', command: 'true', intervalMs: 60_000 }, true],
    ['t-web', 'web', { kind: 'web', url: 'https://example.com', intervalMs: 60_000 }, true],
  ]

  for (const [taskId, triggerType, triggerConfig, expected] of cases) {
    await h.seed(null, makeTaskConfig({ taskId, triggerType, triggerConfig }), {
      nextAt: T0 + 1_000,
    })
  }

  const views = h.queries.listTasks({ sessionId: null })
  const actual = Object.fromEntries(views.map((view) => [view.taskId, view.nextApproximate]))
  for (const [taskId, , , expected] of cases) {
    assert.equal(actual[taskId], expected, taskId)
  }

  // 无排期时 nextApproximate 仍按类型给出（日历/看板标注"约"不因暂无排期丢失）。
  h.nextAtValues.clear()
  const noNext = h.queries.listTasks({ sessionId: null })
  assert.equal(noNext.find((view) => view.taskId === 't-random').nextAt, null)
  assert.equal(noNext.find((view) => view.taskId === 't-random').nextApproximate, true)
  assert.equal(noNext.find((view) => view.taskId === 't-after').nextApproximate, false)
})

test('P2 §3.1: taskDetail 返回 triggerConfig 浅拷贝；列表不含该字段', async () => {
  const h = makeQueryHarness()
  const triggerConfig = { kind: 'after', delayMs: 60_000 }
  await h.seed('sess-1', makeTaskConfig({ taskId: 'task-a', triggerType: 'after', triggerConfig }), {
    nextAt: T0 + 60_000,
  })
  await h.seed(null, makeTaskConfig({ taskId: 'legacy', triggerType: 'event', triggerConfig: {} }))

  const detail = h.queries.taskDetail({ sessionId: 'sess-1', taskId: 'task-a' })
  assert.deepEqual(detail.triggerConfig, triggerConfig)
  assert.notEqual(detail.triggerConfig, triggerConfig, '必须是浅拷贝，不能直接暴露内部对象')
  assert.equal(detail.nextApproximate, false)
  assert.deepEqual(JSON.parse(JSON.stringify(detail)), detail)

  // 无 triggerConfig 的旧数据 → {}。
  assert.deepEqual(h.queries.taskDetail({ sessionId: null, taskId: 'legacy' }).triggerConfig, {})

  for (const view of h.queries.listTasks({ sessionId: 'sess-1' })) {
    assert.equal(Object.hasOwn(view, 'triggerConfig'), false, '列表不返回 triggerConfig')
  }
})
