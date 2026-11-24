/**
 * P10c simplified visual filter model — parse/build/summary for homogeneous
 * AND/OR lists of simple comparisons.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { makeT } from './helpers.mjs'
import {
  FILTER_MODES,
  FILTER_OPERATORS,
  buildFilterExpression,
  parseFilterExpression,
  splitComparison,
  summarizeFilter,
} from '../../src/client/tasks/filter-editor-model.js'

const t = makeT()

test('filter operators and modes match the simplified design', () => {
  assert.deepEqual([...FILTER_OPERATORS], ['==', '!=', '>', '>=', '<', '<='])
  assert.deepEqual([...FILTER_MODES], ['and', 'or'])
})

test('splitComparison honours two-character operators first', () => {
  assert.deepEqual(splitComparison('a >= 3'), { left: 'a', op: '>=', right: '3' })
  assert.deepEqual(splitComparison('a<b'), { left: 'a', op: '<', right: 'b' })
  assert.equal(splitComparison('nope'), null)
  assert.equal(splitComparison('== 1'), null)
  assert.equal(splitComparison('a =='), null)
})

test('parseFilterExpression accepts empty, single, AND and OR lists', () => {
  assert.deepEqual(parseFilterExpression(''), { ok: true, mode: 'and', conditions: [] })
  assert.deepEqual(parseFilterExpression('   '), { ok: true, mode: 'and', conditions: [] })
  assert.deepEqual(parseFilterExpression('a == 1'), {
    ok: true,
    mode: 'and',
    conditions: [{ left: 'a', op: '==', right: '1' }],
  })
  assert.deepEqual(parseFilterExpression('a == 1 && b != "x"'), {
    ok: true,
    mode: 'and',
    conditions: [
      { left: 'a', op: '==', right: '1' },
      { left: 'b', op: '!=', right: '"x"' },
    ],
  })
  assert.deepEqual(parseFilterExpression('a == 1 || global/x >= 2'), {
    ok: true,
    mode: 'or',
    conditions: [
      { left: 'a', op: '==', right: '1' },
      { left: 'global/x', op: '>=', right: '2' },
    ],
  })
})

test('parseFilterExpression rejects anything the visual form cannot express', () => {
  assert.deepEqual(parseFilterExpression('(a == 1)'), { ok: false })
  assert.deepEqual(parseFilterExpression('a == 1 && b == 2 || c == 3'), { ok: false })
  assert.deepEqual(parseFilterExpression('unknown(1)'), { ok: false })
  assert.deepEqual(parseFilterExpression('a == 1 &&'), { ok: false })
  assert.deepEqual(parseFilterExpression('true'), { ok: false })
})

test('buildFilterExpression joins conditions with the symbolic operators', () => {
  assert.equal(buildFilterExpression('and', []), '')
  assert.equal(
    buildFilterExpression('and', [{ left: 'a', op: '==', right: '1' }, { left: 'b', op: '!=', right: '2' }]),
    'a == 1 && b != 2',
  )
  assert.equal(
    buildFilterExpression('or', [{ left: 'a', op: '>', right: '1' }, { left: 'b', op: '<', right: '2' }]),
    'a > 1 || b < 2',
  )
  // Incomplete rows are dropped, and the mode falls back to AND for junk.
  assert.equal(buildFilterExpression('and', [{ left: '', op: '==', right: '1' }]), '')
  assert.equal(buildFilterExpression('junk', [{ left: 'a', op: '==', right: '1' }]), 'a == 1')
})

test('summarizeFilter reports empty / visual / raw states', () => {
  assert.deepEqual(summarizeFilter('', t), { kind: 'empty', text: t('config.filterSummaryEmpty') })
  assert.deepEqual(summarizeFilter('a == 1 && b != 2', t), {
    kind: 'visual',
    text: `a == 1 ${t('filterEditor.andShort')} b != 2`,
  })
  assert.deepEqual(summarizeFilter('a == 1 || b != 2', t), {
    kind: 'visual',
    text: `a == 1 ${t('filterEditor.orShort')} b != 2`,
  })
  assert.deepEqual(summarizeFilter('unknown(1)', t), { kind: 'raw', text: 'unknown(1)' })
})
