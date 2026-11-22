/**
 * P3 committed bundle — execute `lib/client.js` in a VM with stub React and a
 * stubbed `window.__ModuleLoader__`.
 *
 * This catches esbuild/structure regressions (wrong factory signature, missing
 * `apply`/`inject`, accidental new runtime imports) without installing React or
 * a DOM: the factory only builds module state, it never renders.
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

test('committed lib/client.js registers a working CJS factory', () => {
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
  assert.equal(definition.id, 'dsh-trigger')
  assert.equal(typeof definition.factory, 'function')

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

  assert.deepEqual([...new Set(requested)].sort(), ['react', 'react/jsx-runtime'])
  assert.equal(exports.PANEL_KEY, 'triggers')
  assert.equal(typeof exports.apply, 'function')
  assert.equal(typeof exports.resolveActiveSessionId, 'function')
  assert.ok(Array.isArray(exports.inject))
  assert.deepEqual(
    [...exports.inject].sort(),
    ['locale', 'remote', 'sidebarRight', 'sidebarRightTabs', 'slots'],
  )
  assert.equal(exports.TASK_TAB_ID, 'trigger-task')
  assert.equal(exports.TASK_TAB_KIND, 'trigger-task')
})
