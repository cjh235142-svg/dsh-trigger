/**
 * P9-B5 manager page — tab definitions, navigation consumption and the pure
 * mount policy (design §2.1/§3/§4.6/§7).
 *
 * The global page is fixed to the global scope: seven tabs with Calendar first,
 * no scope switch, no dashboard tab, and a mount pass that hides session
 * panels, starts/refreshes the reader and consumes the requested tab.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_TAB,
  TABS,
  findTab,
  isTabKey,
  resolveTabKey,
} from '../../src/client/manager/tabs.js'
import {
  mountManagerPage,
  resolveInitialTab,
  takePendingTab,
} from '../../src/client/manager/mount.js'

/** Fake navigation service that records calls and hands out one pending tab. */
function makePageNav(pending = null, options = {}) {
  const calls = { takeGlobalTab: 0, hideSessionPanels: 0 }
  let value = pending
  return {
    calls,
    takeGlobalTab() {
      calls.takeGlobalTab += 1
      if (options.throwOnTake === true) throw new Error('nav broke')
      const current = value
      value = null
      return current
    },
    requestGlobalTab(tab) {
      value = tab
    },
    getSnapshot() {
      return value
    },
    subscribe() {
      return () => {}
    },
    hideSessionPanels() {
      calls.hideSessionPanels += 1
    },
  }
}

/** Fake reader store that records lifecycle calls in order. */
function makeStore(order = []) {
  return {
    start() {
      order.push('start')
    },
    refreshNow() {
      order.push('refreshNow')
    },
  }
}

test('the global page exposes exactly eight tabs with calendar first', () => {
  assert.equal(TABS.length, 8)
  assert.deepEqual(
    TABS.map((tab) => tab.key),
    ['calendar', 'tasks', 'records', 'variables', 'kv', 'sessions', 'pools', 'security'],
  )
  assert.equal(TABS[0].key, DEFAULT_TAB)
  assert.equal(DEFAULT_TAB, 'calendar')
})

test('there is no dashboard tab and no duplicate tab keys', () => {
  const keys = TABS.map((tab) => tab.key)
  assert.equal(keys.includes('dashboard'), false)
  assert.equal(new Set(keys).size, keys.length)
  for (const tab of TABS) {
    assert.equal(tab.labelKey, `tabs.${tab.key}`)
  }
})

test('tab lookup and key validation reject unknown values', () => {
  assert.equal(findTab('calendar').labelKey, 'tabs.calendar')
  assert.equal(findTab('security').labelKey, 'tabs.security')
  assert.equal(findTab('dashboard'), undefined)
  assert.equal(findTab(undefined), undefined)
  assert.equal(isTabKey('tasks'), true)
  assert.equal(isTabKey('dashboard'), false)
  assert.equal(isTabKey(''), false)
  assert.equal(isTabKey(undefined), false)
})

test('resolveTabKey falls back to the default tab for unknown requests', () => {
  assert.equal(resolveTabKey('records'), 'records')
  assert.equal(resolveTabKey('dashboard'), DEFAULT_TAB)
  assert.equal(resolveTabKey(undefined), DEFAULT_TAB)
  assert.equal(resolveTabKey('nope', 'tasks'), 'tasks')
  // A bad fallback still resolves to a real tab.
  assert.equal(resolveTabKey('nope', 'also-nope'), DEFAULT_TAB)
})

test('takePendingTab consumes the request once and tolerates a broken nav', () => {
  const pageNav = makePageNav('tasks')
  assert.equal(takePendingTab(pageNav), 'tasks')
  assert.equal(takePendingTab(pageNav), null, 'the request is consumed exactly once')
  assert.equal(takePendingTab(undefined), null)
  assert.equal(takePendingTab(makePageNav(null, { throwOnTake: true })), null)
})

test('resolveInitialTab consumes the nav request and validates it', () => {
  const pageNav = makePageNav('pools')
  assert.equal(resolveInitialTab(pageNav), 'pools')
  assert.equal(resolveInitialTab(pageNav), DEFAULT_TAB)
  // A stale/unknown request must never blank the page.
  assert.equal(resolveInitialTab(makePageNav('dashboard')), DEFAULT_TAB)
})

test('mount hides session panels, starts/refreshes the store and takes the tab', () => {
  const order = []
  const pageNav = makePageNav('records')
  const store = makeStore(order)
  const hidden = []
  const result = mountManagerPage({
    store,
    pageNav,
    onHideSessionPanels: () => {
      order.push('hide')
      hidden.push('called')
    },
  })
  assert.deepEqual(hidden, ['called'])
  assert.deepEqual(order, ['hide', 'start', 'refreshNow'])
  assert.equal(result.tab, 'records')
  assert.equal(result.requestedTab, 'records')
  assert.equal(result.steps.includes('takeGlobalTab'), true)
  assert.equal(pageNav.calls.takeGlobalTab, 1)
})

test('mount falls back to pageNav.hideSessionPanels when no callback is injected', () => {
  const pageNav = makePageNav(null)
  mountManagerPage({ store: makeStore(), pageNav })
  assert.equal(pageNav.calls.hideSessionPanels, 1)
})

test('mount without a nav service or store still resolves the default tab', () => {
  const result = mountManagerPage({})
  assert.equal(result.tab, DEFAULT_TAB)
  assert.equal(result.requestedTab, null)
  assert.deepEqual(result.steps, [])
})

test('mount keeps working when the store or the hide callback throws', () => {
  const result = mountManagerPage({
    store: {
      start() {
        throw new Error('start failed')
      },
      refreshNow() {
        throw new Error('refresh failed')
      },
    },
    onHideSessionPanels: () => {
      throw new Error('sidebar missing')
    },
  })
  assert.equal(result.tab, DEFAULT_TAB)
  assert.deepEqual(result.steps, [])
})

test('mount ignores an unknown requested tab and shows the calendar', () => {
  const result = mountManagerPage({ store: makeStore(), pageNav: makePageNav('dashboard') })
  assert.equal(result.tab, DEFAULT_TAB)
  assert.equal(result.requestedTab, 'dashboard')
})
