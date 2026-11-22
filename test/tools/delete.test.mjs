/**
 * B18 《工具层设计》§10-5：trigger_delete 命令载荷。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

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
