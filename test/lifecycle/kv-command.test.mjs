/**
 * B16 × B22：kv.set 生命周期命令（作用域/权限/值校验/写路径）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { makeHarness } from './helpers.mjs'
import { assertStoreError } from '../tools/helpers.mjs'

const SESS = 'sess-1'

/** 直接走 lifecycle.handleCommand 的单键写入。 */
function put(h, command) {
  return h.lifecycle.handleCommand({ kind: 'kv.set', ...command })
}

test('B16 kv.set: 会话裸 key 写本会话，返回裸 key + fullKey', async () => {
  const h = makeHarness()

  const result = await put(h, { sessionId: SESS, key: 'weather.last', value: 23.5 })

  assert.deepEqual(result, {
    key: 'weather.last',
    fullKey: `${SESS}/weather.last`,
    value: 23.5,
  })
  assert.equal(h.keyStore.commits.length, 1)
  assert.deepEqual([...h.keyStore.commits[0]], [[`${SESS}/weather.last`, 23.5]])
})

test('B16 kv.set: global scope 裸 key 写 global；显式 global/ 前缀同样', async () => {
  const h = makeHarness()

  const bare = await put(h, { sessionId: null, key: 'weather.last', value: 1 })
  const explicit = await put(h, { sessionId: null, key: 'global/weather.last', value: 2 })

  assert.deepEqual(bare, { key: 'weather.last', fullKey: 'global/weather.last', value: 1 })
  assert.deepEqual(explicit, { key: 'weather.last', fullKey: 'global/weather.last', value: 2 })
  assert.deepEqual([...h.keyStore.commits[1]], [['global/weather.last', 2]])
})

test('B16 kv.set: value=null 删除（原样提交）', async () => {
  const h = makeHarness()

  const result = await put(h, { sessionId: SESS, key: 'x', value: null })

  assert.deepEqual(result, { key: 'x', fullKey: `${SESS}/x`, value: null })
  assert.deepEqual([...h.keyStore.commits[0]], [[`${SESS}/x`, null]])
})

test('B16 kv.set: 跨会话/全局写越权、sys、非法 key、非法值 → invalid-input', async () => {
  const h = makeHarness()

  for (const command of [
    { sessionId: SESS, key: 'sess-2/x', value: 1 },
    { sessionId: SESS, key: 'global/x', value: 1 },
    { sessionId: SESS, key: 'sys/x', value: 1 },
    { sessionId: SESS, key: 'weather-last', value: 1 },
    { sessionId: SESS, key: 'a/b/c', value: 1 },
    { sessionId: SESS, key: 'x', value: { nested: true } },
    { sessionId: SESS, key: 'x', value: Number.NaN },
    { sessionId: SESS, key: 'x' },
    { sessionId: SESS, key: '', value: 1 },
  ]) {
    await assertStoreError(() => put(h, command), 'invalid-input')
  }
  assert.equal(h.keyStore.commits.length, 0)
})

test('B16 kv.set: 非法 sessionId → invalid-input', async () => {
  const h = makeHarness()

  await assertStoreError(() => put(h, { sessionId: '', key: 'x', value: 1 }), 'invalid-input')
  await assertStoreError(() => put(h, { sessionId: 42, key: 'x', value: 1 }), 'invalid-input')
})
