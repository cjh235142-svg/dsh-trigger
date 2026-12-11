/**
 * B18 《工具层设计》§10-13：输出渲染与分页字段。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { paginate, renderJson, success } from '../../src/tools/results.js'
import { makeHarness } from './helpers.mjs'

test('B18 §10-13: 所有工具 render 产出 text JSON（JSON.stringify(value,null,2)）', () => {
  const h = makeHarness()
  const value = { ok: true, items: [{ name: '中文' }], total: 1 }

  for (const definition of h.definitions) {
    if (definition.name === 'trigger_help') {
      // help 直接把 markdown 正文作为文本渲染（不套 JSON 转义）。
      assert.deepEqual(
        definition.output.render({}, { ok: true, topic: 'at', content: '# at\n正文' }),
        [{ type: 'text', text: '# at\n正文' }],
      )
      continue
    }
    const blocks = definition.output.render({}, value)
    assert.deepEqual(blocks, [{ type: 'text', text: JSON.stringify(value, null, 2) }], definition.name)
    assert.deepEqual(JSON.parse(blocks[0].text), value)
  }
})

test('B18 §10-13: render 对 undefined 也产出合法 JSON 文本', () => {
  const blocks = renderJson({}, undefined)
  assert.deepEqual(blocks, [{ type: 'text', text: 'null' }])
})

test('B18 §10-13: success 统一加 ok:true', () => {
  assert.deepEqual(success(), { ok: true })
  assert.deepEqual(success({ taskId: 't-1' }), { ok: true, taskId: 't-1' })
})

test('B18 §10-13: paginate 默认 limit=50、offset=0，并给出 total/hasMore', () => {
  const items = Array.from({ length: 60 }, (_, index) => index)

  const page = paginate(items, {})
  assert.equal(page.items.length, 50)
  assert.equal(page.total, 60)
  assert.equal(page.hasMore, true)
  assert.equal(page.items[0], 0)

  const tail = paginate(items, { offset: 50 })
  assert.deepEqual(tail.items, [50, 51, 52, 53, 54, 55, 56, 57, 58, 59])
  assert.equal(tail.total, 60)
  assert.equal(tail.hasMore, false)
})

test('B18 §10-13: paginate clamp limit 1..200、offset>=0，且不修改入参', () => {
  const items = Array.from({ length: 5 }, (_, index) => index)

  assert.equal(paginate(items, { limit: 0 }).items.length, 1)
  assert.equal(paginate(items, { limit: -3 }).items.length, 1)
  assert.equal(paginate(items, { limit: 999 }).items.length, 5)
  assert.equal(paginate(items, { offset: -2 }).items[0], 0)
  assert.deepEqual(paginate(items, { offset: 99 }), { items: [], total: 5, hasMore: false })
  assert.deepEqual(items, [0, 1, 2, 3, 4])
})

test('B18 §10-13: paginate 的 total 是过滤后的总数（hasMore=offset+limit<total）', () => {
  const page = paginate(['a', 'b', 'c', 'd'], { limit: 2, offset: 2 })
  assert.deepEqual(page, { items: ['c', 'd'], total: 4, hasMore: false })

  const partial = paginate(['a', 'b', 'c', 'd'], { limit: 2, offset: 1 })
  assert.deepEqual(partial, { items: ['b', 'c'], total: 4, hasMore: true })
})
