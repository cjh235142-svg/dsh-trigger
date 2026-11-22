import test from 'node:test'
import assert from 'node:assert/strict'

import { RESULT } from '../../src/contracts/index.js'
import { createDispatcher } from '../../src/dispatch/index.js'
import { createSafeLogger, errorInfo } from '../../src/dispatch/log.js'
import { makeDispatcher, makeTask, makeTriggerMessage } from './helpers.mjs'

/** 每个级别都抛错的 logger。 */
function makeThrowingLogger() {
  const fail = () => {
    throw new Error('logger down')
  }
  return { debug: fail, info: fail, warn: fail, error: fail }
}

test('F4/§9: createSafeLogger 吞掉 logger 抛错，缺失级别退化为 no-op', () => {
  const safe = createSafeLogger(makeThrowingLogger())
  for (const level of ['debug', 'info', 'warn', 'error']) {
    assert.doesNotThrow(() => safe[level]('x', new Error('boom')))
  }

  const partial = createSafeLogger({ warn() {} })
  assert.doesNotThrow(() => partial.debug('x'))
  assert.doesNotThrow(() => partial.info('x'))
  assert.doesNotThrow(() => partial.error('x'))

  const none = createSafeLogger(undefined)
  for (const level of ['debug', 'info', 'warn', 'error']) {
    assert.doesNotThrow(() => none[level]('x'))
  }
})

test('F14/§12: errorInfo 只取 code/message，不携带错误对象其它字段', () => {
  const boom = new Error('bad expression')
  boom.code = 'expression-error'
  boom.expression = 'SECRET_EXPRESSION'

  assert.deepEqual(errorInfo(boom), {
    code: 'expression-error',
    message: 'bad expression',
  })

  assert.deepEqual(errorInfo(new Error('plain')), {
    code: 'internal-error',
    message: 'plain',
  })
  assert.deepEqual(errorInfo('text error'), {
    code: 'internal-error',
    message: 'text error',
  })
})

test('F4/§8/§13: 注入抛错 logger，handleTrigger 不 reject、仍返回 RESULT', async () => {
  const deps = makeDispatcher({ logger: makeThrowingLogger() })
  deps.taskStorage.add(makeTask({ taskId: 'task-1' }))

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.OK,
  )

  assert.equal(
    await deps.dispatcher.handleTrigger({ opt: 'trigger' }),
    RESULT.INVALID,
  )
})

test('F4/§12: 异常路径返回 ERROR，且只记录 code/message（不打印 error 对象）', async () => {
  const deps = makeDispatcher()
  const boom = new Error('storage exploded')
  boom.expression = 'SECRET_EXPRESSION'
  const dispatcher = createDispatcher({
    taskStorage: {
      ...deps.taskStorage,
      getTaskById() {
        throw boom
      },
    },
    actionExecutor: deps.actionExecutor,
    timer: deps.timer,
    stateStore: deps.stateStore,
    runStore: deps.runStore,
    clock: deps.clock,
    sendTrigger: () => {},
    deleteTask: async () => {},
    delivery: deps.delivery,
    logger: deps.log.logger,
  })

  assert.equal(
    await dispatcher.handleTrigger(makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 })),
    RESULT.ERROR,
  )

  const text = deps.log.text('error')
  assert.match(text, /storage exploded/)
  assert.match(text, /internal-error/)
  assert.doesNotMatch(text, /SECRET_EXPRESSION/)
  for (const entry of deps.log.errors()) {
    for (const arg of entry.args) {
      assert.equal(typeof arg, 'string', '日志参数只能是已提取的字符串')
    }
  }
})
