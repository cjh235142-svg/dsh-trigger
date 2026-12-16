/**
 * B20 kv 视图与 kvSet/kvDelete 写方法（P2 KV 扩展）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { makeServiceHarness } from './helpers.mjs'

/** 断言 RemoteError code。 */
async function assertCode(fn, code) {
  await assert.rejects(fn, (error) => {
    assert.equal(error.name, 'RemoteError')
    assert.equal(error.code, code)
    return true
  })
}

/** 预置 global / sess-1 / sess-2 三组 KV。 */
function seedKV(h) {
  h.data.kv.set('global/g', { value: 'hi', updatedAt: 1000 })
  h.data.kv.set('sess-1/x', { value: 42, updatedAt: 2000 })
  h.data.kv.set('sess-2/y', { value: true, updatedAt: 3000 })
}

test('kv: session 合并 global（session 优先），裸 key + scope + updatedAt', async () => {
  const h = makeServiceHarness()
  seedKV(h)

  const result = await h.service.kv({ scope: 'session', sessionId: 'sess-1' })

  assert.deepEqual(result, {
    items: [
      { key: 'g', scope: 'global', value: 'hi', updatedAt: 1000 },
      { key: 'x', scope: 'session', value: 42, updatedAt: 2000 },
    ],
    sessionId: 'sess-1',
  })
  assert.deepEqual(h.calls.kvScopes, ['sess-1', null])
})

test('kv: session 同名 key 覆盖 global；prefix 过滤；global scope 只看全局', async () => {
  const h = makeServiceHarness()
  h.data.kv.set('global/weather.last', { value: 1, updatedAt: 1000 })
  h.data.kv.set('sess-1/weather.last', { value: 2, updatedAt: 2000 })
  h.data.kv.set('sess-1/other', { value: 3, updatedAt: 3000 })

  const merged = await h.service.kv({ scope: 'session', sessionId: 'sess-1', prefix: 'weather.' })
  assert.deepEqual(merged.items, [
    { key: 'weather.last', scope: 'session', value: 2, updatedAt: 2000 },
  ])

  const global = await h.service.kv({ scope: 'global' })
  assert.deepEqual(global.items, [
    { key: 'weather.last', scope: 'global', value: 1, updatedAt: 1000 },
  ])
})

test('kv: prefix 非字符串 → trigger/invalid-input', async () => {
  const h = makeServiceHarness()

  await assertCode(() => h.service.kv({ scope: 'global', prefix: 5 }), 'trigger/invalid-input')
})

test('kvSet: 会话写投递 kv.set 命令，返回裸 key + fullKey', async () => {
  const h = makeServiceHarness()

  const result = await h.service.kvSet({
    scope: 'session',
    sessionId: 'sess-1',
    key: 'x',
    value: 5,
  })

  assert.deepEqual(h.calls.commands, [
    { kind: 'kv.set', sessionId: 'sess-1', key: 'x', value: 5 },
  ])
  assert.deepEqual(result, { key: 'x', fullKey: 'sess-1/x', value: 5 })
  assert.deepEqual(h.data.kv.get('sess-1/x'), { value: 5, updatedAt: h.data.now })
})

test('kvSet: global scope 写需要确认；confirmed 后执行', async () => {
  const h = makeServiceHarness()

  await assertCode(
    () => h.service.kvSet({ scope: 'global', key: 'g', value: 1 }),
    'trigger/confirm-required',
  )
  const result = await h.service.kvSet({
    scope: 'global',
    key: 'g',
    value: 1,
    confirmed: true,
  })
  assert.deepEqual(h.calls.commands, [
    { kind: 'kv.set', sessionId: null, key: 'g', value: 1 },
  ])
  assert.deepEqual(result, { key: 'g', fullKey: 'global/g', value: 1 })
})

test('kvSet: 缺 key / 缺 value / 非标量 → trigger/invalid-input', async () => {
  const h = makeServiceHarness()

  await assertCode(() => h.service.kvSet({ scope: 'session', sessionId: 'sess-1', value: 1 }), 'trigger/invalid-input')
  await assertCode(
    () => h.service.kvSet({ scope: 'session', sessionId: 'sess-1', key: 'x' }),
    'trigger/invalid-input',
  )
  await assertCode(
    () => h.service.kvSet({ scope: 'session', sessionId: 'sess-1', key: 'x', value: {} }),
    'trigger/invalid-input',
  )
  assert.deepEqual(h.calls.commands, [])
})

test('kvDelete: 投递 value=null 的 kv.set 并返回 deleted', async () => {
  const h = makeServiceHarness()
  seedKV(h)

  const result = await h.service.kvDelete({ scope: 'session', sessionId: 'sess-1', key: 'x' })

  assert.deepEqual(h.calls.commands, [
    { kind: 'kv.set', sessionId: 'sess-1', key: 'x', value: null },
  ])
  assert.deepEqual(result, { key: 'x', fullKey: 'sess-1/x', deleted: true })
  assert.equal(h.data.kv.has('sess-1/x'), false)
})

test('kvDelete: global scope 需要确认', async () => {
  const h = makeServiceHarness()

  await assertCode(
    () => h.service.kvDelete({ scope: 'global', key: 'g' }),
    'trigger/confirm-required',
  )
})
