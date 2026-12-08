/**
 * B16 《生命周期设计》§5：创建/修改探针任务时的可运行性预检。
 *
 * 用"可注入 checkRunnable 的 shell/web 触发器桩"验证 B16 的调用时机与错误文案：
 * - 创建：不可运行 → invalid-config，且零落盘/零排期；错误里给出配置白名单的指引。
 * - 修改：触发器本身变化或从停用改启用 → 预检；只改名/停用 → 不预检。
 * - 启动恢复：不预检（安全策略变化不应让历史任务消失）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createProbeTriggers } from '../../src/trigger-probe/index.js'
import {
  createSecurity,
  createSpawnMock,
  makeClock as makeSecurityClock,
  makeLogger as makeSecurityLogger,
  makeRoot,
  writePolicyFile,
} from '../security/helpers.mjs'
import {
  ALL_TRIGGER_TYPES,
  assertStoreError,
  makeFakeTrigger,
  makeHarness,
  makeSpec,
} from './helpers.mjs'

const OTHER_TYPES = ALL_TRIGGER_TYPES.filter((type) => type !== 'shell' && type !== 'web')

/**
 * shell/web 触发器桩：checkRunnable 由测试驱动并记录调用。
 *
 * @param {{ check?: (config: object) => object | null }} [options]
 */
function makeProbeStub(options = {}) {
  const calls = []
  const listened = []
  const trigger = {
    getSupportTriggerType: () => ['shell', 'web'],
    validateConfig() {},
    checkRunnable(config) {
      calls.push(config)
      const check = options.check ?? (() => null)
      return check(config)
    },
    isSingleShot: () => false,
    listen(_ctx, task) {
      listened.push(task.taskId)
    },
    remove() {},
    nextAt() {
      return null
    },
  }
  return { trigger, calls, listened }
}

/**
 * @param {{ check?: (config: object) => object | null, seeds?: Map<string | null, object[]> }} [options]
 */
function makeStack(options = {}) {
  const probe = makeProbeStub({ check: options.check })
  const h = makeHarness({
    seeds: options.seeds,
    registerTriggers: (manager) => {
      manager.register(probe.trigger)
      manager.register(makeFakeTrigger({ types: OTHER_TYPES }))
    },
  })
  return { h, probe }
}

const ISSUE = Object.freeze({
  code: 'not-whitelisted',
  message: '命令不在 shell 白名单内: systemctl',
  suggestion: 'systemctl is-active nginx',
})

const SHELL_COMMAND = 'systemctl is-active nginx'

/**
 * @param {Record<string, unknown>} [overrides]
 */
function shellSpec(overrides = {}) {
  return {
    name: 'nginx 探针',
    trigger: { type: 'shell', command: SHELL_COMMAND, intervalMs: 60_000 },
    events: [],
    actions: [],
    ...overrides,
  }
}

test('B16 preflight: 创建 shell 探针时命令不在白名单 → invalid-config（零变更 + 配置指引）', async () => {
  const { h, probe } = makeStack({ check: () => ISSUE })

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'task.create', sessionId: null, spec: shellSpec() }),
    'invalid-config',
  )
  assert.match(error.message, /无法创建任务/)
  assert.match(error.message, /不在 shell 白名单内/)
  assert.match(error.message, /请先把它加入 shell 命令白名单/)
  assert.match(error.message, new RegExp(JSON.stringify(SHELL_COMMAND)))
  assert.match(error.message, /trigger_security/)
  assert.match(error.message, /「安全」页/)
  // 预检发生在落盘/排期之前：零变更。
  assert.equal(probe.calls.length, 1)
  assert.equal(h.configStore.inserted.length, 0)
  assert.equal(h.taskStorage.getList(null).size, 0)
  assert.deepEqual(probe.listened, [])
})

test('B16 preflight: 创建 web 探针时 URL 不在白名单 → 文案指向 web 白名单/错误字段', async () => {
  const { h } = makeStack({
    check: () => ({
      code: 'not-whitelisted',
      message: 'URL 不在 web 白名单内: https://example.com/api',
      suggestion: 'https://example.com/api',
    }),
  })

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: null,
      spec: {
        trigger: { type: 'web', url: 'https://example.com/api', intervalMs: 60_000 },
      },
    }),
    'invalid-config',
  )
  assert.match(error.message, /无法创建任务/)
  assert.match(error.message, /Web URL 白名单/)
  assert.match(error.message, /webWhitelist/)
})

test('B16 preflight: shell 沙箱不可用 → 文案提示 bwrap（不误导去配白名单）', async () => {
  const { h } = makeStack({
    check: () => ({
      code: 'sandbox-unavailable',
      message: 'bwrap 沙箱不可用，shell 探针被禁用',
      suggestion: SHELL_COMMAND,
    }),
  })

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'task.create', sessionId: null, spec: shellSpec() }),
    'invalid-config',
  )
  assert.match(error.message, /bwrap/)
  assert.doesNotMatch(error.message, /trigger_security/)
})

test('B16 preflight: Windows 平台不支持 shell 探针 → 文案说明平台限制（不误导去配白名单）', async () => {
  const { h } = makeStack({
    check: () => ({
      code: 'unsupported-platform',
      message: '当前平台不支持 shell 探针（Windows 没有 bwrap 沙箱）',
      suggestion: SHELL_COMMAND,
      sandboxUnavailable: true,
    }),
  })

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'task.create', sessionId: null, spec: shellSpec() }),
    'invalid-config',
  )
  assert.match(error.message, /Windows/)
  assert.match(error.message, /web 探针/)
  assert.doesNotMatch(error.message, /trigger_security/)
})

test('B16 preflight: 可运行（checkRunnable=null）→ 正常创建，预检只拿到 canonical 触发器配置', async () => {
  const { h, probe } = makeStack({ check: () => null })

  const result = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: shellSpec(),
  })
  assert.equal(typeof result.task.taskId, 'string')
  assert.equal(h.configStore.inserted.length, 1)
  assert.deepEqual(probe.calls, [
    { kind: 'shell', command: SHELL_COMMAND, intervalMs: 60_000 },
  ])
  assert.deepEqual(probe.listened, [result.task.taskId])
})

test('B16 preflight: 非探针任务不预检', async () => {
  const { h, probe } = makeStack({ check: () => ISSUE })

  const result = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: makeSpec(),
  })
  assert.equal(typeof result.task.taskId, 'string')
  assert.equal(probe.calls.length, 0)
})

test('B16 preflight: 修改任务时触发器未变 → 不预检（白名单事后收窄不阻塞改名/停用）', async () => {
  const { h, probe } = makeStack({ check: () => null })
  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: shellSpec(),
  })
  assert.equal(probe.calls.length, 1)

  // 之后白名单被收窄：check 开始报 issue。
  const stub = probe.trigger
  stub.checkRunnable = (config) => {
    probe.calls.push(config)
    return ISSUE
  }

  // 只改名（触发器配置完全相同）→ 允许。
  await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: null,
    taskId: created.task.taskId,
    spec: shellSpec({ name: '改个名字' }),
  })
  assert.equal(probe.calls.length, 1)

  // 停用（available:false）也不预检 → 允许。
  await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: null,
    taskId: created.task.taskId,
    spec: shellSpec({ name: '改个名字', available: false }),
  })
  assert.equal(probe.calls.length, 1)
  assert.equal(h.taskStorage.getTaskById(created.task.taskId).available, false)
})

test('B16 preflight: 修改任务的触发器（命令）→ 重新预检，不可运行则拒绝且不落盘', async () => {
  const { h, probe } = makeStack({ check: () => null })
  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: shellSpec(),
  })

  probe.trigger.checkRunnable = (config) => {
    probe.calls.push(config)
    return ISSUE
  }

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({
      kind: 'task.update',
      sessionId: null,
      taskId: created.task.taskId,
      spec: shellSpec({
        trigger: { type: 'shell', command: 'rm -rf /', intervalMs: 60_000 },
      }),
    }),
    'invalid-config',
  )
  assert.match(error.message, /无法保存任务修改/)
  assert.match(error.message, /shell 命令白名单/)
  assert.equal(h.configStore.updated.length, 0)
  // 旧配置在内存里保持不变。
  assert.equal(
    h.taskStorage.getTaskById(created.task.taskId).config.triggerConfig.command,
    SHELL_COMMAND,
  )
})

test('B16 preflight: 从停用改成启用 → 预检（不可运行则拒绝）', async () => {
  const { h, probe } = makeStack({ check: () => null })
  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: shellSpec({ available: false }),
  })
  // 停用草稿不预检；启用时会预检（下面断言）。
  assert.equal(probe.calls.length, 0)
  assert.equal(h.taskStorage.getTaskById(created.task.taskId).available, false)

  probe.trigger.checkRunnable = (config) => {
    probe.calls.push(config)
    return ISSUE
  }

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({
      kind: 'task.update',
      sessionId: null,
      taskId: created.task.taskId,
      spec: shellSpec({ available: true }),
    }),
    'invalid-config',
  )
  assert.match(error.message, /shell 命令白名单/)
  assert.equal(h.configStore.updated.length, 0)
})

test('B16 preflight: blocked-url（内网地址）→ 文案说明 SSRF 拦截、改白名单也没用', async () => {
  const { h } = makeStack({
    check: () => ({
      code: 'blocked-url',
      message: '禁止访问内网主机名: localhost',
      suggestion: 'http://localhost:3000/health',
    }),
  })

  const created = h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: {
      trigger: { type: 'web', url: 'https://example.com/x', intervalMs: 60_000 },
    },
  })
  const error = await assertStoreError(() => created, 'invalid-config')
  assert.match(error.message, /SSRF/)
  assert.match(error.message, /加入 web 白名单也不能放行/)
  assert.doesNotMatch(error.message, /trigger_security/)
})

test('B16 preflight: 无建议条目时文案仍然可操作（不出现 undefined）', async () => {
  const { h } = makeStack({
    check: () => ({
      code: 'not-whitelisted',
      message: '命令不在 shell 白名单内: unknown',
      suggestion: '',
    }),
  })

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'task.create', sessionId: null, spec: shellSpec() }),
    'invalid-config',
  )
  assert.doesNotMatch(error.message, /undefined/)
  assert.match(error.message, /该条目/)
  assert.match(error.message, /整体替换/)
})

test('B16 preflight: 建议条目含引号/反斜杠 → 文案里的 JSON 正确转义', async () => {
  const tricky = 'echo "a b\\c"';
  const { h } = makeStack({
    check: () => ({
      code: 'not-whitelisted',
      message: '命令不在 shell 白名单内: echo',
      suggestion: tricky,
    }),
  })

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: null,
      spec: shellSpec({ trigger: { type: 'shell', command: tricky, intervalMs: 60_000 } }),
    }),
    'invalid-config',
  )
  // 建议条目以 JSON 字符串形式出现，引号与反斜杠都被转义。
  assert.equal(error.message.includes(JSON.stringify(tricky)), true)
  assert.doesNotMatch(error.message, /trigger_security \{"op":"update","patch":\{/)
})

test('B16 preflight: 已停用任务改触发器配置 → 仍然预检', async () => {
  const { h, probe } = makeStack({ check: () => null })
  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: shellSpec({ available: false }),
  })
  assert.equal(probe.calls.length, 0)

  probe.trigger.checkRunnable = (config) => {
    probe.calls.push(config)
    return ISSUE
  }

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({
      kind: 'task.update',
      sessionId: null,
      taskId: created.task.taskId,
      spec: shellSpec({
        available: false,
        trigger: { type: 'shell', command: 'rm -rf /', intervalMs: 60_000 },
      }),
    }),
    'invalid-config',
  )
  assert.match(error.message, /shell 命令白名单/)
  assert.equal(h.configStore.updated.length, 0)
})

test('B16 preflight: 显式 available:false 创建 → 不预检、可保存草稿', async () => {
  const { h, probe } = makeStack({ check: () => ISSUE })

  const result = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: shellSpec({ available: false }),
  })
  assert.equal(typeof result.task.taskId, 'string')
  assert.equal(result.task.available, false)
  assert.equal(probe.calls.length, 0)
})

test('B16 preflight: 预检内部异常 → internal-error（保留 cause，不伪装成配置错误）', async () => {
  const boom = new Error('内部 bug')
  const { h } = makeStack({ check: () => ({ code: 'preflight-error', message: '预检内部爆炸', suggestion: '', cause: boom }) })

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'task.create', sessionId: null, spec: shellSpec() }),
    'internal-error',
  )
  assert.match(error.message, /预检内部爆炸/)
  assert.equal(error.cause, boom)
  assert.equal(h.configStore.inserted.length, 0)
})

test('B16 preflight: 白名单与沙箱同时失败 → 文案同时提示恢复 bwrap', async () => {
  const { h } = makeStack({
    check: () => ({
      code: 'not-whitelisted',
      message: '命令不在 shell 白名单内: systemctl',
      suggestion: SHELL_COMMAND,
      sandboxUnavailable: true,
    }),
  })

  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({ kind: 'task.create', sessionId: null, spec: shellSpec() }),
    'invalid-config',
  )
  assert.match(error.message, /shell 命令白名单/)
  assert.match(error.message, /bwrap 沙箱当前也不可用/)
})

test('B16 preflight: UI 重建 spec 丢失默认字段（once:false）不算触发器变化', async () => {
  // trigger_create 可以显式写 once:false；UI/工具重建 spec 时默认字段可能被省略。
  const withDefaults = shellSpec({
    trigger: { type: 'shell', command: SHELL_COMMAND, intervalMs: 60_000, once: false },
  })
  const { h, probe } = makeStack({ check: () => null })
  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: withDefaults,
  })
  assert.equal(probe.calls.length, 1)

  probe.calls.length = 0
  probe.trigger.checkRunnable = (config) => {
    probe.calls.push(config)
    return ISSUE
  }

  // 只改名，重建 spec 时没有 once 字段 → 仍应允许（不预检）。
  await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: null,
    taskId: created.task.taskId,
    spec: shellSpec({ name: '只改名' }),
  })
  assert.equal(probe.calls.length, 0)
})

test('B16 preflight: triggerConfig 仅 key 顺序不同不算"触发器变化"（按命令/URL 判定）', async () => {
  // 历史/外部写入的 canonical 配置可能 key 顺序不同；改名不应因此被预检拦住。
  const seed = {
    taskId: 'seed-order',
    name: '旧配置',
    triggerType: 'shell',
    triggerConfig: { intervalMs: 60_000, command: 'df -h', kind: 'shell' },
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
    available: true,
  }
  const { h, probe } = makeStack({ check: () => ISSUE, seeds: new Map([[null, [seed]]]) })
  await h.lifecycle.start()

  probe.calls.length = 0
  await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: null,
    taskId: 'seed-order',
    spec: shellSpec({
      name: '只改名',
      trigger: { type: 'shell', command: 'df -h', intervalMs: 60_000 },
    }),
  })
  assert.equal(probe.calls.length, 0)
})

test('B16 preflight: 启动恢复不预检（历史任务即使白名单不再允许也照常载入）', async () => {
  const seed = {
    taskId: 'seed-shell',
    name: '历史探针',
    triggerType: 'shell',
    triggerConfig: { kind: 'shell', command: 'df -h', intervalMs: 60_000 },
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
    available: true,
  }
  const { h, probe } = makeStack({
    check: () => ISSUE,
    seeds: new Map([[null, [seed]]]),
  })

  await h.lifecycle.start()

  assert.equal(h.taskStorage.getList(null).size, 1)
  assert.equal(h.taskStorage.getTaskById('seed-shell') !== undefined, true)
  assert.equal(probe.calls.length, 0)
  assert.deepEqual(probe.listened, ['seed-shell'])
})

test('B16 preflight（集成）：真实 B03 + B13 + B16 —— 白名单内的 shell 探针可创建，白名单外拒绝', async (t) => {
  const root = await makeRoot(t)
  await writePolicyFile(root, {
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://example.com/api'],
  })
  const security = createSecurity({
    root,
    clock: makeSecurityClock(),
    logger: makeSecurityLogger().logger,
    spawnImpl: createSpawnMock({}),
  })
  await security.open()
  t.after(async () => {
    await security.close()
  })

  const h = makeHarness({
    registerTriggers: (manager) => {
      for (const trigger of createProbeTriggers({ security })) {
        manager.register(trigger)
      }
    },
  })

  // 白名单内：正常创建（真实 B13 校验 + B03 预检通过）。
  const created = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: shellSpec({ trigger: { type: 'shell', command: 'uptime', intervalMs: 60_000 } }),
  })
  assert.equal(typeof created.task.taskId, 'string')

  // 白名单外：拒绝，且错误里带上要加入的白名单项。
  const error = await assertStoreError(
    () => h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: null,
      spec: shellSpec({ trigger: { type: 'shell', command: 'rm -rf /tmp/x', intervalMs: 60_000 } }),
    }),
    'invalid-config',
  )
  assert.match(error.message, /不在 shell 白名单内/)
  assert.match(error.message, /rm -rf \/tmp\/x/)
  assert.equal(h.configStore.inserted.length, 1)

  // web：白名单内 → 正常创建。
  const webCreated = await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: null,
    spec: {
      trigger: { type: 'web', url: 'https://example.com/api', intervalMs: 60_000 },
      events: [],
      actions: [],
    },
  })
  assert.equal(typeof webCreated.task.taskId, 'string')

  // web：URL 不在白名单 → 拒绝。
  const webError = await assertStoreError(
    () => h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: null,
      spec: {
        trigger: { type: 'web', url: 'https://example.com/other', intervalMs: 60_000 },
        events: [],
        actions: [],
      },
    }),
    'invalid-config',
  )
  assert.match(webError.message, /web URL 白名单/)

  // web：内网目标 → 真实 B13+B16 的 blocked-url 分支（白名单放行不了）。
  const blocked = await assertStoreError(
    () => h.lifecycle.handleCommand({
      kind: 'task.create',
      sessionId: null,
      spec: {
        trigger: { type: 'web', url: 'http://localhost:3000/health', intervalMs: 60_000 },
        events: [],
        actions: [],
      },
    }),
    'invalid-config',
  )
  assert.match(blocked.message, /禁止访问内网主机名: localhost/)
  assert.match(blocked.message, /SSRF/)
  assert.match(blocked.message, /加入 web 白名单也不能放行/)
  assert.doesNotMatch(blocked.message, /trigger_security/)

  // 白名单事后收窄：改名不应被预检阻断（按命令判定触发器未变，不误报）。
  await security.updatePolicy({ shellWhitelist: [] })
  const renamed = await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: null,
    taskId: created.task.taskId,
    spec: shellSpec({
      name: '改个名字',
      trigger: { type: 'shell', command: 'uptime', intervalMs: 60_000 },
    }),
  })
  assert.equal(renamed.task.name, '改个名字')
})

test('B16 preflight（集成）：启动恢复仍加载历史 web 探针（内网目标不被静默跳过）', async (t) => {
  const root = await makeRoot(t)
  await writePolicyFile(root, { shellWhitelist: [], webWhitelist: [] })
  const security = createSecurity({
    root,
    clock: makeSecurityClock(),
    logger: makeSecurityLogger().logger,
    spawnImpl: createSpawnMock({}),
  })
  await security.open()
  t.after(async () => {
    await security.close()
  })

  const legacy = {
    taskId: 'legacy-web',
    name: '历史 web 探针',
    triggerType: 'web',
    triggerConfig: { kind: 'web', url: 'http://localhost:3000/health', intervalMs: 60_000 },
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
    available: true,
  }
  const h = makeHarness({
    seeds: new Map([[null, [legacy]]]),
    registerTriggers: (manager) => {
      for (const trigger of createProbeTriggers({ security })) {
        manager.register(trigger)
      }
    },
  })

  await h.lifecycle.start()
  // 启动恢复只做 validateConfig（形状），不做可运行性预检：历史任务必须仍可管理。
  assert.equal(h.taskStorage.getList(null).size, 1)
  assert.equal(h.taskStorage.getTaskById('legacy-web') !== undefined, true)
  const now = await h.lifecycle.handleCommand({
    kind: 'task.update',
    sessionId: null,
    taskId: 'legacy-web',
    spec: {
      name: '改名也不受白名单影响',
      trigger: { type: 'web', url: 'http://localhost:3000/health', intervalMs: 60_000 },
      events: [],
      actions: [],
      available: true,
    },
  })
  assert.equal(now.task.name, '改名也不受白名单影响')
})
