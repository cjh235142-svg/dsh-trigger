/**
 * B18 《工具层设计》§10-3：trigger_delay（after + sendPrompt 糖、默认文案、fireAtHint）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { epochToLocal } from '../../src/core/time.js'
import {
  T0,
  assertStoreError,
  commandsOf,
  makeExec,
  makeHarness,
  SESS,
} from './helpers.mjs'

test('B18 §10-3: 默认文案 + after 触发 + 当前会话 + fireAtHint', async () => {
  const h = makeHarness()
  h.inbox.setResponder(() => ({ task: { taskId: 't-delay', version: 1 } }))

  const result = await h.get('trigger_delay').execute({ delayMs: 60_000 }, makeExec())

  assert.deepEqual(commandsOf(h.inbox), [
    {
      kind: 'task.create',
      sessionId: SESS,
      spec: {
        trigger: { type: 'after', delayMs: 60_000 },
        actions: [{ kind: 'sendPrompt', template: '⏰ 延迟结束（dsh-trigger delay 任务触发）' }],
      },
    },
  ])
  assert.deepEqual(result, {
    ok: true,
    task: { taskId: 't-delay', version: 1 },
    fireAtHint: epochToLocal(T0 + 60_000, undefined),
  })
  assert.match(result.fireAtHint, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
})

test('B18 §10-3: 自定义 prompt/name/filter 进入 TaskSpec', async () => {
  const h = makeHarness()
  await h.get('trigger_delay').execute(
    { delayMs: 1000, prompt: '稍后继续', name: '等待', filter: 'time.hour > 9' },
    makeExec(),
  )

  assert.deepEqual(commandsOf(h.inbox)[0].spec, {
    trigger: { type: 'after', delayMs: 1000 },
    actions: [{ kind: 'sendPrompt', template: '稍后继续' }],
    name: '等待',
    filter: 'time.hour > 9',
  })
})

test('B18 §10-3: trigger_delay 不接受 scope（多余字段被忽略）', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_delay')

  await tool.execute({ delayMs: 1000, scope: 'global' }, makeExec('sess-9'))
  await tool.execute({ delayMs: 1000, scope: 'sess-other' }, makeExec('sess-9'))

  assert.deepEqual(
    commandsOf(h.inbox).map((command) => command.sessionId),
    ['sess-9', 'sess-9'],
  )
  // schema 里根本没有 scope 参数（模型看不到、无法合法传入）。
  assert.equal(Object.hasOwn(tool.parameters, 'scope'), false)
})

test('B18 §10-3: delayMs 缺失/非正整数 → invalid-input 且不投递命令', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_delay')

  for (const delayMs of [undefined, null, 0, -1, 1.5, '1000', Number.NaN, Infinity]) {
    await assertStoreError(() => tool.execute({ delayMs }, makeExec()), 'invalid-input')
  }
  assert.deepEqual(h.inbox.posts, [])
})

test('B18 §10-3: 命令失败时原样 reject（fireAtHint 不产生）', async () => {
  const h = makeHarness()
  const failure = Object.assign(new Error('already exists'), { name: 'StoreError', code: 'invalid-input' })
  h.inbox.setResponder(() => {
    throw failure
  })

  await assert.rejects(
    () => h.get('trigger_delay').execute({ delayMs: 1000 }, makeExec()),
    (error) => error === failure,
  )
})

test('B18 §10-3: fireAtHint 按 B11 的 365 天上限 clamp', async () => {
  const h = makeHarness()
  const result = await h.get('trigger_delay').execute(
    { delayMs: 400 * 24 * 60 * 60 * 1000, prompt: '上限测试' },
    { agent: { session: { id: 'sess-1' } }, signal: AbortSignal.timeout(5000) },
  )
  const maxMs = 365 * 24 * 60 * 60 * 1000
  assert.equal(result.fireAtHint, epochToLocal(h.clock.now() + maxMs, undefined))
})
