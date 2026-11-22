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
    vm.runInNewContext(source, { window: windowObject }, { filename: 'lib/client.js' })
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

  assert.equal(definition.id, 'dsh-trigger')
  assert.equal(typeof definition.factory, 'function')
  assert.deepEqual([...new Set(requested)].sort(), ['react', 'react/jsx-runtime'])
  assert.equal(exports.PANEL_KEY, 'triggers')
  assert.equal(typeof exports.apply, 'function')
  assert.equal(typeof exports.resolveActiveSessionId, 'function')
  assert.equal(exports.TASK_TAB_ID, 'trigger-task')
  assert.equal(exports.TASK_TAB_KIND, 'trigger-task')
})

test('hard inject list keeps optional UI packages out (P7 D-P7-5)', () => {
  const { exports } = loadClientBundle()
  assert.ok(Array.isArray(exports.inject))
  assert.deepEqual(
    [...exports.inject].sort(),
    ['locale', 'remote', 'sidebarRight', 'sidebarRightTabs', 'slots'],
  )
})

/* ------------------------------------------------------------- apply() */

const REMOTE_METHOD_STUB = new Proxy({}, { get: () => async () => ({}) })

/**
 * Fake client context. `services` are returned by `get()` (the optional UI
 * packages); `slots`/`locale`/tab registration are recorded for assertions.
 *
 * @param {{ services?: Record<string, any> }} [options]
 */
function createFakeCtx(options = {}) {
  const { services = {} } = options
  const state = {
    injected: [],
    seats: [],
    tabs: [],
    events: [],
    disposed: 0,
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
      trigger: REMOTE_METHOD_STUB,
    },
    get(name) {
      return Object.prototype.hasOwnProperty.call(services, name) ? services[name] : undefined
    },
    on() {
      return () => {}
    },
    inject(names, callback) {
      state.injected = names
      const child = makeChild(ctx)
      callback(child)
      return { dispose: async () => {} }
    },
  }
  return { ctx, state }
}

test('apply without optional UI packages still registers manager, sidebar and detail', async () => {
  const { ctx, state } = createFakeCtx()
  const { exports } = loadClientBundle()

  const dispose = await exports.apply(ctx)
  assert.deepEqual([...state.injected], ['remote.trigger', 'slots', 'locale', 'sidebarRight', 'sidebarRightTabs'])
  assert.ok(state.seats.includes('main'), 'manager page seat')
  assert.ok(state.seats.includes('sidebar.panellist'), 'sidebar entry seat')
  assert.ok(state.seats.includes('sidebar.right.pane.tab'), 'task detail body seat')
  assert.ok(state.seats.includes('sidebar.right.pane.tab.title'), 'task detail title seat')
  assert.equal(state.tabs.length, 1, 'task detail tab remains registered')
  assert.equal(state.tabs[0].kind, 'trigger-task')

  // Decorations owned by the missing conversation/sessions packages are skipped.
  for (const skipped of [
    'conversation.session.header.utilities',
    'conversation.chat.turnTail',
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
    'sidebar.session.row.leading',
    'sidebar.session.row.hover',
    'conversation.chat.turnTail',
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
