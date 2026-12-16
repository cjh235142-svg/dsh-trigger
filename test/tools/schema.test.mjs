/**
 * B18 《工具层设计》§10-14：12 个工具的 schema 约束。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { TOOL_NAMES, makeHarness } from './helpers.mjs'

/** 每个参数的必填声明（未列出的工具没有必填参数）。 */
const REQUIRED = Object.freeze({
  trigger_create: ['trigger'],
  trigger_delay: ['delayMs'],
  trigger_update: ['taskId', 'patch'],
  trigger_delete: ['taskId'],
  trigger_get: [],
  trigger_record_list: [],
  trigger_var: ['op'],
  trigger_kv: ['op'],
  trigger_pool: ['op', 'kind'],
  trigger_security: ['op'],
  trigger_help: ['topic'],
  trigger_simulate: ['taskId'],
})

/**
 * 校验一个参数节点是普通对象形式（type 或 oneOf）。
 *
 * @param {unknown} node
 * @param {string} label
 */
function assertValueSchema(node, label) {
  assert.equal(typeof node, 'object', label)
  assert.notEqual(node, null, label)
  assert.equal(Array.isArray(node), false, label)
  assert.ok(
    typeof node.type === 'string' || Array.isArray(node.oneOf),
    `${label} 必须有 type 或 oneOf`,
  )
  if (node.type === 'array') {
    assert.ok(node.items, `${label}.items 必须声明`)
    assertValueSchema(node.items, `${label}.items`)
  }
  if (node.type === 'object') {
    assert.equal(typeof node.additionalProperties, 'boolean', `${label}.additionalProperties`)
  }
  if (node.oneOf !== undefined) {
    assert.ok(node.oneOf.length >= 2, `${label}.oneOf 至少两个分支`)
    for (const [index, branch] of node.oneOf.entries()) {
      assertValueSchema(branch, `${label}.oneOf[${index}]`)
    }
  }
}

test('B18 §10-14: 12 个工具，名称统一 trigger_ 前缀，description 非空', () => {
  const h = makeHarness()

  assert.equal(h.definitions.length, 12)
  assert.deepEqual(
    h.definitions.map((definition) => definition.name),
    [...TOOL_NAMES],
  )
  for (const definition of h.definitions) {
    assert.match(definition.name, /^trigger_[a-z_]+$/)
    assert.equal(typeof definition.description, 'string')
    assert.ok(definition.description.trim().length > 0, definition.name)
    assert.equal(typeof definition.execute, 'function', definition.name)
  }
})

test('B18 §10-14: 参数 schema 是宿主普通对象 DSL，且必填声明正确', () => {
  const h = makeHarness()

  for (const definition of h.definitions) {
    assert.equal(typeof definition.parameters, 'object', definition.name)
    assert.notEqual(definition.parameters, null, definition.name)
    const required = REQUIRED[definition.name]
    for (const [key, node] of Object.entries(definition.parameters)) {
      assertValueSchema(node, `${definition.name}.${key}`)
      assert.equal(
        node.required === true,
        required.includes(key),
        `${definition.name}.${key} 的 required 声明`,
      )
      assert.equal(typeof node.description, 'string', `${definition.name}.${key}.description`)
      assert.ok(node.description.trim().length > 0, `${definition.name}.${key}.description`)
    }
    // 声明的必填字段必须真实存在。
    for (const name of required) {
      assert.ok(Object.hasOwn(definition.parameters, name), `${definition.name}.${name} 缺失`)
    }
  }
})

test('B18 §10-14: 每个工具都有统一 json 输出 schema + text JSON 渲染', () => {
  const h = makeHarness()

  for (const definition of h.definitions) {
    assert.deepEqual(definition.output.schema, { type: 'json' }, definition.name)
    assert.equal(typeof definition.output.render, 'function', definition.name)
  }
})

test('B18 §10-14: 关键参数形状（trigger/patch/value 联合/events 数组/scope 描述）', () => {
  const h = makeHarness()
  const create = h.get('trigger_create').parameters
  const update = h.get('trigger_update').parameters
  const varTool = h.get('trigger_var').parameters
  const get = h.get('trigger_get').parameters
  const pool = h.get('trigger_pool').parameters

  assert.equal(create.trigger.type, 'object')
  assert.equal(create.trigger.additionalProperties, true)
  assert.equal(create.events.type, 'array')
  assert.equal(create.events.items.type, 'string')
  assert.equal(create.actions.type, 'array')
  assert.equal(create.actions.items.type, 'object')
  assert.equal(create.delayMs.type, 'integer')
  assert.equal(create.available.type, 'boolean')

  assert.equal(update.patch.type, 'object')
  assert.equal(update.patch.additionalProperties, true)

  assert.deepEqual(
    varTool.value.oneOf.map((branch) => branch.type),
    ['boolean', 'number', 'string', 'null'],
  )
  assert.equal(varTool.op.enum.includes('get'), true)

  assert.deepEqual(get.taskId.oneOf.map((branch) => branch.type), ['string', 'array'])
  assert.equal(get.taskId.oneOf[1].items.type, 'string')
  assert.equal(get.availableOnly.type, 'boolean')
  assert.equal(get.limit.type, 'integer')

  const remove = h.get('trigger_delete').parameters
  assert.deepEqual(remove.taskId.oneOf.map((branch) => branch.type), ['string', 'array'])
  assert.equal(remove.taskId.required, true)

  assert.deepEqual([...pool.kind.enum].sort(), ['event', 'prompt'])
  assert.equal(pool.count.type, 'integer')

  const security = h.get('trigger_security').parameters
  assert.deepEqual([...security.op.enum].sort(), ['add', 'get', 'remove', 'update'])
  assert.deepEqual([...security.field.enum].sort(), ['fakeIpCidrs', 'shellWhitelist', 'webWhitelist'])
  assert.equal(security.entry.type, 'string')

  // scope 的统一 description（《工具层设计》§3）。
  for (const definition of [
    h.get('trigger_create'),
    h.get('trigger_update'),
    h.get('trigger_delete'),
    h.get('trigger_get'),
    h.get('trigger_record_list'),
    h.get('trigger_var'),
  ]) {
    assert.match(definition.parameters.scope.description, /省略=当前会话/)
    assert.match(definition.parameters.scope.description, /global/)
    assert.equal(definition.parameters.scope.required, undefined)
  }
})
