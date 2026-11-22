/**
 * B18 《工具层设计》§10-9：trigger_pool 二级菜单（7 个 op 的调用与参数）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { assertStoreError, makeExec, makeHarness } from './helpers.mjs'

/** 预置一个提示词池与一个事件池。 */
function seedPools(h) {
  h.poolStore.seed('prompt', 'p1', [
    { id: 'e1', value: 'hi', weight: 1 },
    { id: 'e2', value: 'yo', weight: 3 },
  ])
  h.poolStore.seed('event', 'alerts', [{ id: 'a1', value: 'alert.raised', weight: 1 }])
}

test('B18 §10-9: op=list → { items: [{ name }] }（按 kind）', async () => {
  const h = makeHarness()
  seedPools(h)
  const tool = h.get('trigger_pool')

  assert.deepEqual(await tool.execute({ op: 'list', kind: 'prompt' }, makeExec()), {
    ok: true,
    items: [{ name: 'p1' }],
  })
  assert.deepEqual(await tool.execute({ op: 'list', kind: 'event' }, makeExec()), {
    ok: true,
    items: [{ name: 'alerts' }],
  })
  assert.deepEqual(h.poolStore.calls, [
    ['listPools', 'prompt'],
    ['listPools', 'event'],
  ])
})

test('B18 §10-9: op=get → name/revision/weightSum/entries；不存在 → not-found', async () => {
  const h = makeHarness()
  seedPools(h)
  const tool = h.get('trigger_pool')

  const result = await tool.execute({ op: 'get', kind: 'prompt', name: 'p1' }, makeExec())
  assert.deepEqual(result, {
    ok: true,
    name: 'p1',
    revision: 1,
    weightSum: 4,
    entries: [
      { id: 'e1', value: 'hi', weight: 1 },
      { id: 'e2', value: 'yo', weight: 3 },
    ],
  })

  await assertStoreError(
    () => tool.execute({ op: 'get', kind: 'prompt', name: 'missing' }, makeExec()),
    'not-found',
  )
})

test('B18 §10-9: op=create → { pool }；已存在 → invalid-input', async () => {
  const h = makeHarness()
  seedPools(h)
  const tool = h.get('trigger_pool')

  const result = await tool.execute({ op: 'create', kind: 'prompt', name: 'p2' }, makeExec())
  assert.equal(result.ok, true)
  assert.equal(result.pool.name, 'p2')
  assert.deepEqual(h.poolStore.calls, [['createPool', 'prompt', 'p2']])

  await assertStoreError(
    () => tool.execute({ op: 'create', kind: 'prompt', name: 'p1' }, makeExec()),
    'invalid-input',
  )
})

test('B18 §10-9: op=delete → { name, deleted: true }；不存在 → not-found', async () => {
  const h = makeHarness()
  seedPools(h)
  const tool = h.get('trigger_pool')

  assert.deepEqual(await tool.execute({ op: 'delete', kind: 'prompt', name: 'p1' }, makeExec()), {
    ok: true,
    name: 'p1',
    deleted: true,
  })
  await assertStoreError(
    () => tool.execute({ op: 'delete', kind: 'prompt', name: 'p1' }, makeExec()),
    'not-found',
  )
})

test('B18 §10-9: op=entry_set 无 id → upsertEntry（weight 缺省 1）', async () => {
  const h = makeHarness()
  seedPools(h)

  const result = await h
    .get('trigger_pool')
    .execute({ op: 'entry_set', kind: 'prompt', name: 'p1', value: 'new' }, makeExec())

  assert.deepEqual(h.poolStore.calls, [
    ['upsertEntry', 'prompt', 'p1', { value: 'new', weight: 1 }],
  ])
  assert.deepEqual(result, { ok: true, entry: { id: 'e-1', value: 'new', weight: 1 } })
})

test('B18 §10-9: op=entry_set 有 id → updateEntry', async () => {
  const h = makeHarness()
  seedPools(h)

  const result = await h.get('trigger_pool').execute(
    { op: 'entry_set', kind: 'prompt', name: 'p1', id: 'e1', value: 'upd', weight: 0 },
    makeExec(),
  )

  assert.deepEqual(h.poolStore.calls, [
    ['updateEntry', 'prompt', 'p1', 'e1', { value: 'upd', weight: 0 }],
  ])
  assert.deepEqual(result, { ok: true, entry: { id: 'e1', value: 'upd', weight: 0 } })
})

test('B18 §10-9: entry_set 字段校验（value/weight/id）', async () => {
  const h = makeHarness()
  seedPools(h)
  const tool = h.get('trigger_pool')

  for (const args of [
    { op: 'entry_set', kind: 'prompt', name: 'p1' },
    { op: 'entry_set', kind: 'prompt', name: 'p1', value: 5 },
    { op: 'entry_set', kind: 'prompt', name: 'p1', value: 'x', weight: -1 },
    { op: 'entry_set', kind: 'prompt', name: 'p1', value: 'x', weight: Number.NaN },
    { op: 'entry_set', kind: 'prompt', name: 'p1', value: 'x', weight: '1' },
    { op: 'entry_set', kind: 'prompt', name: 'p1', value: 'x', id: '' },
  ]) {
    await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.poolStore.calls, [])
})

test('B18 §10-9: op=entry_delete → deleteEntry；id 必填', async () => {
  const h = makeHarness()
  seedPools(h)
  const tool = h.get('trigger_pool')

  assert.deepEqual(
    await tool.execute({ op: 'entry_delete', kind: 'prompt', name: 'p1', id: 'e1' }, makeExec()),
    { ok: true, name: 'p1', id: 'e1', deleted: true },
  )
  assert.deepEqual(h.poolStore.calls, [['deleteEntry', 'prompt', 'p1', 'e1']])

  await assertStoreError(
    () => tool.execute({ op: 'entry_delete', kind: 'prompt', name: 'p1' }, makeExec()),
    'invalid-input',
  )
})

test('B18 §10-9: op=preview → draw(count clamp 1..100，缺省 1)', async () => {
  const h = makeHarness()
  seedPools(h)
  const tool = h.get('trigger_pool')
  const base = { op: 'preview', kind: 'prompt', name: 'p1' }

  const single = await tool.execute(base, makeExec())
  assert.deepEqual(single.items, [{ id: 'e1', value: 'hi', weight: 1 }])

  await tool.execute({ ...base, count: 0 }, makeExec())
  await tool.execute({ ...base, count: 1000 }, makeExec())
  await tool.execute({ ...base, count: 2 }, makeExec())

  assert.deepEqual(h.poolStore.calls, [
    ['draw', 'prompt', 'p1', 1],
    ['draw', 'prompt', 'p1', 1],
    ['draw', 'prompt', 'p1', 100],
    ['draw', 'prompt', 'p1', 2],
  ])
})

test('B18 §10-9: preview 空池/不存在的池 → items=[]', async () => {
  const h = makeHarness()
  seedPools(h)

  const result = await h
    .get('trigger_pool')
    .execute({ op: 'preview', kind: 'event', name: 'missing' }, makeExec())

  assert.deepEqual(result, { ok: true, items: [] })
})

test('B18 §10-9: 未知 op / 非法 kind / 缺 name → invalid-input（不调 store）', async () => {
  const h = makeHarness()
  seedPools(h)
  const tool = h.get('trigger_pool')

  for (const args of [
    {},
    { op: 'rename', kind: 'prompt' },
    { op: 1, kind: 'prompt' },
    { op: 'list' },
    { op: 'list', kind: 'other' },
    { op: 'get', kind: 'prompt' },
    { op: 'create', kind: 'prompt' },
    { op: 'delete', kind: 'event' },
    { op: 'entry_set', kind: 'prompt', name: 'p1' },
    { op: 'preview', kind: 'prompt' },
  ]) {
    await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.poolStore.calls, [])
})
