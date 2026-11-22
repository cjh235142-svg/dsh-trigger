/**
 * P2 §8-5：B20 写方法（create/update/delete/toggle/runNow/var/pool/security）。
 *
 * 全部经 B17 动作规则（内置规则）+ B16 命令/ B07 / B03 写路径；这里用 fake deps
 * 断言命令形状、scope 翻译、返回视图与错误码。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import {
  T0,
  makeRawTask,
  makeServiceHarness,
  makeTaskView,
} from './helpers.mjs'

/** 断言 RemoteError code。 */
async function assertCode(fn, code) {
  await assert.rejects(fn, (error) => {
    assert.equal(error.name, 'RemoteError')
    assert.equal(error.code, code)
    return true
  })
}

/** 构造可用的假 StoreError/SecurityError/InboxError。 */
function makeError(name, code, message = 'boom') {
  const error = new Error(message)
  error.name = name
  error.code = code
  return error
}

/** 预置一个 after 任务（raw + detail）。 */
function seedAfterTask(h, overrides = {}) {
  const raw = makeRawTask({
    taskId: 'task-1',
    sessionId: 'sess-1',
    version: 1,
    config: {
      taskId: 'task-1',
      name: '旧名字',
      available: true,
      triggerType: 'after',
      triggerConfig: { kind: 'after', delayMs: 60_000 },
      triggerEvents: [],
      filterConfig: null,
      actionConfig: null,
      delayConfig: null,
      limitConfig: null,
      ...overrides,
    },
  })
  h.setRawTask('sess-1', raw)
  const detail = {
    ...makeTaskView({ taskId: 'task-1', name: raw.config.name }),
    triggerConfig: raw.config.triggerConfig,
  }
  h.setDetail('sess-1', 'task-1', detail)
  return { raw, detail }
}

test('createTask: spec 形状校验 + 命令形状 + 返回 TaskDetailView', async () => {
  const h = makeServiceHarness()
  const result = await h.service.createTask({
    scope: 'session',
    sessionId: 'sess-1',
    spec: { trigger: { type: 'after', delayMs: 1_000 }, name: '新任务' },
  })
  assert.equal(result.task.taskId, 'task-new')
  assert.equal(result.task.name, '新任务')
  assert.equal(result.task.triggerConfig.kind, 'after')
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result)

  assert.deepEqual(h.calls.commands, [
    {
      kind: 'task.create',
      sessionId: 'sess-1',
      spec: { trigger: { type: 'after', delayMs: 1_000 }, name: '新任务' },
    },
  ])

  // global scope → sessionId null。
  await h.service.createTask({
    scope: 'global',
    spec: { trigger: { type: 'event', events: ['x'] } },
  })
  assert.equal(h.calls.commands.at(-1).sessionId, null)

  await assertCode(
    () => h.service.createTask({ scope: 'session', sessionId: 'sess-1', spec: 'x' }),
    'trigger/invalid-input',
  )
  await assertCode(
    () => h.service.createTask({ scope: 'session', sessionId: 'sess-1' }),
    'trigger/invalid-input',
  )
})

test('updateTask: 读 specFromTask → assertPatch → applyPatch → 全量 spec 提交', async () => {
  const h = makeServiceHarness()
  seedAfterTask(h)

  const result = await h.service.updateTask({
    scope: 'session',
    sessionId: 'sess-1',
    taskId: 'task-1',
    patch: { name: '新名字', delayMs: 5_000 },
  })
  assert.equal(result.task.taskId, 'task-1')

  const command = h.calls.commands[0]
  assert.equal(command.kind, 'task.update')
  assert.equal(command.sessionId, 'sess-1')
  assert.equal(command.taskId, 'task-1')
  assert.equal(command.spec.name, '新名字')
  assert.equal(command.spec.delayMs, 5_000)
  assert.deepEqual(command.spec.trigger, { type: 'after', delayMs: 60_000 })
  assert.equal(command.spec.available, true)
})

test('updateTask: 空 patch / 未知字段 / not-found / 非法 scope → 错误码', async () => {
  const h = makeServiceHarness()
  seedAfterTask(h)

  await assertCode(
    () => h.service.updateTask({ scope: 'session', sessionId: 'sess-1', taskId: 'task-1', patch: {} }),
    'trigger/invalid-input',
  )
  await assertCode(
    () =>
      h.service.updateTask({
        scope: 'session',
        sessionId: 'sess-1',
        taskId: 'task-1',
        patch: { unknown: 1 },
      }),
    'trigger/invalid-input',
  )
  await assertCode(
    () =>
      h.service.updateTask({
        scope: 'session',
        sessionId: 'sess-1',
        taskId: 'missing',
        patch: { name: 'x' },
      }),
    'trigger/not-found',
  )
  await assertCode(
    () => h.service.updateTask({ scope: 'bogus', sessionId: 'sess-1', taskId: 'task-1', patch: { name: 'x' } }),
    'trigger/invalid-input',
  )
  await assertCode(
    () =>
      h.service.updateTask({
        scope: 'session',
        sessionId: 'sess-1',
        taskId: 'task-1',
        patch: { name: 'x' },
        callerSessionId: 42,
      }),
    'trigger/invalid-input',
  )
  assert.deepEqual(h.calls.commands, [])
})

test('updateTask: 跨会话（global）需要 confirmed（ask → confirm-required → 确认后执行）', async () => {
  const h = makeServiceHarness()
  h.setRawTask(null, makeRawTask({ taskId: 'g-1', sessionId: null }))
  h.setDetail(null, 'g-1', { ...makeTaskView({ taskId: 'g-1', sessionId: null }) })

  await assertCode(
    () => h.service.updateTask({ scope: 'global', taskId: 'g-1', patch: { name: '新名字' } }),
    'trigger/confirm-required',
  )
  assert.deepEqual(h.calls.commands, [])

  await h.service.updateTask({
    scope: 'global',
    taskId: 'g-1',
    patch: { name: '新名字' },
    confirmed: true,
  })
  assert.equal(h.calls.commands.length, 1)
  assert.equal(h.calls.commands[0].sessionId, null)
})

test('setTaskAvailable: 等价 update {available}，返回最新详情', async () => {
  const h = makeServiceHarness()
  seedAfterTask(h)
  // 模拟 B16 更新后详情 available=false。
  h.setDetail('sess-1', 'task-1', {
    ...makeTaskView({ taskId: 'task-1', available: false }),
    triggerConfig: { kind: 'after', delayMs: 60_000 },
  })

  const result = await h.service.setTaskAvailable({
    scope: 'session',
    sessionId: 'sess-1',
    taskId: 'task-1',
    available: false,
  })
  assert.equal(result.task.available, false)

  const command = h.calls.commands[0]
  assert.equal(command.kind, 'task.update')
  assert.equal(command.spec.available, false)
  assert.deepEqual(command.spec.trigger, { type: 'after', delayMs: 60_000 })

  await assertCode(
    () =>
      h.service.setTaskAvailable({
        scope: 'session',
        sessionId: 'sess-1',
        taskId: 'task-1',
        available: 'no',
      }),
    'trigger/invalid-input',
  )
})

test('deleteTask: 全局 scope 必确认，命令 sessionId=null；返回 {taskId,deleted}', async () => {
  const h = makeServiceHarness()
  h.setRawTask(null, makeRawTask({ taskId: 'g-1', sessionId: null }))

  await assertCode(
    () => h.service.deleteTask({ scope: 'global', taskId: 'g-1' }),
    'trigger/confirm-required',
  )
  const result = await h.service.deleteTask({
    scope: 'global',
    taskId: 'g-1',
    confirmed: true,
  })
  assert.deepEqual(result, { taskId: 'g-1', deleted: true })
  assert.deepEqual(h.calls.commands[0], {
    kind: 'task.delete',
    sessionId: null,
    taskId: 'g-1',
  })

  await assertCode(
    () => h.service.deleteTask({ scope: 'global', taskId: 'missing', confirmed: true }),
    'trigger/not-found',
  )
})

test('runTaskNow: 投递 trigger 消息（opt/taskId/sessionId/taskVersion/triggerUtcTime/…）', async () => {
  const h = makeServiceHarness()
  h.data.now = T0
  h.setRawTask('sess-1', makeRawTask({ taskId: 'task-1', version: 7, available: true }))

  const result = await h.service.runTaskNow({
    scope: 'session',
    sessionId: 'sess-1',
    taskId: 'task-1',
  })
  assert.deepEqual(result, { queued: true, taskId: 'task-1' })
  assert.deepEqual(h.calls.posts, [
    {
      opt: 'trigger',
      taskId: 'task-1',
      sessionId: 'sess-1',
      taskVersion: 7,
      triggerUtcTime: T0,
      isSingleTask: false,
      isDelayWake: false,
    },
  ])

  // 全局任务：sessionId null。
  h.setRawTask(null, makeRawTask({ taskId: 'g-1', sessionId: null, version: 2 }))
  await h.service.runTaskNow({ scope: 'global', taskId: 'g-1' })
  assert.equal(h.calls.posts.at(-1).sessionId, null)
})

test('runTaskNow: unavailable 拒绝 / not-found / 队列满 → conflict', async () => {
  const h = makeServiceHarness()
  h.setRawTask('sess-1', makeRawTask({ taskId: 'off', available: false }))

  await assertCode(
    () => h.service.runTaskNow({ scope: 'session', sessionId: 'sess-1', taskId: 'off' }),
    'trigger/invalid-input',
  )
  await assertCode(
    () => h.service.runTaskNow({ scope: 'session', sessionId: 'sess-1', taskId: 'missing' }),
    'trigger/not-found',
  )

  h.setRawTask('sess-1', makeRawTask({ taskId: 'task-1' }))
  h.deps.inbox.post = () => {
    throw makeError('InboxError', 'queue-full', '队列已满')
  }
  await assertCode(
    () => h.service.runTaskNow({ scope: 'session', sessionId: 'sess-1', taskId: 'task-1' }),
    'trigger/conflict',
  )
})

test('setVariable: 命令形状（value:null = 删除）+ 返回裸名', async () => {
  const h = makeServiceHarness()
  const result = await h.service.setVariable({
    scope: 'session',
    sessionId: 'sess-1',
    name: 'x',
    value: 5,
  })
  // B16 返回完整名 `sess-1/x`，Remote 层还原为裸名（与 variables 视图一致）。
  assert.deepEqual(result, { name: 'x', value: 5 })
  assert.deepEqual(h.calls.commands[0], {
    kind: 'var.set',
    sessionId: 'sess-1',
    name: 'x',
    value: 5,
  })

  const removed = await h.service.setVariable({
    scope: 'session',
    sessionId: 'sess-1',
    name: 'x',
    value: null,
  })
  assert.deepEqual(removed, { name: 'x', value: null })
  assert.equal(h.calls.commands.at(-1).value, null)

  await assertCode(
    () => h.service.setVariable({ scope: 'session', sessionId: 'sess-1', name: 'x' }),
    'trigger/invalid-input',
  )
  await assertCode(
    () => h.service.setVariable({ scope: 'session', sessionId: 'sess-1', name: 'x', value: {} }),
    'trigger/invalid-input',
  )

  // global 写 → ask；confirmed 后执行。
  await assertCode(
    () => h.service.setVariable({ scope: 'global', name: 'g', value: 1 }),
    'trigger/confirm-required',
  )
  const global = await h.service.setVariable({
    scope: 'global',
    name: 'g',
    value: 1,
    confirmed: true,
  })
  assert.deepEqual(global, { name: 'g', value: 1 })
})

test('deleteTask: session scope 也 ask；confirmed=true 经 inbox cb 成功后删除', async () => {
  const h = makeServiceHarness()
  h.setRawTask('sess-1', makeRawTask({ taskId: 'task-1' }))

  await assertCode(
    () => h.service.deleteTask({ scope: 'session', sessionId: 'sess-1', taskId: 'task-1' }),
    'trigger/confirm-required',
  )
  assert.deepEqual(h.calls.commands, [])

  const result = await h.service.deleteTask({
    scope: 'session',
    sessionId: 'sess-1',
    taskId: 'task-1',
    confirmed: true,
  })
  assert.deepEqual(result, { taskId: 'task-1', deleted: true })
  assert.equal(h.calls.posts.at(-1).opt, 'command')
  assert.deepEqual(h.calls.commands[0], {
    kind: 'task.delete',
    sessionId: 'sess-1',
    taskId: 'task-1',
  })
})

test('返回值 -0 归一为 0（无损 JSON / D-P2-14）', async () => {
  const h = makeServiceHarness()
  const result = await h.service.setVariable({
    scope: 'session',
    sessionId: 'sess-1',
    name: 'zero',
    value: -0,
  })
  assert.equal(Object.is(result.value, -0), false, '-0 应归一为 0')
  assert.equal(result.value, 0)
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
})

test('写后回读失败：create/update/toggle 用命令结果 TaskView 降级（不报 internal-error）', async () => {
  const h = makeServiceHarness()
  h.deps.lifecycle.taskDetail = () => null

  const created = await h.service.createTask({
    scope: 'session',
    sessionId: 'sess-1',
    spec: { trigger: { type: 'after', delayMs: 1_000 }, name: '新建任务' },
  })
  assert.equal(created.task.taskId, 'task-new')
  assert.equal(created.task.nextAt, null)
  assert.equal(created.task.nextApproximate, false)
  assert.deepEqual(created.task.triggerConfig, {})
  assert.deepEqual(JSON.parse(JSON.stringify(created)), created)

  h.setRawTask('sess-1', makeRawTask({ taskId: 'task-1' }))
  h.deps.lifecycle.handleCommand = async (command) => {
    const task = makeTaskView({
      taskId: command.taskId,
      available: command.spec.available,
    })
    if (typeof command.spec.name === 'string') {
      task.name = command.spec.name
    }
    return { task }
  }

  const updated = await h.service.updateTask({
    scope: 'session',
    sessionId: 'sess-1',
    taskId: 'task-1',
    patch: { name: '改后名字' },
  })
  assert.equal(updated.task.name, '改后名字')
  assert.equal(updated.task.nextAt, null)
  assert.deepEqual(updated.task.triggerConfig, {})

  const toggled = await h.service.setTaskAvailable({
    scope: 'session',
    sessionId: 'sess-1',
    taskId: 'task-1',
    available: false,
  })
  assert.equal(toggled.task.available, false)
  assert.equal(toggled.task.nextAt, null)
  assert.deepEqual(toggled.task.triggerConfig, {})
})

test('池写：createPool/deletePool/poolEntrySet/poolEntryDelete 参数与返回', async () => {
  const h = makeServiceHarness()
  h.data.pools.set('prompt/alpha', {
    name: 'alpha',
    revision: 1,
    weightSum: 1,
    entries: [{ id: 'e1', value: '旧', weight: 1 }],
  })
  h.data.poolNames.prompt = ['alpha']

  // 池写总是 ask：必须 confirmed。
  await assertCode(
    () => h.service.createPool({ kind: 'prompt', name: 'beta' }),
    'trigger/confirm-required',
  )
  assert.deepEqual(h.calls.pool, [])

  assert.deepEqual(
    await h.service.createPool({ kind: 'prompt', name: 'beta', confirmed: true }),
    { kind: 'prompt', name: 'beta' },
  )
  assert.deepEqual(h.calls.pool.at(-1), ['createPool', 'prompt', 'beta'])

  assert.deepEqual(
    await h.service.deletePool({ kind: 'event', name: 'gamma', confirmed: true }),
    { kind: 'event', name: 'gamma', deleted: true },
  )
  assert.deepEqual(h.calls.pool.at(-1), ['deletePool', 'event', 'gamma'])

  // 无 id 新建：weight 缺省 1。
  const created = await h.service.poolEntrySet({
    kind: 'prompt',
    name: 'alpha',
    value: '你好',
    confirmed: true,
  })
  assert.deepEqual(created, { entry: { id: 'entry-new', value: '你好', weight: 1 } })
  assert.deepEqual(h.calls.pool.at(-1), [
    'upsertEntry',
    'prompt',
    'alpha',
    { value: '你好', weight: 1 },
  ])

  // 有 id：走 updateEntry，weight 缺省时不带。
  const updated = await h.service.poolEntrySet({
    kind: 'prompt',
    name: 'alpha',
    id: 'e1',
    value: '改',
    confirmed: true,
  })
  assert.deepEqual(updated, { entry: { id: 'e1', value: '改', weight: 1 } })
  assert.deepEqual(h.calls.pool.at(-1), ['updateEntry', 'prompt', 'alpha', 'e1', { value: '改' }])

  assert.deepEqual(
    await h.service.poolEntryDelete({
      kind: 'prompt',
      name: 'alpha',
      id: 'e1',
      confirmed: true,
    }),
    { deleted: true, id: 'e1' },
  )
  assert.deepEqual(h.calls.pool.at(-1), ['deleteEntry', 'prompt', 'alpha', 'e1'])

  await assertCode(
    () => h.service.poolEntrySet({ kind: 'prompt', name: 'alpha', value: 1, confirmed: true }),
    'trigger/invalid-input',
  )
  await assertCode(
    () =>
      h.service.poolEntrySet({
        kind: 'prompt',
        name: 'alpha',
        value: 'x',
        weight: -1,
        confirmed: true,
      }),
    'trigger/invalid-input',
  )
})

test('saveSecurity: updatePolicy + 返回 policy 副本与沙箱状态', async () => {
  const h = makeServiceHarness()
  await assertCode(
    () => h.service.saveSecurity({ patch: { shellWhitelist: ['git'] } }),
    'trigger/confirm-required',
  )
  assert.deepEqual(h.calls.security, [])

  const result = await h.service.saveSecurity({
    patch: { shellWhitelist: ['git'], fakeIpCidrs: ['198.18.0.0/15'] },
    confirmed: true,
  })
  assert.deepEqual(result, {
    policy: {
      shellWhitelist: ['git'],
      webWhitelist: [],
      fakeIpCidrs: ['198.18.0.0/15'],
    },
    sandbox: 'bwrap',
  })
  assert.deepEqual(h.calls.security[0], {
    shellWhitelist: ['git'],
    fakeIpCidrs: ['198.18.0.0/15'],
  })

  await assertCode(
    () => h.service.saveSecurity({ patch: 'x', confirmed: true }),
    'trigger/invalid-input',
  )
})

test('错误映射：StoreError/TriggerCoreError/SecurityError/未知异常 → trigger/*', async () => {
  const h = makeServiceHarness()

  const cases = [
    [makeError('StoreError', 'invalid-config', '配置非法'), 'trigger/invalid-config'],
    [makeError('StoreError', 'not-found', '不存在'), 'trigger/not-found'],
    [makeError('StoreError', 'storage-error', '磁盘故障'), 'trigger/storage-error'],
    [makeError('StoreError', 'invalid-input', '参数错了'), 'trigger/invalid-input'],
    [makeError('TriggerCoreError', 'invalid-config', '触发器配置错'), 'trigger/invalid-config'],
    [makeError('TriggerCoreError', 'internal-error', '内部'), 'trigger/internal-error'],
    [makeError('ExpressionError', 'parse-error', '表达式语法错'), 'trigger/invalid-config'],
    [makeError('SecurityError', 'invalid-input', '策略非法'), 'trigger/invalid-input'],
    [makeError('SecurityError', 'not-whitelisted', '不在白名单'), 'trigger/forbidden'],
    [makeError('InboxError', 'closed', '队列关闭'), 'trigger/internal-error'],
    [makeError('InboxError', 'invalid-message', '坏消息'), 'trigger/invalid-input'],
  ]

  for (const [thrown, expected] of cases) {
    h.deps.lifecycle.handleCommand = async () => {
      throw thrown
    }
    await assertCode(
      () => h.service.createTask({ scope: 'session', sessionId: 'sess-1', spec: {} }),
      expected,
    )
  }

  h.deps.lifecycle.handleCommand = async () => {
    throw new Error('secret prompt text')
  }
  await assertCode(
    () => h.service.createTask({ scope: 'session', sessionId: 'sess-1', spec: {} }),
    'trigger/internal-error',
  )
  const logged = h.logger.text('error') + h.logger.text('debug')
  assert.equal(logged.includes('secret prompt text'), false, '日志不得含未知异常正文')
})

test('错误映射：原生 StoreError 实例（跨模块）按 code 翻译', async () => {
  const h = makeServiceHarness()
  h.deps.lifecycle.handleCommand = async () => {
    throw new StoreError('invalid-config', '配置非法')
  }
  await assertCode(
    () => h.service.createTask({ scope: 'session', sessionId: 'sess-1', spec: {} }),
    'trigger/invalid-config',
  )
})

test('无损 JSON 守卫：返回值含 undefined → trigger/internal-error', async () => {
  const h = makeServiceHarness()
  h.deps.lifecycle.taskDetail = () => ({
    ...makeTaskView({ taskId: 'task-1' }),
    triggerConfig: {},
    bad: undefined,
  })
  await assertCode(
    () => h.service.task({ scope: 'session', sessionId: 'sess-1', taskId: 'task-1' }),
    'trigger/internal-error',
  )
})

test('写方法：scope/callerSessionId/taskId 形状校验统一 invalid-input', async () => {
  const h = makeServiceHarness()
  for (const call of [
    () => h.service.updateTask({ scope: 'session', taskId: 'x', patch: { name: 'y' } }),
    () => h.service.updateTask({ scope: 'session', sessionId: 'sess-1', taskId: '', patch: { name: 'y' } }),
    () => h.service.deleteTask({ scope: 'session', sessionId: 'sess-1', taskId: 1, confirmed: true }),
    () => h.service.setVariable({ scope: 'session', sessionId: 'sess-1', name: '', value: 1 }),
    () => h.service.createPool({ kind: 'prompt', name: '', confirmed: true }),
    () => h.service.runTaskNow({ scope: 'session', sessionId: 'sess-1', taskId: '', confirmed: true }),
  ]) {
    await assertCode(call, 'trigger/invalid-input')
  }
})
