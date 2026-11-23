/**
 * P9 navigation service — pure tests over fake host services.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  GLOBAL_PANEL_KEY,
  SESSION_PAGES,
  SESSION_PANEL_KIND,
  createTriggerNav,
  sessionIdsOf,
} from '../../src/client/shared/nav.js'

/** Fake services that record calls. */
function makeServices(options = {}) {
  const calls = { openTab: [], hide: [], selectPanel: [], openSession: [] }
  const tabs = options.tabs ?? {}
  const services = {
    layout: {
      selectPanel(key) {
        calls.selectPanel.push(key)
      },
    },
    uiWorkspace: {
      openSession(id) {
        calls.openSession.push(id)
      },
    },
    sidebarRight: {
      mounted: { getSnapshot: () => options.mounted ?? undefined },
      openTab(kind, optionsValue) {
        calls.openTab.push({ kind, options: optionsValue })
      },
      hide(tabId) {
        calls.hide.push(tabId)
      },
      tabsIn(sessionId) {
        return tabs[sessionId] ?? []
      },
    },
    sessions: {
      list: {
        getSnapshot: () => ({ byId: options.byId ?? {} }),
      },
    },
  }
  return { services, calls }
}

test('requestGlobalTab/takeGlobalTab/subscribe work like a tiny store', () => {
  const { services } = makeServices()
  const nav = createTriggerNav(services)
  let notified = 0
  const off = nav.subscribe(() => {
    notified += 1
  })
  assert.equal(nav.getSnapshot(), null)
  nav.requestGlobalTab('tasks')
  assert.equal(nav.getSnapshot(), 'tasks')
  assert.equal(notified, 1)
  assert.equal(nav.takeGlobalTab(), 'tasks')
  assert.equal(nav.getSnapshot(), null)
  assert.equal(nav.takeGlobalTab(), null)
  nav.requestGlobalTab('')
  assert.equal(nav.getSnapshot(), null)
  off()
  nav.requestGlobalTab('records')
  assert.equal(notified, 1)
})

test('openGlobalPage selects the manager panel and requests the tab', () => {
  const { services, calls } = makeServices()
  const nav = createTriggerNav(services)
  assert.equal(nav.openGlobalPage(), true)
  assert.deepEqual(calls.selectPanel, [GLOBAL_PANEL_KEY])
  assert.equal(nav.takeGlobalTab(), 'calendar')
})

test('openSessionPanel opens directly when that session is already on screen', () => {
  const { services, calls } = makeServices({ mounted: 'sess-1' })
  const nav = createTriggerNav(services)
  assert.equal(nav.openSessionPanel('sess-1', { page: 'list', taskId: 't-1' }), true)
  assert.deepEqual(calls.openTab, [{
    kind: SESSION_PANEL_KIND,
    options: { params: { page: 'list', sessionId: 'sess-1', taskId: 't-1' }, revealIfOpened: true },
  }])
  assert.deepEqual(calls.selectPanel, [])
  assert.deepEqual(calls.openSession, [])
})

test('openSessionPanel falls back to invalid pages and ignores empty ids', () => {
  const { services, calls } = makeServices({ mounted: 'sess-1' })
  const nav = createTriggerNav(services)
  assert.equal(nav.openSessionPanel('', { page: 'list' }), false)
  assert.equal(nav.openSessionPanel('sess-1', { page: 'nope' }), true)
  assert.deepEqual(calls.openTab[0].options.params, { page: 'calendar', sessionId: 'sess-1' })
  assert.equal(SESSION_PAGES.includes('calendar'), true)
})

test('openSessionPanel on another session switches the workspace then retries', async () => {
  const { services, calls } = makeServices({ mounted: 'sess-2' })
  const nav = createTriggerNav(services)
  assert.equal(nav.openSessionPanel('sess-1'), true)
  assert.deepEqual(calls.selectPanel, [null])
  assert.deepEqual(calls.openSession, ['sess-1'])
  assert.equal(calls.openTab.length, 0)
  await new Promise((resolve) => setTimeout(resolve, 260))
  assert.equal(calls.openTab.length, 1)
  assert.deepEqual(calls.openTab[0].options.params, { page: 'calendar', sessionId: 'sess-1' })
})

test('openSessionPanel gives up when the workspace cannot switch', () => {
  const services = {
    layout: { selectPanel() {} },
    sidebarRight: { mounted: { getSnapshot: () => 'sess-2' } },
  }
  const nav = createTriggerNav(services)
  assert.equal(nav.openSessionPanel('sess-1'), false)
  assert.equal(nav.openSessionPanel('sess-1', {}), false)
  // A host without sidebarRight also fails instead of throwing.
  assert.equal(nav.openSessionPanel('sess-9'), false)
})

test('hideSessionPanels hides only this plugin kind in every listed session', () => {
  const { services, calls } = makeServices({
    tabs: {
      'sess-1': [
        { id: 'tab-a', kind: SESSION_PANEL_KIND },
        { id: 'tab-b', kind: 'other' },
      ],
      'sess-2': [{ id: 'tab-c', kind: SESSION_PANEL_KIND }],
    },
    byId: { 'sess-1': {}, 'sess-2': {} },
  })
  const nav = createTriggerNav(services)
  assert.equal(nav.hideSessionPanels(), 2)
  assert.deepEqual(calls.hide, ['tab-a', 'tab-c'])
  assert.equal(nav.hideSessionPanels(['sess-2']), 1)
  assert.deepEqual(calls.hide, ['tab-a', 'tab-c', 'tab-c'])
})

test('sessionIdsOf reads the sessions projection defensively', () => {
  assert.deepEqual(sessionIdsOf({ list: { getSnapshot: () => ({ byId: { a: {}, b: {} } }) } }), ['a', 'b'])
  assert.deepEqual(sessionIdsOf(null), [])
  assert.deepEqual(sessionIdsOf({ list: { getSnapshot: () => null } }), [])
})
