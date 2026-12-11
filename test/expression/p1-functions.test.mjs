/**
 * B01 P1：字符串工具函数、类型谓词、三元表达式、strict 创建期校验。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ExpressionError,
  createExpressionEngine,
} from '../../src/expression/index.js'
import { EVAL_FUNCTION_SIGNATURES } from '../../src/action-exec/functions.js'
import { SPECIAL_FUNCTION_SIGNATURES } from '../../src/action-exec/specials.js'

const engine = createExpressionEngine()

/** @param {string} source */
function evalFilter(source, context = { getVar: () => null }) {
  return engine.evaluate(engine.compile(source, { mode: 'filter' }), context)
}

/** @param {string} source */
function evalAction(source, context = { getVar: () => null, setVar: () => {} }) {
  return engine.evaluate(engine.compile(source, { mode: 'action' }), context)
}

test('substring/part/count：负索引与越界', () => {
  assert.equal(evalFilter('substring("abcdef", 1, 3)'), 'bc')
  assert.equal(evalFilter('substring("abcdef", -2)'), 'ef')
  assert.equal(evalFilter('substring("abcdef", 2)'), 'cdef')
  assert.equal(evalFilter('substring("abc", 5)'), '')
  assert.equal(evalFilter('part("a,b,c", ",", 1)'), 'b')
  assert.equal(evalFilter('part("a,b,c", ",", -1)'), 'c')
  assert.equal(evalFilter('isNone(part("a,b,c", ",", 9))'), true)
  assert.equal(evalFilter('count("a,b,c", ",")'), 3)
  assert.equal(evalFilter('isNone(count("abc", ""))'), true)
})

test('before/after/between：找不到返回 None', () => {
  assert.equal(evalFilter('before("load: 5.1, 4.0", ":")'), 'load')
  assert.equal(evalFilter('after("load: 5.1, 4.0", ":")'), ' 5.1, 4.0')
  assert.equal(evalFilter('between("[42] ok", "[", "]")'), '42')
  assert.equal(evalFilter('isNone(before("abc", "x"))'), true)
})

test('toNumber/match/replace', () => {
  assert.equal(evalFilter('toNumber("load average: 5.12, 4.00")'), 5.12)
  assert.equal(evalFilter('isNone(toNumber("no digits here"))'), true)
  assert.equal(evalFilter('match("#42 issue", "#(\\\\d+)", 1)'), '42')
  assert.equal(evalFilter('matches("#42 issue", "#\\\\d+")'), true)
  assert.equal(evalFilter('matches("abc", "z")'), false)
  assert.equal(evalFilter('match("abc", "b")'), 'b')
  assert.equal(evalFilter('isNone(match("abc", "z"))'), true)
  assert.equal(evalFilter('replace("a-b-c", "-", "_")'), 'a_b_c')
})

test('谓词与 default：None 处理', () => {
  assert.equal(evalFilter('isNumber(1)'), true)
  assert.equal(evalFilter('isNumber("1")'), false)
  assert.equal(evalFilter('isString("x")'), true)
  assert.equal(evalFilter('isBoolean(true)'), true)
  assert.equal(evalFilter('default(missing, "fallback")'), 'fallback')
  assert.equal(evalFilter('default("x", "fallback")'), 'x')
})

test('三元：仅 true 走 then、短路、右结合', () => {
  assert.equal(evalFilter('true ? "yes" : "no"'), 'yes')
  assert.equal(evalFilter('false ? "yes" : "no"'), 'no')
  assert.equal(evalFilter('missing ? "yes" : "no"'), 'no')
  assert.equal(evalFilter('1 ? "yes" : "no"'), 'no')
  assert.equal(evalFilter('false ? nope() : "safe"'), 'safe')
  assert.equal(evalFilter('true ? 1 : false ? 2 : 3'), 1)
  assert.equal(evalFilter('false ? 1 : false ? 2 : 3'), 3)
  assert.equal(evalFilter('true ? 1 : 2'), 1)
})

test('strict：未知函数/方法调用/参数个数/字面量类型在编译期报错', () => {
  const strict = createExpressionEngine({ strictCalls: true })
  const cases = [
    ['nope(1)', 'unknown-function'],
    ['probe.stdout.split(",")', 'method-call-not-supported'],
    ['len("a", "b")', 'invalid-arguments'],
    ['len(123)', 'argument-type'],
    ['contains(1, "x")', 'argument-type'],
    ['substring("abc")', 'invalid-arguments'],
  ]
  for (const [source, code] of cases) {
    assert.throws(
      () => strict.compile(source, { mode: 'filter' }),
      (error) => error instanceof ExpressionError && error.code === code,
      source,
    )
  }
  // 动态值不做静态类型判断
  assert.doesNotThrow(() => strict.compile('len(probe.stdout)', { mode: 'filter' }))
})

test('strict + action 签名：模式限制与动态参数', () => {
  const strict = createExpressionEngine({
    signatures: {
      sendPrompt: { args: ['string'], modes: ['action'] },
      sendEvent: { args: ['string'], modes: ['action'] },
    },
    strictCalls: true,
  })
  assert.throws(
    () => strict.compile('sendPrompt("hi")', { mode: 'filter' }),
    (error) => error instanceof ExpressionError && error.code === 'function-mode-denied',
  )
  assert.doesNotThrow(() => strict.compile('sendPrompt("hi")', { mode: 'action' }))
  assert.throws(
    () => strict.compile('sendEvent(1)', { mode: 'action' }),
    (error) => error instanceof ExpressionError && error.code === 'argument-type',
  )
})

test('strict 签名：promptPool 在 filter/action 均可用，sendPrompt 仅 action', () => {
  const strict = createExpressionEngine({
    signatures: { ...EVAL_FUNCTION_SIGNATURES, ...SPECIAL_FUNCTION_SIGNATURES },
    strictCalls: true,
  })

  assert.doesNotThrow(() => strict.compile('len(promptPool("greet")) > 0', { mode: 'filter' }))
  assert.doesNotThrow(() => strict.compile('promptPool("greet")', { mode: 'action' }))
  assert.doesNotThrow(() => strict.compile('sendPrompt("x")', { mode: 'action' }))
  assert.throws(
    () => strict.compile('sendPrompt("x")', { mode: 'filter' }),
    (error) => error.code === 'function-mode-denied',
  )
})
