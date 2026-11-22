/**
 * P3 shared/focus.js — dialog focus list and Tab-cycle helpers (pure Node).
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  FOCUSABLE_SELECTOR,
  focusableElements,
  isFocusable,
  nextFocusTarget,
  tabTargetIndex,
} from '../../src/client/shared/focus.js'

/**
 * Minimal DOM stand-in: `focusableElements` only queries and reads a few props.
 *
 * @param {{ disabled?: boolean, hidden?: boolean, tabIndex?: number, type?: string, attrs?: Record<string, string> }} [options]
 */
function element(options = {}) {
  const attrs = options.attrs ?? {}
  return {
    disabled: options.disabled === true,
    hidden: options.hidden === true,
    tabIndex: options.tabIndex ?? 0,
    type: options.type,
    focused: false,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null
    },
    focus() {
      this.focused = true
    },
  }
}

function container(nodes) {
  return {
    queried: 0,
    querySelectorAll(selector) {
      assert.equal(selector, FOCUSABLE_SELECTOR)
      this.queried += 1
      return nodes
    },
  }
}

test('isFocusable rejects disabled, hidden and negative-tabindex elements', () => {
  assert.equal(isFocusable(element()), true)
  assert.equal(isFocusable(element({ disabled: true })), false)
  assert.equal(isFocusable(element({ hidden: true })), false)
  assert.equal(isFocusable(element({ tabIndex: -1 })), false)
  assert.equal(isFocusable(element({ type: 'hidden' })), false)
  assert.equal(isFocusable(element({ attrs: { hidden: '' } })), false)
  assert.equal(isFocusable(element({ attrs: { 'aria-hidden': 'true' } })), false)
  assert.equal(isFocusable(null), false)
  assert.equal(isFocusable(undefined), false)
})

test('focusableElements keeps document order and filters unusable nodes', () => {
  const first = element()
  const disabled = element({ disabled: true })
  const negative = element({ tabIndex: -1 })
  const hidden = element({ hidden: true })
  const last = element()
  const root = container([first, disabled, negative, hidden, last])

  assert.deepEqual(focusableElements(root), [first, last])
  assert.equal(root.queried, 1)
})

test('focusableElements tolerates a missing container or non-list result', () => {
  assert.deepEqual(focusableElements(null), [])
  assert.deepEqual(focusableElements({}), [])
  assert.deepEqual(focusableElements({ querySelectorAll: () => null }), [])
  assert.deepEqual(focusableElements({ querySelectorAll: () => ({}) }), [])
})

test('tabTargetIndex wraps forward and backward', () => {
  assert.equal(tabTargetIndex(0, 3, false), 1)
  assert.equal(tabTargetIndex(2, 3, false), 0)
  assert.equal(tabTargetIndex(0, 3, true), 2)
  assert.equal(tabTargetIndex(1, 3, true), 0)
})

test('tabTargetIndex falls back to first/last when focus is outside the list', () => {
  assert.equal(tabTargetIndex(-1, 3, false), 0)
  assert.equal(tabTargetIndex(-1, 3, true), 2)
  assert.equal(tabTargetIndex(3, 3, false), 0)
  assert.equal(tabTargetIndex(3, 3, true), 2)
  assert.equal(tabTargetIndex(0, 0, false), -1)
  assert.equal(tabTargetIndex(0, 0, true), -1)
})

test('nextFocusTarget returns the wrapped focusable node', () => {
  const first = element()
  const middle = element()
  const last = element()
  const root = container([first, middle, last])

  const forward = nextFocusTarget(root, middle, false)
  assert.equal(forward.index, 1)
  assert.equal(forward.target, last)

  const wrapForward = nextFocusTarget(root, last, false)
  assert.equal(wrapForward.target, first)

  const wrapBackward = nextFocusTarget(root, first, true)
  assert.equal(wrapBackward.target, last)

  const empty = nextFocusTarget(container([]), first, false)
  assert.equal(empty.items.length, 0)
  assert.equal(empty.target, null)
})
