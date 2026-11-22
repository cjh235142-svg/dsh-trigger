/**
 * P2 §8-6：B19 wire/entry 的 B20 ui-api 接线。
 *
 * 覆盖：host.typert 缺失跳过、提供时装配/依赖注入/关闭顺序、manifest 注册失败清理、
 * 真实 createUiApi 的 close 语义（关闭后方法拒绝、动作规则注销、幂等）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createRuntime } from '../../src/entry/wire.js'
import { PLUGIN_VERSION } from '../../src/entry/version.js'
import { StoreError } from '../../src/core/errors.js'
import { createUiApi } from '../../src/ui-api/index.js'
import { TYPERT_MANIFEST } from '../../src/ui-api/manifest.js'
import { ACTION_RULES, ACTION } from '../../src/ui-api/action-rules.js'
import { makeFakeModules, makeHost } from './helpers.mjs'
import {
  FakeRemoteError,
  FakeTypertRemoteService,
  createRemoteError,
  makeServiceHarness,
} from '../ui-api/helpers.mjs'

/** 假 typert 服务（记录注册/注销的 manifest）。 */
function makeTypert() {
  const registered = []
  const disposed = []
  const typert = {
    TypertRemoteService: FakeTypertRemoteService,
    RemoteError: FakeRemoteError,
    register(manifest) {
      registered.push(manifest)
      return () => {
        disposed.push(manifest)
      }
    },
  }
  return { typert, registered, disposed }
}

/**
 * 用假 createUiApi 覆盖模块表（记录调用顺序与参数）。
 *
 * @param {ReturnType<typeof makeFakeModules>} f
 */
function makeUiApiFake(f) {
  const calls = []
  const fake = {
    __name: 'uiApi',
    service: { marker: 'ui-api-service' },
    async close() {
      f.closes.push('uiApi.close')
    },
  }
  const createUiApi = (options) => {
    f.log.push('createUiApi')
    // manifest 注册是 createUiApi 的同步副作用（真实模块里由 registerManifest 完成）。
    f.log.push('registerManifest')
    calls.push(options)
    return fake
  }
  return { modules: { ...f.modules, createUiApi }, fake, calls }
}

test('ui-api wire: host.typert 缺失 → 不创建 uiApi，插件正常装配', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  const runtime = await createRuntime({ host: h.host, rawConfig: {}, modules: f.modules })

  assert.equal(runtime.enabled, true)
  assert.equal(runtime.uiApi, null)
  assert.equal(f.log.includes('createUiApi'), false)
  assert.equal(f.log.includes('tools.register'), true)
  assert.ok(
    h.entries.some(
      (entry) => entry.level === 'info' && String(entry.args[0]).includes('typert'),
    ),
    '应记录跳过 ui-api 的 info 日志',
  )

  await runtime.close()
  assert.equal(f.closes.includes('uiApi.close'), false)
})

test('ui-api wire: 提供 typert → 装配一次、注入 ctx/typert/deps、runtime.uiApi 可见', async () => {
  const h = makeHost({ ctx: { marker: 'cordis-ctx' } })
  const { typert, registered } = makeTypert()
  h.host.typert = typert

  const f = makeFakeModules()
  const { modules, fake, calls } = makeUiApiFake(f)
  const runtime = await createRuntime({ host: h.host, rawConfig: {}, modules })

  assert.equal(runtime.uiApi, fake)
  assert.equal(calls.length, 1)
  const options = calls[0]
  assert.equal(options.ctx, h.host.ctx)
  assert.equal(options.TypertRemoteService, typert.TypertRemoteService)
  assert.equal(options.registerManifest, typert.register)

  // createRemoteError → 宿主 RemoteError（结构：code/details/name）。
  assert.equal(typeof options.createRemoteError, 'function')
  const remoteError = options.createRemoteError('trigger/test', 'boom', { action: 'x' })
  assert.ok(remoteError instanceof FakeRemoteError)
  assert.equal(remoteError.code, 'trigger/test')
  assert.deepEqual(remoteError.details, { action: 'x' })

  // deps 来自同一次装配的实例。
  const deps = options.deps
  assert.equal(deps.lifecycle, f.fakes.lifecycle)
  assert.equal(deps.taskStorage, f.fakes.taskStorage)
  assert.equal(deps.runStore, f.fakes.runStore)
  assert.equal(deps.poolStore, f.fakes.poolStore)
  assert.equal(deps.security, f.fakes.security)
  assert.equal(deps.inbox, f.fakes.inbox)
  assert.equal(deps.authorizer, f.fakes.authorizer)
  assert.equal(deps.changes, runtime.changes)
  assert.equal(deps.config, runtime.config)
  assert.equal(deps.pluginVersion, PLUGIN_VERSION)
  assert.equal(deps.clock, h.host.clock)
  assert.equal(deps.timeZone, runtime.config.timeZone)
  assert.equal(typeof deps.logger.debug, 'function')
  assert.deepEqual(Object.keys(deps.taskSpec).sort(), ['applyPatch', 'assertPatch', 'specFromTask'])

  // 装配顺序：lifecycle.start 之后才创建 ui-api 并注册 manifest；tools.register 最后。
  const indexStart = f.log.indexOf('lifecycle.start')
  const indexUiApi = f.log.indexOf('createUiApi')
  const indexRegisterManifest = f.log.indexOf('registerManifest')
  const indexToolsRegister = f.log.indexOf('tools.register')
  assert.ok(indexStart >= 0, '应先完成 lifecycle.start')
  assert.ok(indexStart < indexUiApi, 'ui-api 应在 lifecycle.start 之后创建（store 已恢复）')
  assert.ok(
    indexStart < indexRegisterManifest,
    'manifest 注册应在 lifecycle.start 之后（恢复完成才暴露 Remote）',
  )
  assert.ok(indexRegisterManifest < indexToolsRegister, 'manifest 应在 tools.register 之前注册')

  // 关闭顺序：authorizer.close → uiApi.close → tools.close。
  await runtime.close()
  const indexAuthorizerClose = f.closes.indexOf('authorizer.close')
  const indexUiApiClose = f.closes.indexOf('uiApi.close')
  const indexToolsClose = f.closes.indexOf('tools.close')
  assert.ok(indexAuthorizerClose >= 0 && indexUiApiClose >= 0 && indexToolsClose >= 0)
  assert.ok(indexAuthorizerClose < indexUiApiClose, 'uiApi.close 应在 authorizer.close 之后')
  assert.ok(indexUiApiClose < indexToolsClose, 'uiApi.close 应在 tools.close 之前')

  // manifest 由 ui-api 自己注册（假模块不注册，这里仅确认 registered 为空）。
  assert.deepEqual(registered, [])
})

test('ui-api wire: createUiApi 抛错 → 装配失败并逆序清理已建资源', async () => {
  const h = makeHost({ ctx: {} })
  const { typert } = makeTypert()
  h.host.typert = typert

  const f = makeFakeModules()
  const boom = new Error('ui api assembly failed')
  const modules = {
    ...f.modules,
    createUiApi() {
      f.log.push('createUiApi')
      throw boom
    },
  }

  await assert.rejects(
    () => createRuntime({ host: h.host, rawConfig: {}, modules }),
    (error) => error === boom,
  )
  assert.equal(f.log.includes('createTools'), true)
  assert.equal(f.log.includes('lifecycle.start'), true)
  assert.equal(f.log.includes('tools.register'), false)
  assert.ok(f.closes.includes('authorizer.close'))
  assert.ok(f.closes.includes('lifecycle.close'))
  assert.ok(f.closes.includes('tools.close'))
  assert.equal(f.closes[0], 'timer.close')
})

test('ui-api wire: tools.register 抛错 → 装配失败并清理已注册的 uiApi', async () => {
  const h = makeHost({ ctx: {} })
  const { typert } = makeTypert()
  h.host.typert = typert

  const f = makeFakeModules()
  const boom = new Error('tools register failed')
  const uiApiFake = {
    async close() {
      f.closes.push('uiApi.close')
    },
  }
  const modules = {
    ...f.modules,
    createUiApi(options) {
      f.log.push('createUiApi')
      f.log.push('registerManifest')
      assert.equal(options.registerManifest, typert.register)
      return uiApiFake
    },
    createTools() {
      f.log.push('createTools')
      return {
        register() {
          f.log.push('tools.register')
          throw boom
        },
        async close() {
          f.closes.push('tools.close')
        },
      }
    },
  }

  await assert.rejects(
    () => createRuntime({ host: h.host, rawConfig: {}, modules }),
    (error) => error === boom,
  )
  assert.equal(f.log.includes('lifecycle.start'), true)
  assert.equal(f.log.includes('registerManifest'), true)
  assert.ok(f.closes.includes('uiApi.close'), 'uiApi 已创建，失败清理应关闭它')
  assert.ok(f.closes.includes('tools.close'))
  assert.ok(f.closes.includes('lifecycle.close'))
  assert.equal(f.closes[0], 'timer.close')
})

test('ui-api wire: enabled=false 时不创建 uiApi（即便提供 typert）', async () => {
  const h = makeHost({ ctx: {} })
  const { typert, registered } = makeTypert()
  h.host.typert = typert
  const f = makeFakeModules()
  const { modules, calls } = makeUiApiFake(f)

  const runtime = await createRuntime({
    host: h.host,
    rawConfig: { enabled: false },
    modules,
  })
  assert.equal(runtime.enabled, false)
  assert.equal(runtime.uiApi, undefined)
  assert.deepEqual(calls, [])
  assert.deepEqual(f.log, [])
  assert.deepEqual(registered, [])
})

test('ui-api wire: host.typert 缺 RemoteError/register → 跳过 uiApi、log error、插件正常装配', async () => {
  const cases = [
    {
      label: '缺 RemoteError',
      typert: {
        TypertRemoteService: FakeTypertRemoteService,
        register: () => () => {},
      },
    },
    {
      label: '缺 register',
      typert: {
        TypertRemoteService: FakeTypertRemoteService,
        RemoteError: FakeRemoteError,
      },
    },
    {
      label: '缺 TypertRemoteService',
      typert: {
        RemoteError: FakeRemoteError,
        register: () => () => {},
      },
    },
  ]

  for (const { label, typert } of cases) {
    const h = makeHost({ ctx: {} })
    h.host.typert = typert
    const f = makeFakeModules()
    const runtime = await createRuntime({ host: h.host, rawConfig: {}, modules: f.modules })

    assert.equal(runtime.enabled, true, label)
    assert.equal(runtime.uiApi, null, label)
    assert.equal(f.log.includes('createUiApi'), false, label)
    assert.equal(f.log.includes('tools.register'), true, label)
    assert.ok(
      h.entries.some(
        (entry) => entry.level === 'error' && String(entry.args[0]).includes('typert'),
      ),
      `${label}：应记录 error 日志`,
    )
    await runtime.close()
  }
})

test('createUiApi: 真实装配 → 注册 manifest、close 幂等、关闭后方法拒绝且动作规则注销', async () => {
  const h = makeServiceHarness()
  const registered = []
  const disposed = []
  const ui = createUiApi({
    ctx: {},
    TypertRemoteService: FakeTypertRemoteService,
    createRemoteError,
    registerManifest(manifest) {
      registered.push(manifest)
      return () => {
        disposed.push(manifest)
      }
    },
    deps: h.deps,
  })

  assert.deepEqual(registered, [TYPERT_MANIFEST])
  assert.equal(typeof ui.service.dashboard, 'function')
  assert.equal(typeof ui.close, 'function')

  // 关闭前可用。
  assert.deepEqual(await ui.service.changes({ since: 0 }), { revision: 0, changed: false })

  await ui.close()
  await ui.close()
  assert.equal(disposed.length, 1, 'close 幂等，只注销一次 manifest')

  await assert.rejects(
    () => ui.service.changes({ since: 0 }),
    (error) => error.code === 'trigger/forbidden',
  )

  // 动作规则已注销：后续 evaluateAction fail closed。
  const decision = h.authorizer.evaluateAction({
    action: ACTION.TASK_READ,
    scope: { kind: 'global', sessionId: null },
  })
  assert.equal(decision.kind, 'deny')
  assert.equal(Object.keys(ACTION_RULES).includes(ACTION.TASK_READ), true)
})

test('createUiApi: registerManifest 抛错 → 幂等清理动作规则并抛原错误', async () => {
  const h = makeServiceHarness()
  const boom = new Error('duplicate package')
  assert.throws(
    () =>
      createUiApi({
        ctx: {},
        TypertRemoteService: FakeTypertRemoteService,
        createRemoteError,
        registerManifest() {
          throw boom
        },
        deps: h.deps,
      }),
    (error) => error === boom,
  )

  // 动作规则已释放 → fail closed（不会留下半注册状态）。
  assert.equal(
    h.authorizer.evaluateAction({
      action: ACTION.TASK_READ,
      scope: { kind: 'global', sessionId: null },
    }).kind,
    'deny',
  )
})

test('createUiApi: 依赖/参数非法 → StoreError invalid-input', () => {
  const h = makeServiceHarness()
  /** @param {Record<string, any>} overrides */
  const call = (overrides) =>
    createUiApi({
      ctx: {},
      TypertRemoteService: FakeTypertRemoteService,
      createRemoteError,
      registerManifest: () => () => {},
      deps: h.deps,
      ...overrides,
    })

  for (const overrides of [
    { ctx: null },
    { TypertRemoteService: undefined },
    { createRemoteError: 'x' },
    { registerManifest: null },
    { deps: null },
    { deps: { ...h.deps, lifecycle: null } },
    { deps: { ...h.deps, poolStore: {} } },
    { deps: { ...h.deps, taskSpec: {} } },
    { deps: { ...h.deps, pluginVersion: '' } },
    { deps: { ...h.deps, changes: null } },
  ]) {
    assert.throws(
      () => call(overrides),
      (error) => error instanceof StoreError && error.code === 'invalid-input',
    )
  }
})
