/**
 * B18 《工具层设计》§10-1：scope 解析与 ensureScope 封装。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  GLOBAL_SCOPE,
  callerSessionIdOf,
  ensureScope,
  resolveScope,
} from '../../src/tools/scope.js'
import { assertStoreError, makeExec, makeLifecycle } from './helpers.mjs'

test('B18 §10-1: scope 省略/null/空串 → 当前会话', () => {
  assert.equal(GLOBAL_SCOPE, 'global')
  assert.equal(resolveScope({}, 'sess-1'), 'sess-1')
  assert.equal(resolveScope({ scope: undefined }, 'sess-1'), 'sess-1')
  assert.equal(resolveScope({ scope: null }, 'sess-1'), 'sess-1')
  assert.equal(resolveScope({ scope: '' }, 'sess-1'), 'sess-1')
})

test('B18 §10-1: scope="global" → null（全局）', () => {
  assert.equal(resolveScope({ scope: 'global' }, 'sess-1'), null)
})

test('B18 §10-1: 其它非空字符串 → 该 sessionId', () => {
  assert.equal(resolveScope({ scope: 'sess-2' }, 'sess-1'), 'sess-2')
  assert.equal(resolveScope({ scope: 'global2' }, 'sess-1'), 'global2')
})

test('B18 §10-1: 数字/布尔/对象/数组/空白 → invalid-input', async () => {
  for (const scope of [1, 0, true, {}, [], '   ', '\t']) {
    await assertStoreError(() => resolveScope({ scope }, 'sess-1'), 'invalid-input')
  }
})

test('B18 §10-1: 缺少调用会话且 scope 缺省 → invalid-input', async () => {
  await assertStoreError(() => resolveScope({}, undefined), 'invalid-input')
  await assertStoreError(() => resolveScope({}, ''), 'invalid-input')
  // 显式 scope 不依赖调用会话（授权层已经拦过调用者缺失）。
  assert.equal(resolveScope({ scope: 'sess-2' }, undefined), 'sess-2')
  assert.equal(resolveScope({ scope: 'global' }, undefined), null)
})

test('B18 §10-1: callerSessionIdOf 从 exec.agent.session.id 取调用会话', async () => {
  assert.equal(callerSessionIdOf(makeExec('sess-9')), 'sess-9')
  for (const exec of [undefined, null, {}, { agent: {} }, { agent: { session: {} } }]) {
    await assertStoreError(() => callerSessionIdOf(exec), 'invalid-input')
  }
})

test('B18 §10-1: ensureScope 把 global 翻译成 null 并转交 lifecycle', async () => {
  const lifecycle = makeLifecycle()
  await ensureScope(lifecycle, null)
  await ensureScope(lifecycle, 'sess-2')
  assert.deepEqual(lifecycle.ensureScopeCalls, [null, 'sess-2'])
})


test('B18 §10-1: 超长 sessionId 在输入边界被拒（Windows 目录名上限）', () => {
  const tooLong = 'x'.repeat(200)
  assertStoreError(() => resolveScope({ scope: tooLong }, null), 'invalid-input')
  assertStoreError(() => resolveScope({}, tooLong), 'invalid-input')
})
