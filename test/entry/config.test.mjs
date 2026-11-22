/**
 * B19 §12-1：resolveRuntimeConfig 默认值、覆盖与非法输入。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveRuntimeConfig } from '../../src/entry/config.js'
import { StoreError } from '../../src/core/errors.js'

const DEFAULT_ROOT = '/tmp/dsh-trigger-entry-test'

/** @param {unknown} raw @param {string} [defaultRoot] */
function resolve(raw, defaultRoot = DEFAULT_ROOT) {
  return resolveRuntimeConfig(raw, { defaultRoot })
}

/** @param {unknown} value */
function assertInvalid(value) {
  assert.throws(
    () => resolve(value),
    (error) => error instanceof StoreError && error.code === 'invalid-input',
  )
}

test('§12-1: 空配置使用默认值，root 落到 defaultRoot', () => {
  const config = resolve({})
  assert.deepEqual(config, {
    enabled: true,
    root: DEFAULT_ROOT,
    timeZone: undefined,
    maxRounds: 64,
    inboxQueueSize: 1000,
    calendarRefresh: true,
  })
})

test('§12-1: root 为空字符串 → defaultRoot；timeZone 为空 → undefined', () => {
  const config = resolve({ root: '', timeZone: '' })
  assert.equal(config.root, DEFAULT_ROOT)
  assert.equal(config.timeZone, undefined)
})

test('§12-1: 合法覆盖值原样保留', () => {
  const config = resolve({
    enabled: false,
    root: '/srv/dsh-trigger',
    timeZone: 'Asia/Shanghai',
    maxRounds: 1,
    inboxQueueSize: 0,
    calendarRefresh: false,
  })
  assert.deepEqual(config, {
    enabled: false,
    root: '/srv/dsh-trigger',
    timeZone: 'Asia/Shanghai',
    maxRounds: 1,
    inboxQueueSize: 0,
    calendarRefresh: false,
  })
})

test('§12-1: 缺省 raw（null/undefined）等价于空对象', () => {
  assert.equal(resolve(null).root, DEFAULT_ROOT)
  assert.equal(resolve(undefined).root, DEFAULT_ROOT)
})

test('§12-1: 非法 maxRounds → invalid-input', () => {
  for (const value of [0, -1, 1.5, '64', Number.NaN, Number.POSITIVE_INFINITY, null, true]) {
    assertInvalid({ maxRounds: value })
  }
})

test('§12-1: 非法 inboxQueueSize → invalid-input', () => {
  for (const value of [-1, 1.5, '1000', Number.NaN, Number.POSITIVE_INFINITY, null, false]) {
    assertInvalid({ inboxQueueSize: value })
  }
})

test('§12-1: 非法 timeZone → invalid-input', () => {
  for (const value of ['Mars/Phobos', 'Asia/Shanghai ', ' ', 8, true, null]) {
    assertInvalid({ timeZone: value })
  }
})

test('§12-1: 非法 enabled/calendarRefresh/root/defaultRoot → invalid-input', () => {
  assertInvalid({ enabled: 'true' })
  assertInvalid({ calendarRefresh: 1 })
  assertInvalid({ root: 42 })
  assert.throws(
    () => resolve({}, ''),
    (error) => error instanceof StoreError && error.code === 'invalid-input',
  )
})

test('§12-1: 非法 raw 形状 → invalid-input', () => {
  assertInvalid([])
  assertInvalid('config')
  assertInvalid(1)
})
