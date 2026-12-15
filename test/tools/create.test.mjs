/**
 * B18 《工具层设计》§10-2：trigger_create 参数 → task.create 命令。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  assertStoreError,
  commandsOf,
  makeExec,
  makeHarness,
  SESS,
} from './helpers.mjs'

test('B18 §10-2: trigger_create 原样组装 task.create（仅 trigger 字段）', async () => {
  const h = makeHarness()
  h.inbox.setResponder(() => ({ task: { taskId: 't-1', version: 1 } }))

  const result = await h
    .get('trigger_create')
    .execute({ trigger: { type: 'after', delayMs: 5000 } }, makeExec())

  assert.deepEqual(commandsOf(h.inbox), [
    {
      kind: 'task.create',
      sessionId: SESS,
      spec: { trigger: { type: 'after', delayMs: 5000 } },
    },
  ])
  assert.deepEqual(result, { ok: true, task: { taskId: 't-1', version: 1 } })
  // 写操作不走 ensureScope（由 B16 命令管线自己打开作用域）。
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [])
})

test('B18 §10-2: 创建结果补充 triggerConfig/nextAt/事件全名/无动作提醒', async () => {
  const h = makeHarness()
  h.inbox.setResponder(() => ({ task: { taskId: 't-e1', version: 1 } }))
  h.taskStorage.seedTask({
    taskId: 't-e1',
    config: {
      triggerType: 'event',
      triggerConfig: { kind: 'event', events: ['deploy.done'] },
      triggerEvents: ['deploy.done'],
      actionConfig: null,
    },
  })
  h.lifecycle.setNextAt(null)

  const result = await h.get('trigger_create').execute(
    { trigger: { type: 'event', events: ['deploy.done'] } },
    makeExec(),
  )

  assert.equal(result.task.taskId, 't-e1')
  assert.deepEqual(result.triggerConfig, { kind: 'event', events: ['deploy.done'] })
  assert.deepEqual(result.resolvedTriggerEvents, [`${SESS}/deploy.done`])
  assert.equal(result.deliveryHint, true)
  assert.equal(result.nextAt, null)
  assert.equal(result.nextAtLocal, null)
  assert.match(result.warnings[0], /没有 actions/)
})

test('B18 §10-2: 有动作时不产生 warnings，nextAt 回显本地时间', async () => {
  const h = makeHarness()
  h.inbox.setResponder(() => ({ task: { taskId: 't-a1', version: 1 } }))
  h.taskStorage.seedTask({
    taskId: 't-a1',
    config: { triggerType: 'cron', triggerConfig: { kind: 'cron', expression: '0 9 * * *' }, actionConfig: 'sendPrompt("hi")' },
  })
  h.lifecycle.setNextAt(1_797_000_000_000)

  const result = await h.get('trigger_create').execute(
    { trigger: { type: 'cron', expression: '0 9 * * *' }, actions: [{ kind: 'sendPrompt', prompt: 'hi' }] },
    makeExec(),
  )

  assert.equal('warnings' in result, false)
  assert.equal(result.nextAt, 1_797_000_000_000)
  assert.match(result.nextAtLocal, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
})

test('B18 §10-2: trigger_create 透传 deliveryHint（缺省不下发 = Host 默认开）', async () => {
  const h = makeHarness()
  h.inbox.setResponder(() => ({ task: { taskId: 't-1', version: 1 } }))

  await h.get('trigger_create').execute({
    trigger: { type: 'after', delayMs: 1000 },
    deliveryHint: false,
  }, makeExec())

  assert.deepEqual(commandsOf(h.inbox)[0].spec, {
    trigger: { type: 'after', delayMs: 1000 },
    deliveryHint: false,
  })

  await h.get('trigger_create').execute({
    trigger: { type: 'after', delayMs: 1000 },
  }, makeExec())
  assert.equal('deliveryHint' in commandsOf(h.inbox)[1].spec, false)
})

test('B18 §10-2: trigger_create 的 scope 翻译成 sessionId（global → null）', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_create')
  const trigger = { type: 'after', delayMs: 1000 }

  await tool.execute({ trigger, scope: 'sess-2' }, makeExec())
  await tool.execute({ trigger, scope: 'global' }, makeExec())
  await tool.execute({ trigger, scope: '' }, makeExec())

  assert.deepEqual(
    commandsOf(h.inbox).map((command) => command.sessionId),
    ['sess-2', null, SESS],
  )
})

test('B18 §10-2: 各 trigger 类型原样透传', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_create')
  const triggers = [
    { type: 'at', at: '2026-01-01T08:00:00' },
    { type: 'at', relativeMs: 60_000 },
    { type: 'after', delayMs: 1000 },
    {
      type: 'periodic',
      intervalMs: 60_000,
      jitterMs: 5000,
      random: { kind: 'uniform', minMs: 1000, maxMs: 2000 },
    },
    { type: 'cron', expression: '0 9 * * 1-5' },
    { type: 'event', events: ['build.done', 'global/deploy'] },
    { type: 'variable', name: 'mood' },
    {
      type: 'keyword',
      keywords: ['部署完成'],
      source: 'both',
      caseSensitive: false,
      cooldownTurns: 2,
    },
    {
      type: 'shell',
      command: 'uptime',
      cwd: '/tmp',
      intervalMs: 60_000,
      timeoutMs: 5000,
      condition: { kind: 'exit', op: '==', value: 0 },
      once: true,
      burst: { intervalMs: 1000, count: 3 },
    },
    {
      type: 'web',
      url: 'https://example.com/health',
      intervalMs: 60_000,
      timeoutMs: 5000,
      maxBytes: 1024,
      condition: { kind: 'status', op: '==', value: 200 },
      once: true,
      burst: { intervalMs: 1000, count: 3 },
    },
  ]

  for (const trigger of triggers) {
    await tool.execute({ trigger }, makeExec())
  }

  const commands = commandsOf(h.inbox)
  assert.equal(commands.length, triggers.length)
  for (const [index, trigger] of triggers.entries()) {
    assert.deepEqual(commands[index].spec.trigger, trigger)
  }
})

test('B18 §10-2: 可选字段只在提供时带上', async () => {
  const h = makeHarness()
  const trigger = { type: 'cron', expression: '0 9 * * *' }

  await h.get('trigger_create').execute({ trigger }, makeExec())
  assert.deepEqual(Object.keys(commandsOf(h.inbox)[0].spec), ['trigger'])

  const fullArgs = {
    trigger,
    name: '晨报',
    available: false,
    events: ['a.b', 'global/c.d'],
    filter: 'mood == "calm"',
    actions: [
      { kind: 'sendPrompt', prompt: '早上好' },
      { kind: 'setVar', name: 'x', expression: '1 + 1' },
    ],
    delayMs: 5000,
    maxPerDay: 3,
    maxTotal: 100,
  }
  await h.get('trigger_create').execute(fullArgs, makeExec())
  assert.deepEqual(commandsOf(h.inbox)[1].spec, {
    trigger,
    name: '晨报',
    available: false,
    events: ['a.b', 'global/c.d'],
    filter: 'mood == "calm"',
    actions: fullArgs.actions,
    delayMs: 5000,
    maxPerDay: 3,
    maxTotal: 100,
  })
})

test('B18 §10-2: 缺少/非法 trigger → invalid-input 且不投递命令', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_create')

  for (const args of [{}, { trigger: null }, { trigger: [] }, { trigger: 'after' }]) {
    await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.inbox.posts, [])
})
