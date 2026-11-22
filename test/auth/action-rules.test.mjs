/**
 * P2 §3.3 / §8-2：B17 动作级授权规则。
 *
 * 覆盖两部分：
 * - Authorizer.registerActionRule / evaluateAction 的注册、覆盖、注销与 fail-closed；
 * - B20 内置动作矩阵（src/ui-api/action-rules.js）的 allow/ask 条件。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createAuthorizer } from '../../src/auth/index.js'
import { StoreError } from '../../src/core/errors.js'
import {
  ACTION,
  ACTION_NAMES,
  ACTION_RULES,
  CONFIRMABLE_ACTIONS,
  isConfirmableAction,
  registerActionRules,
} from '../../src/ui-api/action-rules.js'
import { createFakeLogger } from './helpers.mjs'

/** 会话作用域。 */
const SESSION_SCOPE = Object.freeze({ kind: 'session', sessionId: 'sess-1' })
/** 全局作用域。 */
const GLOBAL_SCOPE = Object.freeze({ kind: 'global', sessionId: null })

/**
 * 装配 authorizer + 记录型 logger。
 *
 * @param {boolean} [registerBuiltins]
 */
function makeHarness(registerBuiltins = false) {
  const logger = createFakeLogger()
  const authorizer = createAuthorizer({ logger })
  const disposers = []
  if (registerBuiltins) {
    disposers.push(registerActionRules(authorizer))
  }
  return { logger, authorizer, disposers }
}

/** 断言 StoreError('invalid-input')。 */
function assertInvalidInput(fn, label) {
  assert.throws(
    fn,
    (error) => error instanceof StoreError && error.code === 'invalid-input',
    label,
  )
}

test('动作规则: 注册后 evaluateAction 返回 allow，并收到规范化上下文', () => {
  const { authorizer } = makeHarness()
  /** @type {object[]} */
  const contexts = []
  authorizer.registerActionRule('task.read', {
    evaluate(context) {
      contexts.push(context)
      return 'allow'
    },
  })

  assert.deepEqual(
    authorizer.evaluateAction({
      action: 'task.read',
      scope: { kind: 'session', sessionId: 'sess-1' },
      callerSessionId: 'sess-1',
    }),
    { kind: 'allow' },
  )
  assert.deepEqual(contexts, [
    { action: 'task.read', scope: { kind: 'session', sessionId: 'sess-1' }, callerSessionId: 'sess-1' },
  ])

  // callerSessionId 省略 → null；global scope 的 sessionId 规范为 null。
  authorizer.evaluateAction({ action: 'task.read', scope: { kind: 'global' } })
  assert.deepEqual(contexts.at(-1), {
    action: 'task.read',
    scope: { kind: 'global', sessionId: null },
    callerSessionId: null,
  })
})

test('动作规则: ask/deny 带上规则 reason；reason 抛错时用兜底文案', () => {
  const { logger, authorizer } = makeHarness()
  authorizer.registerActionRule('pool.write', {
    evaluate: () => 'ask',
    reason: (context) => `scope=${context.scope.kind}`,
  })
  authorizer.registerActionRule('security.write', {
    evaluate: () => 'deny',
    reason: () => '自定义拒绝',
  })
  authorizer.registerActionRule('record.clear', {
    evaluate: () => 'ask',
    reason: () => {
      throw new Error('reason boom')
    },
  })

  assert.deepEqual(
    authorizer.evaluateAction({ action: 'pool.write', scope: GLOBAL_SCOPE }),
    { kind: 'ask', reason: 'scope=global' },
  )
  assert.deepEqual(
    authorizer.evaluateAction({ action: 'security.write', scope: GLOBAL_SCOPE }),
    { kind: 'deny', reason: '自定义拒绝' },
  )
  const fallback = authorizer.evaluateAction({ action: 'record.clear', scope: GLOBAL_SCOPE })
  assert.equal(fallback.kind, 'ask')
  assert.ok(fallback.reason.length > 0)
  assert.ok(logger.warnings().some((entry) => String(entry.args[0]).includes('reason 生成失败')))
})

test('动作规则: 未注册 / action 非法 / scope 非法 → deny（fail closed）', () => {
  const { authorizer } = makeHarness()
  authorizer.registerActionRule('task.read', { evaluate: () => 'allow' })

  assert.equal(authorizer.evaluateAction({ action: 'task.nope', scope: SESSION_SCOPE }).kind, 'deny')
  assert.equal(authorizer.evaluateAction({ action: '', scope: SESSION_SCOPE }).kind, 'deny')
  assert.equal(authorizer.evaluateAction({ action: 42, scope: SESSION_SCOPE }).kind, 'deny')
  assert.equal(authorizer.evaluateAction(null).kind, 'deny')
  assert.equal(authorizer.evaluateAction('task.read').kind, 'deny')
  assert.equal(authorizer.evaluateAction({ action: 'task.read' }).kind, 'deny')
  assert.equal(
    authorizer.evaluateAction({ action: 'task.read', scope: { kind: 'unknown', sessionId: null } }).kind,
    'deny',
  )
  assert.equal(
    authorizer.evaluateAction({ action: 'task.read', scope: { kind: 'session' } }).kind,
    'deny',
  )
  assert.equal(
    authorizer.evaluateAction({ action: 'task.read', scope: { kind: 'session', sessionId: '' } }).kind,
    'deny',
  )
  assert.equal(
    authorizer.evaluateAction({ action: 'task.read', scope: { kind: 'global', sessionId: 'x' } }).kind,
    'deny',
  )
  assert.equal(
    authorizer.evaluateAction({
      action: 'task.read',
      scope: SESSION_SCOPE,
      callerSessionId: 42,
    }).kind,
    'deny',
  )
})

test('动作规则: 规则抛错 / 返回未知值 → deny 并记日志', () => {
  const { logger, authorizer } = makeHarness()
  authorizer.registerActionRule('task.update', {
    evaluate: () => {
      throw new Error('规则爆炸')
    },
  })
  authorizer.registerActionRule('task.toggle', { evaluate: () => 'maybe' })

  assert.equal(authorizer.evaluateAction({ action: 'task.update', scope: SESSION_SCOPE }).kind, 'deny')
  assert.equal(authorizer.evaluateAction({ action: 'task.toggle', scope: SESSION_SCOPE }).kind, 'deny')
  assert.ok(logger.errors().length >= 1)
  assert.ok(logger.errors().some((entry) => String(entry.args[0]).includes('未知决策')))
})

test('动作规则: 重复注册覆盖并 warn；注销只删除本次注册且幂等', () => {
  const { logger, authorizer } = makeHarness()
  const first = authorizer.registerActionRule('task.update', { evaluate: () => 'allow' })
  const second = authorizer.registerActionRule('task.update', { evaluate: () => 'deny' })

  assert.equal(logger.warnings().some((entry) => String(entry.args[0]).includes('重复注册')), true)
  assert.equal(authorizer.evaluateAction({ action: 'task.update', scope: SESSION_SCOPE }).kind, 'deny')

  // 旧规则的注销不能删除覆盖后的新规则。
  first()
  first()
  assert.equal(authorizer.evaluateAction({ action: 'task.update', scope: SESSION_SCOPE }).kind, 'deny')
  second()
  assert.equal(authorizer.evaluateAction({ action: 'task.update', scope: SESSION_SCOPE }).kind, 'deny')
})

test('动作规则: close 后 evaluateAction 一律 deny；registerActionRule 抛 invalid-input；幂等', () => {
  const { authorizer } = makeHarness(true)
  authorizer.close()
  assert.equal(authorizer.evaluateAction({ action: ACTION.TASK_READ, scope: GLOBAL_SCOPE }).kind, 'deny')
  assertInvalidInput(() => authorizer.registerActionRule('x', { evaluate: () => 'allow' }))
  assert.doesNotThrow(() => authorizer.close())
})

test('动作规则: 注册参数非法 → invalid-input', () => {
  const { authorizer } = makeHarness()
  for (const action of ['', '   ', 42, null, undefined]) {
    assertInvalidInput(() => authorizer.registerActionRule(action, { evaluate: () => 'allow' }))
  }
  for (const rule of [null, undefined, 'x', {}, { evaluate: 'x' }]) {
    assertInvalidInput(() => authorizer.registerActionRule('task.read', rule))
  }
})

test('动作规则: 与工具规则互不影响（工具 handle 不读动作规则）', async () => {
  const { authorizer } = makeHarness()
  authorizer.registerActionRule('trigger_task', { evaluate: () => 'deny' })
  // 未注册工具规则 → handle 直接 next()，不受同名动作规则影响。
  const decision = await authorizer.handle(
    { name: 'trigger_task', arguments: {}, agent: { session: { id: 'sess-1' } } },
    async () => ({ kind: 'allow' }),
  )
  assert.deepEqual(decision, { kind: 'allow' })
})

test('内置矩阵: 只读/create/run 总是 allow（session 与 global）', () => {
  const { authorizer } = makeHarness(true)
  const alwaysAllow = [
    ACTION.TASK_READ,
    ACTION.RECORD_READ,
    ACTION.VARIABLE_READ,
    ACTION.POOL_READ,
    ACTION.SECURITY_READ,
    ACTION.RUNTIME_READ,
    ACTION.TASK_CREATE,
    ACTION.TASK_RUN,
  ]
  for (const action of alwaysAllow) {
    for (const scope of [SESSION_SCOPE, GLOBAL_SCOPE]) {
      assert.deepEqual(authorizer.evaluateAction({ action, scope }), { kind: 'allow' }, action)
      assert.deepEqual(
        authorizer.evaluateAction({ action, scope, callerSessionId: 'other' }),
        { kind: 'allow' },
        action,
      )
    }
  }
})

test('内置矩阵: task.update/toggle/variable.write 本会话 allow，否则 ask', () => {
  const { authorizer } = makeHarness(true)
  for (const action of [ACTION.TASK_UPDATE, ACTION.TASK_TOGGLE, ACTION.VARIABLE_WRITE]) {
    // 无 callerSessionId + session scope → allow（"当前会话"由客户端填 scope）
    assert.equal(authorizer.evaluateAction({ action, scope: SESSION_SCOPE }).kind, 'allow', action)
    // caller 与 scope 一致 → allow
    assert.equal(
      authorizer.evaluateAction({ action, scope: SESSION_SCOPE, callerSessionId: 'sess-1' }).kind,
      'allow',
      action,
    )
    // 跨会话 → ask
    assert.equal(
      authorizer.evaluateAction({ action, scope: SESSION_SCOPE, callerSessionId: 'sess-2' }).kind,
      'ask',
      action,
    )
    // global → ask
    const global = authorizer.evaluateAction({ action, scope: GLOBAL_SCOPE })
    assert.equal(global.kind, 'ask', action)
    assert.ok(global.reason.includes('global'))
  }
})

test('内置矩阵: delete/pool.write/security.write/record.clear 总是 ask，文案只带 scope', () => {
  const { authorizer } = makeHarness(true)
  for (const action of [
    ACTION.TASK_DELETE,
    ACTION.POOL_WRITE,
    ACTION.SECURITY_WRITE,
    ACTION.RECORD_CLEAR,
  ]) {
    for (const [scope, label] of [
      [SESSION_SCOPE, 'sess-1'],
      [GLOBAL_SCOPE, 'global'],
    ]) {
      const decision = authorizer.evaluateAction({
        action,
        scope,
        callerSessionId: 'sess-1',
      })
      assert.equal(decision.kind, 'ask', action)
      assert.ok(decision.reason.includes(label), `${action} reason 应包含 ${label}`)
    }
  }
})

test('内置矩阵: 每个内置动作都有规则；可确认集合 = 可能 ask 的动作', () => {
  const { authorizer } = makeHarness(true)
  assert.equal(ACTION_NAMES.length, Object.keys(ACTION_RULES).length)
  assert.equal(new Set(ACTION_NAMES).size, ACTION_NAMES.length)
  for (const action of ACTION_NAMES) {
    assert.equal(typeof ACTION_RULES[action].evaluate, 'function', action)
    const decision = authorizer.evaluateAction({ action, scope: GLOBAL_SCOPE })
    assert.ok(['allow', 'ask', 'deny'].includes(decision.kind), action)
  }

  // 内置规则只产生 allow/ask；可能 ask 的动作集合与 CONFIRMABLE_ACTIONS 完全一致。
  const mayAsk = ACTION_NAMES.filter(
    (action) =>
      authorizer.evaluateAction({ action, scope: GLOBAL_SCOPE }).kind === 'ask'
      || authorizer.evaluateAction({
        action,
        scope: SESSION_SCOPE,
        callerSessionId: 'other',
      }).kind === 'ask',
  )
  assert.deepEqual([...mayAsk].sort(), [...CONFIRMABLE_ACTIONS].sort())
  assert.equal(isConfirmableAction(ACTION.TASK_DELETE), true)
  assert.equal(isConfirmableAction(ACTION.TASK_CREATE), false)
  assert.equal(isConfirmableAction(undefined), false)
})

test('内置规则注销函数幂等，且注销后 evaluateAction 变 deny', () => {
  const { authorizer, disposers } = makeHarness(true)
  disposers[0]()
  disposers[0]()
  assert.equal(
    authorizer.evaluateAction({ action: ACTION.TASK_READ, scope: SESSION_SCOPE }).kind,
    'deny',
  )
})

test('registerActionRules: authorizer 非法 → invalid-input', () => {
  for (const bad of [null, {}, { registerActionRule: 'x' }]) {
    assertInvalidInput(() => registerActionRules(bad))
  }
})
