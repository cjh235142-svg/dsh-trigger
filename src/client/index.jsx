/**
 * dsh-trigger — browser plugin entry.
 *
 * Mounts the shared 24-method Remote table, then registers:
 *   - `sidebar.panellist` (id `triggers`) → opens the keyed `main` page;
 *   - `main` (key `triggers`) → the manager page (`ManagerPage`);
 *   - the `trigger-task` right-sidebar page type plus its body/title seats,
 *     opened through `openTaskDetail`.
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
import { TaskDetailTab, TaskDetailTitle } from './tasks/TaskDetailTab.jsx'

export { resolveActiveSessionId }

/** Panel key/id used by both the sidebar entry and the `main` page. */
export const PANEL_KEY = 'triggers'

/** Right-sidebar page type that shows one task's detail. */
export const TASK_TAB_ID = 'trigger-task'

/** Page kind named by `ctx.sidebarRight.openTab`. */
export const TASK_TAB_KIND = 'trigger-task'

/**
 * Shell services this module needs. `remote.trigger` is intentionally not in
 * this list: it only exists after `$mount`, so the plugin waits for it with
 * `ctx.inject` inside `apply`.
 */
export const inject = ['remote', 'slots', 'locale', 'sidebarRight', 'sidebarRightTabs']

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

    fiber = ctx.inject(['remote.trigger', 'slots', 'locale', 'sidebarRight', 'sidebarRightTabs'], (child) => {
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
      // Registered before the UI slots so teardown unmounts them first (the
      // reverse-order disposer list releases slots before the store).
      keep(disposers, () => store.dispose())

      /**
       * Open (or re-navigate) the task detail tab.
       *
       * `scope:'global'` shows a global task from the current session's right
       * sidebar; a task opened from another session keeps its own scope and
       * sessionId so reads and confirmations target the right place.
       *
       * @param {{ scope?: 'session' | 'global', sessionId?: string | null, taskId: string }} options
       * @returns {boolean} whether the tab was opened
       */
      function openTaskDetail(options) {
        const taskId = options?.taskId
        if (typeof taskId !== 'string' || taskId === '') return false
        const scope = options?.scope === 'global' ? 'global' : 'session'
        const sessionId = scope === 'session'
          && typeof options?.sessionId === 'string'
          && options.sessionId !== ''
          ? options.sessionId
          : null
        if (scope === 'session' && sessionId === null) return false
        try {
          child.sidebarRight.openTab(TASK_TAB_KIND, {
            params: { scope, sessionId, taskId },
            revealIfOpened: true,
          })
          return true
        } catch {
          // No on-screen session / no sidebar: the manager page still works.
          return false
        }
      }

      keep(
        disposers,
        child.sidebarRightTabs.register({
          id: TASK_TAB_ID,
          kind: TASK_TAB_KIND,
          priority: 'extension',
          keepMounted: true,
          title: () => t('detail.title'),
        }),
      )

      keep(
        disposers,
        child.slots.inject('sidebar.right.pane.tab', () => child.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TASK_TAB_ID,
          locale: MANAGER_NS,
          inject: () => ({
            store,
            remote,
            openTaskDetail,
            localeService: child.locale,
          }),
        }, TaskDetailTab)),
      )

      keep(
        disposers,
        child.slots.inject('sidebar.right.pane.tab.title', () => child.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: TASK_TAB_ID,
          locale: MANAGER_NS,
        }, TaskDetailTitle)),
      )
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
            remote,
            t,
            localeService: child.locale,
            getCurrentSessionId: () => resolveActiveSessionId(child),
            openTaskDetail,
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
