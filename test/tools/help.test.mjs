/**
 * B18 帮助体系：主题覆盖、体积预算、签名一致、统一措辞复用。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  HELP_DOC_TOPICS,
  HELP_TOPIC_IDS,
  getHelpContent,
  normalizeHelpText,
} from '../../src/tools/help/index.js'
import { FUNCTION_SIGNATURES } from '../../src/tools/help/signatures.js'
import { BUILTIN_SIGNATURES } from '../../src/expression/functions.js'
import { EVAL_FUNCTION_SIGNATURES } from '../../src/action-exec/functions.js'
import { SPECIAL_FUNCTION_SIGNATURES } from '../../src/action-exec/specials.js'
import {
  ACTIONS_SHAPE,
  BATCH_RULE,
  EVENTS_RULE,
  EXPR_HINT,
  PROBE_HINT,
  SCOPE_DESCRIPTION,
  VARIABLE_RULE,
} from '../../src/tools/description-snippets.js'
import { assertStoreError, makeExec, makeHarness, SESS } from './helpers.mjs'

test('help：14 个文档主题 + all，均有非空 markdown；未知主题返回 undefined', () => {
  assert.equal(HELP_DOC_TOPICS.length, 14)
  assert.deepEqual([...HELP_TOPIC_IDS].slice(-1), ['all'])
  for (const topic of HELP_DOC_TOPICS) {
    const content = getHelpContent(topic)
    assert.equal(typeof content, 'string', topic)
    assert.ok(content.length > 200, `${topic} 内容过短`)
    assert.match(content, /^# /, `${topic} 缺少一级标题`)
  }
  assert.equal(getHelpContent('unknown'), undefined)
  assert.ok(getHelpContent('all').length > getHelpContent('at').length)
})

test('help：体积预算（单篇 ≤5200，总量 ≤28000）', () => {
  let total = 0
  for (const topic of HELP_DOC_TOPICS) {
    const size = getHelpContent(topic).length
    total += size
    assert.ok(size <= 5200, `${topic} 超过单篇预算：${size}`)
  }
  assert.ok(total <= 28_000, `help 总量超过预算：${total}`)
  assert.equal(getHelpContent('all').length < 29_000, true)
})

test('help：CRLF 归一化，Windows checkout 不增加体积预算', () => {
  assert.equal(normalizeHelpText('# a\r\n\r\nb\r\n'), '# a\n\nb\n')
  assert.equal(normalizeHelpText('no newline'), 'no newline')
  assert.equal(normalizeHelpText(''), '')
  // The normalized length is what the budgets above measure.
  assert.equal(normalizeHelpText('x\r\n'.repeat(100)).length, 200)
})

test('help：函数签名表与三张真实签名表一致', () => {
  const described = new Map(FUNCTION_SIGNATURES.map((entry) => [entry.name, entry]))
  const real = {
    ...BUILTIN_SIGNATURES,
    ...EVAL_FUNCTION_SIGNATURES,
    ...SPECIAL_FUNCTION_SIGNATURES,
  }

  assert.deepEqual([...described.keys()].sort(), Object.keys(real).sort())
  for (const [name, signature] of Object.entries(real)) {
    const entry = described.get(name)
    assert.ok(entry !== undefined, `缺少签名：${name}`)
    assert.equal(
      entry.params.length,
      signature.args.length,
      `${name} 参数个数不一致`,
    )
    assert.equal(
      entry.optional,
      Number.isSafeInteger(signature.optional) ? signature.optional : 0,
      `${name} 可选参数个数不一致`,
    )
    assert.equal(
      entry.variadic === true,
      signature.variadic === true,
      `${name} 变参声明不一致`,
    )
  }
  // promptPool 是纯函数：filter/condition/action 都可用。
  assert.deepEqual([...EVAL_FUNCTION_SIGNATURES.promptPool.modes].sort(), ['action', 'filter'])

  const expressions = getHelpContent('expressions')
  for (const entry of FUNCTION_SIGNATURES) {
    assert.ok(expressions.includes(`${entry.name}(`), `expressions 缺少签名：${entry.name}`)
  }
})

test('help：trigger_help 工具——正常取主题、未知主题报错、渲染 markdown', async () => {
  const h = makeHarness()
  const tool = h.get('trigger_help')

  const result = await tool.execute({ topic: 'at' }, makeExec())
  assert.equal(result.ok, true)
  assert.equal(result.topic, 'at')
  assert.match(result.content, /# at/)

  for (const args of [{}, { topic: '' }, { topic: 7 }, { topic: 'nope' }]) {
    const error = await assertStoreError(() => tool.execute(args, makeExec()), 'invalid-input')
    if (args.topic === 'nope') {
      assert.match(error.message, /可用主题/)
      assert.match(error.message, /shell/)
    }
  }

  const rendered = tool.output.render({ topic: 'at' }, result)
  assert.deepEqual(rendered, [{ type: 'text', text: result.content }])
})

test('help：trigger_help 授权为 allow（只读手册）', () => {
  const h = makeHarness()
  h.tools.register()

  assert.equal(typeof h.authorizer.rules.get('trigger_help').evaluate, 'function')
  assert.equal(
    h.authorizer.rules.get('trigger_help').evaluate({ args: { topic: 'at' }, callerSessionId: SESS }),
    'allow',
  )
})

test('help：覆盖盲测暴露的运行时语义（时区/工作日/投递/动作边界/仿真 overlay/首轮时机）', () => {
  const expressions = getHelpContent('expressions')
  assert.match(expressions, /插件时区/)
  assert.match(expressions, /毫秒/)
  assert.match(expressions, /isWorkTime/)
  assert.match(expressions, /08:30–12:00/)
  assert.match(expressions, /调休/)
  assert.match(expressions, /字符串拼接/)

  const actions = getHelpContent('actions')
  assert.match(actions, /不能执行命令/)
  assert.match(actions, /不会 resume 会话/)
  assert.match(actions, /detail\.prompts/)
  assert.match(actions, /dsh-mail/)

  for (const topic of ['shell', 'web']) {
    assert.match(getHelpContent(topic), /第一轮在 `intervalMs` 之后执行/)
  }
  assert.match(getHelpContent('simulate'), /内存 overlay/)
  assert.match(getHelpContent('records'), /不代表提示词送达/)
})

test('help：统一措辞常量原样出现在工具 schema', () => {
  const h = makeHarness()
  const create = h.get('trigger_create')

  assert.equal(create.parameters.scope.description, SCOPE_DESCRIPTION)
  assert.ok(create.parameters.events.description.includes(EVENTS_RULE))
  assert.ok(create.parameters.trigger.description.includes(PROBE_HINT))
  assert.ok(create.parameters.filter.description.includes(EXPR_HINT))
  assert.ok(create.parameters.actions.description.includes(ACTIONS_SHAPE))

  assert.ok(h.get('trigger_var').description.includes(VARIABLE_RULE))
  assert.ok(h.get('trigger_delete').description.includes(BATCH_RULE))
  assert.ok(h.get('trigger_get').description.includes(BATCH_RULE))
  assert.ok(h.get('trigger_security').description.includes(PROBE_HINT))

  for (const name of [
    'trigger_create',
    'trigger_update',
    'trigger_delete',
    'trigger_get',
    'trigger_record_list',
    'trigger_var',
    'trigger_simulate',
  ]) {
    assert.equal(h.get(name).parameters.scope.description, SCOPE_DESCRIPTION, name)
  }
})
