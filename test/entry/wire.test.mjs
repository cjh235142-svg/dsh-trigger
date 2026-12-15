/**
 * B19 §12-5/6/7 + §5/§10/§11：wire 装配、依赖注入、启动/关闭顺序、失败清理。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { applyRuntime, createRuntime } from '../../src/entry/wire.js'
import { PLUGIN_VERSION } from '../../src/entry/version.js'
import { StoreError } from '../../src/core/errors.js'
import { systemClock } from '../../src/core/clock.js'
import { makeFakeModules, makeHost } from './helpers.mjs'

/** §5 的装配顺序（打开动作算在各自创建之后）。 */
const WIRE_ORDER = [
  'createCalendarStore',
  'calendar.open',
  'createSecurity',
  'security.open',
  'createConfigStore',
  'createStateStore',
  'createRunStore',
  'createPoolStore',
  'poolStore.open',
  'createTaskStorage',
  'createTimer',
  'createEvalFunctions',
  'createExpressionEngine',
  'createActionExecutor',
  'createTriggerManager',
  'createTimeTriggers',
  'triggerManager.register',
  'triggerManager.register',
  'triggerManager.register',
  'triggerManager.register',
  'triggerManager.register',
  'createEventTriggers',
  'triggerManager.register',
  'triggerManager.register',
  'createKeywordTrigger',
  'triggerManager.register',
  'createProbeTriggers',
  'triggerManager.register',
  'triggerManager.register',
  'createInbox',
  'createLifecycle',
  'createDispatcher',
  'createAuthorizer',
  'createTools',
  'lifecycle.start',
  'tools.register',
  'createInterop',
]

test('§12-5: 按 §5 顺序装配并注册三组触发器，start 后注册工具', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const runtime = await createRuntime({ host, rawConfig: {}, modules: f.modules })

  assert.equal(runtime.enabled, true)
  assert.deepEqual(f.log, WIRE_ORDER)
  assert.equal(f.registeredTriggers.length, 10)
  assert.deepEqual(
    f.registeredTriggers.map((trigger) => trigger.__type),
    [
      'time-1',
      'time-2',
      'time-3',
      'time-4',
      'time-5',
      'event',
      'variable',
      'keyword',
      'shell',
      'web',
    ],
  )
})

test('§12-5: 依赖注入正确（stores/taskStorage/executor/manager/lifecycle/dispatcher/tools）', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  const { host } = h
  const runtime = await createRuntime({ host, rawConfig: {}, modules: f.modules })
  const options = f.factoryOptions

  // 根、时钟、版本、日志
  assert.equal(options.createCalendarStore.root, host.defaultRoot)
  assert.equal(options.createCalendarStore.clock, host.clock)
  // 宿主 callable logger 会被归一化成安全对象再下传（不能原样传，模块要求对象）。
  assert.equal(typeof options.createCalendarStore.logger.debug, 'function')
  assert.notEqual(options.createCalendarStore.logger, host.logger)
  assert.equal(options.createSecurity.root, host.defaultRoot)
  assert.equal(options.createConfigStore.root, host.defaultRoot)
  assert.equal(options.createConfigStore.clock, host.clock)
  assert.equal(options.createStateStore.pluginVersion, PLUGIN_VERSION)
  assert.equal(options.createRunStore.pluginVersion, PLUGIN_VERSION)
  assert.equal(options.createConfigStore.pluginVersion, PLUGIN_VERSION)
  assert.equal(options.createPoolStore.root, host.defaultRoot)

  // taskStorage 拿到 stores；executor 拿到 taskStorage/pool/expression/calendar
  assert.equal(options.createTaskStorage.configStore, f.fakes.configStore)
  assert.equal(options.createTaskStorage.stateStore, f.fakes.stateStore)
  assert.equal(options.createActionExecutor.taskStorage, f.fakes.taskStorage)
  assert.equal(options.createActionExecutor.poolStore, f.fakes.poolStore)
  assert.equal(options.createActionExecutor.expressionEngine, f.fakes.expressionEngine)
  assert.equal(options.createActionExecutor.calendar, f.fakes.calendar)
  assert.equal(options.createExpressionEngine.functions.promptPool(), null)
  assert.equal(options.createTimer.clock, host.clock)
  assert.equal(typeof options.createTimer.onError, 'function')

  // manager ← timer/taskStorage/clock + 延迟绑定 inbox.post
  assert.equal(options.createTriggerManager.timer, f.fakes.timer)
  assert.equal(options.createTriggerManager.taskStorage, f.fakes.taskStorage)
  assert.equal(options.createTriggerManager.clock, host.clock)
  assert.equal(typeof options.createTriggerManager.sendTrigger, 'function')
  options.createTriggerManager.sendTrigger({ opt: 'trigger' })
  assert.equal(f.posted.length, 1)
  assert.equal(f.log.at(-1), 'inbox.post')

  // 触发器子类注入
  assert.equal(options.createEventTriggers.hostEvents.subscribe instanceof Function, true)
  assert.equal(typeof options.createEventTriggers.logger.warn, 'function')
  assert.equal(options.createKeywordTrigger.hostEvents, options.createEventTriggers.hostEvents)
  assert.equal(typeof options.createKeywordTrigger.logger.warn, 'function')
  assert.equal(options.createProbeTriggers.security, f.fakes.security)
  assert.equal(options.createProbeTriggers.expression, f.fakes.expressionEngine)
  assert.deepEqual(options.createProbeTriggers.resolveTimeSnapshot(123), { timestamp: 123 })

  // lifecycle ← inbox/stores/manager/expression + 构造顺序环
  assert.equal(options.createLifecycle.inbox, f.fakes.inbox)
  assert.equal(options.createLifecycle.configStore, f.fakes.configStore)
  assert.equal(options.createLifecycle.stateStore, f.fakes.stateStore)
  assert.equal(options.createLifecycle.taskStorage, f.fakes.taskStorage)
  assert.equal(options.createLifecycle.triggerManager, f.fakes.triggerManager)
  assert.equal(options.createLifecycle.expressionEngine, f.fakes.expressionEngine)
  assert.equal(options.createLifecycle.clock, host.clock)
  assert.equal(options.createLifecycle.timeZone, undefined)
  assert.equal(options.createLifecycle.getDispatcher(), f.fakes.dispatcher)
  options.createLifecycle.cancelDelay('task-1')
  assert.equal(f.log.at(-1), 'dispatcher.cancelDelay:task-1')
  // 2026-12-14：启动期孤儿清理停用（0.3.0 的 sessions.list 只含已装载会话），这里恒为 null。
  assert.equal(options.createLifecycle.listHostSessions, null)
  assert.equal(options.createLifecycle.hostEvents, options.createEventTriggers.hostEvents)

  // dispatcher ← inbox.post / lifecycle.deleteTask / delivery
  assert.equal(options.createDispatcher.taskStorage, f.fakes.taskStorage)
  assert.equal(options.createDispatcher.actionExecutor, f.fakes.actionExecutor)
  assert.equal(options.createDispatcher.timer, f.fakes.timer)
  assert.equal(options.createDispatcher.stateStore, f.fakes.stateStore)
  assert.equal(options.createDispatcher.runStore, f.fakes.runStore)
  assert.equal(options.createDispatcher.clock, host.clock)
  assert.equal(options.createDispatcher.delivery, runtime.delivery)
  assert.equal(options.createDispatcher.maxRounds, 64)
  await options.createDispatcher.deleteTask('sess-1', 'task-2')
  assert.equal(f.log.at(-1), 'lifecycle.deleteTask:sess-1:task-2')
  options.createDispatcher.sendTrigger({ opt: 'trigger' })
  assert.equal(f.posted.length, 2)

  // authorizer ← tools/pre-execute 注册器按需注册
  assert.equal(typeof options.createAuthorizer.onPreExecute, 'function')
  const dispose = options.createAuthorizer.onPreExecute(() => ({}))
  assert.equal(h.onCalls.at(-1).event, 'tools/pre-execute')
  dispose()

  // tools ← 宿主 defineTool/tools 服务 + 全部依赖
  assert.equal(options.createTools.defineTool, host.defineTool)
  assert.equal(options.createTools.tools, host.tools)
  assert.equal(options.createTools.inbox, f.fakes.inbox)
  assert.equal(options.createTools.lifecycle, f.fakes.lifecycle)
  assert.equal(options.createTools.taskStorage, f.fakes.taskStorage)
  assert.equal(options.createTools.runStore, f.fakes.runStore)
  assert.equal(options.createTools.poolStore, f.fakes.poolStore)
  assert.equal(options.createTools.security, f.fakes.security)
  assert.equal(options.createTools.authorizer, f.fakes.authorizer)
  assert.equal(options.createTools.clock, host.clock)

  // interop ← lifecycle/taskStorage/keyStore + provide 端口
  assert.equal(options.createInterop.lifecycle, f.fakes.lifecycle)
  assert.equal(options.createInterop.taskStorage, f.fakes.taskStorage)
  assert.equal(typeof options.createInterop.keyStore.get, 'function')
  assert.equal(typeof options.createInterop.provide, 'function')
  assert.equal(options.createInterop.pluginVersion, PLUGIN_VERSION)

  // 调试句柄
  assert.equal(runtime.config.root, host.defaultRoot)
  assert.equal(runtime.calendar, f.fakes.calendar)
  assert.equal(runtime.security, f.fakes.security)
  assert.equal(runtime.inbox, f.fakes.inbox)
  assert.equal(runtime.lifecycle, f.fakes.lifecycle)
  assert.equal(runtime.dispatcher, f.fakes.dispatcher)
  assert.equal(typeof runtime.changes.notify, 'function')
  assert.equal(runtime.tools, f.fakes.tools)
})

test('§12-5: host.clock 缺省时使用 B00 systemClock', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  delete host.clock
  const runtime = await createRuntime({ host, rawConfig: {}, modules: f.modules })
  assert.equal(f.factoryOptions.createConfigStore.clock, systemClock)
  assert.equal(f.factoryOptions.createTimer.clock, systemClock)
  assert.equal(f.factoryOptions.createDispatcher.clock, systemClock)
  await runtime.close()
})

test('§12-5: 自定义 root/timeZone/maxRounds/queue 透传', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const runtime = await createRuntime({
    host,
    rawConfig: {
      root: '/srv/trigger-data',
      timeZone: 'Asia/Shanghai',
      maxRounds: 7,
      inboxQueueSize: 0,
    },
    modules: f.modules,
  })

  assert.equal(runtime.config.root, '/srv/trigger-data')
  assert.equal(f.factoryOptions.createConfigStore.root, '/srv/trigger-data')
  assert.equal(f.factoryOptions.createSecurity.root, '/srv/trigger-data')
  assert.equal(f.factoryOptions.createActionExecutor.timeZone, 'Asia/Shanghai')
  assert.equal(f.factoryOptions.createTriggerManager.timeZone, 'Asia/Shanghai')
  assert.equal(f.factoryOptions.createLifecycle.timeZone, 'Asia/Shanghai')
  assert.equal(f.factoryOptions.createDispatcher.maxRounds, 7)
  assert.equal(f.factoryOptions.createInbox.maxQueueSize, 0)
})

test('§12-5: calendarRefresh=false 关闭周期刷新并注入无网络 fetch', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const runtime = await createRuntime({
    host,
    rawConfig: { calendarRefresh: false },
    modules: f.modules,
  })
  const options = f.factoryOptions.createCalendarStore
  assert.equal(options.refreshIntervalMs, 0)
  assert.equal(typeof options.fetchImpl, 'function')
  await runtime.close()
})

test('§12-5: calendarRefresh=true 使用 B00 默认刷新配置', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const runtime = await createRuntime({ host, rawConfig: {}, modules: f.modules })
  const options = f.factoryOptions.createCalendarStore
  assert.equal(options.refreshIntervalMs, undefined)
  assert.equal(options.fetchImpl, undefined)
  await runtime.close()
})

test('§12-5: calendar.open 失败只 warn 降级，其它模块继续装配', async () => {
  const f = makeFakeModules()
  const { host, warnings } = makeHost()
  const boom = new Error('calendar unavailable')
  f.fakes.calendar.open = async () => {
    throw boom
  }

  const runtime = await createRuntime({ host, rawConfig: {}, modules: f.modules })
  assert.equal(runtime.enabled, true)
  assert.equal(warnings().length, 1)
  assert.match(String(warnings()[0].args.join(' ')), /calendar|日历/)
  assert.ok(f.log.includes('createSecurity'))
  assert.ok(f.log.includes('security.open'))
  await runtime.close()
})

test('§12-5: security.open 失败 → 清理已创建资源并抛原错误', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const boom = new Error('bwrap unavailable')
  f.fakes.security.open = async () => {
    throw boom
  }

  await assert.rejects(
    () => createRuntime({ host, rawConfig: {}, modules: f.modules }),
    (error) => error === boom,
  )
  assert.deepEqual(f.closes, ['security.close', 'calendar.close'])
  assert.equal(f.log.includes('createConfigStore'), false)
})

test('§12-5: poolStore.open 失败 → 逆序清理已创建资源并抛原错误', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const boom = new Error('pool open failed')
  f.fakes.poolStore.open = async () => {
    throw boom
  }

  await assert.rejects(
    () => createRuntime({ host, rawConfig: {}, modules: f.modules }),
    (error) => error === boom,
  )
  assert.deepEqual(f.closes, [
    'poolStore.close',
    'runStore.close',
    'stateStore.close',
    'configStore.close',
    'security.close',
    'calendar.close',
  ])
  assert.equal(f.log.includes('createTaskStorage'), false)
})

test('§12-5: lifecycle.start 失败 → 清理全部已创建资源、不注册工具', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const boom = new Error('start failed')
  f.fakes.lifecycle.start = async () => {
    throw boom
  }

  await assert.rejects(
    () => createRuntime({ host, rawConfig: {}, modules: f.modules }),
    (error) => error === boom,
  )
  assert.equal(f.closes[0], 'timer.close')
  assert.equal(f.closes[1], 'tools.close')
  assert.ok(f.closes.includes('lifecycle.close'))
  assert.ok(f.closes.includes('inbox.close'))
  assert.ok(f.closes.includes('configStore.close'))
  assert.ok(f.closes.includes('calendar.close'))
  assert.equal(f.log.includes('tools.register'), false)
})

test('§12-5: tools.register 失败 → 清理资源并按原错误拒绝', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const boom = new Error('tool registration failed')
  f.fakes.tools.register = () => {
    throw boom
  }

  await assert.rejects(
    () => createRuntime({ host, rawConfig: {}, modules: f.modules }),
    (error) => error === boom,
  )
  assert.equal(f.closes[0], 'timer.close')
  assert.equal(f.closes[1], 'tools.close')
  assert.ok(f.closes.includes('lifecycle.close'))
  assert.ok(f.closes.includes('security.close'))
})

test('§12-6: enabled=false 不调用任何模块工厂、不注册工具', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const runtime = await createRuntime({ host, rawConfig: { enabled: false }, modules: f.modules })

  assert.equal(runtime.enabled, false)
  assert.equal(typeof runtime.close, 'function')
  assert.deepEqual(f.log, [])
  assert.deepEqual(f.closes, [])
  await runtime.close()
  assert.deepEqual(f.closes, [])
})

test('§12-6: enabled=false 时不校验 host.emit（禁用不装配任何资源）', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  h.host.emit = 'not-a-function'
  const runtime = await createRuntime({
    host: h.host,
    rawConfig: { enabled: false },
    modules: f.modules,
  })

  assert.equal(runtime.enabled, false)
  assert.deepEqual(f.log, [])
  await runtime.close()
  assert.deepEqual(f.closes, [])
})

test('§12-8: interop 在 tools.register 之后创建，并把 provide 端口传入', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  const runtime = await createRuntime({ host: h.host, rawConfig: {}, modules: f.modules })

  assert.equal(f.log.at(-1), 'createInterop')
  assert.equal(f.factoryOptions.createInterop.provide, h.host.provide)
  assert.equal(runtime.interop, f.fakes.interop)
  assert.equal(h.provided.length, 0, '服务注册由 createInterop 负责，wire 不直接 provide')
  await runtime.close()
})

test('§12-8: host 没有 provide 时 createInterop 仍被调用，传 undefined', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  delete h.host.provide
  const runtime = await createRuntime({ host: h.host, rawConfig: {}, modules: f.modules })

  assert.equal(f.factoryOptions.createInterop.provide, undefined)
  assert.equal(runtime.interop, f.fakes.interop)
  await runtime.close()
})

test('§12-6: enabled=false 仍校验配置（非法配置直接抛）', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  await assert.rejects(
    () => createRuntime({ host, rawConfig: { enabled: false, maxRounds: 0 }, modules: f.modules }),
    (error) => error instanceof StoreError && error.code === 'invalid-input',
  )
  assert.deepEqual(f.log, [])
})

test('§10: 关闭按固定顺序（先停源、drain、停执行、释放、flush stores），且幂等', async () => {
  const f = makeFakeModules()
  const { host } = makeHost()
  const runtime = await createRuntime({ host, rawConfig: {}, modules: f.modules })

  await runtime.close()
  assert.deepEqual(f.closes, [
    'timer.close',
    'inbox.close',
    'dispatcher.close',
    'lifecycle.close',
    'triggerManager.close',
    'authorizer.close',
    'tools.close',
    'interop.close',
    'poolStore.flush',
    'poolStore.close',
    'stateStore.flush',
    'stateStore.close',
    'runStore.flush',
    'runStore.close',
    'configStore.close',
    'taskStorage.close',
    'calendar.close',
    'security.close',
  ])

  const snapshot = [...f.closes]
  await runtime.close()
  assert.deepEqual(f.closes, snapshot)
})

test('§10: 单步关闭抛错只 log，后续步骤继续执行', async () => {
  const f = makeFakeModules()
  const { host, errors } = makeHost()
  const boom = new Error('dispatcher close failed')
  f.fakes.dispatcher.close = async () => {
    f.closes.push('dispatcher.close')
    throw boom
  }
  const runtime = await createRuntime({ host, rawConfig: {}, modules: f.modules })

  await assert.doesNotReject(() => runtime.close())
  assert.ok(f.closes.includes('dispatcher.close'))
  assert.equal(f.closes.at(-1), 'security.close')
  assert.ok(errors().length >= 1)
})

test('§2: 宿主 callable logger 被归一化后下传，日志仍能落到宿主', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  assert.equal(typeof h.host.logger, 'function')
  const runtime = await createRuntime({ host: h.host, rawConfig: {}, modules: f.modules })
  const moduleLogger = f.factoryOptions.createCalendarStore.logger
  moduleLogger.warn('hello from module')
  moduleLogger.error('boom')
  assert.ok(h.warnings().some((entry) => String(entry.args[0]).includes('hello from module')))
  assert.ok(h.errors().some((entry) => String(entry.args[0]).includes('boom')))
  await runtime.close()
})

test('§2/§5: applyRuntime 用 ctx.effect 语义注册 disposer，挂载时不关闭运行时', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  /** @type {Function | undefined} */
  let disposer
  const ctx = {
    effect(execute) {
      disposer = execute()
      return disposer
    },
  }

  const runtime = await applyRuntime(ctx, { host: h.host, rawConfig: {}, modules: f.modules })
  assert.equal(runtime.enabled, true)
  assert.equal(typeof disposer, 'function')
  // 挂载阶段不得关闭（旧实现把 close() 当 body 返回会立刻关闭）。
  assert.deepEqual(f.closes, [])

  await disposer()
  assert.ok(f.closes.length > 0)
  assert.equal(f.closes[0], 'timer.close')
})

test('§2/§5: applyRuntime 装配失败时仍注册了 disposer，且卸载不抛', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  const boom = new Error('pool open failed')
  f.fakes.poolStore.open = async () => {
    throw boom
  }
  /** @type {Function | undefined} */
  let disposer
  const ctx = {
    effect(execute) {
      disposer = execute()
      return disposer
    },
  }

  await assert.rejects(
    () => applyRuntime(ctx, { host: h.host, rawConfig: {}, modules: f.modules }),
    (error) => error === boom,
  )
  assert.equal(typeof disposer, 'function')
  await assert.doesNotReject(() => disposer())
})

test('§12-7: PLUGIN_VERSION 与 package.json.version 一致', async () => {
  const packageUrl = new URL('../../package.json', import.meta.url)
  const pkg = JSON.parse(await readFile(packageUrl, 'utf8'))
  assert.equal(PLUGIN_VERSION, pkg.version)
})
