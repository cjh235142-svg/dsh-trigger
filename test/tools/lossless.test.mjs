/**
 * B18 §4.3：工具返回值必须是无损 JSON（宿主会校验 canonical value）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import { success, toLosslessJson } from '../../src/tools/results.js'

/** 递归断言值里没有 `undefined`（对象属性/数组元素都不允许）。 */
function assertNoUndefined(value, path = '$') {
  if (value === undefined) {
    assert.fail(`${path} 不应是 undefined`)
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoUndefined(item, `${path}[${index}]`))
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assertNoUndefined(item, `${path}.${key}`)
    }
  }
}

test('toLosslessJson: 丢弃对象里的 undefined、数组元素 undefined → null', () => {
  const value = toLosslessJson({
    ok: true,
    kept: 1,
    dropped: undefined,
    nested: { dropped: undefined, kept: 'x' },
    list: [1, undefined, 3],
  })
  assert.deepEqual(value, { ok: true, kept: 1, nested: { kept: 'x' }, list: [1, null, 3] })
  assertNoUndefined(value)
})

test('toLosslessJson: Date 按 JSON 语义变 ISO 字符串，顶层 undefined → null', () => {
  const date = new Date('2026-01-02T03:04:05.000Z')
  assert.deepEqual(toLosslessJson({ at: date }), { at: '2026-01-02T03:04:05.000Z' })
  assert.equal(toLosslessJson(undefined), null)
})

test('toLosslessJson: BigInt / 循环引用 → StoreError(internal-error)', () => {
  assert.throws(
    () => toLosslessJson({ big: 1n }),
    (error) => error instanceof StoreError && error.code === 'internal-error',
  )
  const cyclic = { name: 'x' }
  cyclic.self = cyclic
  assert.throws(
    () => toLosslessJson(cyclic),
    (error) => error instanceof StoreError && error.code === 'internal-error',
  )
})

test('success: 返回值无 undefined，可直接 JSON 往返', () => {
  const result = success({ ok2: undefined, task: { state: undefined, id: 't1' }, list: [undefined] })
  assert.deepEqual(result, { ok: true, task: { id: 't1' }, list: [null] })
  assertNoUndefined(result)
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
})
