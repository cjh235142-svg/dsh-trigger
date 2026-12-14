/**
 * B16 《生命周期设计》§7 / §14-19/21：会话生命周期（宿主事件 → session.cleanup）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { assertStoreError, makeHarness, makeSpec } from './helpers.mjs'

/**
 * @param {object} h
 * @param {string} sessionId
 * @param {string} taskId
 */
async function createTask(h, sessionId, taskId) {
  return h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId,
    spec: makeSpec({ taskId }),
  })
}

/**
 * 经真实 inbox 投递内部命令 session.cleanup。
 *
 * @param {object} h
 * @param {string} sessionId
 */
async function postCleanup(h, sessionId) {
  return new Promise((resolve, reject) => {
    h.inbox.post({
      opt: 'command',
      command: { kind: 'session.cleanup', sessionId },
      cb: (error, result) => (error ? reject(error) : resolve(result)),
    })
  })
}

test('B16 §14-19/§7: session.cleanup 先删配置目录，再删 trigger/delay 槽与 B09 scope（幂等）', async () => {
  const h = makeHarness()
  await createTask(h, 'sess-1', 't1')
  await createTask(h, 'sess-1', 't2')
  await createTask(h, 'sess-2', 'other')
  h.ops.length = 0

  const result = await postCleanup(h, 'sess-1')

  assert.deepEqual(result, { sessionId: 'sess-1', removedTasks: 2 })
  assert.deepEqual([...h.triggerCalls.removed].sort(), ['t1', 't2'])
  assert.deepEqual([...h.delayCancels].sort(), ['t1', 't2'])
  assert.ok(h.configStore.deletedSessions.includes('sess-1'))
  assert.equal(h.taskStorage.getList('sess-1'), undefined)
  assert.equal(h.taskStorage.getTaskById('t1'), undefined)
  // 其它会话不受影响。
  assert.ok(h.taskStorage.getTaskById('other'))

  // 顺序：先删配置目录，再删 trigger/delay 槽。
  const sessionDelete = h.ops.indexOf('config.deleteSession:sess-1')
  assert.ok(sessionDelete !== -1)
  assert.ok(sessionDelete < h.ops.indexOf('trigger.remove:t1'))
  assert.ok(sessionDelete < h.ops.indexOf('delay.cancel:t1'))

  // 幂等：重复清理不抛错、removedTasks=0。
  const again = await postCleanup(h, 'sess-1')
  assert.deepEqual(again, { sessionId: 'sess-1', removedTasks: 0 })
})

test('B16 §7: session.cleanup 目录删除失败 → 抛错且触发器/内存不动（原子边界）', async () => {
  const h = makeHarness()
  await createTask(h, 'sess-1', 't1')
  h.configStore.failNext('session:sess-1:deleteSession', new Error('目录删除失败'))

  await assert.rejects(
    () => postCleanup(h, 'sess-1'),
    (error) => {
      assert.match(error.message, /目录删除失败/)
      return true
    },
  )
  assert.deepEqual(h.triggerCalls.removed, [])
  assert.deepEqual(h.delayCancels, [])
  assert.ok(h.taskStorage.getTaskById('t1'), '内存任务保持')
})

test('B16 §3.2 / §7: 公开 handleCommand 拒绝 session.cleanup（内部命令）', async () => {
  const h = makeHarness()
  await createTask(h, 'sess-1', 't1')

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'session.cleanup', sessionId: 'sess-1' }),
    'invalid-input',
  )
  assert.match(error.message, /内部命令/)
  assert.deepEqual(h.configStore.deletedSessions, [])
  assert.ok(h.taskStorage.getTaskById('t1'))
})

test('B16 §14-19/§7（2026-12-14 修订）: 自动清理停用 → session/disposed 不再删会话数据', async () => {
  // 事故：DSH 0.3.0 的 session/disposed 在“会话卸载”时也会触发（payload 带 session.id），
  // 据此删 trigger 配置会把正常会话的数据删掉。自动清理已停用，等宿主提供明确的删除信号。
  const h = makeHarness()
  await h.lifecycle.start()
  await createTask(h, 'sess-1', 't1')

  assert.equal(h.hostEvents.count('session/disposed'), 0)
  h.hostEvents.emit('session/disposed', { sessionId: 'sess-1' })
  await h.inbox.flush()

  assert.ok(h.taskStorage.getTaskById('t1'), '任务保留')
  assert.deepEqual(h.triggerCalls.removed, [])
  assert.deepEqual(h.delayCancels, [])
  assert.deepEqual(h.configStore.deletedSessions, [])
  assert.match(h.logger.text('info'), /自动清理已停用/)
})

test('B16 §7（2026-12-14 修订）: 自动清理停用后，无效 session/disposed 不再进入清理路径', async () => {
  const h = makeHarness()
  await h.lifecycle.start()

  // 没有订阅，任何 payload 都不会投递 session.cleanup，也不应抛错。
  h.hostEvents.emit('session/disposed', {})
  h.hostEvents.emit('session/disposed', null)
  await h.inbox.flush()

  assert.deepEqual(h.configStore.deletedSessions, [])
})

test('B16 §14-21: close() 退订 hostEvents，之后命令被拒绝（不抛给 inbox）', async () => {
  const h = makeHarness()
  await h.lifecycle.start()
  // 自动清理停用后不再订阅宿主事件。
  assert.equal(h.hostEvents.count('session/disposed'), 0)

  await h.lifecycle.close()
  assert.equal(h.hostEvents.count('session/disposed'), 0)

  // 事件退订后不再投递清理命令。
  h.hostEvents.emit('session/disposed', { sessionId: 'sess-1' })
  await h.inbox.flush()
  assert.deepEqual(h.configStore.deletedSessions, [])

  await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-1',
        spec: makeSpec({ taskId: 'late' }),
      }),
    'invalid-input',
  )
  await assertStoreError(() => h.lifecycle.start(), 'invalid-input')
  await assertStoreError(() => h.lifecycle.deleteTask('sess-1', 't1'), 'invalid-input')
  // close 幂等。
  await h.lifecycle.close()

  // 经 inbox 的命令错误交给 cb，而不是打穿队列。
  /** @type {unknown} */
  let captured
  h.inbox.post({
    opt: 'command',
    command: { kind: 'task.delete', sessionId: 'sess-1', taskId: 'missing' },
    cb: (error) => {
      captured = error
    },
  })
  await h.inbox.flush()
  assert.equal(captured.name, 'StoreError')
  assert.equal(captured.code, 'invalid-input')
})
