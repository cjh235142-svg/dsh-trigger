/**
 * B18 《工具层设计》§10-11：工具/授权规则注册与注销；
 * §10-12：命令失败（cb(error) / inbox.post 同步抛）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createTools } from '../../src/tools/index.js'
import {
  TOOL_NAMES,
  assertStoreError,
  commandsOf,
  makeAuthorizer,
  makeDeps,
  makeExec,
  makeHarness,
  makeInbox,
  makeToolsService,
} from './helpers.mjs'

test('B18 §10-11: register 注册 12 个工具 + 12 条授权规则', () => {
  const h = makeHarness()
  h.tools.register()

  assert.deepEqual(
    h.toolsService.registered.map((definition) => definition.name),
    [...TOOL_NAMES],
  )
  assert.deepEqual(
    [...h.authorizer.rules.keys()],
    [...TOOL_NAMES],
  )
  assert.deepEqual(
    h.authorizer.calls,
    TOOL_NAMES.map((name) => ['registerRule', name]),
  )
})

test('B18 §10-11: register 幂等（重复调用不重复注册）', () => {
  const h = makeHarness()
  h.tools.register()
  h.tools.register()

  assert.equal(h.toolsService.registered.length, 12)
  assert.equal(h.authorizer.rules.size, 12)
})

test('B18 §10-11: 6 个任务类工具使用 currentSessionTask（当前 allow，跨会话/global ask）', () => {
  const h = makeHarness()
  h.tools.register()

  const taskTools = [
    'trigger_create',
    'trigger_delay',
    'trigger_update',
    'trigger_delete',
    'trigger_get',
    'trigger_record_list',
  ]
  for (const name of taskTools) {
    const rule = h.authorizer.rules.get(name)
    assert.equal(rule.evaluate({ args: {}, callerSessionId: 'sess-1' }), 'allow', name)
    assert.equal(
      rule.evaluate({ args: { scope: 'sess-1' }, callerSessionId: 'sess-1' }),
      'allow',
      name,
    )
    assert.equal(
      rule.evaluate({ args: { scope: 'sess-2' }, callerSessionId: 'sess-1' }),
      'ask',
      name,
    )
    assert.equal(
      rule.evaluate({ args: { scope: 'global' }, callerSessionId: 'sess-1' }),
      'ask',
      name,
    )
  }
})

test('B18 §10-11: trigger_var 自定义规则（list/跨作用域 get ask；裸名读与写 allow）', () => {
  const h = makeHarness()
  h.tools.register()
  const rule = h.authorizer.rules.get('trigger_var')

  assert.equal(rule.evaluate({ args: { op: 'list' }, callerSessionId: 'sess-1' }), 'ask')
  assert.equal(
    rule.evaluate({ args: { op: 'list', includeGlobal: false }, callerSessionId: 'sess-1' }),
    'allow',
    'includeGlobal=false 只读当前会话变量，免授权',
  )
  assert.equal(
    rule.evaluate({ args: { op: 'get', name: 'global/x' }, callerSessionId: 'sess-1' }),
    'ask',
  )
  assert.equal(
    rule.evaluate({ args: { op: 'get', name: 'sess-2/x' }, callerSessionId: 'sess-1' }),
    'ask',
  )
  assert.equal(
    rule.evaluate({ args: { op: 'get', name: 'sess-1/x' }, callerSessionId: 'sess-1' }),
    'allow',
  )
  assert.equal(
    rule.evaluate({ args: { op: 'get', name: 'bare' }, callerSessionId: 'sess-1' }),
    'allow',
  )
  assert.equal(
    rule.evaluate({ args: { op: 'set', name: 'global/x' }, callerSessionId: 'sess-1' }),
    'allow',
    '写目标由 B09 权限矩阵兜底',
  )

  for (const args of [{ op: 'list' }, { op: 'get', name: 'global/x' }]) {
    const reason = rule.reason(args)
    const display = rule.displayReason(args)
    assert.ok(reason.length > 0)
    assert.ok(display.en.length > 0 && display.zh.length > 0)
  }
})

test('B18 §10-11: trigger_pool 自定义规则（读 allow / 写 ask，文案带池与 op）', () => {
  const h = makeHarness()
  h.tools.register()
  const rule = h.authorizer.rules.get('trigger_pool')

  for (const op of ['list', 'get', 'preview']) {
    assert.equal(rule.evaluate({ args: { op }, callerSessionId: 'sess-1' }), 'allow', op)
  }
  for (const op of ['create', 'delete', 'entry_set', 'entry_delete', 'rename']) {
    assert.equal(rule.evaluate({ args: { op }, callerSessionId: 'sess-1' }), 'ask', op)
    const reason = rule.reason({ op })
    assert.match(reason, /池/)
    assert.match(reason, new RegExp(op))
    const display = rule.displayReason({ op })
    assert.deepEqual(Object.keys(display).sort(), ['en', 'zh'])
    assert.match(display.en, /pool/i)
    assert.match(display.zh, /池/)
  }
})

test('B18 §10-11: trigger_security 的 get 免授权，写操作 ask（文案带安全白名单）', () => {
  const h = makeHarness()
  h.tools.register()
  const rule = h.authorizer.rules.get('trigger_security')

  assert.equal(rule.evaluate({ args: { op: 'get' }, callerSessionId: 'sess-1' }), 'allow')
  for (const args of [{}, { op: 'update' }, { op: 'add' }, { op: 'remove' }]) {
    assert.equal(rule.evaluate({ args, callerSessionId: 'sess-1' }), 'ask')
    assert.match(rule.reason(args), /安全白名单/)
    const display = rule.displayReason(args)
    assert.ok(display.en.length > 0)
    assert.match(display.zh, /安全白名单/)
  }
})

test('B18 §10-11: close 注销全部工具与规则、清空规则表、幂等', async () => {
  const h = makeHarness()
  h.tools.register()
  h.tools.close()

  assert.deepEqual([...h.toolsService.disposed].sort(), [...TOOL_NAMES].sort())
  assert.deepEqual([...h.authorizer.disposed].sort(), [...TOOL_NAMES].sort())
  assert.equal(h.authorizer.rules.size, 0)

  const disposedBefore = h.toolsService.disposed.length
  h.tools.close()
  assert.equal(h.toolsService.disposed.length, disposedBefore)

  await assertStoreError(() => h.tools.register(), 'invalid-input')
})

test('B18 §10-11: close 时单个 disposer 抛错 → 记 error 并继续注销其它', () => {
  const failing = makeToolsService()
  const originalRegister = failing.register
  failing.register = (definition) => {
    const dispose = originalRegister.call(failing, definition)
    if (definition.name !== 'trigger_create') {
      return dispose
    }
    return () => {
      dispose()
      throw new Error('disposer boom')
    }
  }
  const h = makeHarness({ tools: failing })
  h.tools.register()
  h.tools.close()

  assert.equal(h.toolsService.disposed.length, 12)
  assert.equal(h.authorizer.disposed.length, 12)
  assert.equal(h.authorizer.rules.size, 0)
  const errors = h.loggerKit.errors()
  assert.ok(errors.length >= 1)
  // 日志只记录工具名与错误，不打印参数全文。
  const text = errors.map((entry) => entry.args.map(String).join(' ')).join('\n')
  assert.match(text, /trigger_create/)
  assert.doesNotMatch(text, /delayMs|template/)
})

test('B18 §10-11: 注册中途失败 → 回滚已注册的工具与规则', async () => {
  const h = makeHarness({ tools: makeToolsService({ throwOn: ['trigger_update'] }) })

  await assertStoreError(() => h.tools.register(), 'invalid-input')

  assert.deepEqual([...h.toolsService.disposed].sort(), ['trigger_create', 'trigger_delay'])
  assert.deepEqual([...h.authorizer.disposed].sort(), ['trigger_create', 'trigger_delay'])
  assert.equal(h.authorizer.rules.size, 0)
})

test('B18 §10-11: 依赖校验（缺失/类型错误 → invalid-input）', async () => {
  const { deps } = makeDeps()
  for (const key of [
    'defineTool',
    'tools',
    'inbox',
    'lifecycle',
    'taskStorage',
    'keyStore',
    'runStore',
    'poolStore',
    'security',
    'authorizer',
    'clock',
  ]) {
    const broken = { ...deps, [key]: undefined }
    await assertStoreError(() => createTools(broken), 'invalid-input')
  }

  await assertStoreError(() => createTools({ ...deps, inbox: {} }), 'invalid-input')
  await assertStoreError(() => createTools({ ...deps, tools: { register: 1 } }), 'invalid-input')
  await assertStoreError(
    () => createTools({ ...deps, lifecycle: { ensureScope: 'x' } }),
    'invalid-input',
  )
  await assertStoreError(() => createTools({ ...deps, logger: 'x' }), 'invalid-input')
  await assertStoreError(() => createTools(null), 'invalid-input')
  await assertStoreError(() => createTools([]), 'invalid-input')
})

test('B18 §10-12: cb(error) → 工具 reject 同一错误', async () => {
  const h = makeHarness()
  const failure = Object.assign(new Error('任务不存在'), {
    name: 'StoreError',
    code: 'not-found',
  })
  h.inbox.setResponder(() => {
    throw failure
  })

  await assert.rejects(
    () => h.get('trigger_delete').execute({ taskId: 't-1' }, makeExec()),
    (error) => error === failure,
  )
})

test('B18 §10-12: inbox.post 同步抛（队列满/关闭）→ 工具 reject 同一错误', async () => {
  const failure = Object.assign(new Error('队列已满'), { name: 'InboxError', code: 'queue-full' })
  const h = makeHarness({ inbox: makeInbox({ syncError: failure }) })

  await assert.rejects(
    () => h.get('trigger_create').execute({ trigger: { type: 'after', delayMs: 1000 } }, makeExec()),
    (error) => error === failure && error.code === 'queue-full',
  )
  // 尝试投递过一条命令（inbox.post 内部同步失败）。
  assert.equal(h.inbox.posts.length, 1)
  assert.equal(commandsOf(h.inbox)[0].kind, 'task.create')
})

test('B18 §10-11: 授权规则注册失败也会回滚工具注册', async () => {
  const h = makeHarness({ authorizer: makeAuthorizer({ throwOn: ['trigger_pool'] }) })

  await assertStoreError(() => h.tools.register(), 'invalid-input')

  // trigger_pool 的工具体已注册、规则注册失败：回滚注销它之前的工具与规则（含自己）。
  const failingIndex = TOOL_NAMES.indexOf('trigger_pool')
  assert.deepEqual([...h.toolsService.disposed].sort(), [...TOOL_NAMES.slice(0, failingIndex + 1)].sort())
  assert.deepEqual([...h.authorizer.disposed].sort(), [...TOOL_NAMES.slice(0, failingIndex)].sort())
  assert.equal(h.authorizer.rules.size, 0)
})
