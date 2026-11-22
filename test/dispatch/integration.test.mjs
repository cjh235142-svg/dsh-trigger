import test from 'node:test'
import assert from 'node:assert/strict'

import { RESULT } from '../../src/contracts/index.js'
import { createDispatcher } from '../../src/dispatch/index.js'
import {
  makeDispatcher,
  makeRealExecutor,
  makeTask,
  makeTriggerMessage,
} from './helpers.mjs'

test('B15 集成（真实 B14）：filter/action 求值、事件、变量与提示词走完整管线', async () => {
  const base = makeDispatcher()
  const real = makeRealExecutor({
    taskStorage: base.taskStorage,
    clock: base.clock,
    logger: base.log.logger,
  })
  const dispatcher = createDispatcher({
    taskStorage: base.taskStorage,
    actionExecutor: real.executor,
    timer: base.timer,
    stateStore: base.stateStore,
    runStore: base.runStore,
    clock: base.clock,
    sendTrigger: base.sendTrigger.sendTrigger,
    deleteTask: base.deleteTask.deleteTask,
    delivery: base.delivery,
    logger: base.log.logger,
  })

  base.taskStorage.seedVar('sess-1/x', 2)
  base.taskStorage.add(
    makeTask({
      taskId: 'root',
      filter: real.engine.compile('x == 2', { mode: 'filter' }),
      action: real.engine.compile('y = x + 1; sendEvent("e1"); sendPrompt("hi {{y}}")', {
        mode: 'action',
      }),
    }),
  )
  base.taskStorage.add(
    makeTask({
      taskId: 'child',
      triggerEvents: ['sess-1/e1'],
      action: real.engine.compile('z = y + 1', { mode: 'action' }),
    }),
  )

  const result = await dispatcher.handleTrigger(
    makeTriggerMessage({ taskId: 'root', taskVersion: 1, triggerUtcTime: 1_000_000 }),
  )

  assert.equal(result, RESULT.OK)
  assert.equal(base.taskStorage.vars.get('sess-1/y'), 3)
  assert.equal(base.taskStorage.vars.get('sess-1/z'), 4)
  assert.equal(base.taskStorage.updateVarsCalls.length, 2)
  assert.deepEqual(base.delivery.calls, [{ sessionId: 'sess-1', prompt: 'hi 3' }])

  const records = base.runStore.recordsFor('sess-1')
  assert.deepEqual(
    records.map((record) => [record.taskId, record.result]),
    [
      ['root', 'executed'],
      ['child', 'executed'],
    ],
  )
  assert.deepEqual(records[0].detail.changes, ['sess-1/y'])
  assert.deepEqual(records[0].detail.events, ['sess-1/e1'])
  assert.equal(records[0].detail.prompts, 1)
  assert.equal(records[1].detail.trigger.kind, 'task')
  assert.equal(records[1].detail.trigger.taskId, 'root')
})
