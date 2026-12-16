/**
 * B16 《生命周期设计》§8 / §14-13/22：inbox handler 注册与真实链路
 * create → 触发 → 修改 → 触发 → 删除 → 再触发 not-found。
 *
 * B04/B05/B06 用内存 fake，B09/B10 与 B01 用真实实现；B15 用 contract 形状的假 dispatcher。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createLifecycle } from '../../src/lifecycle/index.js'
import { createKeywordTrigger } from '../../src/trigger-keyword/index.js'
import { assertStoreError, makeHarness, makeSpec } from './helpers.mjs'

/**
 * 把 inbox.post 包成 Promise（工具层在 B18 的做法）。
 *
 * @param {object} inbox
 * @param {object} message
 */
function post(inbox, message) {
  return new Promise((resolve, reject) => {
    inbox.post({ ...message, cb: (error, result) => (error ? reject(error) : resolve(result)) })
  })
}

test('B16 §14-13: inbox 注册 command handler；成功走 cb(null,result)，失败走 cb(error)', async () => {
  const h = makeHarness()

  const created = await post(h.inbox, {
    opt: 'command',
    command: { kind: 'task.create', sessionId: 'sess-1', spec: makeSpec({ taskId: 'via-inbox' }) },
  })
  assert.equal(created.task.taskId, 'via-inbox')
  assert.equal(created.task.version, 1)

  const deleted = await post(h.inbox, {
    opt: 'command',
    command: { kind: 'task.delete', sessionId: 'sess-1', taskId: 'via-inbox' },
  })
  assert.deepEqual(deleted, { taskId: 'via-inbox', deleted: true })

  await assert.rejects(
    () =>
      post(h.inbox, {
        opt: 'command',
        command: { kind: 'task.teleport', sessionId: 'sess-1' },
      }),
    (error) => {
      assert.equal(error.name, 'StoreError')
      assert.equal(error.code, 'invalid-input')
      return true
    },
  )
})

test('keyword：创建任务 → 宿主 session/event → inbox → dispatcher', async () => {
  const hostEvents = {
    handlers: new Map(),
    subscribe(name, handler) {
      this.handlers.set(name, handler)
      return () => this.handlers.delete(name)
    },
    emit(name, payload) {
      this.handlers.get(name)?.(payload)
    },
  }
  let inbox
  const h = makeHarness({
    hostEvents,
    sendTrigger: (message) => inbox.post(message),
    registerTriggers: (manager) => {
      manager.register(createKeywordTrigger({ hostEvents }))
    },
  })
  inbox = h.inbox

  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: makeSpec({
      trigger: { type: 'keyword', keywords: ['部署完成'], source: 'both' },
    }),
  })

  hostEvents.emit('session/event', {
    sessionId: 'sess-1',
    session: { id: 'sess-1' },
    event: {
      type: 'user/message',
      data: {
        role: 'user',
        content: [{ type: 'text', text: '部署完成' }],
        source: { kind: 'user' },
      },
    },
  })
  await h.inbox.flush()

  assert.equal(h.dispatcherCalls.length, 1)
  assert.equal(h.dispatcherCalls[0].taskId, created.task.taskId)
  assert.equal(h.dispatcherCalls[0].sessionId, 'sess-1')
})

test('B16 §8: inbox trigger handler 把消息转给 getDispatcher().handleTrigger', async () => {
  const h = makeHarness()
  h.inbox.post({ opt: 'trigger', taskId: 'task-a', taskVersion: 1 })
  await h.inbox.flush()

  assert.equal(h.dispatcherCalls.length, 1)
  assert.equal(h.dispatcherCalls[0].taskId, 'task-a')
  assert.equal(h.dispatcherCalls[0].taskVersion, 1)
})

test('B16 §8: 未注入 getDispatcher 时触发消息只 log，不向 inbox 抛错', async () => {
  const h = makeHarness({ getDispatcher: null })
  h.inbox.post({ opt: 'trigger', taskId: 'task-a', taskVersion: 1 })
  await h.inbox.flush()

  assert.deepEqual(h.dispatcherCalls, [])
  assert.match(h.logger.text('error'), /getDispatcher/)
})

test('B16 §14-22: create → 触发 → update（旧版本被丢弃）→ 触发 → delete → not-found', async () => {
  const h = makeHarness()

  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: makeSpec({ taskId: 'chain', actions: [{ kind: 'sendEvent', event: 'e1' }] }),
  })
  assert.equal(await h.dispatcher.handleTrigger({ taskId: 'chain', taskVersion: 1 }), 'ok')

  const updated = await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: 'sess-1',
    taskId: 'chain',
    spec: makeSpec({
      taskId: 'chain',
      trigger: { type: 'cron', expression: '0 9 * * *' },
    }),
  })
  assert.equal(updated.task.version, created.task.version + 1)
  assert.deepEqual(h.delayCancels, ['chain'])

  // 在途旧版本消息被版本护栏丢弃。
  assert.equal(
    await h.dispatcher.handleTrigger({ taskId: 'chain', taskVersion: created.task.version }),
    'version-mismatch',
  )
  assert.equal(
    await h.dispatcher.handleTrigger({ taskId: 'chain', taskVersion: updated.task.version }),
    'ok',
  )

  await h.lifecycle.handleCommand({ kind: 'task.delete', sessionId: 'sess-1', taskId: 'chain' })
  assert.equal(
    await h.dispatcher.handleTrigger({ taskId: 'chain', taskVersion: updated.task.version }),
    'not-found',
  )
  assert.equal(h.configStore.scopes.get('session:sess-1').listTasks().length, 0)
})

test('B16 §2: createLifecycle 缺依赖 → invalid-input', () => {
  for (const options of [
    {},
    { inbox: {} },
    {
      inbox: { register() {} },
      configStore: {},
      stateStore: {},
      taskStorage: {},
      triggerManager: {},
      cancelDelay: () => {},
      expressionEngine: {},
      clock: {},
    },
  ]) {
    assert.throws(
      () => createLifecycle(options),
      (error) => {
        assert.equal(error.name, 'StoreError')
        assert.equal(error.code, 'invalid-input')
        return true
      },
    )
  }
})

test('B16 §3: 经真实 inbox 投递 create 命令（post + flush）后任务存在', async () => {
  const h = makeHarness()
  h.inbox.post({
    opt: 'command',
    command: {
      kind: 'task.create',
      sessionId: 'sess-1',
      spec: makeSpec({ taskId: 'flush-task' }),
    },
  })
  await h.inbox.flush()

  assert.ok(h.taskStorage.getTaskById('flush-task'))
  assert.deepEqual(h.triggerCalls.listened, ['flush-task'])
})

test('B16 §14-21: close() 后已注册的 trigger handler 丢弃消息（不调 dispatcher）', async () => {
  const h = makeHarness()
  await h.lifecycle.start()
  await h.lifecycle.close()

  h.inbox.post({ opt: 'trigger', taskId: 'task-a', taskVersion: 1 })
  await h.inbox.flush()

  assert.deepEqual(h.dispatcherCalls, [])
  assert.match(h.logger.text('warn'), /关闭.*丢弃触发消息/)
})

test('B16 §2: class 实例的 logger/clock 可构造；非法 timeZone 构造即拒绝', () => {
  const h = makeHarness()
  class ClassLogger {
    debug() {}
    info() {}
    warn() {}
    error() {}
  }
  class ClassClock {
    now() {
      return h.clock.now()
    }
  }
  const base = {
    inbox: { register() {} },
    configStore: h.configStore,
    stateStore: h.stateStore,
    taskStorage: h.taskStorage,
    keyStore: h.keyStore,
    triggerManager: h.triggerManager,
    cancelDelay: () => {},
    expressionEngine: h.expressionEngine,
  }

  assert.doesNotThrow(() =>
    createLifecycle({ ...base, logger: new ClassLogger(), clock: new ClassClock() }),
  )

  assert.throws(
    () =>
      createLifecycle({
        ...base,
        logger: new ClassLogger(),
        clock: new ClassClock(),
        timeZone: 'Not/AZone',
      }),
    (error) => {
      assert.equal(error.name, 'StoreError')
      assert.equal(error.code, 'invalid-input')
      return true
    },
  )
})
