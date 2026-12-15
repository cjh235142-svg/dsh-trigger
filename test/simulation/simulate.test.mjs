/**
 * B21 模拟运行：端到端行为与“零副作用”断言。
 *
 * 设计见 docs/backend/模拟运行设计.md。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { makeHarness, makeTask, NOW } from './helpers.mjs'

const SHELL_CONFIG = Object.freeze({
  kind: 'shell',
  command: 'uptime',
  intervalMs: 60_000,
})

/**
 * @param {object} harness
 * @param {object} params
 * @param {string} [taskId]
 */
function simulate(harness, params, taskId = 't1', sessionId = 's1') {
  return harness.simulator.simulate({ sessionId, taskId, params })
}

test('B21 shell 探针：条件命中 → 执行 + 记录标记 simulated + 零副作用', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        triggerType: 'shell',
        triggerConfig: { ...SHELL_CONFIG, condition: 'probe.stdout == "up"' },
        action: 'sendPrompt("service is up")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, { probe: { ok: true, stdout: 'up', exitCode: 0 } })

  assert.equal(report.ok, true)
  assert.equal(report.simulationId.startsWith('sim-'), true)
  assert.equal(report.fired, true)
  assert.equal(report.triggerType, 'shell')
  assert.equal(h.records.length, 1)
  const record = h.records[0]
  assert.equal(record.taskId, 't1')
  assert.equal(record.result, 'executed')
  assert.equal(record.simulated, true, '记录顶层带来源字段')
  assert.equal(record.detail.simulated, true)
  assert.equal(record.detail.simulationId, report.simulationId)
  assert.equal(record.detail.simulationRoot.forcedUnavailable, false)
  assert.equal(record.detail.promptPreviews[0], 'service is up')

  // 零副作用：不执行探针、不写状态/变量。
  assert.deepEqual(h.securityCalls, [])
  assert.deepEqual(h.stateWrites, [])
  assert.deepEqual(h.varWrites, [])
})

test('B21 shell 探针：条件不命中 → fired=false、skipped(condition)、不执行动作', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        triggerType: 'shell',
        triggerConfig: { ...SHELL_CONFIG, condition: 'probe.exitCode == 0' },
        action: 'sendPrompt("should not run")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, { probe: { ok: false, exitCode: 1 } })

  assert.equal(report.fired, false)
  assert.equal(report.skippedReason, 'condition')
  assert.equal(h.records.length, 1)
  assert.equal(h.records[0].result, 'skipped')
  assert.equal(h.records[0].detail.reason, 'condition')
  assert.equal(h.records[0].simulated, true)
  assert.equal(h.records[0].detail.simulated, true)
})

test('B21 变量覆盖：自定义 variables 优先于真实变量', async () => {
  const h = makeHarness({ vars: new Map([['s1/x', 1]]) })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        filter: 'x == 2',
        action: 'sendPrompt("x is 2")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, { variables: { x: 2 } })

  assert.equal(report.fired, true)
  assert.equal(h.records[0].result, 'executed')
  assert.deepEqual(h.varWrites, [], '自定义变量只进覆盖层')
  assert.equal(h.vars.get('s1/x'), 1, '真实变量未被修改')
})

test('B21 状态覆盖：自定义 state 参与 limit 判定', async () => {
  const h = makeHarness({ states: new Map([['t1', { executedTotal: 0 }]]) })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        limits: { maxTotal: 5 },
        action: 'sendPrompt("run")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, { state: { executedTotal: 5 } })

  assert.equal(report.fired, false)
  assert.equal(h.records.length, 1)
  assert.equal(h.records[0].result, 'skipped')
  assert.equal(h.records[0].detail.reason, 'limit-total')
  assert.deepEqual(h.stateWrites, [], '状态只进覆盖层')
})

test('B21 event 根任务：只跑目标任务，同事件其它监听者不触发；filter 读得到 triggerEvent', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        triggerType: 'event',
        triggerConfig: { kind: 'event', events: ['deploy'] },
        triggerEvents: ['deploy'],
        filter: 'triggerEvent == "s1/deploy"',
        action: 'sendPrompt("deployed")',
      },
      h.expressionEngine,
    ),
  )
  h.tasks.set(
    't2',
    makeTask(
      {
        taskId: 't2',
        triggerType: 'event',
        triggerConfig: { kind: 'event', events: ['deploy'] },
        triggerEvents: ['deploy'],
        action: 'sendPrompt("t2 should not run")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, { event: 'deploy' })

  assert.equal(report.fired, true)
  assert.equal(h.records.length, 1)
  assert.equal(h.records[0].taskId, 't1')
})

test('B21 链式事件：根任务动作发出的事件只触发已激活任务', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask({ taskId: 't1', action: 'sendEvent("ping")' }, h.expressionEngine),
  )
  h.tasks.set(
    't2',
    makeTask(
      {
        taskId: 't2',
        triggerType: 'event',
        triggerConfig: { kind: 'event', events: ['ping'] },
        triggerEvents: ['ping'],
        action: 'sendPrompt("pong")',
      },
      h.expressionEngine,
    ),
  )
  h.tasks.set(
    't3',
    makeTask(
      {
        taskId: 't3',
        available: false,
        triggerType: 'event',
        triggerConfig: { kind: 'event', events: ['ping'] },
        triggerEvents: ['ping'],
        action: 'sendPrompt("disabled")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, {})

  assert.equal(report.fired, true)
  assert.deepEqual(
    h.records.map((record) => record.taskId).sort(),
    ['t1', 't2'],
  )
  assert.equal(report.events.includes('s1/ping'), true)
  assert.deepEqual(h.varWrites, [])
})

test('B21 链式变量：动作 setVar 派生变量事件，触发已激活的 variable 任务', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask({ taskId: 't1', action: 'x = 5' }, h.expressionEngine),
  )
  h.tasks.set(
    't2',
    makeTask(
      {
        taskId: 't2',
        triggerType: 'variable',
        triggerConfig: { kind: 'variable', name: 'x' },
        triggerEvents: ['var:x'],
        action: 'sendPrompt("x changed")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, {})

  assert.equal(report.fired, true)
  assert.deepEqual(
    h.records.map((record) => record.taskId).sort(),
    ['t1', 't2'],
  )
  assert.equal(report.changes.includes('s1/x'), true)
  assert.deepEqual(h.varWrites, [], '变量写入只进覆盖层')
})

test('B21 variable 根任务：给定变量变更只跑根任务', async () => {
  const h = makeHarness({ vars: new Map([['s1/x', 1]]) })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        triggerType: 'variable',
        triggerConfig: { kind: 'variable', name: 'x' },
        triggerEvents: ['var:x'],
        filter: 'x == 5',
        action: 'sendPrompt("root")',
      },
      h.expressionEngine,
    ),
  )
  h.tasks.set(
    't2',
    makeTask(
      {
        taskId: 't2',
        triggerType: 'variable',
        triggerConfig: { kind: 'variable', name: 'x' },
        triggerEvents: ['var:x'],
        action: 'sendPrompt("other listener")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, { variable: { name: 'x', value: 5 } })

  assert.equal(report.fired, true)
  assert.equal(h.records.length, 1)
  assert.equal(h.records[0].taskId, 't1')
  assert.equal(h.vars.get('s1/x'), 1, '真实变量未变')
})

test('B21 任务级延时：虚拟时钟推进，记录 delayed → executed', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask(
      { taskId: 't1', delayMs: 1000, action: 'sendPrompt("after delay")' },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, {})

  assert.equal(report.fired, true)
  assert.equal(report.delayWakes, 1)
  assert.equal(report.virtualEndTime, NOW + 1000)
  assert.deepEqual(
    h.records.map((record) => record.result),
    ['delayed', 'executed'],
  )
  assert.equal(h.records[1].detail.promptPreviews[0], 'after delay')
  assert.deepEqual(h.varWrites, [])
  assert.deepEqual(h.stateWrites, [])
})

test('B21 once 探针：报告 wouldDeleteTasks，真实任务仍在', async () => {
  const h = makeHarness({ tasks: [] })
  const task = makeTask(
    {
      taskId: 't1',
      triggerType: 'shell',
      triggerConfig: { ...SHELL_CONFIG, once: true },
      action: 'sendPrompt("once")',
    },
    h.expressionEngine,
  )
  h.tasks.set('t1', task)

  const report = await simulate(h, { probe: { ok: true } })

  assert.equal(report.fired, true)
  assert.deepEqual(report.wouldDeleteTasks, ['t1'])
  assert.equal(h.tasks.has('t1'), true, '真实任务不被删除')
})

test('B21 停用根任务：仍可模拟，记录标注 forcedUnavailable', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        available: false,
        triggerType: 'shell',
        triggerConfig: SHELL_CONFIG,
        action: 'sendPrompt("forced")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, { probe: { ok: true } })

  assert.equal(report.fired, true)
  assert.equal(h.records[0].detail.simulationRoot.forcedUnavailable, true)
})

test('B21 轮次预算：链式超出 maxRounds 时标记 truncated', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask({ taskId: 't1', action: 'sendEvent("e1")' }, h.expressionEngine),
  )
  h.tasks.set(
    't2',
    makeTask(
      {
        taskId: 't2',
        triggerType: 'event',
        triggerConfig: { kind: 'event', events: ['e1'] },
        triggerEvents: ['e1'],
        action: 'sendPrompt("t2")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, { maxRounds: 1 })

  assert.equal(report.truncated, true)
  assert.equal(report.fired, true)
  assert.equal(
    h.records.some((record) => record.taskId === 't2'),
    false,
    '超预算后不再执行下一轮',
  )
})


test('B21 类型无关：模拟器只依赖 trigger.simulateTrigger 钩子，不按类型分支', async () => {
  const h = makeHarness({
    tasks: [],
    extraTriggers: {
      custom: {
        getSupportTriggerType: () => ['custom'],
        isSingleShot: () => false,
        simulateTrigger: ({ vars }) => {
          const merged = new Map(vars)
          merged.set('custom.flag', 1)
          return { kind: 'task', vars: merged, warnings: ['custom-hook'] }
        },
      },
    },
  })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        triggerType: 'custom',
        triggerConfig: { kind: 'custom' },
        filter: 'custom.flag == 1',
        action: 'sendPrompt("custom ran")',
      },
      h.expressionEngine,
    ),
  )

  const report = await simulate(h, {})

  assert.equal(report.fired, true)
  assert.equal(h.records[0].result, 'executed')
  assert.equal(report.warnings.includes('custom-hook'), true)
})

test('B21 keyword：params.text 命中才执行；未命中 skipped(keyword)', async () => {
  const h = makeHarness({ tasks: [] })
  h.tasks.set(
    't1',
    makeTask(
      {
        taskId: 't1',
        triggerType: 'keyword',
        triggerConfig: { kind: 'keyword', keywords: ['部署完成'], source: 'both' },
        action: 'sendPrompt("keyword hit")',
      },
      h.expressionEngine,
    ),
  )

  const hit = await simulate(h, { text: '这里部署完成，继续' })
  assert.equal(hit.fired, true)
  assert.equal(h.records.at(-1).result, 'executed')

  const miss = await simulate(h, { text: '没有命中' })
  assert.equal(miss.fired, false)
  assert.equal(miss.skippedReason, 'keyword')
  assert.equal(h.records.at(-1).result, 'skipped')

  // 未提供 text：按直接命中模拟，并给出 warning。
  const direct = await simulate(h, {})
  assert.equal(direct.fired, true)
  assert.equal(direct.warnings.some((warning) => warning.includes('未提供 text')), true)
})
