import test from 'node:test'
import assert from 'node:assert/strict'

import {
  normalizeDelayConfig,
  normalizeLimitConfig,
} from '../../src/dispatch/index.js'
import { assertInvalidConfig } from './helpers.mjs'

test('B15 §3.3/§14-22: normalizeDelayConfig 缺省 → null，合法值 clamp 并冻结', () => {
  assert.equal(normalizeDelayConfig(undefined), null)
  assert.equal(normalizeDelayConfig(null), null)

  assert.deepEqual(normalizeDelayConfig({ delayMs: 1000 }), { delayMs: 1000 })
  assert.deepEqual(normalizeDelayConfig({ delayMs: 500 }), { delayMs: 1000 })
  assert.deepEqual(normalizeDelayConfig({ delayMs: 1 }), { delayMs: 1000 })
  assert.deepEqual(normalizeDelayConfig({ delayMs: 86_400_000 }), { delayMs: 86_400_000 })
  assert.deepEqual(normalizeDelayConfig({ delayMs: 86_400_001 }), { delayMs: 86_400_000 })
  assert.deepEqual(normalizeDelayConfig({ delayMs: 60_000 }), { delayMs: 60_000 })

  const frozen = normalizeDelayConfig({ delayMs: 60_000 })
  assert.equal(Object.isFrozen(frozen), true)
})

test('B15 §3.3: normalizeDelayConfig 非法形状/类型/未知字段 → invalid-config', () => {
  for (const value of [
    [],
    '1000',
    1000,
    true,
    {},
    { delayMs: 0 },
    { delayMs: -1 },
    { delayMs: 1.5 },
    { delayMs: '1000' },
    { delayMs: Number.NaN },
    { delayMs: Number.POSITIVE_INFINITY },
    { delayMs: 1000, extra: true },
    { delayMs: null },
  ]) {
    assertInvalidConfig(() => normalizeDelayConfig(value), JSON.stringify(value))
  }
})

test('B15 §3.2/§3.3: normalizeLimitConfig 缺省 → null，空对象等价于不限制，合法字段冻结', () => {
  assert.equal(normalizeLimitConfig(undefined), null)
  assert.equal(normalizeLimitConfig(null), null)
  assert.deepEqual(normalizeLimitConfig({}), {})
  assert.equal(Object.isFrozen(normalizeLimitConfig({})), true)

  assert.deepEqual(normalizeLimitConfig({ maxPerDay: 1 }), { maxPerDay: 1 })
  assert.deepEqual(normalizeLimitConfig({ maxTotal: 10 }), { maxTotal: 10 })
  assert.deepEqual(normalizeLimitConfig({ maxPerDay: 2, maxTotal: 10 }), {
    maxPerDay: 2,
    maxTotal: 10,
  })

  const frozen = normalizeLimitConfig({ maxPerDay: 2 })
  assert.equal(Object.isFrozen(frozen), true)
})

test('B15 §3.3: normalizeLimitConfig 非法类型/范围/未知字段 → invalid-config', () => {
  for (const value of [
    [],
    'x',
    3,
    true,
    { maxPerDay: 0 },
    { maxPerDay: -1 },
    { maxPerDay: 1.5 },
    { maxPerDay: '1' },
    { maxTotal: 0 },
    { maxTotal: Number.NaN },
    { maxPerDay: 1, maxTotal: 2, extra: true },
    { maxPerDay: null },
  ]) {
    assertInvalidConfig(() => normalizeLimitConfig(value), JSON.stringify(value))
  }
})
