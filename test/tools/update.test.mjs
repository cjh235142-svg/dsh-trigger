/**
 * B18 《工具层设计》§10-4：trigger_update（读 → 重建 base spec → patch 覆盖 → task.update）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  assertStoreError,
  commandsOf,
  makeExec,
  makeHarness,
  SESS,
  T0,
} from './helpers.mjs'

/** 造一条 canonical 任务（after 触发 + 表达式动作 + delay/limit）。 */
function seedAfterTask(h, overrides = {}) {
  return h.taskStorage.seedTask({
    taskId: 't-1',
    sessionId: SESS,
    version: 3,
    config: {
      name: '日报',
      available: false,
      triggerType: 'after',
      triggerConfig: { kind: 'after', delayMs: 1000 },
      triggerEvents: ['manual.tick'],
      filterConfig: 'mood == "calm"',
      actionConfig: 'sendPrompt("hi")',
      delayConfig: { delayMs: 5000 },
      limitConfig: { maxPerDay: 2 },
      ...overrides,
    },
    state: { executedToday: 1, executedTotal: 5, lastActionTime: T0 },
  })
}

test('B18 §10-4: 读当前任务 → 重建 base spec → patch 覆盖 → task.update', async () => {
  const h = makeHarness()
  seedAfterTask(h)
  h.inbox.setResponder(() => ({ task: { taskId: 't-1', version: 4 } }))

  const result = await h
    .get('trigger_update')
    .execute({ taskId: 't-1', patch: { filter: 'mood == "busy"' } }, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS])
  assert.deepEqual(commandsOf(h.inbox), [
    {
      kind: 'task.update',
      sessionId: SESS,
      taskId: 't-1',
      spec: {
        name: '日报',
        available: false,
        trigger: { type: 'after', delayMs: 1000 },
        events: ['manual.tick'],
        filter: 'mood == "busy"',
        actions: [{ kind: 'expression', source: 'sendPrompt("hi")' }],
        delayMs: 5000,
        maxPerDay: 2,
        maxTotal: null,
      },
    },
  ])
  assert.deepEqual(result, { ok: true, task: { taskId: 't-1', version: 4 } })
})

test('B18 §10-4: deliveryHint 只在任务显式配置过时回读；patch 可改写', async () => {
  const h = makeHarness()
  seedAfterTask(h, { deliveryHint: false })
  h.inbox.setResponder(() => ({ task: { taskId: 't-1', version: 4 } }))

  await h.get('trigger_update').execute({ taskId: 't-1', patch: { name: '改名' } }, makeExec())
  assert.equal(commandsOf(h.inbox)[0].spec.deliveryHint, false)
  assert.equal(commandsOf(h.inbox)[0].spec.name, '改名')

  await h.get('trigger_update').execute({ taskId: 't-1', patch: { deliveryHint: true } }, makeExec())
  assert.equal(commandsOf(h.inbox)[1].spec.deliveryHint, true)
})

test('B18 §10-4: canonical → spec 还原（at/event/variable/keyword/shell + 缺省 null 字段）', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_update')

  h.taskStorage.seedTask({
    taskId: 't-at',
    sessionId: SESS,
    config: {
      triggerType: 'at',
      triggerConfig: { kind: 'at', at: '2026-01-01T08:00:00' },
    },
  })
  await tool.execute({ taskId: 't-at', patch: { available: true } }, makeExec())

  assert.deepEqual(commandsOf(h.inbox)[0].spec, {
    trigger: { type: 'at', at: '2026-01-01T08:00:00' },
    events: [],
    filter: null,
    actions: [],
    delayMs: null,
    maxPerDay: null,
    maxTotal: null,
    available: true,
  })
  // 原任务没有 name，重建的 spec 也不带 name。
  assert.equal(Object.hasOwn(commandsOf(h.inbox)[0].spec, 'name'), false)

  h.taskStorage.seedTask({
    taskId: 't-event',
    sessionId: SESS,
    config: {
      triggerType: 'event',
      triggerConfig: { kind: 'event', events: ['build.done', 'global/x'] },
      triggerEvents: ['build.done', 'global/x'],
    },
  })
  await tool.execute({ taskId: 't-event', patch: { name: '监听' } }, makeExec())
  assert.deepEqual(commandsOf(h.inbox)[1].spec.trigger, {
    type: 'event',
    events: ['build.done', 'global/x'],
  })
  assert.equal(commandsOf(h.inbox)[1].spec.name, '监听')

  h.taskStorage.seedTask({
    taskId: 't-var',
    sessionId: SESS,
    config: {
      triggerType: 'variable',
      triggerConfig: { kind: 'variable', name: 'mood' },
      triggerEvents: ['var:mood'],
    },
  })
  await tool.execute({ taskId: 't-var', patch: { maxTotal: 9 } }, makeExec())
  assert.deepEqual(commandsOf(h.inbox)[2].spec.trigger, {
    type: 'variable',
    name: 'mood',
  })
  assert.equal(commandsOf(h.inbox)[2].spec.maxTotal, 9)

  h.taskStorage.seedTask({
    taskId: 't-keyword',
    sessionId: SESS,
    config: {
      triggerType: 'keyword',
      triggerConfig: {
        kind: 'keyword',
        keywords: ['部署完成'],
        source: 'assistant',
        caseSensitive: true,
        cooldownTurns: 3,
      },
    },
  })
  await tool.execute({ taskId: 't-keyword', patch: { maxTotal: 3 } }, makeExec())
  assert.deepEqual(commandsOf(h.inbox)[3].spec.trigger, {
    type: 'keyword',
    keywords: ['部署完成'],
    source: 'assistant',
    caseSensitive: true,
    cooldownTurns: 3,
  })
  assert.equal(commandsOf(h.inbox)[3].spec.maxTotal, 3)

  h.taskStorage.seedTask({
    taskId: 't-shell',
    sessionId: SESS,
    config: {
      triggerType: 'shell',
      triggerConfig: { kind: 'shell', command: 'uptime', intervalMs: 60_000, once: true },
    },
  })
  await tool.execute({ taskId: 't-shell', patch: { delayMs: 1000 } }, makeExec())
  assert.deepEqual(commandsOf(h.inbox)[4].spec.trigger, {
    type: 'shell',
    command: 'uptime',
    intervalMs: 60_000,
    once: true,
  })
})

test('B18 §10-4: patch.trigger 整体替换 trigger 规格', async () => {
  const h = makeHarness()
  seedAfterTask(h)

  await h.get('trigger_update').execute(
    { taskId: 't-1', patch: { trigger: { type: 'cron', expression: '0 9 * * *' } } },
    makeExec(),
  )

  const { spec } = commandsOf(h.inbox)[0]
  assert.deepEqual(spec.trigger, { type: 'cron', expression: '0 9 * * *' })
  // 其它字段仍是 base spec 的值。
  assert.equal(spec.name, '日报')
  assert.deepEqual(spec.events, ['manual.tick'])
})

test('B18 §10-4: 空 patch → invalid-input（不投递命令）', async () => {
  const h = makeHarness()
  seedAfterTask(h)

  await assertStoreError(
    () => h.get('trigger_update').execute({ taskId: 't-1', patch: {} }, makeExec()),
    'invalid-input',
  )
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS])
  assert.deepEqual(h.inbox.posts, [])
})

test('B18 §10-4: 非法 patch（非对象/未知字段）→ invalid-input', async () => {
  const h = makeHarness()
  seedAfterTask(h)
  const tool = h.get('trigger_update')

  for (const patch of [null, [], 'x', { unknown: 1 }, { taskId: 't-2' }]) {
    await assertStoreError(() => tool.execute({ taskId: 't-1', patch }, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.inbox.posts, [])
})

test('B18 §10-4: taskId 缺失/空 → invalid-input', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_update')

  for (const taskId of [undefined, null, '', 1]) {
    await assertStoreError(
      () => tool.execute({ taskId, patch: { available: true } }, makeExec()),
      'invalid-input',
    )
  }
})

test('B18 §10-4: 任务不存在/跨会话 → not-found（B16 语义在工具层提前判定）', async () => {
  const h = makeHarness()
  // 同 taskId 在别的会话：从 sess-1 视角读不到。
  h.taskStorage.seedTask({ taskId: 't-1', sessionId: 'sess-2' })

  await assertStoreError(
    () => h.get('trigger_update').execute({ taskId: 't-1', patch: { available: true } }, makeExec()),
    'not-found',
  )
  assert.deepEqual(h.inbox.posts, [])
})

test('B18 §10-4: scope=global 时读全局任务并投递 sessionId=null', async () => {
  const h = makeHarness()
  h.taskStorage.seedTask({
    taskId: 'g-1',
    sessionId: null,
    config: { triggerType: 'cron', triggerConfig: { kind: 'cron', expression: '0 9 * * *' } },
  })

  await h
    .get('trigger_update')
    .execute({ scope: 'global', taskId: 'g-1', patch: { available: true } }, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [null])
  assert.deepEqual(commandsOf(h.inbox), [
    {
      kind: 'task.update',
      sessionId: null,
      taskId: 'g-1',
      spec: {
        trigger: { type: 'cron', expression: '0 9 * * *' },
        events: [],
        filter: null,
        actions: [],
        delayMs: null,
        maxPerDay: null,
        maxTotal: null,
        available: true,
      },
    },
  ])
})
