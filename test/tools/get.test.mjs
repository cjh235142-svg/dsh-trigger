/**
 * B18 《工具层设计》§10-6：trigger_get（无 taskId=列表，有 taskId=详情）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  assertStoreError,
  makeExec,
  makeHarness,
  SESS,
  T0,
} from './helpers.mjs'

/** 预置 4 条任务：不同 triggerType/available/name/state。 */
function seedTasks(h) {
  h.taskStorage.seedTask({
    taskId: 't-a',
    sessionId: SESS,
    config: { name: 'alpha', available: false, triggerType: 'cron' },
    version: 1,
    state: { executedToday: 0, executedTotal: 2, lastActionTime: null },
  })
  h.taskStorage.seedTask({
    taskId: 't-b',
    sessionId: SESS,
    config: { name: 'beta', triggerType: 'at' },
    version: 2,
    state: { executedToday: 1, executedTotal: 3, lastActionTime: T0 },
  })
  h.taskStorage.seedTask({
    taskId: 't-c',
    sessionId: SESS,
    config: { name: 'gamma', triggerType: 'cron' },
    version: 1,
  })
  h.taskStorage.seedTask({
    taskId: 't-d',
    sessionId: SESS,
    config: { triggerType: 'periodic' },
    version: 1,
  })
}

test('B18 §10-6: 无 taskId → 列表（排序/字段/total/hasMore）', async () => {
  const h = makeHarness()
  seedTasks(h)

  const result = await h.get('trigger_get').execute({}, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS])
  assert.deepEqual(result, {
    ok: true,
    items: [
      {
        taskId: 't-a',
        name: 'alpha',
        triggerType: 'cron',
        available: false,
        version: 1,
        executedToday: 0,
        executedTotal: 2,
        lastActionTime: null,
        actionConfig: null,
        nextAt: null,
        nextAtLocal: null,
      },
      {
        taskId: 't-b',
        name: 'beta',
        triggerType: 'at',
        available: true,
        version: 2,
        executedToday: 1,
        executedTotal: 3,
        lastActionTime: T0,
        actionConfig: null,
        nextAt: null,
        nextAtLocal: null,
      },
      {
        taskId: 't-c',
        name: 'gamma',
        triggerType: 'cron',
        available: true,
        version: 1,
        executedToday: 0,
        executedTotal: 0,
        lastActionTime: null,
        actionConfig: null,
        nextAt: null,
        nextAtLocal: null,
      },
      {
        taskId: 't-d',
        name: null,
        triggerType: 'periodic',
        available: true,
        version: 1,
        executedToday: 0,
        executedTotal: 0,
        lastActionTime: null,
        actionConfig: null,
        nextAt: null,
        nextAtLocal: null,
      },
    ],
    total: 4,
    hasMore: false,
  })
  // 列表返回 actionConfig 摘要与 nextAt，但不返回详情级字段（如 filterConfig/state）。
  for (const item of result.items) {
    assert.equal(Object.hasOwn(item, 'filterConfig'), false)
    assert.equal(Object.hasOwn(item, 'state'), false)
  }
})

test('B18 §10-6: 列表过滤 availableOnly / triggerType', async () => {
  const h = makeHarness()
  seedTasks(h)
  const tool = h.get('trigger_get')

  const availableOnly = await tool.execute({ availableOnly: true }, makeExec())
  assert.deepEqual(
    availableOnly.items.map((item) => item.taskId),
    ['t-b', 't-c', 't-d'],
  )
  assert.equal(availableOnly.total, 3)

  const cron = await tool.execute({ triggerType: 'cron' }, makeExec())
  assert.deepEqual(
    cron.items.map((item) => item.taskId),
    ['t-a', 't-c'],
  )

  const both = await tool.execute({ availableOnly: true, triggerType: 'cron' }, makeExec())
  assert.deepEqual(
    both.items.map((item) => item.taskId),
    ['t-c'],
  )
})

test('B18 §10-6: 列表分页（limit/offset/total/hasMore）', async () => {
  const h = makeHarness()
  seedTasks(h)
  const tool = h.get('trigger_get')

  const page = await tool.execute({ limit: 2, offset: 1 }, makeExec())
  assert.deepEqual(
    page.items.map((item) => item.taskId),
    ['t-b', 't-c'],
  )
  assert.equal(page.total, 4)
  assert.equal(page.hasMore, true)

  const tail = await tool.execute({ limit: 2, offset: 3 }, makeExec())
  assert.deepEqual(
    tail.items.map((item) => item.taskId),
    ['t-d'],
  )
  assert.equal(tail.total, 4)
  assert.equal(tail.hasMore, false)

  // limit 越界 clamp 到 [1, 200]；offset 负数视为 0。
  const clamped = await tool.execute({ limit: 999, offset: -5 }, makeExec())
  assert.equal(clamped.items.length, 4)
  assert.equal(clamped.hasMore, false)
  const tiny = await tool.execute({ limit: 0 }, makeExec())
  assert.equal(tiny.items.length, 1)
  assert.equal(tiny.hasMore, true)
})

test('B18 §10-6: 有 taskId → 详情（字段齐全、表达式原样）', async () => {
  const h = makeHarness()
  h.taskStorage.seedTask({
    taskId: 't-b',
    sessionId: SESS,
    version: 2,
    config: {
      name: '监听',
      available: true,
      triggerType: 'event',
      triggerConfig: { kind: 'event', events: ['x.y', 'global/z'] },
      triggerEvents: ['x.y', 'global/z'],
      filterConfig: 'mood == "calm"',
      actionConfig: 'sendPrompt("hi"); x = 1',
      delayConfig: { delayMs: 5000 },
      limitConfig: { maxPerDay: 2, maxTotal: 100 },
    },
    state: { executedToday: 1, executedTotal: 3, lastActionTime: T0 },
  })

  const result = await h.get('trigger_get').execute({ taskId: 't-b' }, makeExec())

  assert.deepEqual(result, {
    ok: true,
    taskId: 't-b',
    sessionId: SESS,
    name: '监听',
    available: true,
    version: 2,
    triggerType: 'event',
    triggerEvents: ['x.y', 'global/z'],
    triggerConfig: { kind: 'event', events: ['x.y', 'global/z'] },
    filterConfig: 'mood == "calm"',
    actionConfig: 'sendPrompt("hi"); x = 1',
    delayConfig: { delayMs: 5000 },
    limitConfig: { maxPerDay: 2, maxTotal: 100 },
    deliveryHint: true,
    state: { executedToday: 1, executedTotal: 3, lastActionTime: T0 },
    nextAt: null,
    nextAtLocal: null,
  })
})

test('B18 §10-6: 详情带 nextAt/nextAtLocal（lifecycle.nextAt 原样；null 不回显本地时间）', async () => {
  const h = makeHarness()
  h.taskStorage.seedTask({ taskId: 't-next', sessionId: SESS, version: 1 })
  h.lifecycle.setNextAt(T0 + 3_600_000)

  const result = await h.get('trigger_get').execute({ taskId: 't-next' }, makeExec())

  assert.equal(result.nextAt, T0 + 3_600_000)
  assert.match(result.nextAtLocal, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  assert.deepEqual(h.lifecycle.nextAtCalls, ['t-next'])

  // 列表对当前页每条任务计算 nextAt（只算当前页，不为整表计算）。
  h.lifecycle.nextAtCalls.length = 0
  await h.get('trigger_get').execute({}, makeExec())
  assert.deepEqual(h.lifecycle.nextAtCalls, ['t-next'])
})

test('B18 §10-6: 详情缺省字段用 null 补齐（name/filter/action/delay/limit）', async () => {
  const h = makeHarness()
  h.taskStorage.seedTask({ taskId: 't-plain', sessionId: SESS })

  const result = await h.get('trigger_get').execute({ taskId: 't-plain' }, makeExec())

  assert.equal(result.name, null)
  assert.equal(result.filterConfig, null)
  assert.equal(result.actionConfig, null)
  assert.equal(result.delayConfig, null)
  assert.equal(result.limitConfig, null)
  assert.deepEqual(result.triggerEvents, [])
})

test('B18 §10-6: 详情 not-found（任务不存在/跨会话）', async () => {
  const h = makeHarness()
  h.taskStorage.seedTask({ taskId: 't-other', sessionId: 'sess-2' })

  await assertStoreError(
    () => h.get('trigger_get').execute({ taskId: 't-other' }, makeExec()),
    'not-found',
  )
})

test('B18 §10-6: scope=global → ensureScope(null)，读全局任务', async () => {
  const h = makeHarness()
  h.taskStorage.seedTask({ taskId: 'g-1', sessionId: null, config: { triggerType: 'cron' } })

  const result = await h.get('trigger_get').execute({ scope: 'global', taskId: 'g-1' }, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [null])
  assert.equal(result.taskId, 'g-1')
  assert.equal(result.sessionId, null)
})

test('B18 §10-6: 非法过滤/分页参数 → invalid-input', async () => {
  const h = makeHarness()
  seedTasks(h)
  const tool = h.get('trigger_get')

  for (const args of [
    { availableOnly: 'yes' },
    { triggerType: 5 },
    { limit: '10' },
    { offset: '0' },
    { taskId: '' },
    { taskId: 1 },
  ]) {
    await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
  }
})

test('B18 §10-6: taskId 数组 → 批量详情（保序、去重、缺失放 missing、不嵌套 ok）', async () => {
  const h = makeHarness()
  seedTasks(h)

  const result = await h.get('trigger_get').execute(
    { taskId: ['t-b', 't-missing', 't-a', 't-b'] },
    makeExec(),
  )

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS])
  assert.deepEqual(result.missing, ['t-missing'])
  assert.deepEqual(result.items.map((item) => item.taskId), ['t-b', 't-a'])
  assert.equal(result.items[0].ok, undefined)
  assert.equal(result.items[0].nextAt, null)
  assert.equal(result.items[0].nextAtLocal, null)
  assert.equal(result.items[0].sessionId, SESS)
})

test('B18 §10-6: 批量详情中缺失任务不报错；单值缺失仍 not-found', async () => {
  const h = makeHarness()
  seedTasks(h)

  const batch = await h.get('trigger_get').execute({ taskId: ['nope-1', 'nope-2'] }, makeExec())
  assert.deepEqual(batch, { ok: true, items: [], missing: ['nope-1', 'nope-2'] })

  await assertStoreError(
    () => h.get('trigger_get').execute({ taskId: 'nope-1' }, makeExec()),
    'not-found',
  )
})

test('B18 §10-6: 批量参数校验（空数组/非字符串元素/超过 50）→ invalid-input 且不读作用域', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_get')
  const tooMany = Array.from({ length: 51 }, (_item, index) => `t-${index}`)

  for (const taskId of [[], ['t-a', 7], tooMany, ['']]) {
    await assertStoreError(() => tool.execute({ taskId }, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [])
})

test('B18 §10-6: 批量作用域一次解析，其他会话的任务归入 missing', async () => {
  const h = makeHarness()
  h.taskStorage.seedTask({ taskId: 'mine', sessionId: SESS })
  h.taskStorage.seedTask({ taskId: 'other', sessionId: 'sess-2' })

  const result = await h.get('trigger_get').execute({ taskId: ['mine', 'other'] }, makeExec())

  assert.deepEqual(result.items.map((item) => item.taskId), ['mine'])
  assert.deepEqual(result.missing, ['other'])
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS])
})
