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

/**
 * 构造携带表达式原文的异常（实现若把 error 对象传给 logger，本测试会抓到）。
 *
 * @param {string} message
 */
function makeBoom(message) {
  const error = new Error(message)
  error.code = 'internal-error'
  error.expression = 'SECRET_EXPRESSION'
  return error
}

/** 日志参数只能是被提取/拼接后的字符串，且不能出现表达式原文。 */
function assertStringOnlyLogs(log) {
  for (const entry of log.entries) {
    for (const arg of entry.args) {
      assert.equal(typeof arg, 'string', `日志参数只能是字符串（level=${entry.level}）`)
    }
  }
  const all = log.entries
    .map((entry) => entry.args.map((arg) => String(arg)).join(' '))
    .join('\n')
  assert.doesNotMatch(all, /SECRET_EXPRESSION/)
}

test('F14/§9/§12: execute/runTask 的错误日志只传字符串（不携带 Error 对象/表达式原文）', async () => {
  const message = (overrides = {}) =>
    makeTriggerMessage({ taskId: 'task-1', taskVersion: 1, ...overrides })

  // ① updateVars 抛错（execute.js ②）。
  const d1 = makeDispatcher()
  d1.taskStorage.add(
    makeTask({
      action: () => ({ changes: new Map([['sess-1/x', 1]]), events: [], prompts: [] }),
    }),
  )
  d1.taskStorage.failNextUpdateVars(makeBoom('updateVars exploded'))
  assert.equal(await d1.dispatcher.handleTrigger(message()), RESULT.OK)
  assertStringOnlyLogs(d1.log)
  assert.match(d1.log.text('error'), /updateVars exploded/)

  // ② 事件反查抛错（execute.js ③）。
  const d2 = makeDispatcher()
  d2.taskStorage.add(
    makeTask({
      action: () => ({ changes: new Map(), events: ['sess-1/e1'], prompts: [] }),
    }),
  )
  d2.taskStorage.findTaskByEvent = () => {
    throw makeBoom('findTaskByEvent exploded')
  }
  assert.equal(await d2.dispatcher.handleTrigger(message()), RESULT.OK)
  assertStringOnlyLogs(d2.log)
  assert.match(d2.log.text('error'), /findTaskByEvent exploded/)

  // ③ 候选预过滤抛错（execute.js ④）。
  const d3 = makeDispatcher()
  d3.taskStorage.add(
    makeTask({
      action: () => ({ changes: new Map(), events: ['sess-1/e1'], prompts: [] }),
    }),
  )
  d3.taskStorage.add(
    makeTask({ taskId: 'watcher', triggerEvents: ['sess-1/e1'], filter: true }),
  )
  d3.actionExecutor.runFilter = () => {
    throw makeBoom('prefilter exploded')
  }
  d3.actionExecutor.evaluateFilter = () => {
    throw makeBoom('prefilter exploded')
  }
  assert.equal(await d3.dispatcher.handleTrigger(message()), RESULT.OK)
  assertStringOnlyLogs(d3.log)
  assert.match(d3.log.text('error'), /prefilter exploded/)

  // ④ runTask 读取 delay 槽抛错（run-task.js）。
  const d4 = makeDispatcher()
  d4.taskStorage.add(makeTask({ delayConfig: { delayMs: 1_000 } }))
  d4.timer.hasTask = () => {
    throw makeBoom('delay slot exploded')
  }
  assert.equal(await d4.dispatcher.handleTrigger(message()), RESULT.DELAYED)
  assertStringOnlyLogs(d4.log)
  assert.match(d4.log.text('error'), /delay slot exploded/)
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
