/**
 * P2 §8-3：B20 鉴权代理（authz.js）。
 *
 * 覆盖 allow/ask/deny、confirmed 语义、可确认动作集合与 fail-closed。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createAuthorizer } from '../../src/auth/index.js'
import { StoreError } from '../../src/core/errors.js'
import { ACTION, registerActionRules } from '../../src/ui-api/action-rules.js'
import { createAuthz } from '../../src/ui-api/authz.js'
import { FakeRemoteError, T0, createRemoteError, makeServiceHarness } from './helpers.mjs'
import { createFakeLogger } from '../auth/helpers.mjs'

const SESSION_SCOPE = Object.freeze({ kind: 'session', sessionId: 'sess-1' })
const GLOBAL_SCOPE = Object.freeze({ kind: 'global', sessionId: null })

/** 断言抛出指定 code 的 RemoteError。 */
function assertRemoteError(fn, code) {
  let thrown
  try {
    fn()
  } catch (error) {
    thrown = error
  }
  assert.ok(thrown instanceof FakeRemoteError, `应为 RemoteError，实际 ${thrown?.name}`)
  assert.equal(thrown.name, 'RemoteError')
  assert.equal(thrown.code, code)
  return thrown
}

/**
 * 构造 { authorize } 与可控决策。
 *
 * @param {object | (() => object)} decision
 */
function makeAuthz(decision) {
  return createAuthz({
    authorizer: {
      evaluateAction() {
        return typeof decision === 'function' ? decision() : decision
      },
    },
    createRemoteError,
  })
}

test('authz: allow 直接放行（不要求 confirmed）', () => {
  const authorize = makeAuthz({ kind: 'allow' })
  assert.doesNotThrow(() => authorize({ action: ACTION.TASK_READ, scope: SESSION_SCOPE }))
})

test('authz: ask 无 confirmed → trigger/confirm-required 且 details.action 正确', () => {
  const authorize = makeAuthz({ kind: 'ask', reason: '需要确认' })
  const error = assertRemoteError(
    () =>
      authorize({
        action: ACTION.TASK_DELETE,
        scope: SESSION_SCOPE,
        callerSessionId: 'sess-1',
      }),
    'trigger/confirm-required',
  )
  assert.equal(error.message, '需要确认')
  assert.deepEqual(error.details, { action: ACTION.TASK_DELETE })
})

test('authz: ask + confirmed:true（可确认动作）→ 放行', () => {
  const authorize = makeAuthz({ kind: 'ask', reason: '需要确认' })
  assert.doesNotThrow(() =>
    authorize({ action: ACTION.TASK_DELETE, scope: SESSION_SCOPE, confirmed: true }),
  )
  assert.doesNotThrow(() =>
    authorize({ action: ACTION.TASK_UPDATE, scope: GLOBAL_SCOPE, confirmed: true }),
  )
})

test('authz: confirmed 非 true（字符串/1/undefined）不生效', () => {
  const authorize = makeAuthz({ kind: 'ask' })
  for (const confirmed of ['true', 1, {}, undefined, false]) {
    assertRemoteError(
      () => authorize({ action: ACTION.TASK_DELETE, scope: SESSION_SCOPE, confirmed }),
      'trigger/confirm-required',
    )
  }
})

test('authz: 不可确认动作的 confirmed 被忽略（仍 confirm-required）', () => {
  const authorize = makeAuthz({ kind: 'ask' })
  assertRemoteError(
    () => authorize({ action: ACTION.TASK_READ, scope: SESSION_SCOPE, confirmed: true }),
    'trigger/confirm-required',
  )
  assertRemoteError(
    () => authorize({ action: ACTION.TASK_CREATE, scope: SESSION_SCOPE, confirmed: true }),
    'trigger/confirm-required',
  )
})

test('authz: deny + confirmed → 仍 trigger/forbidden', () => {
  const authorize = makeAuthz({ kind: 'deny', reason: '不允許' })
  const error = assertRemoteError(
    () =>
      authorize({
        action: ACTION.TASK_DELETE,
        scope: SESSION_SCOPE,
        confirmed: true,
      }),
    'trigger/forbidden',
  )
  assert.equal(error.message, '不允許')
  assert.deepEqual(error.details, { action: ACTION.TASK_DELETE })
})

test('authz: 未知决策 / evaluateAction 抛错 → forbidden（fail closed）', () => {
  for (const decision of [undefined, null, { kind: 'maybe' }, 'allow', {}]) {
    const authorize = makeAuthz(decision)
    assertRemoteError(
      () => authorize({ action: ACTION.TASK_READ, scope: SESSION_SCOPE }),
      'trigger/forbidden',
    )
  }
  const authorize = makeAuthz(() => {
    throw new Error('evaluate boom')
  })
  assertRemoteError(
    () => authorize({ action: ACTION.TASK_READ, scope: SESSION_SCOPE }),
    'trigger/forbidden',
  )
})

test('authz: 构造参数非法 → StoreError invalid-input', () => {
  for (const options of [
    {},
    { authorizer: null, createRemoteError },
    { authorizer: {}, createRemoteError },
    { authorizer: { evaluateAction: () => ({ kind: 'allow' }) }, createRemoteError: null },
  ]) {
    assert.throws(
      () => createAuthz(options),
      (error) => error instanceof StoreError && error.code === 'invalid-input',
    )
  }
})

test('authz: 与真实 B17 内置规则联调（allow / ask / confirm）', () => {
  const logger = createFakeLogger()
  const authorizer = createAuthorizer({ logger })
  registerActionRules(authorizer)
  const authorize = createAuthz({ authorizer, createRemoteError })

  // 只读 / create / run：总是 allow。
  assert.doesNotThrow(() => authorize({ action: ACTION.TASK_READ, scope: GLOBAL_SCOPE }))
  assert.doesNotThrow(() => authorize({ action: ACTION.TASK_CREATE, scope: GLOBAL_SCOPE }))

  // 本会话写：allow（caller 缺省或一致）。
  assert.doesNotThrow(() =>
    authorize({ action: ACTION.TASK_UPDATE, scope: SESSION_SCOPE, confirmed: undefined }),
  )
  // 跨会话写：ask → confirm-required → confirmed 放行。
  assertRemoteError(
    () =>
      authorize({
        action: ACTION.TASK_UPDATE,
        scope: SESSION_SCOPE,
        callerSessionId: 'other',
      }),
    'trigger/confirm-required',
  )
  assert.doesNotThrow(() =>
    authorize({
      action: ACTION.TASK_UPDATE,
      scope: SESSION_SCOPE,
      callerSessionId: 'other',
      confirmed: true,
    }),
  )

  // 删除 / 池写 / 安全写：总是 ask。
  assertRemoteError(
    () => authorize({ action: ACTION.TASK_DELETE, scope: SESSION_SCOPE }),
    'trigger/confirm-required',
  )
  assertRemoteError(
    () => authorize({ action: ACTION.POOL_WRITE, scope: GLOBAL_SCOPE }),
    'trigger/confirm-required',
  )
})

test('authz: Remote 方法端到端——ask 无 confirmed 被拒绝，业务未执行', async () => {
  const h = makeServiceHarness()
  h.setRawTask('sess-1', {
    taskId: 'task-1',
    sessionId: 'sess-1',
    version: 1,
    available: true,
    config: {},
  })

  await assert.rejects(
    () => h.service.deleteTask({ scope: 'session', sessionId: 'sess-1', taskId: 'task-1' }),
    (error) =>
      error instanceof FakeRemoteError
      && error.code === 'trigger/confirm-required'
      && error.details.action === ACTION.TASK_DELETE,
  )
  assert.deepEqual(h.calls.commands, [], '未确认时不得执行删除命令')

  const result = await h.service.deleteTask({
    scope: 'session',
    sessionId: 'sess-1',
    taskId: 'task-1',
    confirmed: true,
  })
  assert.deepEqual(result, { taskId: 'task-1', deleted: true })
  assert.equal(h.calls.commands.length, 1)
  assert.equal(h.calls.commands[0].kind, 'task.delete')
})

test('authz: 关闭后方法返回 trigger/forbidden', async () => {
  const h = makeServiceHarness()
  h.state.closed = true
  await assert.rejects(
    () => h.service.pools(),
    (error) => error.code === 'trigger/forbidden',
  )
})

test('authz: 日志不含正文（只记方法名与错误码）', async () => {
  const h = makeServiceHarness()
  h.state.closed = true
  await assert.rejects(() => h.service.pools(), (error) => error.code === 'trigger/forbidden')
  const text = h.logger.text('debug') + h.logger.text('error')
  assert.ok(text.includes('pools'))
  assert.ok(text.includes('trigger/forbidden'))
  assert.equal(text.includes('secret'), false)
})
