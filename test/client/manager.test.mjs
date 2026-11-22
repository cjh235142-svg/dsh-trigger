/**
 * P3 manager/tabs.js — tab definitions and placeholder batch mapping.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_TAB,
  TABS,
  findTab,
  placeholderBatchFor,
  placeholderKeyFor,
} from '../../src/client/manager/tabs.js'

test('exactly six tabs in dashboard-first order', () => {
  assert.equal(TABS.length, 6)
  assert.deepEqual(
    TABS.map((tab) => tab.key),
    ['dashboard', 'tasks', 'records', 'variables', 'pools', 'security'],
  )
  assert.equal(TABS[0].key, DEFAULT_TAB)
  assert.equal(DEFAULT_TAB, 'dashboard')
})

test('tab keys are unique and every tab has a label key', () => {
  const keys = TABS.map((tab) => tab.key)
  assert.equal(new Set(keys).size, keys.length)
  for (const tab of TABS) {
    assert.equal(tab.labelKey, `tabs.${tab.key}`)
  }
})

test('hero/dashboard tab has no placeholder; others map to their batch', () => {
  assert.equal(placeholderBatchFor('dashboard'), null)
  assert.equal(placeholderBatchFor('tasks'), 'P4')
  assert.equal(placeholderBatchFor('records'), 'P5')
  assert.equal(placeholderBatchFor('variables'), 'P6')
  assert.equal(placeholderBatchFor('pools'), 'P6')
  assert.equal(placeholderBatchFor('security'), 'P6')
  assert.equal(placeholderBatchFor('nope'), null)
})

test('placeholderKeyFor returns a locale key only for placeholders', () => {
  assert.equal(placeholderKeyFor('dashboard'), null)
  assert.equal(placeholderKeyFor('tasks'), 'placeholder.tasks')
  assert.equal(placeholderKeyFor('security'), 'placeholder.security')
})

test('findTab resolves known keys and rejects unknown ones', () => {
  assert.equal(findTab('records').key, 'records')
  assert.equal(findTab('dashboard'), TABS[0])
  assert.equal(findTab('missing'), undefined)
})
