/**
 * P3 committed bundle — execute `lib/client.js` in a VM with stub React and a
 * stubbed `window.__ModuleLoader__`.
 *
 * This catches esbuild/structure regressions (wrong factory signature, missing
 * `apply`/`inject`, accidental new runtime imports) without installing React or
 * a DOM: the factory only builds module state, it never renders.
 *
 * The second half exercises `apply` against a fake shell context, including a
 * profile where the optional UI packages (conversation/sessions/layout) are
 * absent: the manager page, sidebar entry and task detail tab must still
 * register, while decorations owned by the missing packages are skipped.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const BUNDLE = join(ROOT, 'lib', 'client.js')

function reactStub() {
  return {
    Fragment: Symbol.for('react.fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useCallback: (callback) => callback,
    useEffect: () => {},
    useId: () => ':r0:',
    useMemo: (factory) => factory(),
    useRef: (initial) => ({ current: initial ?? null }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
  }
}

function jsxRuntimeStub() {
  const jsx = (type, props, key) => ({ type, props, key })
  return { Fragment: Symbol.for('react.fragment'), jsx, jsxs: jsx }
}

/**
 * Load the committed bundle and build its exports.
 *
 * @returns {{ definition: Record<string, any>, exports: Record<string, any>, requested: string[] }}
 */
function loadClientBundle() {
  const source = readFileSync(BUNDLE, 'utf8')
  const registered = []
  const windowObject = {
    __ModuleLoader__: {
      load(definition) {
        registered.push(definition)
      },
    },
  }

  assert.doesNotThrow(() => {
    // Timers are host globals, not ECMAScript built-ins: the vm context needs
    // them because `apply` starts the store poller on load (P8 P1 fix).
    vm.runInNewContext(
      source,
      { window: windowObject, setTimeout, clearTimeout, setInterval, clearInterval },
      { filename: 'lib/client.js' },
    )
  })
  assert.equal(registered.length, 1)

  const definition = registered[0]
  const requested = []
  const react = reactStub()
  const jsxRuntime = jsxRuntimeStub()
  let exports
  assert.doesNotThrow(() => {
    exports = definition.factory((name) => {
      requested.push(name)
      if (name === 'react') return react
      if (name === 'react/jsx-runtime') return jsxRuntime
      throw new Error(`unexpected runtime import: ${name}`)
    })
  })
  return { definition, exports, requested }
}

test('committed lib/client.js registers a working CJS factory', () => {
  const { definition, exports, requested } = loadClientBundle()

  assert.equal(definition.id, 'dsh-trigger-task')
  assert.equal(typeof definition.factory, 'function')
  assert.deepEqual([...new Set(requested)].sort(), ['react', 'react/jsx-runtime'])
  assert.equal(exports.PANEL_KEY, 'triggers')
  assert.equal(typeof exports.apply, 'function')
  assert.equal(typeof exports.resolveActiveSessionId, 'function')
  assert.equal(exports.SESSION_PANEL_ID, 'trigger-session')
  assert.equal(exports.SESSION_PANEL_KIND, 'trigger-session')
})

test('hard inject list includes the UI packages the decorations require (v1.3)', () => {
  const { exports } = loadClientBundle()
  assert.ok(Array.isArray(exports.inject))
  assert.deepEqual(
    [...exports.inject].sort(),
    ['layout', 'locale', 'remote', 'sessions', 'sidebarRight', 'sidebarRightTabs', 'slots', 'uiConversation', 'uiWorkspace'],
  )
})

/* ------------------------------------------------------------- apply() */

/**
 * Recording Remote stub: every `trigger.*` call resolves to `{}` and is logged,
 * so tests can prove the store actually polled without mounting any UI.
 */
function createRemoteStub() {
  /** @type {string[]} */
  const calls = []
  return {
    calls,
    service: new Proxy({}, {
      get: (_target, method) => async () => {
        if (typeof method === 'string') calls.push(method)
        return {}
      },
    }),
  }
}

/**
 * Fake client context. `services` are returned by `get()` (the optional UI
 * packages); `slots`/`locale`/tab registration are recorded for assertions.
 *
 * @param {{ services?: Record<string, any> }} [options]
 */
function createFakeCtx(options = {}) {
  const { services = {} } = options
  const remoteStub = createRemoteStub()
  const state = {
    injected: [],
    injectCalls: [],
    seats: [],
    definitions: [],
    tabs: [],
    events: [],
    disposed: 0,
    triggerCalls: remoteStub.calls,
  }

  /** @param {any} base */
  function makeChild(base) {
    return {
      ...base,
      get(name) {
        return Object.prototype.hasOwnProperty.call(services, name) ? services[name] : undefined
      },
      on() {
        return () => {}
      },
      locale: {
        bind: () => (key) => key,
        register: () => () => {
          state.disposed += 1
        },
        subscribe: () => () => {},
        getSnapshot: () => ({ active: 'zh' }),
      },
      slots: {
        inject(name, factory) {
          const dispose = factory()
          return () => {
            state.disposed += 1
            if (typeof dispose === 'function') dispose()
          }
        },
        register(definition) {
          state.seats.push(definition.name ?? definition.id)
          state.definitions.push(definition)
          return () => {
            state.disposed += 1
          }
        },
      },
      sidebarRight: { openTab() {} },
      sidebarRightTabs: {
        register(definition) {
          state.tabs.push(definition)
          return () => {
            state.disposed += 1
          }
        },
      },
    }
  }

  const ctx = {
    remote: {
      $mount: async () => async () => {
        state.disposed += 1
      },
      trigger: remoteStub.service,
    },
    get(name) {
      return Object.prototype.hasOwnProperty.call(services, name) ? services[name] : undefined
    },
    on() {
      return () => {}
    },
    inject(names, callback) {
      state.injectCalls.push(names)
      // Keep the top-level dependency list for the activation assertion; the
      // plugin also performs an optional nested `workspaces` inject.
      if (names.length > 1) state.injected = names
      const child = makeChild(ctx)
      callback(child)
      return { dispose: async () => {} }
    },
  }
  return { ctx, state }
}

test('apply without UI services (fake ctx skips gating) still registers manager, sidebar and the session panel', async () => {
  const { ctx, state } = createFakeCtx()
  const { exports } = loadClientBundle()

  const dispose = await exports.apply(ctx)
  assert.deepEqual([...state.injected], ['remote.trigger', 'slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'uiConversation', 'sessions', 'layout', 'uiWorkspace'])
  assert.ok(state.seats.includes('main'), 'manager page seat')
  assert.ok(state.seats.includes('sidebar.panellist'), 'sidebar entry seat')
  assert.ok(state.seats.includes('sidebar.right.pane.tab'), 'session panel body seat')
  assert.equal(state.tabs.length, 1, 'session panel tab type registered')
  assert.equal(state.tabs[0].kind, 'trigger-session')

  // Decorations owned by the missing conversation/sessions packages are skipped.
  for (const skipped of [
    'conversation.session.header.utilities',
    'conversation.chat.turnTail',
    'conversation.input.left',
    'sidebar.session.row.leading',
    'sidebar.session.row.hover',
  ]) {
    assert.ok(!state.seats.includes(skipped), `${skipped} should be skipped`)
  }
  assert.equal(state.events.length, 0)
  // The read-only settings section does not depend on those packages.
  assert.ok(state.seats.includes('settings.section'))

  await dispose()
  assert.ok(state.disposed > 0)
})

test('apply starts the store without mounting the manager page (P8 P1)', async () => {
  const { ctx, state } = createFakeCtx()
  const { exports } = loadClientBundle()

  const dispose = await exports.apply(ctx)
  try {
    const main = state.definitions.find((definition) => definition.name === 'main')
    assert.ok(main, 'main seat definition captured')
    const store = main.inject().store
    assert.equal(store.isActive(), true, 'store started by apply, not by ManagerPage')

    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.ok(state.triggerCalls.includes('dashboard'), 'dashboard read on start')
    assert.ok(state.triggerCalls.includes('catalogSessions'), 'session catalog read on start')
    // v1.2 refresh policy: the app disables the changes poller entirely.
    assert.equal(state.triggerCalls.includes('changes'), false, 'no changes polling in the app')
  } finally {
    await dispose()
  }
})

test('apply exposes archived-session lookup from the optional workspaces service', async () => {
  const { ctx, state } = createFakeCtx({
    services: {
      workspaces: {
        list: {
          getSnapshot: () => ({ archivedSessionIds: ['session-archived'] }),
        },
      },
    },
  })
  const { exports } = loadClientBundle()

  const dispose = await exports.apply(ctx)
  try {
    const main = state.definitions.find((definition) => definition.name === 'main')
    assert.ok(main, 'main seat definition captured')
    const injected = main.inject()
    assert.equal(injected.isSessionArchived('session-archived'), true)
    assert.equal(injected.isSessionArchived('session-live'), false)
  } finally {
    await dispose()
  }
})

test('apply with optional UI packages registers every decoration', async () => {
  const { ctx, state } = createFakeCtx({
    services: {
      uiConversation: {
        events: {
          register(definition) {
            state.events.push(definition)
            return () => {}
          },
        },
      },
      sessions: {},
      layout: { selectPanel() {} },
    },
  })
  const { exports } = loadClientBundle()

  const dispose = await exports.apply(ctx)
  for (const seat of [
    'conversation.session.header.utilities',
    'conversation.chat.turnTail',
    'conversation.input.left',
    'sidebar.session.row.leading',
    'sidebar.session.row.hover',
    'settings.section',
  ]) {
    assert.ok(state.seats.includes(seat), `${seat} should be registered`)
  }
  assert.deepEqual(
    state.events.map((definition) => definition.kind),
    ['dsh-trigger-source', 'trigger-delivery'],
  )
  await dispose()
})
