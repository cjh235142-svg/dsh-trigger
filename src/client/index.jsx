/**
 * dsh-trigger — browser plugin entry.
 *
 * Mounts the shared 24-method Remote table, then registers:
 *   - `sidebar.panellist` (id `triggers`) → opens the keyed `main` page;
 *   - `main` (key `triggers`) → the manager page (`ManagerPage`).
 *
 * Every registration is collected and released in reverse order; a failed
 * start (or plugin unload) also unmounts the Remote table. The data store is
 * disposed as part of the same pass, before the Remote table, so teardown
 * cannot race an in-flight poll.
 *
 * @module dsh-trigger/client
 */

import { buildInvocations, REMOTE_PACKAGE, strictCodec } from '../ui-api/remote-spec.js'
import { DICTIONARIES, MANAGER_NS, NS } from './i18n/index.js'
import { resolveActiveSessionId } from './manager/scope.js'
import { attachRefreshSignals } from './shared/poll.js'
import { createTriggerRemote } from './shared/remote.js'
import { createTriggerStore } from './shared/store.js'
import { TriggerPanelIcon } from './shared/ui.jsx'
import { injectStyles } from './styles.js'
import { ManagerPage } from './manager/ManagerPage.jsx'

export { resolveActiveSessionId }

/** Panel key/id used by both the sidebar entry and the `main` page. */
export const PANEL_KEY = 'triggers'

/**
 * Shell services this module needs. `remote.trigger` is intentionally not in
 * this list: it only exists after `$mount`, so the plugin waits for it with
 * `ctx.inject` inside `apply`.
 */
export const inject = ['remote', 'slots', 'locale']

/**
 * Wrap the shell translator so a missing/broken dictionary still renders the
 * key instead of throwing into React.
 *
 * @param {(key: string, params?: Record<string, unknown>) => string} translate
 * @returns {(key: string, params?: Record<string, unknown>) => string}
 */
function safeT(translate) {
  return (key, params) => {
    try {
      const text = translate(key, params)
      return typeof text === 'string' && text !== '' ? text : key
    } catch {
      return key
    }
  }
}

/**
 * @param {any[]} disposers
 * @param {unknown} dispose
 */
function keep(disposers, dispose) {
  if (typeof dispose === 'function') disposers.push(dispose)
}

/**
 * @param {any[]} disposers
 */
async function releaseAll(disposers) {
  // Splice first so a second cleanup call is a no-op even if a disposer throws.
  for (const dispose of disposers.splice(0).reverse()) {
    try {
      await dispose()
    } catch {
      // Cleanup is best effort.
    }
  }
}

/**
 * @param {any} ctx - client plugin context.
 * @returns {Promise<() => Promise<void>>} disposer.
 */
export async function apply(ctx) {
  const disposers = []
  /** @type {(() => Promise<void>) | null} */
  let disposeRemote = null
  /** @type {any} */
  let fiber = null

  try {
    disposeRemote = await ctx.remote.$mount({
      package: REMOTE_PACKAGE,
      descriptors: buildInvocations(strictCodec),
    })

    fiber = ctx.inject(['remote.trigger', 'slots', 'locale'], (child) => {
      const t = safeT(child.locale.bind(MANAGER_NS))
      const tPanel = safeT(child.locale.bind(NS))

      keep(disposers, child.locale.register(NS, DICTIONARIES))
      keep(disposers, child.locale.register(MANAGER_NS, DICTIONARIES))
      keep(disposers, injectStyles())

      const remote = createTriggerRemote({ ctx: child })
      const store = createTriggerStore({
        remote,
        visibility: typeof document === 'undefined' ? null : document,
      })
      // Dispose before remote unmount (see cleanup): stop the poller first so
      // no call can land while the Remote table is being torn down.
      keep(disposers, () => store.dispose())
      keep(
        disposers,
        attachRefreshSignals({
          store,
          windowObject: typeof window === 'undefined' ? null : window,
          context: child,
        }),
      )

      keep(
        disposers,
        child.slots.inject('sidebar.panellist', () => child.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_KEY,
          order: 20,
          locale: NS,
          label: () => tPanel('panel.title'),
        }, TriggerPanelIcon)),
      )

      keep(
        disposers,
        child.slots.inject('main', () => child.slots.register({
          name: 'main',
          key: PANEL_KEY,
          locale: MANAGER_NS,
          inject: () => ({
            store,
            t,
            localeService: child.locale,
            getCurrentSessionId: () => resolveActiveSessionId(child),
          }),
        }, ManagerPage)),
      )
    })
    await fiber
  } catch (error) {
    await releaseAll(disposers)
    try {
      await fiber?.dispose?.()
      await disposeRemote?.()
    } catch {
      // Cleanup is best effort.
    }
    throw error
  }

  let cleaned = false
  return async () => {
    // Idempotent: unload hooks may run after a failed start's cleanup.
    if (cleaned) return
    cleaned = true
    // Slots/locale/styles and the store go first, then the Remote table: the
    // poller must be stopped before `$mount` can be disposed.
    await releaseAll(disposers)
    try {
      await fiber?.dispose?.()
    } catch {
      // Cleanup is best effort.
    }
    try {
      await disposeRemote?.()
    } catch {
      // Cleanup is best effort.
    }
  }
}
