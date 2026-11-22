/**
 * P1 §7.2：B16 命令成功 / 一次性收尾 / 启动恢复的 onChange 事件。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { makeHarness, makeSpec } from './helpers.mjs'

test('changed: create / update / delete / var / session 各 emit 一次且 payload 正确', async () => {
  const h = makeHarness()
  const events = []
  h.lifecycle.onChanged((change) => events.push(change))

  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: makeSpec({ taskId: 'task-1' }),
  })
  assert.deepEqual(events, [
    { sessionId: 'sess-1', taskId: 'task-1', reason: 'created', version: 1 },
  ])

  const updated = await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: 'sess-1',
    taskId: 'task-1',
    spec: makeSpec({ taskId: 'task-1', name: '改名' }),
  })
  assert.deepEqual(events.at(-1), {
    sessionId: 'sess-1',
    taskId: 'task-1',
    reason: 'updated',
    version: updated.task.version,
  })

  await h.lifecycle.handleCommand({ kind: 'var.set', sessionId: 'sess-1', name: 'x', value: 1 })
  assert.deepEqual(events.at(-1), { sessionId: 'sess-1', taskId: null, reason: 'var' })

  await h.lifecycle.handleCommand({
    kind: 'task.delete',
    sessionId: 'sess-1',
    taskId: created.task.taskId,
  })
  assert.deepEqual(events.at(-1), { sessionId: 'sess-1', taskId: 'task-1', reason: 'deleted' })

  await h.lifecycle.handleCommand(
    { kind: 'session.cleanup', sessionId: 'sess-1' },
    { internal: true },
  )
  assert.deepEqual(events.at(-1), { sessionId: 'sess-1', taskId: null, reason: 'session' })

  assert.deepEqual(
    events.map((change) => change.reason),
    ['created', 'updated', 'var', 'deleted', 'session'],
  )
})

test('changed: 命令失败不 emit（失败已回滚）', async () => {
  const h = makeHarness()
  const events = []
  h.lifecycle.onChanged((change) => events.push(change))

  await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: makeSpec({ taskId: 'dup' }),
  })
  await assert.rejects(() =>
    h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: 'sess-1',
      spec: makeSpec({ taskId: 'dup' }),
    }),
  )
  await assert.rejects(() =>
    h.lifecycle.handleCommand({ kind: 'task.teleport', sessionId: 'sess-1' }),
  )

  assert.deepEqual(
    events.map((change) => change.reason),
    ['created'],
  )
  assert.equal(events.length, 1)
})

test('changed: deleteTask（B15 一次性收尾）成功后 emit deleted', async () => {
  const h = makeHarness()
  const events = []
  h.lifecycle.onChanged((change) => events.push(change))

  await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: makeSpec({ taskId: 'task-1' }),
  })
  await h.lifecycle.deleteTask('sess-1', 'task-1')

  assert.deepEqual(events.at(-1), {
    sessionId: 'sess-1',
    taskId: 'task-1',
    reason: 'deleted',
  })
  assert.equal(events.length, 2)
})

test('changed: start 成功后 emit restored 一次；重复 start 不重复', async () => {
  const h = makeHarness()
  const events = []
  h.lifecycle.onChanged((change) => events.push(change))

  await h.lifecycle.start()
  await h.lifecycle.start()

  assert.deepEqual(events, [{ sessionId: null, taskId: null, reason: 'restored' }])
})

test('changed: start 失败不 emit restored', async () => {
  const h = makeHarness()
  h.configStore.failNext('global:openScope', new Error('global scope 爆炸'))
  const events = []
  h.lifecycle.onChanged((change) => events.push(change))

  await assert.rejects(() => h.lifecycle.start())
  assert.deepEqual(events, [])
})

test('changed: 监听器抛错不影响命令返回值，也不影响后续监听器', async () => {
  const h = makeHarness()
  const seen = []
  h.lifecycle.onChanged(() => {
    throw new Error('监听器爆炸')
  })
  h.lifecycle.onChanged((change) => seen.push(change.reason))

  const result = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: makeSpec({ taskId: 'task-1' }),
  })
  assert.equal(result.task.taskId, 'task-1')
  assert.deepEqual(seen, ['created'])
  assert.ok(h.logger.text('warn').includes('onChanged'))
})

test('changed: close 后不再有事件', async () => {
  const h = makeHarness()
  const events = []
  h.lifecycle.onChanged((change) => events.push(change))
  await h.lifecycle.close()

  await assert.rejects(() =>
    h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: 'sess-1',
      spec: makeSpec({ taskId: 'task-1' }),
    }),
  )
  assert.deepEqual(events, [])
})

test('changed: Lifecycle 暴露查询与事件方法（P1 契约）', () => {
  const h = makeHarness()
  for (const method of ['listTasks', 'taskDetail', 'nextAt', 'occurrences', 'onChanged']) {
    assert.equal(typeof h.lifecycle[method], 'function', `${method} 必须是函数`)
  }
})
