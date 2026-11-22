/**
 * P4 audit fix — keyboard access for clickable table rows.
 *
 * `shared/table-row.js` is React-free so the row props and the Enter/Space
 * activation contract can be asserted in plain Node.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { ROW_ACTIVATION_KEYS, tableRowProps } from '../../src/client/shared/table-row.js'

function fakeKeyEvent(key, target = undefined, currentTarget = undefined) {
  return {
    key,
    target,
    currentTarget,
    defaultPrevented: false,
    prevented: 0,
    preventDefault() {
      this.defaultPrevented = true
      this.prevented += 1
    },
  }
}

test('non-clickable rows get no interaction props', () => {
  assert.deepEqual(tableRowProps({ taskId: 't1' }, undefined), {})
  assert.deepEqual(tableRowProps({ taskId: 't1' }, null), {})
})

test('clickable rows are focusable with row semantics and pointer cursor', () => {
  const row = { taskId: 't1' }
  const props = tableRowProps(row, () => {})
  assert.equal(props.tabIndex, 0)
  assert.equal(props.role, 'row')
  assert.deepEqual(props.style, { cursor: 'pointer' })
  // Mouse behaviour is unchanged.
  let clicked = null
  tableRowProps(row, (target) => { clicked = target }).onClick()
  assert.equal(clicked, row)
})

test('Enter and Space activate the row exactly once', () => {
  const row = { taskId: 't1' }
  const opened = []
  const props = tableRowProps(row, (target) => opened.push(target))

  for (const key of ['Enter', ' ', 'Spacebar']) {
    const event = fakeKeyEvent(key)
    props.onKeyDown(event)
    assert.equal(event.defaultPrevented, true, `${key} must prevent the default`)
  }
  assert.equal(opened.length, 3)
  assert.ok(opened.every((target) => target === row))
  assert.deepEqual([...ROW_ACTIVATION_KEYS], ['Enter', ' ', 'Spacebar'])
})

test('other keys do not activate and keep their default behaviour', () => {
  const row = { taskId: 't1' }
  let opened = 0
  const props = tableRowProps(row, () => { opened += 1 })
  for (const key of ['Tab', 'Escape', 'ArrowDown', 'a', undefined]) {
    const event = fakeKeyEvent(key)
    props.onKeyDown(event)
    assert.equal(event.defaultPrevented, false, `${String(key)} must not be swallowed`)
  }
  assert.equal(opened, 0)
})

test('keyboard activation tolerates a missing event object', () => {
  let opened = 0
  const props = tableRowProps({}, () => { opened += 1 })
  assert.doesNotThrow(() => props.onKeyDown(undefined))
  assert.equal(opened, 0)
})

test('key events from a nested row button do not also open the row', () => {
  const row = { taskId: 't1' }
  const rowElement = { name: 'row' }
  const deleteButton = { name: 'delete' }
  let opened = 0
  const props = tableRowProps(row, () => { opened += 1 })

  const fromButton = fakeKeyEvent('Enter', deleteButton, rowElement)
  props.onKeyDown(fromButton)
  assert.equal(opened, 0)
  assert.equal(fromButton.defaultPrevented, false)

  // The row itself still activates.
  props.onKeyDown(fakeKeyEvent('Enter', rowElement, rowElement))
  assert.equal(opened, 1)
})
