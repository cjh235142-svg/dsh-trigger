/**
 * P1 §6.4：B16 `occurrences` —— 日历排点（at/cron/after/periodic/random/probe）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { epochToLocal, localToEpoch } from '../../src/core/time.js'
import { createTaskQueries } from '../../src/lifecycle/query.js'
import { createTimer } from '../../src/timer/index.js'
import { createTriggerManager } from '../../src/trigger-core/index.js'
import { createTimeTriggers } from '../../src/trigger-time/index.js'
import { FakeClock } from '../timer/fake-clock.mjs'
import { makeLogger as makeTriggerLogger, makeTask, makeTaskStorage } from '../trigger-core/helpers.mjs'
import { T0 } from './helpers.mjs'
import {
  assertInvalidInput,
  makeQueryHarness,
  makeStaticQueryHarness,
  makeTaskConfig,
} from './query-helpers.mjs'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** 区间：T0 起 n 天。 */
function days(n) {
  return { from: T0, to: T0 + n * DAY }
}

test('occurrences: at 命中区间内、排除区间外与过期任务', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'at-in',
      triggerType: 'at',
      triggerConfig: { kind: 'at', at: '2026-01-02T03:04:05' },
    }),
  )
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'at-out',
      triggerType: 'at',
      triggerConfig: { kind: 'at', at: '2025-12-31T00:00:00' },
    }),
  )

  const list = h.queries.occurrences(days(3))
  assert.equal(list.length, 1)
  assert.deepEqual(list[0], {
    taskId: 'at-in',
    sessionId: null,
    name: null,
    triggerType: 'at',
    at: Date.parse('2026-01-02T03:04:05Z'),
    kind: 'at',
    approximate: false,
  })
  // 排点是工具返回值：必须可无损 JSON，且不含 undefined。
  assert.deepEqual(JSON.parse(JSON.stringify(list[0])), list[0], '排点必须可无损 JSON')
  assert.ok(Object.values(list[0]).every((value) => value !== undefined))
})

test('occurrences: 坏 at 配置跳过不抛', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'at-bad',
      triggerType: 'at',
      triggerConfig: { kind: 'at', at: 'not-a-time' },
    }),
  )
  assert.deepEqual(h.queries.occurrences(days(1)), [])
})

test('occurrences: cron 每天 9 点 3 天 → 3 条且时刻正确（UTC）', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'cron-9',
      triggerType: 'cron',
      triggerConfig: { kind: 'cron', expression: '0 9 * * *' },
    }),
  )

  const list = h.queries.occurrences({ from: T0, to: T0 + 3 * DAY })
  assert.deepEqual(
    list.map((item) => item.at),
    [
      Date.parse('2026-01-01T09:00:00Z'),
      Date.parse('2026-01-02T09:00:00Z'),
      Date.parse('2026-01-03T09:00:00Z'),
    ],
  )
  assert.ok(list.every((item) => item.kind === 'cron' && item.approximate === false))
})

test('occurrences: cron */15 一小时内 4 条；坏表达式任务跳过', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'cron-15',
      triggerType: 'cron',
      triggerConfig: { kind: 'cron', expression: '*/15 * * * *' },
    }),
  )
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'cron-bad',
      triggerType: 'cron',
      triggerConfig: { kind: 'cron', expression: '这不是 cron' },
    }),
  )

  // from 错开 15 分钟网格：一小时窗口内命中 15/30/45/60 共 4 条。
  const list = h.queries.occurrences({ from: T0 + 7 * MINUTE, to: T0 + HOUR })
  assert.deepEqual(
    list.map((item) => item.at),
    [T0 + 15 * MINUTE, T0 + 30 * MINUTE, T0 + 45 * MINUTE, T0 + 60 * MINUTE],
  )
  assert.ok(list.every((item) => item.taskId === 'cron-15'))
})

test('occurrences: from 恰在 cron 网格上 → 包含 from 本身（严格 > from-1 语义）', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'cron-grid',
      triggerType: 'cron',
      triggerConfig: { kind: 'cron', expression: '*/15 * * * *' },
    }),
  )

  const from = T0 + 9 * HOUR + 15 * MINUTE
  const list = h.queries.occurrences({ from, to: from + HOUR })
  assert.deepEqual(
    list.map((item) => item.at),
    [from, from + 15 * MINUTE, from + 30 * MINUTE, from + 45 * MINUTE, from + HOUR],
    'from 落在网格上时不能被跳过',
  )
  assert.ok(list.every((item) => item.kind === 'cron' && item.approximate === false))
})

test('occurrences: cron DST spring forward（America/New_York）跳过 3/8 02:30，3/9 正常', async () => {
  const timeZone = 'America/New_York'
  const h = makeQueryHarness({ timeZone })
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'cron-dst',
      triggerType: 'cron',
      triggerConfig: { kind: 'cron', expression: '30 2 * * *' },
    }),
  )

  // 2026-03-08 02:00 EST → 03:00 EDT：当天 02:30 不存在（与 B11 nextCron 一致）。
  const dayStart = localToEpoch('2026-03-08T00:00:00', timeZone)
  const nextDayStart = localToEpoch('2026-03-09T00:00:00', timeZone)
  const twoDaysLater = localToEpoch('2026-03-10T00:00:00', timeZone)

  assert.deepEqual(
    h.queries.occurrences({ from: dayStart, to: nextDayStart }),
    [],
    '跳变当天的 02:30 不存在 → 无排点',
  )

  const list = h.queries.occurrences({ from: dayStart, to: twoDaysLater })
  // 3/9 02:30 EDT = 06:30Z；3/10 02:30 已超出区间。
  assert.deepEqual(list.map((item) => item.at), [Date.UTC(2026, 2, 9, 6, 30, 0)])
  assert.equal(epochToLocal(list[0].at, timeZone), '2026-03-09T02:30:00')
  assert.equal(list[0].kind, 'cron')
  assert.equal(list[0].approximate, false)
})

test('occurrences: after 取真实槽时刻，重复调用不漂移', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({ taskId: 'after-1', name: '饭后提醒', triggerType: 'after' }),
    { nextAt: T0 + 2 * MINUTE },
  )

  const first = h.queries.occurrences(days(1))
  const second = h.queries.occurrences(days(1))
  assert.deepEqual(first, second)
  assert.deepEqual(first, [
    {
      taskId: 'after-1',
      sessionId: null,
      name: '饭后提醒',
      triggerType: 'after',
      at: T0 + 2 * MINUTE,
      kind: 'after',
      approximate: false,
    },
  ])
})

test('occurrences: periodic 固定间隔展开到 to，不超过边界', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'periodic-1h',
      triggerType: 'periodic',
      triggerConfig: { kind: 'periodic', intervalMs: HOUR },
    }),
    { nextAt: T0 + MINUTE },
  )

  const list = h.queries.occurrences({ from: T0, to: T0 + 4 * HOUR })
  assert.deepEqual(
    list.map((item) => item.at),
    [T0 + MINUTE, T0 + HOUR + MINUTE, T0 + 2 * HOUR + MINUTE, T0 + 3 * HOUR + MINUTE],
  )
  assert.ok(list.every((item) => item.kind === 'periodic' && item.approximate === false))
})

test('occurrences: periodic 带 jitter / random → 只给下一次且 approximate', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'periodic-jitter',
      triggerType: 'periodic',
      triggerConfig: { kind: 'periodic', intervalMs: HOUR, jitterMs: 5_000 },
    }),
    { nextAt: T0 + MINUTE },
  )
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'periodic-random',
      triggerType: 'periodic',
      triggerConfig: {
        kind: 'periodic',
        intervalMs: HOUR,
        random: { kind: 'uniform', minMs: 1_000, maxMs: 2_000 },
      },
    }),
    { nextAt: T0 + 2 * MINUTE },
  )

  const list = h.queries.occurrences({ from: T0, to: T0 + 4 * HOUR })
  assert.deepEqual(list.map((item) => item.at), [T0 + MINUTE, T0 + 2 * MINUTE])
  assert.ok(list.every((item) => item.approximate === true))
})

test('occurrences: periodic interval 非法 → 只给下一次；无槽 → 无排点', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'periodic-bad-interval',
      triggerType: 'periodic',
      triggerConfig: { kind: 'periodic', intervalMs: 0 },
    }),
    { nextAt: T0 + MINUTE },
  )
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'periodic-no-slot',
      triggerType: 'periodic',
      triggerConfig: { kind: 'periodic', intervalMs: HOUR },
    }),
  )

  const list = h.queries.occurrences(days(1))
  assert.deepEqual(list.map((item) => item.taskId), ['periodic-bad-interval'])
  assert.equal(list.length, 1, '非法 interval 只给下一次，不展开')
  assert.equal(list[0].approximate, false, '非法 interval 时下一次是确定槽，不标约')
})

test('occurrences: random / shell / web 只给下一次且 approximate', async () => {
  const h = makeQueryHarness()
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'random-1',
      triggerType: 'random',
      triggerConfig: { kind: 'random', intervalMs: HOUR, random: { kind: 'normal', meanMs: 1_000, stddevMs: 100 } },
    }),
    { nextAt: T0 + MINUTE },
  )
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'shell-1',
      triggerType: 'shell',
      triggerConfig: { kind: 'shell', command: 'true', intervalMs: HOUR },
    }),
    { nextAt: T0 + 2 * MINUTE },
  )
  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'web-1',
      triggerType: 'web',
      triggerConfig: { kind: 'web', url: 'https://example.com', intervalMs: HOUR },
    }),
    { nextAt: T0 + 3 * MINUTE },
  )

  const list = h.queries.occurrences(days(1))
  assert.deepEqual(
    list.map((item) => [item.taskId, item.kind, item.approximate]),
    [
      ['random-1', 'random', true],
      ['shell-1', 'probe', true],
      ['web-1', 'probe', true],
    ],
  )
})

test('occurrences: event / variable 不产生排点', async () => {
  const h = makeQueryHarness()
  await h.seed(null, makeTaskConfig({ taskId: 'event-1', triggerType: 'event' }), {
    nextAt: T0 + MINUTE,
  })
  await h.seed(null, makeTaskConfig({ taskId: 'var-1', triggerType: 'variable' }), {
    nextAt: T0 + 2 * MINUTE,
  })
  assert.deepEqual(h.queries.occurrences(days(1)), [])
})

test('occurrences: available=false 不出现；taskIds 过滤生效', async () => {
  const h = makeQueryHarness()
  await h.seed(null, makeTaskConfig({ taskId: 'keep' }), { nextAt: T0 + MINUTE })
  await h.seed(null, makeTaskConfig({ taskId: 'drop' }), { nextAt: T0 + 2 * MINUTE })
  await h.seed(
    null,
    makeTaskConfig({ taskId: 'off', available: false }),
    { nextAt: T0 + 3 * MINUTE },
  )

  assert.deepEqual(
    h.queries.occurrences({ from: T0, to: T0 + DAY, taskIds: ['keep', 'off'] }).map(
      (item) => item.taskId,
    ),
    ['keep'],
  )
  assert.deepEqual(
    h.queries.occurrences({ from: T0, to: T0 + DAY, taskIds: ['missing'] }),
    [],
  )
})

test('occurrences: 作用域 session+global / 仅 global / 仅 session', async () => {
  const h = makeQueryHarness()
  await h.seed('sess-1', makeTaskConfig({ taskId: 'session-1' }), { nextAt: T0 + MINUTE })
  await h.seed(null, makeTaskConfig({ taskId: 'global-1' }), { nextAt: T0 + 2 * MINUTE })

  const both = h.queries.occurrences({
    sessionId: 'sess-1',
    includeGlobal: true,
    from: T0,
    to: T0 + DAY,
  })
  assert.deepEqual(both.map((item) => item.taskId), ['session-1', 'global-1'])

  const onlySession = h.queries.occurrences({ sessionId: 'sess-1', from: T0, to: T0 + DAY })
  assert.deepEqual(onlySession.map((item) => item.taskId), ['session-1'])

  const onlyGlobal = h.queries.occurrences({ sessionId: null, from: T0, to: T0 + DAY })
  assert.deepEqual(onlyGlobal.map((item) => item.taskId), ['global-1'])
})

test('occurrences: 被过滤的会话项不遮蔽同 taskId 的全局项（先过滤再判重）', () => {
  const afterConfig = { kind: 'after', delayMs: MINUTE }
  const scopes = new Map([
    [
      'sess-1',
      [
        makeTask({
          taskId: 'shared',
          sessionId: 'sess-1',
          available: false,
          triggerType: 'after',
          triggerConfig: afterConfig,
        }),
        makeTask({
          taskId: 'both',
          sessionId: 'sess-1',
          triggerType: 'after',
          triggerConfig: afterConfig,
        }),
      ],
    ],
    [
      null,
      [
        makeTask({
          taskId: 'shared',
          sessionId: null,
          triggerType: 'after',
          triggerConfig: afterConfig,
        }),
        makeTask({
          taskId: 'both',
          sessionId: null,
          triggerType: 'after',
          triggerConfig: afterConfig,
        }),
      ],
    ],
  ])
  const nextAt = new Map([
    ['shared', T0 + MINUTE],
    ['both', T0 + 2 * MINUTE],
  ])
  const h = makeStaticQueryHarness(scopes, { nextAt })

  const list = h.queries.occurrences({
    sessionId: 'sess-1',
    includeGlobal: true,
    from: T0,
    to: T0 + DAY,
  })
  assert.deepEqual(
    list.map((item) => [item.taskId, item.sessionId, item.at]),
    [
      // 会话项 available=false 被过滤 → 全局项补上。
      ['shared', null, T0 + MINUTE],
      // 会话项可用 → 保持会话优先，只出现一次。
      ['both', 'sess-1', T0 + 2 * MINUTE],
    ],
  )
})

test('occurrences: 真实 createTimer + 真实 B10 trigger 槽；推进时钟/重复查询不漂移', () => {
  // 起点故意不在整点：periodic 槽 = listen 时刻 + interval，而不是整点网格。
  const start = T0 + 7 * MINUTE
  const clock = new FakeClock(start)
  const logger = makeTriggerLogger()
  const taskStorage = makeTaskStorage()
  const afterTask = makeTask({
    taskId: 'after-real',
    sessionId: null,
    name: '饭后提醒',
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: MINUTE },
  })
  const periodicTask = makeTask({
    taskId: 'periodic-real',
    sessionId: null,
    triggerType: 'periodic',
    triggerConfig: { kind: 'periodic', intervalMs: HOUR },
  })
  taskStorage.setTasks(null, [afterTask, periodicTask])

  const timerErrors = []
  const timer = createTimer({
    clock,
    onError: (error, info) => timerErrors.push({ error, info }),
  })
  const manager = createTriggerManager({
    timer,
    taskStorage,
    clock,
    timeZone: 'UTC',
    logger: logger.logger,
    sendTrigger: () => {},
  })
  for (const trigger of createTimeTriggers()) {
    manager.register(trigger)
  }
  manager.listenTask(afterTask)
  manager.listenTask(periodicTask)

  const queries = createTaskQueries({
    taskStorage,
    triggerManager: manager,
    clock,
    timeZone: 'UTC',
    logger: logger.logger,
  })

  // after：真实槽 = listen 时刻 + clamp 后 delay；查询读同一个槽。
  const afterSlot = start + MINUTE
  assert.equal(manager.getNextAt('after-real'), afterSlot)
  assert.equal(queries.nextAt('after-real'), afterSlot)
  const afterRange = { from: T0, to: T0 + DAY, taskIds: ['after-real'] }
  const expectedAfter = [
    {
      taskId: 'after-real',
      sessionId: null,
      name: '饭后提醒',
      triggerType: 'after',
      at: afterSlot,
      kind: 'after',
      approximate: false,
    },
  ]
  assert.deepEqual(queries.occurrences(afterRange), expectedAfter)

  // periodic：真实槽 = listen 时刻 + interval，按 next + k*interval 展开。
  const periodicSlot = start + HOUR
  assert.equal(manager.getNextAt('periodic-real'), periodicSlot)
  const periodicRange = { from: T0, to: T0 + 4 * HOUR, taskIds: ['periodic-real'] }
  const expectedPeriodic = [periodicSlot, periodicSlot + HOUR, periodicSlot + 2 * HOUR]
  const periodic = queries.occurrences(periodicRange)
  assert.deepEqual(periodic.map((item) => item.at), expectedPeriodic)
  assert.ok(
    periodic.every((item) => (item.at - periodicSlot) % HOUR === 0),
    '排点必须落在 next + k*interval 上',
  )
  assert.ok(periodic.every((item) => item.kind === 'periodic' && item.approximate === false))

  // 推进时钟但未到点：槽与排点都不漂移（重复查询同值）。
  clock.advance(30_000)
  assert.equal(manager.getNextAt('after-real'), afterSlot)
  assert.equal(manager.getNextAt('periodic-real'), periodicSlot)
  assert.deepEqual(queries.occurrences(afterRange), expectedAfter)
  assert.deepEqual(queries.occurrences(periodicRange), periodic)

  manager.close()
  timer.close()
  assert.deepEqual(timerErrors, [])
})

test('occurrences: 参数校验（非整数 / from>to / 跨度>62天 / 非法 taskIds）', async () => {
  const h = makeQueryHarness()
  assertInvalidInput(() => h.queries.occurrences())
  assertInvalidInput(() => h.queries.occurrences(null))
  assertInvalidInput(() => h.queries.occurrences({ from: T0 + 0.5, to: T0 + 1 }))
  assertInvalidInput(() => h.queries.occurrences({ from: T0, to: T0 + 0.5 }))
  assertInvalidInput(() => h.queries.occurrences({ from: T0 + 1, to: T0 }))
  assertInvalidInput(() =>
    h.queries.occurrences({ from: T0, to: T0 + 62 * DAY + 1 }),
  )
  assertInvalidInput(() => h.queries.occurrences({ from: T0, to: T0 + DAY, taskIds: 'x' }))
  assertInvalidInput(() => h.queries.occurrences({ from: T0, to: T0 + DAY, taskIds: [1] }))
  assertInvalidInput(() => h.queries.occurrences({ from: T0, to: T0 + DAY, taskIds: [''] }))
  assertInvalidInput(() =>
    h.queries.occurrences({ from: T0, to: T0 + DAY, sessionId: 42 }),
  )
  assertInvalidInput(() =>
    h.queries.occurrences({ from: T0, to: T0 + DAY, includeGlobal: 'yes' }),
  )
})

test('occurrences: 62 天整可查；上限每任务 100 条、总计 2000 条', async () => {
  const h = makeQueryHarness()
  const span = { from: T0, to: T0 + 62 * DAY }
  assert.doesNotThrow(() => h.queries.occurrences(span))

  await h.seed(
    null,
    makeTaskConfig({
      taskId: 'dense',
      triggerType: 'cron',
      triggerConfig: { kind: 'cron', expression: '* * * * *' },
    }),
  )
  const one = h.queries.occurrences({ from: T0, to: T0 + 2 * DAY })
  assert.equal(one.length, 100, '每任务上限 100')

  const total = makeQueryHarness()
  for (let i = 0; i < 25; i += 1) {
    await total.seed(
      null,
      makeTaskConfig({
        taskId: `dense-${String(i).padStart(2, '0')}`,
        triggerType: 'cron',
        triggerConfig: { kind: 'cron', expression: '* * * * *' },
      }),
    )
  }
  const many = total.queries.occurrences({ from: T0, to: T0 + 2 * DAY })
  assert.equal(many.length, 2000, '总上限 2000')
  const perTask = new Map()
  for (const item of many) {
    perTask.set(item.taskId, (perTask.get(item.taskId) ?? 0) + 1)
  }
  assert.ok([...perTask.values()].every((count) => count <= 100))
})

test('occurrences: 查询不 openScope / 不改变任务数', async () => {
  const h = makeQueryHarness()
  await h.seed('sess-1', makeTaskConfig({ taskId: 'task-a' }), { nextAt: T0 + MINUTE })
  const opensBefore = h.configStore.opens.length
  const sessionsBefore = h.taskStorage.listSessions()

  h.queries.occurrences({ sessionId: 'ghost', includeGlobal: true, from: T0, to: T0 + DAY })
  h.queries.listTasks({ sessionId: 'ghost', includeGlobal: true })
  h.queries.taskDetail({ sessionId: 'ghost', taskId: 'task-a' })
  h.queries.nextAt('task-a')

  assert.equal(h.configStore.opens.length, opensBefore)
  assert.deepEqual(h.taskStorage.listSessions(), sessionsBefore)
  assert.equal(h.configStore.opens.includes('ghost'), false)
})
