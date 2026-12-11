/**
 * B18 《工具层设计》§10-8：trigger_var 二级菜单（get/list/set）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { assertStoreError, commandsOf, makeExec, makeHarness, SESS } from './helpers.mjs'

/** 预置变量：本会话、全局、其它会话。 */
function seedVars(h) {
  h.taskStorage.setVar(`${SESS}/x`, 42)
  h.taskStorage.setVar('global/g', 'hi')
  h.taskStorage.setVar('sess-2/y', true)
}

test('B18 §10-8: op=get 命中 → { name, fullName, value }', async () => {
  const h = makeHarness()
  seedVars(h)

  const result = await h.get('trigger_var').execute({ op: 'get', name: 'x' }, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [SESS])
  assert.deepEqual(result, { ok: true, name: 'x', fullName: `${SESS}/x`, value: 42 })
})

test('B18 §10-8: op=get 裸名回退全局；显式前缀读其它会话', async () => {
  const h = makeHarness()
  seedVars(h)
  const tool = h.get('trigger_var')

  assert.deepEqual(await tool.execute({ op: 'get', name: 'g' }, makeExec()), {
    ok: true,
    name: 'g',
    fullName: 'global/g',
    value: 'hi',
  })
  assert.deepEqual(await tool.execute({ op: 'get', name: 'sess-2/y' }, makeExec()), {
    ok: true,
    name: 'sess-2/y',
    fullName: 'sess-2/y',
    value: true,
  })
})

test('B18 §10-8: op=get 未命中 → { name, value: null }（无 fullName）', async () => {
  const h = makeHarness()
  seedVars(h)

  const result = await h.get('trigger_var').execute({ op: 'get', name: 'missing' }, makeExec())

  assert.deepEqual(result, { ok: true, name: 'missing', value: null })
  assert.equal(Object.hasOwn(result, 'fullName'), false)
})

test('B18 §10-8: op=list → 带作用域前缀的条目', async () => {
  const h = makeHarness()
  seedVars(h)

  const result = await h.get('trigger_var').execute({ op: 'list' }, makeExec())

  assert.deepEqual(result, {
    ok: true,
    items: [
      { name: 'global/g', value: 'hi' },
      { name: `${SESS}/x`, value: 42 },
    ],
  })
})

test('B18 §10-8: op=list includeGlobal=false 只列当前会话变量（免授权选项）', async () => {
  const h = makeHarness()
  seedVars(h)

  const result = await h
    .get('trigger_var')
    .execute({ op: 'list', includeGlobal: false }, makeExec())

  assert.deepEqual(result, { ok: true, items: [{ name: `${SESS}/x`, value: 42 }] })
})

test('B18 §10-8: op=list 在 global scope 只看全局变量', async () => {
  const h = makeHarness()
  seedVars(h)

  const result = await h.get('trigger_var').execute({ op: 'list', scope: 'global' }, makeExec())

  assert.deepEqual(h.lifecycle.ensureScopeCalls, [null])
  assert.deepEqual(result.items, [{ name: 'global/g', value: 'hi' }])
})

test('B18 §10-8: op=set → var.set 命令（含可选 taskId），返回完整名', async () => {
  const h = makeHarness()
  // B16 var.set 返回完整名；工具层原样透传。
  h.inbox.setResponder((command) => ({ name: `${SESS}/${command.name}`, value: command.value }))

  const result = await h
    .get('trigger_var')
    .execute({ op: 'set', name: 'x', value: 5, taskId: 't-1' }, makeExec())

  assert.deepEqual(commandsOf(h.inbox), [
    { kind: 'var.set', sessionId: SESS, taskId: 't-1', name: 'x', value: 5 },
  ])
  assert.deepEqual(result, { ok: true, name: 'x', fullName: `${SESS}/x`, value: 5 })
  // 写操作不调用 ensureScope。
  assert.deepEqual(h.lifecycle.ensureScopeCalls, [])
})

test('B18 §10-8: op=set value=null 表示删除（原样投递）', async () => {
  const h = makeHarness()
  h.inbox.setResponder((command) => ({ name: `${SESS}/${command.name}`, value: command.value }))

  const result = await h
    .get('trigger_var')
    .execute({ op: 'set', name: 'x', value: null }, makeExec())

  assert.deepEqual(commandsOf(h.inbox), [
    { kind: 'var.set', sessionId: SESS, name: 'x', value: null },
  ])
  assert.deepEqual(result, { ok: true, name: 'x', fullName: `${SESS}/x`, value: null })
})

test('B18 §10-8: 未知 op / 缺必填 / 非法值 → invalid-input', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_var')

  for (const args of [
    {},
    { op: 'delete' },
    { op: 1 },
    { op: 'get' },
    { op: 'get', name: '' },
    { op: 'get', name: 5 },
    { op: 'set', name: 'x' },
    { op: 'set', name: 'x', value: undefined },
    { op: 'set', name: 'x', value: {} },
    { op: 'set', name: 'x', value: Number.NaN },
    { op: 'set', name: '', value: 1 },
  ]) {
    await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.inbox.posts, [])
})
