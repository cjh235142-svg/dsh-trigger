/**
 * P2 审计修复 F1：B20 任务/变量写必须经 B08 inbox 命令通道。
 *
 * 使用真实 B08 inbox + 真实 B16/B09 + 内存 B04/B05（`test/lifecycle/helpers.mjs`
 * 的 `makeHarness`）+ 假 B10/触发器，service 只注入假基类；另外用 fake inbox
 * 验证 `{opt:'command',cb}` 形状与"等待 cb"语义。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createAuthorizer } from '../../src/auth/index.js'
import { applyPatch, assertPatch, specFromTask } from '../../src/tools/task-spec.js'
import { registerActionRules } from '../../src/ui-api/action-rules.js'
import { createTriggerServiceClass } from '../../src/ui-api/service.js'
import { T0, makeHarness } from '../lifecycle/helpers.mjs'
import {
  FakeTypertRemoteService,
  createRemoteError,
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

/**
 * 真实 lifecycle 栈 + 只读 fake store 的 service。
 *
 * @param {{ beforeStart?: (harness: ReturnType<typeof makeHarness>) => void }} [options]
 */
function makeIntegrationHarness(options = {}) {
  const harness = makeHarness()
  const logger = harness.logger.logger

  const authorizer = createAuthorizer({ logger })
  registerActionRules(authorizer)

  const runStore = {
    async openScope() {
      return {
        async read() {
          return { records: [], hasMore: false }
        },
      }
    },
  }
  const poolStore = {
    listPools: () => [],
    getPool: () => null,
    getRevision: () => 0,
    draw: () => [],
    async createPool() {},
    async deletePool() {},
    async upsertEntry() {
      return { id: 'e1', value: '', weight: 1 }
    },
    async updateEntry() {
      return { id: 'e1', value: '', weight: 1 }
    },
    async deleteEntry() {},
  }
  const security = {
    getPolicy: () => ({ shellWhitelist: [], webWhitelist: [], fakeIpCidrs: [] }),
    updatePolicy: async () => {},
    getSandboxStatus: () => 'bwrap',
  }

  const deps = {
    lifecycle: harness.lifecycle,
    taskStorage: harness.taskStorage,
    runStore,
    poolStore,
    security,
    inbox: harness.inbox,
    authorizer,
    changes: { revision: 0 },
    taskSpec: { specFromTask, assertPatch, applyPatch },
    config: {
      root: '/tmp/dsh-trigger-ui-api-integration',
      timeZone: 'UTC',
      maxRounds: 64,
      inboxQueueSize: 1000,
    },
    pluginVersion: '0.1.0-test',
    clock: harness.clock,
    timeZone: 'UTC',
    logger,
  }

  options.beforeStart?.(harness)

  const ServiceClass = createTriggerServiceClass({
    TypertRemoteService: FakeTypertRemoteService,
    createRemoteError,
  })
  return { harness, deps, service: new ServiceClass({}, deps) }
}

test('createTask 经 inbox：opt=command、cb 被等待、不直接调 lifecycle.handleCommand', async () => {
  /** @type {any} */
  let captured = null
  const inbox = {
    post(message) {
      captured = message
      // 故意不立即回调：service 必须等待 cb。
    },
  }
  const h = makeServiceHarness({ deps: { inbox } })

  const pending = h.service.createTask({
    scope: 'session',
    sessionId: 'sess-1',
    spec: { trigger: { type: 'after', delayMs: 1_000 }, name: '等待 cb' },
  })

  assert.equal(captured.opt, 'command')
  assert.deepEqual(captured.command, {
    kind: 'task.create',
    sessionId: 'sess-1',
    spec: { trigger: { type: 'after', delayMs: 1_000 }, name: '等待 cb' },
  })
  assert.equal(typeof captured.cb, 'function')

  let settled = false
  pending.then(
    () => {
      settled = true
    },
    () => {
      settled = true
    },
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(settled, false, 'cb 未回调前不应 resolve')
  assert.equal(h.calls.commands.length, 0, '不应绕过 inbox 直接 handleCommand')

  h.setDetail('sess-1', 'task-new', {
    ...makeTaskView({ taskId: 'task-new', name: '等待 cb' }),
    triggerConfig: {},
  })
  captured.cb(null, { task: { taskId: 'task-new' } })

  const result = await pending
  assert.equal(result.task.taskId, 'task-new')
  assert.equal(h.calls.commands.length, 0)
})

test('真实 harness：createTask 落盘/内存可见，返回 TaskDetailView', async () => {
  const { harness, service } = makeIntegrationHarness()

  const result = await service.createTask({
    scope: 'session',
    sessionId: 'sess-1',
    spec: { name: '集成任务', trigger: { type: 'after', delayMs: 60_000 } },
  })

  assert.equal(result.task.name, '集成任务')
  assert.equal(result.task.sessionId, 'sess-1')
  assert.equal(result.task.triggerType, 'after')
  assert.deepEqual(result.task.triggerConfig, { kind: 'after', delayMs: 60_000 })
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result)

  // 内存（B09）可见。
  const tasks = harness.lifecycle.listTasks({ sessionId: 'sess-1', includeGlobal: false })
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].taskId, result.task.taskId)

  // 落盘（B04 fake）可见。
  assert.equal(harness.configStore.inserted.length, 1)
  assert.equal(harness.configStore.inserted[0].config.taskId, result.task.taskId)
  assert.equal(harness.configStore.inserted[0].sessionId, 'sess-1')

  // 命令确实经过 inbox（B16 的 command handler），并且已串行完成。
  await harness.inbox.flush()
})

test('真实 harness：并发两个 after create（同会话）只成功一个（delay 单例由串行保证）', async () => {
  const { harness, service } = makeIntegrationHarness()

  const [first, second] = await Promise.allSettled([
    service.createTask({
      scope: 'session',
      sessionId: 'sess-1',
      spec: { name: '延迟一', trigger: { type: 'after', delayMs: 60_000 } },
    }),
    service.createTask({
      scope: 'session',
      sessionId: 'sess-1',
      spec: { name: '延迟二', trigger: { type: 'after', delayMs: 60_000 } },
    }),
  ])

  const fulfilled = [first, second].filter((item) => item.status === 'fulfilled')
  const rejected = [first, second].filter((item) => item.status === 'rejected')
  assert.equal(fulfilled.length, 1, '同会话 after 单例只允许一个成功')
  assert.equal(rejected.length, 1)
  assert.equal(rejected[0].reason.name, 'RemoteError')
  assert.equal(rejected[0].reason.code, 'trigger/invalid-input')

  const tasks = harness.lifecycle.listTasks({ sessionId: 'sess-1', includeGlobal: false })
  assert.equal(tasks.length, 1)
  assert.equal(harness.configStore.inserted.length, 1)
})

test('真实 harness：setVariable 经 inbox，返回裸名且全局变量写入正确', async () => {
  const { service } = makeIntegrationHarness()

  const session = await service.setVariable({
    scope: 'session',
    sessionId: 'sess-1',
    name: 'x',
    value: 7,
  })
  assert.deepEqual(session, { name: 'x', value: 7 })

  const global = await service.setVariable({
    scope: 'global',
    name: 'g',
    value: 'v',
    confirmed: true,
  })
  assert.deepEqual(global, { name: 'g', value: 'v' })

  const listed = await service.variables({ scope: 'session', sessionId: 'sess-1' })
  assert.deepEqual(
    listed.items.map((item) => [item.name, item.value, item.scope]),
    [
      ['g', 'v', 'global'],
      ['x', 7, 'session'],
    ],
  )
})

test('真实 harness：命令串行（延迟 cb 下第二个 create 不会交错执行）', async () => {
  const { harness, service } = makeIntegrationHarness()

  /** @type {string[]} */
  const order = []
  const originalPost = harness.inbox.post.bind(harness.inbox)
  harness.inbox.post = (message) => {
    const cb = message.cb
    if (message.opt === 'command' && typeof cb === 'function') {
      order.push(`post:${message.command.kind}`)
      originalPost({
        ...message,
        cb: (error, result) => {
          order.push(`settle:${message.command.kind}`)
          cb(error, result)
        },
      })
      return
    }
    originalPost(message)
  }

  const results = await Promise.allSettled([
    service.createTask({
      scope: 'session',
      sessionId: 'sess-1',
      spec: { name: '串行一', trigger: { type: 'after', delayMs: 60_000 } },
    }),
    service.createTask({
      scope: 'global',
      spec: { name: '串行二', trigger: { type: 'at', at: '2026-01-01T00:01:00' } },
    }),
  ])

  assert.equal(results[0].status, 'fulfilled')
  assert.equal(results[1].status, 'fulfilled')
  // 两条命令依次入队并依次 settle，没有交错（settle 后再 post 下一条由客户端决定，
  // 这里只断言 B08 串行语义：第一条的 settle 不晚于第二条的 settle）。
  assert.deepEqual(order.slice(0, 2), ['post:task.create', 'post:task.create'])
  const firstSettle = order.indexOf('settle:task.create')
  const secondSettle = order.indexOf('settle:task.create', firstSettle + 1)
  assert.ok(firstSettle >= 0 && secondSettle > firstSettle)

  // 两个任务都真实落盘（不同 scope，不触发 after 单例）。
  assert.equal(harness.configStore.inserted.length, 2)
})

test('真实 harness：deleteTask / setTaskAvailable 经 inbox 串行执行', async () => {
  const { harness, service } = makeIntegrationHarness()

  const created = await service.createTask({
    scope: 'session',
    sessionId: 'sess-1',
    spec: { name: '待删除', trigger: { type: 'at', at: '2026-01-01T00:01:00' } },
  })
  const taskId = created.task.taskId

  const toggled = await service.setTaskAvailable({
    scope: 'session',
    sessionId: 'sess-1',
    taskId,
    available: false,
    confirmed: true,
  })
  assert.equal(toggled.task.available, false)

  await service.deleteTask({
    scope: 'session',
    sessionId: 'sess-1',
    taskId,
    confirmed: true,
  })
  assert.equal(harness.lifecycle.listTasks({ sessionId: 'sess-1', includeGlobal: false }).length, 0)
  assert.equal(harness.configStore.deleted.length, 1)
  assert.equal(harness.configStore.deleted[0].taskId, taskId)
})

test('真实 harness：写失败（after 单例）错误码映射，且不生成任务', async () => {
  const { harness, service } = makeIntegrationHarness()

  await service.createTask({
    scope: 'session',
    sessionId: 'sess-1',
    spec: { name: '第一个', trigger: { type: 'after', delayMs: 1_000 } },
  })
  await assertCode(
    () =>
      service.createTask({
        scope: 'session',
        sessionId: 'sess-1',
        spec: { name: '第二个', trigger: { type: 'after', delayMs: 2_000 } },
      }),
    'trigger/invalid-input',
  )
  assert.equal(harness.lifecycle.listTasks({ sessionId: 'sess-1', includeGlobal: false }).length, 1)
  assert.equal(harness.configStore.inserted.length, 1)
})

test('真实 harness：dashboard/stats.sessions 含已加载会话（零任务会话）', async () => {
  const { service } = makeIntegrationHarness()

  await service.createTask({
    scope: 'session',
    sessionId: 'sess-1',
    spec: { name: '唯一任务', trigger: { type: 'at', at: '2026-01-01T00:01:00' } },
  })

  const board = await service.dashboard({
    scope: 'global',
    from: T0,
    to: T0 + 3_600_000,
  })
  // P9 起 global 看板只统计全局任务；会话任务不混入。
  assert.equal(board.stats.total, 0)
  assert.equal(board.stats.sessions, 1)

  const sessionBoard = await service.dashboard({
    scope: 'session',
    sessionId: 'sess-1',
    from: T0,
    to: T0 + 3_600_000,
  })
  assert.equal(sessionBoard.stats.total, 1)
  assert.equal(sessionBoard.stats.sessions, 1)
  assert.ok(Array.isArray(board.occurrences))
})
