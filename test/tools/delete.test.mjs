/**
 * B18 《工具层设计》§10-5：trigger_delete 命令载荷。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import { assertStoreError, commandsOf, makeExec, makeHarness, SESS } from './helpers.mjs'

test('B18 §10-5: trigger_delete → task.delete，返回 { taskId, deleted: true }', async () => {
  const h = makeHarness()
  h.inbox.setResponder(() => ({ taskId: 't-1', deleted: true }))

  const result = await h.get('trigger_delete').execute({ taskId: 't-1' }, makeExec())

  assert.deepEqual(commandsOf(h.inbox), [
    { kind: 'task.delete', sessionId: SESS, taskId: 't-1' },
  ])
  assert.deepEqual(result, { ok: true, taskId: 't-1', deleted: true })
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [])
})

test('B18 §10-5: scope 翻译正确（global → null，其它会话原样）', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_delete')

  await tool.execute({ taskId: 't-1', scope: 'global' }, makeExec())
  await tool.execute({ taskId: 't-2', scope: 'sess-2' }, makeExec())

  assert.deepEqual(
    commandsOf(h.inbox).map((command) => command.sessionId),
    [null, 'sess-2'],
  )
})

test('B18 §10-5: taskId 缺失/空 → invalid-input 且不投递命令', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_delete')

  for (const taskId of [undefined, null, '', 7]) {
    await assertStoreError(() => tool.execute({ taskId }, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.inbox.posts, [])
})

test('B18 §10-5: taskId 数组 → 批量删除（保序、去重、缺失进 missing）', async () => {
  const h = makeHarness()
  h.inbox.setResponder((command) => {
    if (command.taskId === 'missing') {
      throw new StoreError('not-found', '任务不存在: missing')
    }
    return { taskId: command.taskId, deleted: true }
  })

  const result = await h.get('trigger_delete').execute(
    { taskId: ['t-1', 'missing', 't-2', 't-1'] },
    makeExec(),
  )

  assert.deepEqual(commandsOf(h.inbox), [
    { kind: 'task.delete', sessionId: SESS, taskId: 't-1' },
    { kind: 'task.delete', sessionId: SESS, taskId: 'missing' },
    { kind: 'task.delete', sessionId: SESS, taskId: 't-2' },
  ])
  assert.deepEqual(result, { ok: true, deleted: ['t-1', 't-2'], missing: ['missing'], failed: [] })
})

test('B18 §10-5: 批量删除中非 not-found 错误进 failed，不中断后续', async () => {
  const h = makeHarness()
  h.inbox.setResponder((command) => {
    if (command.taskId === 'boom') {
      throw new StoreError('storage-error', '磁盘坏了')
    }
    return { taskId: command.taskId, deleted: true }
  })

  const result = await h.get('trigger_delete').execute(
    { taskId: ['a', 'boom', 'b'] },
    makeExec(),
  )

  assert.deepEqual(result.deleted, ['a', 'b'])
  assert.deepEqual(result.missing, [])
  assert.deepEqual(result.failed, [{ taskId: 'boom', message: '磁盘坏了' }])
})

test('B18 §10-5: 批量删除参数校验（空数组/非字符串元素/超过 50）→ invalid-input 且不投递', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_delete')
  const tooMany = Array.from({ length: 51 }, (_item, index) => `t-${index}`)

  for (const taskId of [[], ['t-1', 7], tooMany, ['']]) {
    await assertStoreError(() => tool.execute({ taskId }, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.inbox.posts, [])
})

test('B18 §10-5: 批量删除作用域一次解析（global → 全部命令 sessionId=null）', async () => {
  const h = makeHarness()

  await h.get('trigger_delete').execute({ taskId: ['g-1', 'g-2'], scope: 'global' }, makeExec())

  assert.deepEqual(
    commandsOf(h.inbox).map((command) => command.sessionId),
    [null, null],
  )
})
