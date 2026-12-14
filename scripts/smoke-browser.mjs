#!/usr/bin/env node
/**
 * P8 browser-level smoke test (jsdom + React 19).
 *
 * This is a one-off acceptance script, not part of `npm test` (the archived
 * jsdom/React/esbuild packages live outside the repository and the Host never
 * needs them). It is intentionally dependency-optional: when the archived
 * packages are missing it prints `SKIP` and exits 0, so it can be wired into a
 * local acceptance pipeline without becoming a false failure.
 *
 * Steps:
 *   A. Load the built `lib/client.js` inside a `vm` context with a stubbed
 *      `window.__ModuleLoader__`, capture the registered factory, execute it
 *      with real `react` / `react/jsx-runtime` / `react-dom` from the archive,
 *      and assert the module id and `apply` / `inject` exports.
 *   B. Build a jsdom + fake client context (`slots`, `locale`, `remote`,
 *      `sidebarRight*`, optional `uiConversation` / `sessions` / `layout`),
 *      run `apply(ctx)`, assert every slot registration (sidebar panellist,
 *      keyed main page, task detail tab, P7 decorations, settings section),
 *      then dispose and assert every registration and the Remote table were
 *      released. A second pass without the optional UI packages checks the
 *      documented degradation path.
 *   C. Render with `react-dom/client` inside jsdom (effects included):
 *      - ManagerPage: all seven tabs (calendar/tasks/sessions/records/
 *        variables/pools/security);
 *      - Dashboard: ready / empty / loading / error;
 *      - TaskForm: all eight trigger-kind branches;
 *      - Records / Variables / Pools / Security: loading, empty and error
 *        variants;
 *      - SessionTriggerChip, SessionRowMark, SessionHoverCard,
 *        TriggerDeliveryChip, task detail tab and the settings section.
 *      Assertions are DOM text / aria / stable data attributes, not pixels.
 *
 * The render bundle is generated in a temporary directory (esbuild) and always
 * removed, including on failure. React/react-dom are bundled together with the
 * client sources so a single React instance is used; jsdom itself is required
 * from the archive at runtime.
 *
 * Usage:
 *   node scripts/smoke-browser.mjs
 *
 * Environment:
 *   DSH_TRIGGER_SMOKE_MODULES  node_modules directory with jsdom/react/
 *                              react-dom/esbuild (default: archived tools).
 */

import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

import { zh } from '../src/client/i18n/zh.js'
import { REMOTE_METHODS } from '../src/client/shared/remote.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MODULES_DIR = process.env.DSH_TRIGGER_SMOKE_MODULES
const REQUIRED = ['jsdom', 'react', 'react-dom', 'esbuild']

const startedAt = Date.now()

/* ------------------------------------------------------------ utilities */

function log(line = '') {
  process.stdout.write(`${line}\n`)
}

function elapsed() {
  return `${Date.now() - startedAt}ms`
}

function skip(reason) {
  log(`SKIP  browser smoke: ${reason}`)
  log('SKIP  (install jsdom + react + react-dom + esbuild, or set DSH_TRIGGER_SMOKE_MODULES)')
  process.exit(0)
}

function check(condition, message) {
  if (!condition) throw new Error(message)
}

function textOf(node) {
  return node === null || node === undefined ? '' : String(node.textContent ?? '')
}

function hasText(root, needle, message) {
  check(textOf(root).includes(needle), `${message} (missing ${JSON.stringify(needle)})`)
}

function fill(template, params) {
  if (params === undefined || params === null) return template
  return String(template).replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  )
}

function makeT(dictionary) {
  return (key, params) => {
    const template = dictionary[key]
    return typeof template === 'string' ? fill(template, params) : key
  }
}

const archivedRequire = createRequire(join(MODULES_DIR ?? ROOT, 'smoke-bootstrap.cjs'))

function resolveArchived(packageName) {
  try {
    return archivedRequire.resolve(`${packageName}/package.json`)
  } catch {
    return null
  }
}

const missing = REQUIRED.filter((name) => resolveArchived(name) === null)
if (missing.length > 0) skip(`missing archived packages: ${missing.join(', ')}`)

const clientBundlePath = join(ROOT, 'lib', 'client.js')
if (!existsSync(clientBundlePath)) {
  throw new Error(`lib/client.js is missing; run "npm run build:client" first (${clientBundlePath})`)
}

/* ------------------------------------------------- step A: module factory */

/**
 * Execute `lib/client.js` in a vm context whose `window.__ModuleLoader__`
 * captures the factory, then run the factory with the real React packages.
 *
 * @returns {{ id: string, exports: any, requires: string[] }}
 */
function loadClientModule() {
  const source = readFileSync(clientBundlePath, 'utf8')
  /** @type {{ id?: string, factory?: Function } | null} */
  let captured = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          captured = entry
        },
      },
    },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  }
  sandbox.globalThis = sandbox
  vm.runInNewContext(source, sandbox, { filename: 'lib/client.js', timeout: 10000 })
  check(captured !== null, 'lib/client.js did not call window.__ModuleLoader__.load')
  assert.equal(captured.id, 'dsh-trigger-task', 'module id')
  assert.equal(typeof captured.factory, 'function', 'factory is a function')

  const requires = []
  const exports = captured.factory((name) => {
    requires.push(name)
    if (name === 'react' || name === 'react/jsx-runtime' || name === 'react-dom') {
      return archivedRequire(name)
    }
    throw new Error(`unexpected external require: ${name}`)
  })
  assert.equal(typeof exports.apply, 'function', 'exports.apply')
  assert.equal(typeof exports.inject, 'object', 'exports.inject')
  return { id: captured.id, exports, requires }
}

/* ----------------------------------------------------- step B: fake ctx */

const REQUIRED_SLOTS = [
  'sidebar.panellist',
  'main',
  'sidebar.right.pane.tab',
  'conversation.input.left',
  'conversation.session.header.utilities',
  'sidebar.session.row.leading',
  'sidebar.session.row.hover',
  'conversation.chat.turnTail',
  'settings.section',
  'settings.section.icon',
]

/**
 * Build the fake client context used by `apply(ctx)`.
 *
 * @param {{ withOptionalServices?: boolean }} [options]
 */
function createFakeCtx(options = {}) {
  const withOptional = options.withOptionalServices !== false
  const state = {
    mountConfig: null,
    mounted: false,
    remoteDisposed: false,
    childDisposed: false,
    registrations: [],
    releases: { slots: 0, locale: 0, tabs: 0, events: 0 },
    tabDefinitions: [],
    eventDefinitions: [],
    openedTabs: [],
    hiddenTabs: [],
    switchedSessions: [],
    mountedSession: 'sess-1',
    listeners: new Map(),
    triggerCalls: [],
  }

  const locale = {
    bind: (namespace) => {
      const t = makeT(zh)
      return (key, params) => t(key, params)
    },
    register: () => {
      state.releases.locale += 1
      return () => {}
    },
    subscribe: () => () => {},
    getSnapshot: () => ({ active: 'zh' }),
  }

  const slots = {
    inject: (_name, factory) => factory(),
    register: (definition, component) => {
      const record = { definition, component }
      state.registrations.push(record)
      return () => {
        const index = state.registrations.indexOf(record)
        if (index !== -1) state.registrations.splice(index, 1)
        state.releases.slots += 1
      }
    },
  }

  const trigger = {}
  for (const method of REMOTE_METHODS) {
    trigger[method] = async () => {
      state.triggerCalls.push(method)
      return {}
    }
  }

  const services = withOptional
    ? {
        uiConversation: {
          events: {
            register: (definition) => {
              state.eventDefinitions.push(definition)
              return () => {}
            },
          },
        },
        sessions: { list: async () => ({ items: [] }) },
        layout: { selectPanel: () => {} },
        uiWorkspace: { openSession: (id) => state.switchedSessions.push(id) },
      }
    : {}

  const child = {
    locale,
    slots,
    remote: { trigger },
    sidebarRight: {
      mounted: { getSnapshot: () => state.mountedSession },
      openTab: (kind, payload) => state.openedTabs.push({ kind, payload }),
      hide: (tabId) => state.hiddenTabs.push(tabId),
      tabsIn: () => [],
    },
    sidebarRightTabs: {
      register: (definition) => {
        state.tabDefinitions.push(definition)
        state.releases.tabs += 1
        return () => {}
      },
    },
    get: (name) => (Object.prototype.hasOwnProperty.call(services, name) ? services[name] : null),
    on: (event, listener) => {
      state.listeners.set(event, listener)
      return () => state.listeners.delete(event)
    },
  }

  const ctx = {
    remote: {
      async $mount(config) {
        state.mountConfig = config
        state.mounted = true
        return () => {
          state.remoteDisposed = true
        }
      },
    },
    inject: (_services, callback) => {
      const fiber = Promise.resolve()
      // Cordis fibers are awaitable and disposable; `apply` does both.
      fiber.dispose = () => {
        state.childDisposed = true
      }
      callback(child)
      return fiber
    },
    get: (name) => (Object.prototype.hasOwnProperty.call(services, name) ? services[name] : null),
  }

  return { ctx, state, services }
}

/* ------------------------------------------- step C: jsdom render harness */

/**
 * Bundle the client entry points + archived React into one CJS file so that
 * react-dom and the components share a single React instance inside jsdom.
 *
 * @returns {{ dir: string, outfile: string }}
 */
function buildRenderBundle() {
  const esbuild = archivedRequire('esbuild')
  const dir = mkdtempSync(join(tmpdir(), 'dsh-trigger-smoke-'))
  const outfile = join(dir, 'render-bundle.cjs')
  const entry = join(dir, 'entry.jsx')
  const src = (relative) => JSON.stringify(join(ROOT, 'src', 'client', relative))
  const lines = [
    `export { ManagerPage } from ${src('manager/ManagerPage.jsx')}`,
    `export { CalendarPage } from ${src('calendar/CalendarPage.jsx')}`,
    `export { SessionTriggerPanel } from ${src('session/SessionTriggerPanel.jsx')}`,
    `export { TriggerConfigDialog } from ${src('tasks/TriggerConfigDialog.jsx')}`,
    `export { ActionEditorDialog } from ${src('tasks/ActionEditorDialog.jsx')}`,
    `export { FilterEditorDialog } from ${src('tasks/FilterEditorDialog.jsx')}`,
    `export { ComposerCalendarButton } from ${src('decorations/ComposerCalendarButton.jsx')}`,
    `export { TasksTab } from ${src('tasks/TasksTab.jsx')}`,
    `export { TaskForm } from ${src('tasks/TaskForm.jsx')}`,
    `export { TaskDetailTab, TaskDetailTitle } from ${src('tasks/TaskDetailTab.jsx')}`,
    `export { RecordsTab } from ${src('records/RecordsTab.jsx')}`,
    `export { VariablesTab } from ${src('variables/VariablesTab.jsx')}`,
    `export { PoolsTab } from ${src('pools/PoolsTab.jsx')}`,
    `export { SecurityTab } from ${src('security/SecurityTab.jsx')}`,
    `export { SessionTriggerChip } from ${src('decorations/SessionTriggerChip.jsx')}`,
    `export { SessionRowMark } from ${src('decorations/SessionRowMark.jsx')}`,
    `export { SessionHoverCard } from ${src('decorations/SessionHoverCard.jsx')}`,
    `export { TriggerDeliveryChip } from ${src('decorations/TriggerDeliveryChip.jsx')}`,
    `export { TriggerSettingsSection } from ${src('settings/SettingsSection.jsx')}`,
    `export { createTriggerStore } from ${src('shared/store.js')}`,
    `export { useCatalog } from ${src('shared/hooks.js')}`,
    `export { createSessionTaskCache } from ${src('decorations/session-cache.js')}`,
    `export { createFakeRemote, FAKE_METHODS } from ${src('shared/fake-remote.js')}`,
    `export { createTriggerRemote } from ${src('shared/remote.js')}`,
    `export { FIXED_NOW, SESSION_A, SESSION_B, DASHBOARD, HISTORY_RECORDS, VARIABLES, POOLS, SECURITY, RUNTIME_INFO } from ${src('shared/fixtures.js')}`,
    `export { zh } from ${src('i18n/zh.js')}`,
    `export { en } from ${src('i18n/en.js')}`,
    `export { TRIGGER_TYPES } from ${src('tasks/model.js')}`,
    `export { act, createElement } from 'react'`,
    `export { createRoot } from 'react-dom/client'`,
  ]
  writeFileSync(entry, `${lines.join('\n')}\n`, 'utf8')
  try {
    esbuild.buildSync({
      entryPoints: [entry],
      outfile,
      bundle: true,
      format: 'cjs',
      platform: 'browser',
      target: 'es2022',
      jsx: 'automatic',
      nodePaths: MODULES_DIR === undefined ? [] : [MODULES_DIR],
      define: { 'process.env.NODE_ENV': '"development"' },
      legalComments: 'none',
      logLevel: 'silent',
    })
  } catch (error) {
    rmSync(dir, { recursive: true, force: true })
    throw error
  }
  return { dir, outfile }
}

function installDomGlobals(dom) {
  const { window } = dom
  const copy = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'HTMLSelectElement',
    'HTMLInputElement',
    'HTMLTextAreaElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
    'getComputedStyle',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'localStorage',
  ]
  for (const key of copy) {
    if (window[key] === undefined) continue
    try {
      globalThis[key] = window[key]
    } catch {
      // Node 21+ exposes some globals (navigator) as getters; redefine instead.
      Object.defineProperty(globalThis, key, {
        value: window[key],
        configurable: true,
        writable: true,
      })
    }
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
}

async function main() {
  log(`P8 browser smoke (jsdom ${archivedRequire('jsdom/package.json').version}, `
    + `react ${archivedRequire('react/package.json').version}, `
    + `esbuild ${archivedRequire('esbuild/package.json').version})`)

  /* ---------- A ---------- */
  const module = loadClientModule()
  assert.deepEqual(
    [...module.exports.inject].sort(),
    ['layout', 'locale', 'remote', 'sessions', 'sidebarRight', 'sidebarRightTabs', 'slots', 'uiConversation', 'uiWorkspace'],
    'inject list',
  )
  log(`PASS  A  module factory: id=${module.id} apply()+inject(${module.exports.inject.length})`)

  /* ---------- B ---------- */
  {
    const { ctx, state, services } = createFakeCtx()
    const disposer = await module.exports.apply(ctx)
    assert.equal(typeof disposer, 'function', 'apply returns a disposer')
    assert.equal(state.mounted, true, 'remote.$mount called')
    assert.equal(state.mountConfig.package, 'dsh-trigger-task', 'remote package')
    assert.equal(state.mountConfig.descriptors.length, 24, 'remote descriptor count')
    assert.deepEqual(
      state.registrations.map((entry) => entry.definition.name).sort(),
      [...REQUIRED_SLOTS].sort(),
      'registered slot seats',
    )
    const byName = new Map(state.registrations.map((entry) => [entry.definition.name, entry.definition]))
    assert.equal(byName.get('sidebar.panellist').id, 'triggers', 'panel id')
    assert.equal(byName.get('main').key, 'triggers', 'main key')
    assert.equal(byName.get('sidebar.right.pane.tab').key, 'trigger-session', 'session panel tab key')
    assert.equal(state.tabDefinitions.length, 1, 'one right-sidebar tab definition')
    assert.equal(state.tabDefinitions[0].id, 'trigger-session', 'tab definition id')
    assert.equal(state.eventDefinitions.length, 2, 'two chat event definitions')
    assert.equal(typeof services.uiConversation.events.register, 'function', 'conversation events used')

    const detailEntry = state.registrations.find((entry) => entry.definition.name === 'main')
    const detailProps = detailEntry.definition.inject()
    assert.equal(typeof detailProps.store.refreshNow, 'function', 'main injects the store')
    assert.equal(typeof detailProps.onHideSessionPanels, 'function', 'main injects hideSessionPanels')
    assert.equal(typeof detailProps.pageNav.takeGlobalTab, 'function', 'main injects pageNav')
    assert.equal(
      detailProps.store.isActive(),
      true,
      'apply starts the store (decorations must not depend on the manager page)',
    )
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50))
    for (const method of ['dashboard', 'catalogSessions']) {
      assert.ok(
        state.triggerCalls.includes(method),
        `store loads remote.${method} right after apply (decorations need data)`,
      )
    }
    // v1.2 refresh policy: no automatic changes polling in the app.
    assert.equal(
      state.triggerCalls.includes('changes'),
      false,
      'apply does not poll changes (refresh happens on entry/write/manual)',
    )
    assert.equal(detailProps.pageNav.openSessionPanel('sess-1', { page: 'list', taskId: 'task-x' }), true, 'openSessionPanel succeeds')
    assert.equal(state.openedTabs.length, 1, 'openSessionPanel opens one right-sidebar tab')
    // Cross-realm objects (apply runs inside the vm context) compare by value.
    assert.equal(
      JSON.stringify(state.openedTabs[0]),
      JSON.stringify({ kind: 'trigger-session', payload: { params: { page: 'list', sessionId: 'sess-1', taskId: 'task-x' }, revealIfOpened: true } }),
      'openSessionPanel payload',
    )
    assert.equal(detailProps.pageNav.openGlobalPage('calendar'), true, 'openGlobalPage succeeds')
    assert.equal(detailProps.pageNav.takeGlobalTab(), 'calendar', 'global page tab request queued')

    await disposer()
    assert.equal(state.registrations.length, 0, 'all slot registrations released')
    assert.equal(state.remoteDisposed, true, 'remote table disposed')
    assert.equal(state.childDisposed, true, 'child fiber disposed')
    assert.equal(state.releases.slots, REQUIRED_SLOTS.length, 'every slot disposer ran')
    assert.ok(state.releases.locale >= 2, 'locale dictionaries released')
    assert.ok(state.releases.tabs >= 1, 'right-sidebar tab released')
    // dispose is idempotent (unload hook may fire twice)
    await disposer()
    log(`PASS  B  apply/dispose full profile: ${REQUIRED_SLOTS.length} slots, `
      + `${state.tabDefinitions.length} sidebar tab, ${state.eventDefinitions.length} chat definitions`)
  }
  {
    const { ctx, state } = createFakeCtx({ withOptionalServices: false })
    const disposer = await module.exports.apply(ctx)
    const names = state.registrations.map((entry) => entry.definition.name).sort()
    assert.deepEqual(
      names,
      ['main', 'settings.section', 'settings.section.icon', 'sidebar.panellist', 'sidebar.right.pane.tab'].sort(),
      'degraded profile keeps manager/session-panel/settings/panel only',
    )
    assert.equal(state.eventDefinitions.length, 0, 'no chat definitions without uiConversation')
    await disposer()
    assert.equal(state.registrations.length, 0, 'degraded profile releases all slots')
    log('PASS  B  apply/dispose without uiConversation/sessions/layout (decorations skipped)')
  }

  /* ---------- C ---------- */
  const { dir, outfile } = buildRenderBundle()
  const originalError = console.error
  const consoleErrors = []
  // Everything below runs inside this try so the temporary render directory is
  // removed even when jsdom construction, the bundle import, or the pre-render
  // setup throws (the `finally` at the end of C owns the cleanup).
  try {
    /** @type {any} */
    let imported
    /** @type {any} */
    let dom
    const jsdom = archivedRequire('jsdom')
    dom = new jsdom.JSDOM('<!doctype html><html><body></body></html>', {
      url: 'https://dsh.invalid/',
      pretendToBeVisual: true,
    })
    installDomGlobals(dom)
    imported = await import(pathToFileURL(outfile).href)
    const B = imported.default ?? imported
  const { act, createElement: h, createRoot } = B
  const t = makeT(B.zh)
  const { window } = dom

  // Set by C1: the store started by ManagerPage and left running on unmount.
  // C5 decorations reuse it instead of calling store.start() by hand.
  /** @type {any} */
  let pluginStore = null
  /** @type {any} */
  let pluginRemote = null

  console.error = (...args) => {
    consoleErrors.push(args.map(String).join(' '))
    originalError(...args)
  }

  async function settle(rounds = 3) {
    for (let index = 0; index < rounds; index += 1) {
      await act(async () => {
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 12))
      })
    }
  }

  async function mount(element) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(element)
    })
    await settle()
    return {
      container,
      root,
      async unmount() {
        await act(async () => {
          root.unmount()
        })
        container.remove()
      },
    }
  }

  async function click(element) {
    await act(async () => {
      element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })
  }

  async function inputValue(input, value) {
    const tag = input.tagName
    const prototype = tag === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set
    await act(async () => {
      setter.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
    await settle(1)
  }

  async function selectValue(select, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
    await act(async () => {
      setter.call(select, value)
      select.dispatchEvent(new window.Event('change', { bubbles: true }))
    })
    await settle(1)
  }

  /**
   * Wrap a fake remote so one method fails or never resolves.
   *
   * @param {any} base
   * @param {string} method
   * @param {'pending' | 'error'} mode
   */
  function breakMethod(base, method, mode) {
    const wrapped = { ...base }
    wrapped[method] = mode === 'pending'
      ? () => new Promise(() => {})
      : async () => {
          throw { code: 'trigger/internal-error', message: 'smoke failure', isDSHRemoteError: true }
        }
    return wrapped
  }

  const snapshotFor = (overrides = {}) => ({
    status: 'ready',
    scope: 'global',
    sessionId: null,
    revision: 0,
    error: null,
    pollError: null,
    consecutiveErrors: 0,
    dashboard: null,
    ...overrides,
  })

    /* ---- ManagerPage: seven global tabs (P9 + 0.3.3 sessions) ---- */
    {
      const remote = B.createFakeRemote()
      const store = B.createTriggerStore({ remote, now: () => B.FIXED_NOW, visibility: null })
      pluginRemote = remote
      pluginStore = store
      let hiddenPanels = 0
      const pageNav = {
        takeGlobalTab: () => null,
        subscribe: () => () => {},
        getSnapshot: () => null,
      }
      const handle = await mount(h(B.ManagerPage, {
        store,
        remote,
        t,
        locale: 'zh',
        pageNav,
        onHideSessionPanels: () => {
          hiddenPanels += 1
        },
      }))
      try {
        hasText(handle.container, t('manager.title'), 'manager title')
        const tabs = [...handle.container.querySelectorAll('[role="tab"]')]
        check(tabs.length === 7, `seven manager tabs (got ${tabs.length})`)
        check(handle.container.querySelector('.dsh-trigger-calendar-page') !== null, 'default tab is the calendar page')
        hasText(handle.container, t('scope.globalFixed'), 'fixed global scope chip')
        check(handle.container.querySelector('.dsh-trigger-scope-btn') === null, 'scope switch buttons are gone')
        check(hiddenPanels === 1, 'manager mount hides the session panel (mutual exclusion)')

        const expectations = [
          ['tabs.tasks', '.dsh-trigger-tasks', 'Morning report'],
          ['tabs.sessions', '.dsh-trigger-sessions-tab', t('sessions.unknown')],
          ['tabs.records', '.dsh-trigger-records', 'Morning report'],
          ['tabs.variables', '.dsh-trigger-variables', 'counter'],
          ['tabs.pools', '.dsh-trigger-pools', 'snippets'],
          ['tabs.security', '.dsh-trigger-security', t('security.shellTitle')],
        ]
        for (const [labelKey, selector, needle] of expectations) {
          const label = t(labelKey)
          const button = tabs.find((tab) => textOf(tab).includes(label))
          check(button !== undefined, `tab button ${labelKey}`)
          await click(button)
          await settle()
          check(handle.container.querySelector(selector) !== null, `${labelKey} panel rendered (${selector})`)
          hasText(handle.container, needle, `${labelKey} data loaded`)
          check(
            handle.container.querySelector('[role="alert"]') === null,
            `${labelKey} renders without an error bar`,
          )
        }
      } finally {
        await handle.unmount()
      }
      check(
        store.isActive(),
        'ManagerPage unmount leaves the plugin-owned store running (decorations stay live)',
      )
      log('PASS  C1 ManagerPage: 7 tabs (calendar/tasks/sessions/records/variables/pools/security)')
    }

    /* ---- CalendarPage: ready / empty / loading / error (P9) ---- */
    {
      const store = { setRange() {}, refreshNow() {}, start() {}, stop() {} }
      const emptyDashboard = {
        occurrences: [],
        delays: [],
        nextRuns: [],
        stats: { total: 0, active: 0, paused: 0, executedToday: 0, executedTotal: 0, byTriggerType: {}, sessions: 0 },
      }
      const cases = [
        ['ready', B.createFakeRemote(), { dashboard: B.DASHBOARD }, t('calendar.delaySection')],
        ['empty', B.createFakeRemote({ empty: true }), { dashboard: emptyDashboard }, t('calendar.dayEmpty')],
        ['loading', B.createFakeRemote(), { dashboard: null, status: 'idle' }, t('loading.dashboard')],
        ['error', B.createFakeRemote(), { dashboard: null, status: 'error', error: { code: 'trigger/internal-error', message: 'smoke' } }, t('common.retry')],
      ]
      for (const [name, remote, snapshot, needle] of cases) {
        const handle = await mount(h(B.CalendarPage, {
          store,
          remote,
          snapshot: snapshotFor(snapshot),
          t,
          locale: 'zh',
          scopeKind: 'global',
          sessionId: null,
        }))
        try {
          hasText(handle.container, needle, `calendar ${name} state`)
          check(handle.container.querySelector('[role="dialog"]') === null, `calendar ${name} has no day dialog`)
          if (name === 'ready') {
            check(handle.container.querySelector('.dsh-trigger-cal-cell.is-today') !== null, 'today cell is marked')
            check(handle.container.querySelector('.dsh-trigger-cal-cell.is-selected') !== null, 'selected day cell is marked')
          }
        } finally {
          await handle.unmount()
        }
      }
      log('PASS  C2 CalendarPage: ready / empty / loading / error')
    }

    /* ---- TaskForm: eight trigger kinds ---- */
    {
      const remote = B.createFakeRemote()
      const handle = await mount(h(B.TaskForm, {
        mode: 'create',
        scope: 'global',
        sessionId: null,
        remote,
        store: null,
        t,
        onClose: () => {},
      }))
      try {
        const select = handle.container.querySelector('select')
        check(select !== null, 'trigger type select exists')
        check(select.value === 'after', `default trigger kind is "after" (got ${select.value})`)

        // Required per-branch fields (not just the option label): each trigger
        // kind must materialise the inputs the wire spec needs.
        const branchFields = {
          at: ['field.at', 'field.atMode'],
          after: ['field.afterDelayMs'],
          periodic: ['field.intervalMs'],
          random: ['field.intervalMs', 'field.randomKind'],
          cron: ['field.expression'],
          event: ['field.events'],
          variable: ['field.variableName'],
          shell: ['field.command'],
          web: ['field.url'],
        }
        for (const type of B.TRIGGER_TYPES) {
          await selectValue(select, type)
          check(select.value === type, `select value switched to ${type}`)
          check(
            handle.container.querySelector('.dsh-trigger-dialog') !== null,
            `TaskForm still mounted for ${type}`,
          )
          let body = textOf(handle.container)
          check(body.includes(t(`triggerType.${type}`)), `${type} label present`)
          check(Array.isArray(branchFields[type]), `${type} has a field expectation`)
          for (const key of branchFields[type]) {
            check(body.includes(t(key)), `${type} renders ${key} (${JSON.stringify(t(key))})`)
          }
          if (type === 'at') {
            const segment = [...handle.container.querySelectorAll('.dsh-trigger-seg-btn')]
            const relative = segment.find((button) => textOf(button).includes(t('field.atRelative')))
            check(relative !== undefined, 'at: absolute/relative switch exists')
            await click(relative)
            await settle(1)
            body = textOf(handle.container)
            check(body.includes(t('field.relativeMs')), 'at: relative mode renders relativeMs')
            check(relative.getAttribute('aria-pressed') === 'true', 'at: relative mode is pressed')
            const absolute = [...handle.container.querySelectorAll('.dsh-trigger-seg-btn')]
              .find((button) => textOf(button).includes(t('field.atAbsolute')))
            check(absolute !== undefined, 'at: absolute button exists')
            await click(absolute)
            await settle(1)
            check(textOf(handle.container).includes(t('field.at')), 'at: absolute mode renders the at field')
          }
        }
        check(B.TRIGGER_TYPES.length === 8, 'eight trigger kinds in the model')

        // Task-level "listening events" was removed from More options: only the
        // event trigger owns an events field (`field.events`). The misleading
        // field and its locale keys must be gone.
        for (const key of ['form.events', 'form.eventsHint', 'form.eventsPlaceholder']) {
          check(!(key in B.zh), `${key} removed from zh`)
          check(!(key in B.en), `${key} removed from en`)
        }
        await selectValue(select, 'event')
        check(
          handle.container.querySelector('textarea[id$="-events"]') !== null,
          'event trigger keeps its own events field',
        )
        await selectValue(select, 'after')
        const moreButton = [...handle.container.querySelectorAll('button')]
          .find((button) => textOf(button).includes(t('form.more')))
        check(moreButton !== undefined, 'More options button exists')
        await click(moreButton)
        await settle(1)
        const optionalSection = handle.container.querySelector('.dsh-trigger-form-optional')
        check(optionalSection !== null, 'More options expanded')
        check(
          optionalSection.querySelector('textarea[id$="-events"]') === null,
          'task-level events field is not rendered in More options',
        )
        check(
          !textOf(optionalSection).includes(t('form.events')),
          'task-level events label is absent from More options',
        )
        // Delivery framing switch: default on, uncheckable, with helper copy.
        const hintLabels = [...optionalSection.querySelectorAll('label.dsh-trigger-checkbox')]
        const hintLabel = hintLabels.find((label) => textOf(label).includes(t('form.deliveryHint')))
        check(hintLabel !== undefined, 'delivery hint checkbox exists in More options')
        const hintInput = hintLabel.querySelector('input[type="checkbox"]')
        check(hintInput.checked === true, 'delivery hint defaults to on')
        hasText(optionalSection, t('form.deliveryHintHint'), 'delivery hint helper text')
        await click(hintLabel)
        await settle(1)
        check(hintInput.checked === false, 'delivery hint checkbox can be turned off')

        // Empty actions must block submission (UI-only rule; Host still accepts
        // an empty actions array). Submitting reveals the actions editor.
        const formElement = handle.container.querySelector('form.dsh-trigger-form')
        check(formElement !== null, 'TaskForm form element exists')
        await act(async () => {
          formElement.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
        })
        await settle()
        hasText(handle.container, t('validation.actionsRequired'), 'empty actions block create')
        check(
          remote.calls.filter((call) => call.method === 'createTask').length === 0,
          'blocked submit never calls createTask',
        )
      } finally {
        await handle.unmount()
      }
      log(`PASS  C3 TaskForm: ${B.TRIGGER_TYPES.length} trigger kinds + no task-level events + actions required`)
    }

    /* ---- TasksTab: write-triggered refreshEpoch reloads the catalog at once ---- */
    {
      let items = [{
        taskId: 'task-old-0001',
        name: 'Old task',
        triggerType: 'after',
        available: true,
        sessionId: null,
        nextAt: null,
        version: 1,
        state: {},
      }]
      const remote = B.createFakeRemote()
      let catalogReads = 0
      remote.catalog = async () => {
        catalogReads += 1
        return { items: items.map((item) => ({ ...item })) }
      }
      const store = B.createTriggerStore({ remote, now: () => B.FIXED_NOW, visibility: null })
      store.start()

      function LiveTasksTab() {
        const snapshot = B.useCatalog(store)
        return h(B.TasksTab, { store, remote, snapshot, t, locale: 'zh', sessionId: null })
      }

      const handle = await mount(h(LiveTasksTab))
      try {
        hasText(handle.container, 'Old task', 'initial catalog row')
        const readsBefore = catalogReads
        items = [...items, {
          taskId: 'task-new-0002',
          name: 'New task',
          triggerType: 'after',
          available: true,
          sessionId: null,
          nextAt: null,
          version: 1,
          state: {},
        }]
        const epochBefore = store.getSnapshot().refreshEpoch
        await act(async () => {
          store.refreshNow()
          await new Promise((resolvePromise) => setTimeout(resolvePromise, 0))
        })
        await settle()
        check(store.getSnapshot().refreshEpoch === epochBefore + 1, 'refreshNow bumps refreshEpoch')
        check(catalogReads > readsBefore, 'tasks catalog re-read after refreshNow')
        hasText(handle.container, 'New task', 'created task appears without waiting for the 2s poll')
      } finally {
        await handle.unmount()
        store.dispose()
      }
      log('PASS  C3b TasksTab: write-triggered refreshEpoch reloads the catalog immediately')
    }

    /* ---- Records / Variables / Pools / Security: loading, empty, error ---- */
    {
      const tabs = [
        {
          name: 'Records',
          component: B.RecordsTab,
          props: (remote) => ({ remote, snapshot: snapshotFor(), t, locale: 'zh' }),
          method: 'history',
          emptyNeedle: t('history.emptyTitle'),
          errorNeedle: t('common.retry'),
        },
        {
          name: 'Variables',
          component: B.VariablesTab,
          props: (remote) => ({ remote, snapshot: snapshotFor(), t }),
          method: 'variables',
          emptyNeedle: t('variables.emptyTitle'),
          errorNeedle: t('common.retry'),
        },
        {
          name: 'Pools',
          component: B.PoolsTab,
          props: (remote) => ({ remote, t }),
          method: 'pools',
          emptyNeedle: t('pools.emptyTitle'),
          errorNeedle: t('common.retry'),
        },
        {
          name: 'Security',
          component: B.SecurityTab,
          props: (remote) => ({ remote, t }),
          method: 'security',
          emptyNeedle: t('security.shellTitle'),
          errorNeedle: t('common.retry'),
        },
      ]
      for (const tab of tabs) {
        const variants = [
          ['loading', breakMethod(B.createFakeRemote(), tab.method, 'pending'), tab.name === 'Security' ? t('security.loading') : (tab.name === 'Pools' ? t('pools.loading') : (tab.name === 'Variables' ? t('variables.loading') : t('history.loading')))],
          ['empty', B.createFakeRemote({ empty: true }), tab.emptyNeedle],
          ['error', breakMethod(B.createFakeRemote(), tab.method, 'error'), tab.errorNeedle],
          ['ready', B.createFakeRemote(), null],
        ]
        for (const [state, remote, needle] of variants) {
          const handle = await mount(h(tab.component, tab.props(remote)))
          try {
            if (needle !== null) hasText(handle.container, needle, `${tab.name} ${state}`)
            if (state === 'error') {
              check(handle.container.querySelector('[role="alert"]') !== null, `${tab.name} error is aria-live/alert`)
            }
            if (state === 'ready' && tab.name === 'Security') {
              check(
                handle.container.querySelector('.dsh-trigger-security') !== null,
                'Security ready renders the editor',
              )
            }
            if (state === 'ready' && tab.name === 'Records') {
              // P10b #20: filters carry visible labels so an auto-applied task
              // filter (from 「触发记录」) is obviously a filter.
              for (const key of ['records.filter.task', 'records.filter.result', 'records.filter.time']) {
                hasText(handle.container, t(key), `Records filter label ${key}`)
              }
            }
          } finally {
            await handle.unmount()
          }
        }
      }
      log('PASS  C4 Records/Variables/Pools/Security: loading + empty + error + ready')
    }

    /* ---- C4b Records one-shot task filter: unknown/deleted task label ---- */
    {
      const remote = B.createFakeRemote()
      const handle = await mount(h(B.RecordsTab, {
        remote,
        snapshot: snapshotFor(),
        t,
        locale: 'zh',
        initialTaskId: '962c7e14-0000-0000-0000-000000000000',
      }))
      try {
        hasText(
          handle.container,
          t('records.filter.unknownTask', { id: '962c7e14' }),
          'deleted task filter is labelled instead of a bare id',
        )
      } finally {
        await handle.unmount()
      }
      log('PASS  C4b RecordsTaskFilter: deleted task filter is explained')
    }

    /* ---- shared store for the P7 decorations ----
     * Reuse the store left running by the unmounted ManagerPage: decorations
     * must work with no manager page open. No manual store.start() here.
     */
    check(pluginStore !== null && pluginRemote !== null, 'plugin store captured from C1')
    const decorationRemote = pluginRemote
    const decorationStore = pluginStore
    await settle()

    try {
      /* ---- SessionTriggerChip / SessionRowMark / SessionHoverCard ---- */
      {
        const cache = B.createSessionTaskCache({ remote: decorationRemote, now: () => B.FIXED_NOW })
        const opened = []
        const chip = await mount(h(B.SessionTriggerChip, {
          sessionId: B.SESSION_A,
          store: decorationStore,
          t,
          open: (id) => opened.push(id),
        }))
        try {
          const button = chip.container.querySelector('[data-trigger-session-chip]')
          check(button !== null, 'session chip rendered')
          hasText(button, t('decorations.chipNoNext', { count: 2 }).split(' ')[0], 'session chip count')
          await click(button)
          check(opened.length === 1 && opened[0] === B.SESSION_A, 'chip click opens the session scope')
        } finally {
          await chip.unmount()
        }

        const mark = await mount(h(B.SessionRowMark, {
          sessionId: B.SESSION_A,
          store: decorationStore,
          t,
        }))
        try {
          const node = mark.container.querySelector('[data-trigger-session-mark]')
          check(node !== null, 'session row mark rendered')
          check(node.getAttribute('aria-label') === t('decorations.markTitle', { count: 2 }), 'row mark aria-label')
        } finally {
          await mark.unmount()
        }

        const hover = await mount(h(B.SessionHoverCard, {
          sessionId: B.SESSION_A,
          store: decorationStore,
          cache,
          t,
          openTaskDetail: () => true,
        }))
        try {
          check(hover.container.querySelector('[data-trigger-session-hover]') !== null, 'hover card rendered')
          hasText(hover.container, t('decorations.hoverTitle'), 'hover card title')
          hasText(hover.container, 'Morning report', 'hover card task names')
        } finally {
          await hover.unmount()
          cache.dispose()
        }
        // v1.2: the session entry stays discoverable without tasks and before
        // the catalog snapshot lists a freshly created session.
        const emptyChip = await mount(h(B.SessionTriggerChip, {
          sessionId: 'sess-none-0000',
          store: decorationStore,
          t,
          open: () => {},
        }))
        try {
          check(
            emptyChip.container.querySelector('[data-trigger-session-chip]') !== null,
            'session chip rendered without tasks',
          )
          hasText(emptyChip.container, t('decorations.chipIdle'), 'session chip idle label')
        } finally {
          await emptyChip.unmount()
        }
        // A missing session id still renders nothing.
        const noSessionChip = await mount(h(B.SessionTriggerChip, {
          sessionId: null,
          store: decorationStore,
          t,
        }))
        try {
          check(
            noSessionChip.container.querySelector('[data-trigger-session-chip]') === null,
            'session chip hidden without a resolved session id',
          )
        } finally {
          await noSessionChip.unmount()
        }

        const emptyMark = await mount(h(B.SessionRowMark, {
          sessionId: 'sess-none-0000',
          store: decorationStore,
          t,
        }))
        try {
          check(
            emptyMark.container.querySelector('[data-trigger-session-mark]') === null,
            'session row mark hidden without active tasks',
          )
        } finally {
          await emptyMark.unmount()
        }

        const emptyCache = B.createSessionTaskCache({ remote: decorationRemote, now: () => B.FIXED_NOW })
        const emptyHover = await mount(h(B.SessionHoverCard, {
          sessionId: 'sess-none-0000',
          store: decorationStore,
          cache: emptyCache,
          t,
          openTaskDetail: () => true,
        }))
        try {
          check(
            emptyHover.container.querySelector('[data-trigger-session-hover]') === null,
            'hover card hidden without active tasks',
          )
        } finally {
          await emptyHover.unmount()
          emptyCache.dispose()
        }

        // Loading / error states of the on-demand hover cache.
        const pendingRemote = { ...decorationRemote, catalog: () => new Promise(() => {}) }
        const loadingCache = B.createSessionTaskCache({ remote: pendingRemote, now: () => B.FIXED_NOW })
        const loadingHover = await mount(h(B.SessionHoverCard, {
          sessionId: B.SESSION_A,
          store: decorationStore,
          cache: loadingCache,
          t,
          openTaskDetail: () => true,
        }))
        try {
          hasText(loadingHover.container, t('decorations.hoverLoading'), 'hover loading state')
        } finally {
          await loadingHover.unmount()
          loadingCache.dispose()
        }

        const failedRemote = B.createFakeRemote()
        failedRemote.catalog = async () => {
          throw { code: 'trigger/internal-error', message: 'smoke failure', isDSHRemoteError: true }
        }
        const failedCache = B.createSessionTaskCache({ remote: failedRemote, now: () => B.FIXED_NOW })
        const failedHover = await mount(h(B.SessionHoverCard, {
          sessionId: B.SESSION_A,
          store: decorationStore,
          cache: failedCache,
          t,
          openTaskDetail: () => true,
        }))
        try {
          check(
            failedHover.container.querySelector('[role="alert"]') !== null,
            'hover error uses role=alert',
          )
          hasText(failedHover.container, t('decorations.hoverError'), 'hover error state')
        } finally {
          await failedHover.unmount()
          failedCache.dispose()
        }

        log('PASS  C5 SessionTriggerChip / SessionRowMark / SessionHoverCard (active + empty + loading + error)')
      }

      /* ---- TriggerDeliveryChip ---- */
      {
        const source = {
          kind: 'trigger',
          taskId: 'task-aaaaaaaa-1111',
          taskName: 'Morning report',
          triggerType: 'cron',
          firedAt: B.FIXED_NOW - 60_000,
          isDelayWake: false,
        }
        const turn = { data: { get: (key) => (key === 'trigger-delivery' ? { source } : null) } }
        const handle = await mount(h(B.TriggerDeliveryChip, { turn, t, localeService: null }))
        try {
          check(handle.container.querySelector('[data-trigger-turn-tail]') !== null, 'chat turn-tail chip rendered')
          hasText(handle.container, 'Morning report', 'chat chip names the task')
        } finally {
          await handle.unmount()
        }
        log('PASS  C6 TriggerDeliveryChip (chat turn tail)')
      }

      /* ---- task detail tab ---- */
      {
        const remote = B.createFakeRemote()
        const store = B.createTriggerStore({ remote, now: () => B.FIXED_NOW, visibility: null })
        const tabInfo = {
          tab: {
            navigation: { params: { scope: 'global', sessionId: null, taskId: 'task-aaaaaaaa-1111' } },
            actions: { close: () => {} },
          },
        }
        const handle = await mount(h(B.TaskDetailTab, {
          store,
          remote,
          t,
          useTabInfo: () => tabInfo,
        }))
        try {
          check(handle.container.querySelector('.dsh-trigger-detail') !== null, 'detail tab rendered')
          hasText(handle.container, 'Morning report', 'detail tab task name')
          hasText(handle.container, t('detail.state'), 'detail tab state section')
        } finally {
          await handle.unmount()
        }
        const title = await mount(h(B.TaskDetailTitle, { t }))
        try {
          hasText(title.container, t('detail.title'), 'detail tab title seat')
        } finally {
          await title.unmount()
          store.dispose()
        }
        log('PASS  C7 task detail tab + title seat (global task)')
      }

      /* ---- settings section ---- */
      {
        const remote = B.createFakeRemote()
        const localeService = { subscribe: () => () => {}, getSnapshot: () => ({ active: 'zh' }) }
        const handle = await mount(h(B.TriggerSettingsSection, { remote, t, localeService }))
        try {
          hasText(handle.container, t('settings.title'), 'settings title')
          hasText(handle.container, B.RUNTIME_INFO.version, 'settings runtime version')
          check(handle.container.querySelector('[data-trigger-settings]') !== null, 'settings section root')
        } finally {
          await handle.unmount()
        }
        log('PASS  C8 settings section (runtime info, read-only)')
      }
    } finally {
      decorationStore.dispose()
    }

    /* ---- C9 SessionTriggerPanel: four pages, default calendar, global jump ---- */
    {
      const remote = B.createFakeRemote()
      let openedGlobal = 0
      const handle = await mount(h(B.SessionTriggerPanel, {
        remote,
        t,
        locale: 'zh',
        sessionId: B.SESSION_A,
        sessionLabel: 'Alpha',
        onOpenGlobal: () => {
          openedGlobal += 1
        },
      }))
      try {
        const root = handle.container.querySelector('[data-trigger-session-panel]')
        check(root !== null, 'session panel root rendered')
        hasText(handle.container, 'Alpha', 'session panel shows the readable session name')
        check(!textOf(handle.container).includes(B.SESSION_A), 'session panel hides the raw session id')
        const tabs = [...handle.container.querySelectorAll('[role="tab"]')]
        check(tabs.length === 4, `session panel has four pages (got ${tabs.length})`)
        check(handle.container.querySelector('.dsh-trigger-calendar-page') !== null, 'default page is the calendar')
        const globalButton = [...handle.container.querySelectorAll('button')]
          .find((button) => textOf(button).includes(t('sessionPanel.openGlobal')))
        check(globalButton !== undefined, 'global triggers button exists')
        await click(globalButton)
        await settle(1)
        check(openedGlobal === 1, 'global triggers button opens the global page')
        const listButton = tabs.find((tab) => textOf(tab).includes(t('sessionPanel.page.list')))
        check(listButton !== undefined, 'list page tab exists')
        await click(listButton)
        await settle()
        check(handle.container.querySelector('.dsh-trigger-tasks') !== null, 'list page renders the shared list view')
        // Unified create placement: session toolbar owns "New task"; the inner
        // list toolbar no longer duplicates it.
        const listToolbarText = textOf(handle.container.querySelector('.dsh-trigger-session-toolbar'))
        check(listToolbarText.includes(t('tasks.new')), 'list page create button lives in the session toolbar')
        const innerListCreate = [...handle.container.querySelectorAll('.dsh-trigger-tasks .dsh-trigger-toolbar button')]
          .filter((button) => textOf(button).includes(t('tasks.new')))
        check(innerListCreate.length === 0, 'list toolbar no longer renders its own create button')
        const varsButton = tabs.find((tab) => textOf(tab).includes(t('sessionPanel.page.variables')))
        check(varsButton !== undefined, 'variables page tab exists')
        await click(varsButton)
        await settle()
        const varsToolbarText = textOf(handle.container.querySelector('.dsh-trigger-session-toolbar'))
        check(varsToolbarText.includes(t('variables.new')), 'variables page create button lives in the session toolbar')
      } finally {
        await handle.unmount()
      }
      log('PASS  C9 SessionTriggerPanel: 4 pages + default calendar + global jump')
    }

    /* ---- C10 TriggerConfigDialog: create mode fields and placeholders ---- */
    {
      const remote = B.createFakeRemote()
      const handle = await mount(h(B.TriggerConfigDialog, {
        mode: 'create',
        scope: 'global',
        sessionId: null,
        sessionLabel: null,
        taskId: null,
        remote,
        store: null,
        t,
        onClose: () => {},
      }))
      try {
        const dialog = handle.container.querySelector('[role="dialog"]')
        check(dialog !== null, 'config dialog rendered')
        hasText(handle.container, t('config.name'), 'name field')
        hasText(handle.container, t('config.triggerType'), 'trigger type field')
        hasText(handle.container, t('config.filter'), 'filter field')
        hasText(handle.container, t('config.delay'), 'delay field')
        hasText(handle.container, t('config.actions'), 'actions field')
        // #4: title bar is title + scope subtitle only; the task name lives in
        // the name input below and create mode has no delete action.
        const headTitle = textOf(handle.container.querySelector('.dsh-trigger-dialog-title'))
        check(headTitle === t('config.createTitle'), `title bar shows the mode title (got ${headTitle})`)
        const headSubtitle = textOf(handle.container.querySelector('.dsh-trigger-dialog-subtitle'))
        check(headSubtitle === t('scope.globalFixed'), `title bar subtitle shows the scope (got ${headSubtitle})`)
        check(handle.container.querySelector('.dsh-trigger-dialog-head-extra') === null, 'create mode has no delete action in the title bar')
        check(handle.container.querySelector('.dsh-trigger-config-infobar') === null, 'old infobar row removed')
        check(handle.container.querySelectorAll('.dsh-trigger-duration select').length >= 2, 'duration fields expose unit selects')
        const sections = handle.container.querySelectorAll('.dsh-trigger-config-section')
        check(sections.length === 4, `four config sections (got ${sections.length})`)
        for (const key of ['config.sectionTrigger', 'config.sectionFilter', 'config.sectionDelay', 'config.sectionActions']) {
          hasText(handle.container, t(key), `${key} section title`)
        }
        const editorButtons = [...handle.container.querySelectorAll('button')]
        for (const key of ['config.openFilterEditor', 'config.openActionEditor']) {
          const button = editorButtons.find((candidate) => textOf(candidate) === t(key))
          check(button !== undefined, `${key} button exists`)
          check(button.disabled !== true, `${key} button is enabled (visual editor)`)
        }
        check(handle.container.querySelector('select') !== null, 'trigger type select exists')
        check(handle.container.querySelector('input[id="dsh-trigger-config-name"]') !== null, 'name input exists')
      } finally {
        await handle.unmount()
      }
      log('PASS  C10 TriggerConfigDialog: create mode fields + visual editor buttons')
    }

    /* ---- C10b TriggerConfigDialog: a stale task reads as deleted, not an error ---- */
    {
      const remote = B.createFakeRemote()
      remote.failNext('trigger/not-found', { message: '任务不存在', method: 'task' })
      const handle = await mount(h(B.TriggerConfigDialog, {
        mode: 'view',
        scope: 'global',
        sessionId: null,
        sessionLabel: null,
        taskId: 'missing-task',
        remote,
        store: null,
        t,
        onClose: () => {},
      }))
      try {
        await settle()
        hasText(handle.container, t('detail.deletedTitle'), 'missing task shows the deleted state')
        check(handle.container.querySelector('[role="alert"]') === null, 'missing task is not an error bar')
      } finally {
        await handle.unmount()
      }
      log('PASS  C10b TriggerConfigDialog: stale task shows deleted state')
    }

    /* ---- C11 ComposerCalendarButton: small icon next to cosplay ---- */
    {
      let opened = 0
      const handle = await mount(h(B.ComposerCalendarButton, {
        sessionId: B.SESSION_A,
        t,
        onOpen: (sessionId) => {
          opened += 1
          check(sessionId === B.SESSION_A, 'composer icon forwards the session id')
        },
      }))
      try {
        const button = handle.container.querySelector('.dsh-trigger-composer-calendar')
        check(button !== null, 'composer calendar icon rendered')
        check(button.getAttribute('aria-label') === t('composer.calendarTitle'), 'composer icon aria label')
        await click(button)
        await settle(1)
        check(opened === 1, 'composer icon opens the session calendar')
      } finally {
        await handle.unmount()
      }
      const emptyHandle = await mount(h(B.ComposerCalendarButton, { sessionId: null, t, onOpen: () => {} }))
      try {
        check(emptyHandle.container.innerHTML === '', 'composer icon hides without a session')
      } finally {
        await emptyHandle.unmount()
      }
      log('PASS  C11 ComposerCalendarButton: opens session calendar + hides without session')
    }

    /* ---- C12 ActionEditorDialog: aligned list + kind fields + add/save ---- */
    {
      let saved = null
      let closed = false
      const handle = await mount(h(B.ActionEditorDialog, {
        actions: [{ kind: 'sendEvent', event: 'weather.rain' }],
        scope: 'session',
        taskLabel: 'Demo task',
        sessionLabel: 'Session A',
        t,
        onClose: () => { closed = true },
        onSave: (actions) => { saved = actions },
      }))
      try {
        hasText(handle.container, t('config.contextLine', { name: 'Demo task', scope: 'Session A' }), 'editor context line')
        const rows = () => handle.container.querySelectorAll('[role="listitem"]')
        check(rows().length === 1, `existing action row rendered (got ${rows().length})`)
        hasText(handle.container, t('actionKind.sendEvent'), 'row kind label')
        hasText(handle.container, 'weather.rain', 'row value')

        // Switch to setVar, fill both fields and add it.
        await selectValue(handle.container.querySelector('#dsh-trigger-action-kind'), 'setVar')
        await inputValue(handle.container.querySelector('#dsh-trigger-action-var'), 'mood')
        await inputValue(handle.container.querySelector('#dsh-trigger-action-expression'), '"happy"')
        const addButton = [...handle.container.querySelectorAll('button')].find((button) => textOf(button) === t('actionEditor.add'))
        check(addButton !== undefined, 'add button exists')
        await click(addButton)
        check(rows().length === 2, `added action appears in the list (got ${rows().length})`)

        // Delete the first row, then save.
        const removeButtons = [...handle.container.querySelectorAll('button')]
          .filter((button) => button.getAttribute('aria-label')?.startsWith(t('form.removeAction')))
        check(removeButtons.length === 2, 'each row has a remove button')
        await click(removeButtons[0])
        check(rows().length === 1, 'remove button drops the row')
        const saveButton = [...handle.container.querySelectorAll('button')].find((button) => textOf(button) === t('config.save'))
        await click(saveButton)
        check(saved !== null && saved.length === 1, 'save emits the action list')
        check(saved[0].kind === 'setVar' && saved[0].name === 'mood', 'saved action is the edited setVar')
        check(closed === false, 'dialog stays open until the caller closes it')
      } finally {
        await handle.unmount()
      }
      log('PASS  C12 ActionEditorDialog: aligned rows + kind fields + add/remove/save')
    }

    /* ---- C13 FilterEditorDialog: AND/OR builder + raw fallback ---- */
    {
      const saved = []
      const handle = await mount(h(B.FilterEditorDialog, {
        filter: 'a == 1 && b != "x"',
        scope: 'session',
        taskLabel: 'Demo task',
        sessionLabel: 'Session A',
        t,
        onClose: () => {},
        onSave: (source) => saved.push(source),
      }))
      try {
        const rows = () => handle.container.querySelectorAll('[role="listitem"]')
        check(rows().length === 2, `existing conditions parsed into rows (got ${rows().length})`)
        hasText(handle.container, 'a', 'left value rendered')
        hasText(handle.container, '!=', 'operator rendered')
        // Add a third AND condition.
        const inputs = [...handle.container.querySelectorAll('.dsh-trigger-filter-inputs input')]
        check(inputs.length === 2, 'add row has left/right inputs')
        await inputValue(inputs[0], 'global/x')
        await selectValue(handle.container.querySelector('.dsh-trigger-filter-inputs select'), '>=')
        await inputValue(inputs[1], '2')
        const addButton = [...handle.container.querySelectorAll('button')].find((button) => textOf(button) === t('filterEditor.add'))
        await click(addButton)
        check(rows().length === 3, 'added condition appears in the list')
        const saveButton = [...handle.container.querySelectorAll('button')].find((button) => textOf(button) === t('config.save'))
        await click(saveButton)
        check(saved.length === 1, 'save emits the filter source')
        check(saved[0] === 'a == 1 && b != "x" && global/x >= 2', `saved filter source (got ${saved[0]})`)
      } finally {
        await handle.unmount()
      }

      // Unparseable source keeps a raw textarea and is preserved verbatim.
      const rawSaved = []
      const rawHandle = await mount(h(B.FilterEditorDialog, {
        filter: 'custom(1)',
        scope: 'global',
        taskLabel: 'Demo',
        sessionLabel: null,
        t,
        onClose: () => {},
        onSave: (source) => rawSaved.push(source),
      }))
      try {
        const rawArea = rawHandle.container.querySelector('#dsh-trigger-filter-raw')
        check(rawArea !== null, 'unparseable filter keeps the raw textarea')
        check(rawArea.value === 'custom(1)', 'raw textarea preserves the original source')
        const saveButton = [...rawHandle.container.querySelectorAll('button')].find((button) => textOf(button) === t('config.save'))
        await click(saveButton)
        check(rawSaved[0] === 'custom(1)', 'raw filter is preserved on save')
      } finally {
        await rawHandle.unmount()
      }
      log('PASS  C13 FilterEditorDialog: AND/OR conditions + raw fallback')
    }

    console.error = originalError
    if (consoleErrors.length > 0) {
      throw new Error(
        `${consoleErrors.length} console.error call(s) during render:\n${consoleErrors.join('\n')}`,
      )
    }
    const jsdomVersion = archivedRequire('jsdom/package.json').version
    log('')
    log(`SUMMARY PASS | steps A/B/C | ${elapsed()} | jsdom ${jsdomVersion} + React ${archivedRequire('react/package.json').version}`)
  } finally {
    console.error = originalError
    rmSync(dir, { recursive: true, force: true })
  }
  // jsdom keeps timers/handles alive (React scheduler, store poller); the
  // acceptance result is final at this point.
  process.exit(0)
}

main().catch((error) => {
  process.stderr.write(`FAIL  browser smoke: ${error?.stack ?? error}\n`)
  process.exit(1)
})
