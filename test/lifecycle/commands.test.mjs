/**
 * B16 《生命周期设计》§5 / §14-1/6/7/9/10/11/12/13：命令管线。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import { TriggerCoreError } from '../../src/trigger-core/index.js'
import {
  assertStoreError,
  localAt,
  makeFakeTrigger,
  makeFakeTriggerManager,
  makeHarness,
  makeSpec,
} from './helpers.mjs'

/** @param {Record<string, unknown>} [overrides] */
function atSpec(overrides = {}) {
  return makeSpec({ taskId: 'task-a', ...overrides })
}

test('B16 §14-1: task.create 落盘 → 内存 → 排期，返回 TaskView（version=1）', async () => {
  const h = makeHarness()
  const result = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: atSpec(),
  })

  assert.deepEqual(h.configStore.inserted.map((item) => item.config.taskId), ['task-a'])
  const persisted = h.configStore.inserted[0].config
  assert.equal(persisted.triggerType, 'at')
  assert.equal(Object.isFrozen(persisted), true)

  const task = h.taskStorage.getTaskById('task-a')
  assert.ok(task)
  assert.equal(task.version, 1)
  assert.equal(task.sessionId, 'sess-1')
  assert.deepEqual(h.triggerCalls.listened, ['task-a'])

  assert.deepEqual(result, {
    task: {
      taskId: 'task-a',
      sessionId: 'sess-1',
      name: '测试任务',
      available: true,
      version: 1,
      triggerType: 'at',
      triggerEvents: [],
      filterConfig: null,
      actionConfig: null,
      delayConfig: null,
      limitConfig: null,
      state: null,
    },
  })
})

test('B16 §14-1: create 使用动作/过滤/limit 的 canonical 配置', async () => {
  const h = makeHarness()
  const result = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: atSpec({
      filter: 'x > 1',
      actions: [{ kind: 'setVar', name: 'y', expression: '2' }],
      delayMs: 2_000,
      maxTotal: 3,
    }),
  })

  assert.equal(result.task.filterConfig, 'x > 1')
  assert.equal(result.task.actionConfig, 'y = 2')
  assert.deepEqual(result.task.delayConfig, { delayMs: 2_000 })
  assert.deepEqual(result.task.limitConfig, { maxTotal: 3 })
})

test('B16 §14-6: 各类校验失败零残留（B04/B09/B10 均无变化）', async () => {
  const cases = [
    {
      name: '触发器配置非法',
      harness: () =>
        makeHarness({
          validateTriggerConfig: (config) => {
            if (config.kind === 'cron') {
              throw new TriggerCoreError('invalid-config', 'cron 表达式非法')
            }
          },
        }),
      spec: makeSpec({ taskId: 'task-a', trigger: { type: 'cron', expression: 'bad' } }),
      code: 'invalid-config',
    },
    {
      name: '触发器类型未注册',
      harness: () => makeHarness({ triggerTypes: ['at'] }),
      spec: makeSpec({ taskId: 'task-a', trigger: { type: 'cron', expression: '* * * * *' } }),
      code: 'invalid-config',
    },
    {
      name: 'filter 编译失败',
      harness: () => makeHarness(),
      spec: atSpec({ filter: 'x ==' }),
      code: 'invalid-input',
    },
    {
      name: 'action 编译失败',
      harness: () => makeHarness(),
      spec: atSpec({ actions: [{ kind: 'expression', source: 'bogus(' }] }),
      code: 'invalid-input',
    },
    {
      name: 'AST 越权（写只读任务字段）',
      harness: () => makeHarness(),
      spec: atSpec({ actions: [{ kind: 'expression', source: 'taskId = 1' }] }),
      code: 'invalid-input',
    },
    {
      name: 'limit 非法',
      harness: () => makeHarness(),
      spec: atSpec({ maxPerDay: 0 }),
      code: 'invalid-config',
    },
    {
      name: 'TaskSpec 未知字段',
      harness: () => makeHarness(),
      spec: atSpec({ bogus: true }),
      code: 'invalid-input',
    },
    {
      name: '全局 sendPrompt',
      harness: () => makeHarness(),
      sessionId: null,
      spec: atSpec({ actions: [{ kind: 'sendPrompt', template: 'hi' }] }),
      code: 'invalid-input',
    },
  ]

  for (const item of cases) {
    const h = item.harness()
    try {
      await h.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: item.sessionId === undefined ? 'sess-1' : item.sessionId,
        spec: item.spec,
      })
      assert.fail(`应失败: ${item.name}`)
    } catch (error) {
      if (item.code !== undefined) {
        assert.equal(error.name, 'StoreError', item.name)
        assert.equal(error.code, item.code, `${item.name}: ${error.message}`)
      } else {
        assert.equal(error.name, item.errorName, item.name)
      }
    }
    assert.deepEqual(h.configStore.inserted, [], `${item.name}: 不应落盘`)
    assert.equal(h.taskStorage.getTaskById('task-a'), undefined, `${item.name}: 不应进内存`)
    assert.deepEqual(h.triggerCalls.listened, [], `${item.name}: 不应排期`)
  }
})

test('B16: 表达式语法错误 → invalid-input 带位置/指针/函数提示（模型可据此改对）', async () => {
  const h = makeHarness()
  const error = await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-1',
        spec: atSpec({ filter: 'probe.stdout.split(",")[0] > 4' }),
      }),
    'invalid-input',
  )
  assert.match(error.message, /filter 表达式错误/)
  assert.match(error.message, /位置 \d+/)
  assert.match(error.message, /\^/)
  assert.match(error.message, /内置函数|可用函数/)
  assert.match(error.message, /不支持 obj\.method/)
})

test('B16 §3.2: 重复 taskId → invalid-input（不重复落盘）', async () => {
  const h = makeHarness()
  await h.lifecycle.handleCommand({ kind: 'task.create', sessionId: 'sess-1', spec: atSpec() })
  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'task.create', sessionId: 'sess-1', spec: atSpec() }),
    'invalid-input',
  )
  assert.match(error.message, /已存在/)
  assert.equal(h.configStore.inserted.length, 1)
  assert.equal(h.triggerCalls.listened.length, 1)
})

test('B16 §4.3: setVar 糖跨作用域目标可创建并通过 validateActionAst', async () => {
  const h = makeHarness()
  const cases = [
    { sessionId: null, name: 'global/x' },
    { sessionId: 'sess-1', name: 'basic' },
    { sessionId: 'sess-1', name: 'sess-1/x' },
    { sessionId: null, name: 'sess-2/x' },
  ]

  for (const [index, item] of cases.entries()) {
    const taskId = `setvar-${index}`
    const result = await h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: item.sessionId,
      spec: atSpec({
        taskId,
        actions: [{ kind: 'setVar', name: item.name, expression: '1' }],
      }),
    })
    const expected = item.name.includes('/')
      ? `\${${item.name}} = 1`
      : `${item.name} = 1`
    assert.equal(result.task.actionConfig, expected)
  }

  // 非法赋值目标在创建期即拒绝。
  await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-1',
        spec: atSpec({
          taskId: 'setvar-bad',
          actions: [{ kind: 'setVar', name: 'x; y', expression: '1' }],
        }),
      }),
    'invalid-input',
  )
})

test('B16 §14-7: delay 单例（同会话 after 至多一条；全局不受限）', async () => {
  const h = makeHarness()
  const create = (taskId, sessionId, trigger) =>
    h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId,
      spec: atSpec({ taskId, trigger }),
    })

  await create('delay-a', 'sess-1', { type: 'after', delayMs: 60_000 })
  const error = await assertStoreError(
    () => create('delay-b', 'sess-1', { type: 'after', delayMs: 60_000 }),
    'invalid-input',
  )
  assert.match(error.message, /delay-a/)
  assert.equal(h.configStore.inserted.length, 1)

  // 删除旧任务后名额释放。
  await h.lifecycle.handleCommand({
    kind: 'task.delete',
    sessionId: 'sess-1',
    taskId: 'delay-a',
  })
  const second = await create('delay-b', 'sess-1', { type: 'after', delayMs: 60_000 })
  assert.equal(second.task.taskId, 'delay-b')

  // 全局任务不受 delay 单例限制。
  await create('delay-g1', null, { type: 'after', delayMs: 60_000 })
  await create('delay-g2', null, { type: 'after', delayMs: 60_000 })
})

test('B16 §14-7: B15 一次性收尾（deleteTask）后 after 名额释放，可再建', async () => {
  const h = makeHarness()
  const create = (taskId) =>
    h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: 'sess-1',
      spec: atSpec({ taskId, trigger: { type: 'after', delayMs: 60_000 } }),
    })

  await create('delay-a')
  await h.lifecycle.deleteTask('sess-1', 'delay-a')
  const second = await create('delay-b')
  assert.equal(second.task.taskId, 'delay-b')
})

test('B16 §14-7: update 改成 after 时冲突检查排除自身', async () => {
  const h = makeHarness()
  await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: atSpec({ taskId: 'delay-a', trigger: { type: 'after', delayMs: 60_000 } }),
  })
  await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: atSpec({ taskId: 'periodic-b', trigger: { type: 'periodic', intervalMs: 60_000 } }),
  })

  // 别的任务改成 after → 冲突。
  await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.update',
        sessionId: 'sess-1',
        taskId: 'periodic-b',
        spec: atSpec({ taskId: 'periodic-b', trigger: { type: 'after', delayMs: 1_000 } }),
      }),
    'invalid-input',
  )

  // 自身 from after 再 to after → 排除自身，允许。
  const updated = await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: 'sess-1',
    taskId: 'delay-a',
    spec: atSpec({ taskId: 'delay-a', trigger: { type: 'after', delayMs: 2_000 } }),
  })
  assert.equal(updated.task.version, 2)
})

test('B16 §14-9: task.update 全量替换、version+1、旧对象不变、cancelDelay + B10 重排', async () => {
  const h = makeHarness()
  await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: atSpec({ name: '旧名字' }),
  })
  const before = h.taskStorage.getTaskById('task-a')
  assert.equal(before.version, 1)

  const result = await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: 'sess-1',
    taskId: 'task-a',
    spec: atSpec({
      name: '新名字',
      trigger: { type: 'cron', expression: '0 9 * * *' },
      filter: 'x == 1',
      actions: [{ kind: 'sendEvent', event: 'e1' }],
    }),
  })

  assert.equal(before.version, 1, '旧 Task 对象不变')
  assert.equal(before.config.name, '旧名字')
  const after = h.taskStorage.getTaskById('task-a')
  assert.equal(after.version, 2)
  assert.equal(result.task.version, 2)
  assert.equal(result.task.name, '新名字')
  assert.equal(result.task.triggerType, 'cron')
  assert.equal(result.task.filterConfig, 'x == 1')
  assert.equal(result.task.actionConfig, 'sendEvent("e1")')
  assert.equal(h.taskStorage.getTaskById('task-a').sessionId, 'sess-1')

  assert.equal(h.configStore.updated.length, 1)
  assert.deepEqual(h.delayCancels, ['task-a'])
  // B10 updateTask = remove 旧槽 → listen 新槽。
  assert.deepEqual(h.triggerCalls.removed, ['task-a'])
  assert.deepEqual(h.triggerCalls.listened, ['task-a', 'task-a'])
  const ops = h.ops
  assert.ok(ops.indexOf('config.update:task-a') < ops.indexOf('delay.cancel:task-a'))
  assert.ok(ops.indexOf('delay.cancel:task-a') < ops.indexOf('trigger.remove:task-a'))
  assert.ok(ops.indexOf('trigger.remove:task-a') < ops.lastIndexOf('trigger.listen:task-a'))
})

test('B16 §5.2: update 不存在 / 跨作用域 → not-found', async () => {
  const h = makeHarness()
  await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.update',
        sessionId: 'sess-1',
        taskId: 'missing',
        spec: atSpec({ taskId: 'missing' }),
      }),
    'not-found',
  )

  await h.lifecycle.handleCommand({ kind: 'task.create', sessionId: 'sess-1', spec: atSpec() })
  await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.update',
        sessionId: 'sess-2',
        taskId: 'task-a',
        spec: atSpec(),
      }),
    'not-found',
  )
})

test('B16 §5.3: task.delete 跨会话（sessionId 不匹配）→ not-found，任务保留', async () => {
  const h = makeHarness()
  await h.lifecycle.handleCommand({ kind: 'task.create', sessionId: 'sess-1', spec: atSpec() })

  await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.delete',
        sessionId: 'sess-2',
        taskId: 'task-a',
      }),
    'not-found',
  )
  assert.ok(h.taskStorage.getTaskById('task-a'))
  assert.deepEqual(h.configStore.deleted, [])
})

test('B16 §14-10: task.delete 顺序 B04→B09→B10→cancelDelay→B05 tombstone', async () => {
  const h = makeHarness()
  await h.lifecycle.handleCommand({ kind: 'task.create', sessionId: 'sess-1', spec: atSpec() })
  h.ops.length = 0

  // 删除时 B04 先落盘、B09 仍有任务（用于断言顺序）。
  let memoryAtDiskDelete
  h.configStore.hooks.deleteTask = () => {
    memoryAtDiskDelete = h.taskStorage.getTaskById('task-a')
  }

  const result = await h.lifecycle.handleCommand({
    kind: 'task.delete',
    sessionId: 'sess-1',
    taskId: 'task-a',
  })
  await new Promise((resolve) => setImmediate(resolve))

  assert.deepEqual(result, { taskId: 'task-a', deleted: true })
  assert.ok(memoryAtDiskDelete, '落盘删除时内存任务仍在')
  assert.equal(h.configStore.deleted.length, 1)
  assert.equal(h.taskStorage.getTaskById('task-a'), undefined)
  assert.deepEqual(h.triggerCalls.removed, ['task-a'])
  assert.deepEqual(h.delayCancels, ['task-a'])
  assert.deepEqual(h.stateStore.tombstones, [{ sessionId: 'sess-1', taskId: 'task-a' }])
  assert.deepEqual(h.ops, [
    'config.delete:task-a',
    'trigger.remove:task-a',
    'delay.cancel:task-a',
    'state.tombstone:task-a',
  ])

  // 重复删除 → not-found。
  await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'task.delete', sessionId: 'sess-1', taskId: 'task-a' }),
    'not-found',
  )
})

test('B16 §5.5 / §14-11/20: 注入的 deleteTask 走完整管线；不存在 → not-found', async () => {
  const h = makeHarness()
  await h.lifecycle.handleCommand({ kind: 'task.create', sessionId: 'sess-1', spec: atSpec() })

  await h.lifecycle.deleteTask('sess-1', 'task-a')
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(h.taskStorage.getTaskById('task-a'), undefined)
  assert.equal(h.configStore.deleted.length, 1)
  assert.deepEqual(h.stateStore.tombstones, [{ sessionId: 'sess-1', taskId: 'task-a' }])
  assert.deepEqual(h.delayCancels, ['task-a'])

  // B15 侧的触发消息在删除后只能拿到 not-found。
  const dispatched = await h.dispatcher.handleTrigger({ taskId: 'task-a', taskVersion: 1 })
  assert.equal(dispatched, 'not-found')

  await assertStoreError(() => h.lifecycle.deleteTask('sess-1', 'task-a'), 'not-found')
})

test('B16 §14-12: var.set 会话/全局、裸名/前缀、null 删除、目标 scope 先 ensureScope', async () => {
  const h = makeHarness()

  const sessionWrite = await h.lifecycle.handleCommand({
    kind: 'var.set',
    sessionId: 'sess-1',
    name: 'x',
    value: 5,
  })
  assert.deepEqual(sessionWrite, { name: 'sess-1/x', value: 5 })
  assert.equal(h.taskStorage.getVar('sess-1', null, 'x'), 5)

  const nullDelete = await h.lifecycle.handleCommand({
    kind: 'var.set',
    sessionId: 'sess-1',
    name: 'x',
    value: null,
  })
  assert.deepEqual(nullDelete, { name: 'sess-1/x', value: null })
  assert.equal(h.taskStorage.getVar('sess-1', null, 'x'), undefined)

  // 全局作用域写跨会话变量：目标 scope 未加载 → 先 ensureScope。
  assert.equal(h.configStore.scopes.has('session:sess-9'), false)
  const globalWrite = await h.lifecycle.handleCommand({
    kind: 'var.set',
    sessionId: null,
    name: 'sess-9/y',
    value: 'v',
  })
  assert.deepEqual(globalWrite, { name: 'sess-9/y', value: 'v' })
  assert.equal(h.configStore.scopes.has('session:sess-9'), true)
  assert.equal(h.taskStorage.getVar(null, null, 'sess-9/y'), 'v')

  const globalVar = await h.lifecycle.handleCommand({
    kind: 'var.set',
    sessionId: null,
    name: 'global/z',
    value: true,
  })
  assert.deepEqual(globalVar, { name: 'global/z', value: true })
  assert.equal(h.taskStorage.getVar(null, null, 'global/z'), true)
})

test('B16 §14-12: var.set 越权 / sys / 只读名 / 非标量 → invalid-input', async () => {
  const h = makeHarness()
  const write = (sessionId, name, value) =>
    h.lifecycle.handleCommand({ kind: 'var.set', sessionId, name, value })

  await assertStoreError(() => write('sess-1', 'global/x', 1), 'invalid-input')
  await assertStoreError(() => write('sess-1', 'sess-2/x', 1), 'invalid-input')
  await assertStoreError(() => write('sess-1', 'sys/x', 1), 'invalid-input')
  await assertStoreError(() => write('sess-1', 'executedToday', 1), 'invalid-input')
  await assertStoreError(() => write('sess-1', 'x', [1]), 'invalid-input')
  await assertStoreError(() => write('sess-1', 'x', { a: 1 }), 'invalid-input')
  await assertStoreError(() => write('sess-1', 'x', Number.NaN), 'invalid-input')
  await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'var.set', sessionId: 'sess-1', name: 'x' }),
    'invalid-input',
  )
  await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'var.set', sessionId: 'sess-1', value: 1 }),
    'invalid-input',
  )
})

test('B16 §14-13: 命令形状非法 / 未知 kind → invalid-input', async () => {
  const h = makeHarness()
  for (const command of [
    null,
    {},
    { kind: 'task.teleport' },
    { kind: 'task.create', sessionId: 'sess-1' },
    { kind: 'task.create', sessionId: 42, spec: atSpec() },
    { kind: 'task.create', sessionId: 'sess-1', spec: 'nope' },
    { kind: 'task.update', sessionId: 'sess-1', spec: atSpec() },
    { kind: 'task.delete', sessionId: 'sess-1' },
    { kind: 'var.set', sessionId: 'sess-1', name: 'x', value: 1, taskId: 42 },
    { kind: 'session.cleanup', sessionId: null },
    { kind: 'session.cleanup' },
  ]) {
    await assertStoreError(() => h.lifecycle.handleCommand(command), 'invalid-input')
  }
})

test('B16 §5.1: create 落盘后失败回滚 B04（磁盘无半条任务）', async () => {
  const trigger = makeFakeTrigger()
  const triggerManager = makeFakeTriggerManager({
    triggers: new Map([['at', trigger]]),
    throwOnListen: true,
  })
  const h = makeHarness({ triggerManager })

  const error = await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-1',
        spec: atSpec(),
      }),
    'storage-error',
  )
  assert.ok(error instanceof StoreError)
  assert.match(error.message, /listenTask/)
  assert.deepEqual(h.configStore.deleted, [{ sessionId: 'sess-1', taskId: 'task-a' }])
  const scope = h.configStore.scopes.get('session:sess-1')
  assert.deepEqual(scope.listTasks(), [])
})

test('B16 §5.1: create 时 B09 insertTask 抛错 → B04 回滚、无内存任务、storage-error', async () => {
  const h = makeHarness()
  h.taskStorage.insertTask = () => {
    throw new Error('内存写入爆炸')
  }

  const error = await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-1',
        spec: atSpec(),
      }),
    'storage-error',
  )
  assert.match(error.message, /内存写入爆炸/)
  assert.deepEqual(h.configStore.deleted, [{ sessionId: 'sess-1', taskId: 'task-a' }])
  assert.deepEqual(h.configStore.scopes.get('session:sess-1').listTasks(), [])
  assert.equal(h.taskStorage.getTaskById('task-a'), undefined)
  assert.deepEqual(h.triggerCalls.listened, [])
})

test('B16 §5.2: update 时 B09 updateTask 抛错 → B04 回滚为旧配置、storage-error', async () => {
  const h = makeHarness()
  await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: atSpec({ name: '旧名字' }),
  })
  h.taskStorage.updateTask = () => {
    throw new Error('内存更新爆炸')
  }

  const error = await assertStoreError(
    () =>
      h.lifecycle.handleCommand({
        kind: 'task.update',
        sessionId: 'sess-1',
        taskId: 'task-a',
        spec: atSpec({ name: '新名字' }),
      }),
    'storage-error',
  )
  assert.match(error.message, /内存更新爆炸/)

  const scope = h.configStore.scopes.get('session:sess-1')
  assert.equal(scope.getTask('task-a').name, '旧名字')
  assert.deepEqual(h.configStore.updated.map((item) => item.config.name).sort(), [
    '新名字',
    '旧名字',
  ])
  assert.equal(h.taskStorage.getTaskById('task-a').version, 1)
  assert.deepEqual(h.delayCancels, [])
})
