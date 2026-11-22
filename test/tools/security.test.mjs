/**
 * B18 《工具层设计》§10-10：trigger_security（get/update）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { assertStoreError, makeExec, makeHarness } from './helpers.mjs'

test('B18 §10-10: op=get 返回三个白名单数组', async () => {
  const h = makeHarness()

  const result = await h.get('trigger_security').execute({ op: 'get' }, makeExec())

  assert.deepEqual(result, {
    ok: true,
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://example.com'],
    fakeIpCidrs: ['198.18.0.0/15'],
  })
  assert.deepEqual(h.security.updates, [])
})

test('B18 §10-10: op=update 部分字段整体替换，其余不动，返回新策略', async () => {
  const h = makeHarness()

  const result = await h
    .get('trigger_security')
    .execute({ op: 'update', patch: { webWhitelist: ['https://a.test', 'https://b.test'] } }, makeExec())

  assert.deepEqual(h.security.updates, [
    { webWhitelist: ['https://a.test', 'https://b.test'] },
  ])
  assert.deepEqual(result, {
    ok: true,
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://a.test', 'https://b.test'],
    fakeIpCidrs: ['198.18.0.0/15'],
  })
})

test('B18 §10-10: op=update 提供多个字段；省略 patch = 空补丁', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_security')

  await tool.execute(
    {
      op: 'update',
      patch: { shellWhitelist: ['uptime', 'date'], fakeIpCidrs: [] },
    },
    makeExec(),
  )
  await tool.execute({ op: 'update' }, makeExec())

  assert.deepEqual(h.security.updates, [
    { shellWhitelist: ['uptime', 'date'], fakeIpCidrs: [] },
    {},
  ])
  assert.deepEqual(h.security.policy().shellWhitelist, ['uptime', 'date'])
  assert.deepEqual(h.security.policy().fakeIpCidrs, [])
})

test('B18 §10-10: 未知 op / 非对象 patch → invalid-input', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_security')

  for (const args of [{}, { op: 'set' }, { op: 1 }, { op: 'update', patch: [] }, { op: 'update', patch: 'x' }]) {
    await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.security.updates, [])
})
