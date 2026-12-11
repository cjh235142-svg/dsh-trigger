/**
 * B18 《工具层设计》§10-7：trigger_record_list（查询透传/分页/非法 result）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { assertStoreError, makeExec, makeHarness, SESS, T0 } from './helpers.mjs'

test('B18 §10-7: 分页/过滤透传，返回 B06 原样记录 + hasMore', async () => {
  const h = makeHarness()
  const records = [
    { v: 1, pluginVersion: '0.0.0', time: T0, taskId: 't-1', result: 'error', detail: { reason: 'x' } },
  ]
  h.runStore.setResponse({ records, hasMore: true })

  const result = await h.get('trigger_record_list').execute(
    {
      scope: SESS,
      taskId: 't-1',
      result: 'error',
      simulated: true,
      from: 10,
      to: 20,
      limit: 10,
      offset: 2,
    },
    makeExec(),
  )

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS])
  assert.deepEqual(h.runStore.opens, [SESS])
  assert.deepEqual(h.runStore.reads, [
    { taskId: 't-1', result: 'error', simulated: true, from: 10, to: 20, limit: 10, offset: 2 },
  ])
  assert.deepEqual(result, { ok: true, records, hasMore: true })
})

test('B18 §10-7: 缺省分页 limit=50/offset=0；clamp limit 1..200、offset>=0', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_record_list')

  await tool.execute({}, makeExec())
  await tool.execute({ limit: 999, offset: -3 }, makeExec())
  await tool.execute({ limit: 0 }, makeExec())

  assert.deepEqual(h.runStore.reads, [
    { limit: 50, offset: 0 },
    { limit: 200, offset: 0 },
    { limit: 1, offset: 0 },
  ])
})

test('B18 §10-7: scope=global → ensureScope(null) + openScope(null)', async () => {
  const h = makeHarness()

  await h.get('trigger_record_list').execute({ scope: 'global' }, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [null])
  assert.deepEqual(h.runStore.opens, [null])
})

test('B18 §10-7: 非法 result → invalid-input（不读 store）', async () => {
  const h = makeHarness()

  await assertStoreError(
    () => h.get('trigger_record_list').execute({ result: 'boom' }, makeExec()),
    'invalid-input',
  )
  assert.deepEqual(h.runStore.opens, [])
  assert.deepEqual(h.runStore.reads, [])
})

test('B18 §10-7: 非法 taskId/from/to/limit/offset 类型 → invalid-input', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_record_list')

  for (const args of [
    { taskId: '' },
    { taskId: 1 },
    { simulated: 'true' },
    { simulated: 1 },
    { from: '10' },
    { to: null },
    { limit: '50' },
    { offset: {} },
  ]) {
    await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.runStore.reads, [])
})
