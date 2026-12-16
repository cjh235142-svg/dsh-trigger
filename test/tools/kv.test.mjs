/**
 * B18 《工具层设计》§10-8b：trigger_kv（list/get/set）与授权规则。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { assertStoreError, commandsOf, makeExec, makeHarness, SESS } from './helpers.mjs'

/** 预置 key：本会话、全局、其它会话。 */
function seedKV(h) {
  h.keyStore.seed('global/g', 'hi', 1000)
  h.keyStore.seed(`${SESS}/x`, 42, 2000)
  h.keyStore.seed('sess-2/y', true, 3000)
}

test('B18 §10-8b: op=get 命中本会话 → { key, fullKey, value }', async () => {
  const h = makeHarness()
  seedKV(h)

  const result = await h.get('trigger_kv').execute({ op: 'get', key: 'x' }, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS, null])
  assert.deepEqual(result, { ok: true, key: 'x', fullKey: `${SESS}/x`, value: 42 })
})

test('B18 §10-8b: op=get 裸 key 回退全局；显式前缀读其它会话', async () => {
  const h = makeHarness()
  seedKV(h)
  const tool = h.get('trigger_kv')

  assert.deepEqual(await tool.execute({ op: 'get', key: 'g' }, makeExec()), {
    ok: true,
    key: 'g',
    fullKey: 'global/g',
    value: 'hi',
  })
  assert.deepEqual(await tool.execute({ op: 'get', key: 'sess-2/y' }, makeExec()), {
    ok: true,
    key: 'y',
    fullKey: 'sess-2/y',
    value: true,
  })
})

test('B18 §10-8b: op=get 未命中 → { key, value: null }（无 fullKey）', async () => {
  const h = makeHarness()
  seedKV(h)

  const result = await h.get('trigger_kv').execute({ op: 'get', key: 'missing' }, makeExec())

  assert.deepEqual(result, { ok: true, key: 'missing', value: null })
  assert.equal(Object.hasOwn(result, 'fullKey'), false)
})

test('B18 §10-8b: op=list 合并 global（session 覆盖同名），值给预览', async () => {
  const h = makeHarness()
  seedKV(h)

  const result = await h.get('trigger_kv').execute({ op: 'list' }, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS, null])
  assert.deepEqual(result, {
    ok: true,
    sessionId: SESS,
    items: [
      {
        key: 'g',
        fullKey: 'global/g',
        scope: 'global',
        updatedAt: 1000,
        type: 'string',
        preview: 'hi',
        truncated: false,
      },
      {
        key: 'x',
        fullKey: `${SESS}/x`,
        scope: 'session',
        updatedAt: 2000,
        type: 'number',
        preview: '42',
        truncated: false,
      },
    ],
  })
})

test('B18 §10-8b: 同名 key 会话覆盖 global；长字符串截断预览', async () => {
  const h = makeHarness()
  h.keyStore.seed('global/x', 'global-value', 1000)
  h.keyStore.seed(`${SESS}/x`, 'a'.repeat(250), 2000)

  const result = await h.get('trigger_kv').execute({ op: 'list' }, makeExec())

  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].scope, 'session')
  assert.equal(result.items[0].type, 'string')
  assert.equal(result.items[0].preview.length, 200)
  assert.equal(result.items[0].truncated, true)
})

test('B18 §10-8b: op=list includeGlobal=false 只开本会话；global scope 只看全局', async () => {
  const h = makeHarness()
  seedKV(h)

  const sessionOnly = await h
    .get('trigger_kv')
    .execute({ op: 'list', includeGlobal: false }, makeExec())
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS])
  assert.deepEqual(sessionOnly.items.map((item) => item.key), ['x'])

  h.lifecycle.ensureScopeCalls.length = 0
  const globalOnly = await h
    .get('trigger_kv')
    .execute({ op: 'list', scope: 'global' }, makeExec())
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [null])
  assert.deepEqual(globalOnly.items.map((item) => item.key), ['g'])
})

test('B18 §10-8b: op=list prefix 过滤', async () => {
  const h = makeHarness()
  h.keyStore.seed('global/weather.last', 23.5, 1000)
  h.keyStore.seed('global/weather.updated_at', 1100, 1100)
  h.keyStore.seed('global/other', 1, 1200)

  const result = await h
    .get('trigger_kv')
    .execute({ op: 'list', prefix: 'weather.' }, makeExec())

  assert.deepEqual(result.items.map((item) => item.key), ['weather.last', 'weather.updated_at'])
})

test('B18 §10-8b: op=set 投递 kv.set 命令并透传结果', async () => {
  const h = makeHarness()
  h.inbox.setResponder((command) => ({
    key: command.key,
    fullKey: `${SESS}/${command.key}`,
    value: command.value,
  }))

  const result = await h
    .get('trigger_kv')
    .execute({ op: 'set', key: 'x', value: 5 }, makeExec())

  assert.deepEqual(commandsOf(h.inbox), [
    { kind: 'kv.set', sessionId: SESS, key: 'x', value: 5 },
  ])
  assert.deepEqual(result, { ok: true, key: 'x', fullKey: `${SESS}/x`, value: 5 })
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [])
})

test('B18 §10-8b: op=set value=null 表示删除（原样投递）', async () => {
  const h = makeHarness()
  h.inbox.setResponder((command) => ({
    key: command.key,
    fullKey: `${SESS}/${command.key}`,
    value: command.value,
  }))

  const result = await h
    .get('trigger_kv')
    .execute({ op: 'set', key: 'x', value: null }, makeExec())

  assert.deepEqual(commandsOf(h.inbox), [
    { kind: 'kv.set', sessionId: SESS, key: 'x', value: null },
  ])
  assert.deepEqual(result, { ok: true, key: 'x', fullKey: `${SESS}/x`, value: null })
})

test('B18 §10-8b: 未知 op / 缺必填 / 非法值 → invalid-input', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_kv')

  for (const args of [
    {},
    { op: 'delete' },
    { op: 1 },
    { op: 'get' },
    { op: 'get', key: '' },
    { op: 'get', key: 5 },
    { op: 'get', key: 'a/b/c' },
    { op: 'list', prefix: '' },
    { op: 'list', prefix: 5 },
    { op: 'set', key: 'x' },
    { op: 'set', key: 'x', value: undefined },
    { op: 'set', key: 'x', value: {} },
    { op: 'set', key: 'x', value: Number.NaN },
    { op: 'set', key: '', value: 1 },
  ]) {
    await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
  }
})

test('B18 §10-11: trigger_kv 授权规则（list 合并 ask；跨作用域 get ask；set allow）', () => {
  const h = makeHarness()
  h.tools.register()
  const rule = h.authorizer.rules.get('trigger_kv')

  assert.equal(
    rule.evaluate({ args: { op: 'list', includeGlobal: false }, callerSessionId: SESS }),
    'allow',
  )
  assert.equal(rule.evaluate({ args: { op: 'list' }, callerSessionId: SESS }), 'ask')
  assert.equal(rule.evaluate({ args: { op: 'get', key: 'x' }, callerSessionId: SESS }), 'allow')
  assert.equal(
    rule.evaluate({ args: { op: 'get', key: `${SESS}/x` }, callerSessionId: SESS }),
    'allow',
  )
  assert.equal(
    rule.evaluate({ args: { op: 'get', key: 'global/x' }, callerSessionId: SESS }),
    'ask',
  )
  assert.equal(
    rule.evaluate({ args: { op: 'get', key: 'sess-2/x' }, callerSessionId: SESS }),
    'ask',
  )
  assert.equal(
    rule.evaluate({ args: { op: 'set', key: 'x', value: 1 }, callerSessionId: SESS }),
    'allow',
  )
  assert.match(rule.reason({ op: 'list' }), /键值/)
  assert.match(rule.reason({ op: 'get', key: 'global/x' }), /global\/x/)
  assert.equal(typeof rule.displayReason({ op: 'list' }).en, 'string')
})
