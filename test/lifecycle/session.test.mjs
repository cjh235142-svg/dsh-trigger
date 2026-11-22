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

test('B16 §14-19/§7: 宿主 session/disposed → 投递 session.cleanup 命令并清理', async () => {
  const h = makeHarness()
  await h.lifecycle.start()
  await createTask(h, 'sess-1', 't1')

  assert.equal(h.hostEvents.count('session/disposed'), 1)
  h.hostEvents.emit('session/disposed', { sessionId: 'sess-1' })
  await h.inbox.flush()

  assert.equal(h.taskStorage.getList('sess-1'), undefined)
  assert.deepEqual(h.triggerCalls.removed, ['t1'])
  assert.deepEqual(h.delayCancels, ['t1'])
  assert.deepEqual(h.configStore.deletedSessions, ['sess-1'])
})

test('B16 §7: session/disposed 缺 sessionId 只 warn，不投递命令', async () => {
  const h = makeHarness()
  await h.lifecycle.start()

  h.hostEvents.emit('session/disposed', {})
  h.hostEvents.emit('session/disposed', null)
  await h.inbox.flush()

  assert.deepEqual(h.configStore.deletedSessions, [])
  assert.match(h.logger.text('warn'), /缺少合法 sessionId/)
})

test('B16 §14-21: close() 退订 hostEvents，之后命令被拒绝（不抛给 inbox）', async () => {
  const h = makeHarness()
  await h.lifecycle.start()
  assert.equal(h.hostEvents.count('session/disposed'), 1)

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
