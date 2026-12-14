/**
 * dsh-trigger — browser plugin entry.
 *
 * Mounts the shared 24-method Remote table, then registers:
 *   - `sidebar.panellist` (id `triggers`) → opens the keyed `main` page;
 *   - `main` (key `triggers`) → the manager page (`ManagerPage`);
 *   - the P9 `trigger-session` right-sidebar page (per-session trigger panel);
 *   - navigation helpers (`shared/nav.js`) for the global page / session panel.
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
import { createTriggerDeliveryDefinition, createTriggerSourceDefinition } from './decorations/model.js'
import { bindSlot, warnServiceUnavailable, warnSlotUnavailable } from './decorations/register.js'
import { SessionHoverCard } from './decorations/SessionHoverCard.jsx'
import { SessionRowMark } from './decorations/SessionRowMark.jsx'
import { SessionTriggerChip } from './decorations/SessionTriggerChip.jsx'
import { createSessionTaskCache } from './decorations/session-cache.js'
import { TriggerDeliveryChip } from './decorations/TriggerDeliveryChip.jsx'
import { TriggerSettingsSection } from './settings/SettingsSection.jsx'
import { attachRefreshSignals } from './shared/poll.js'
import { createTriggerRemote } from './shared/remote.js'
import { createTriggerStore } from './shared/store.js'
import { TriggerPanelIcon } from './shared/ui.jsx'
import { injectStyles } from './styles.js'
import { ManagerPage } from './manager/ManagerPage.jsx'
import { SessionTriggerPanel } from './session/SessionTriggerPanel.jsx'
import { ComposerCalendarButton } from './decorations/ComposerCalendarButton.jsx'
import { SESSION_PANEL_ID, SESSION_PANEL_KIND, createTriggerNav } from './shared/nav.js'

export { resolveActiveSessionId }

/** Panel key/id used by both the sidebar entry and the `main` page. */
export const PANEL_KEY = 'triggers'

/** Right-sidebar page type that hosts one session's trigger panel (P9). */
export { SESSION_PANEL_ID, SESSION_PANEL_KIND }

/**
 * Shell services this module needs. `remote.trigger` is intentionally not in
 * this list: it only exists after `$mount`, so the plugin waits for it with
 * `ctx.inject` inside `apply`.
 *
 * `uiConversation`, `sessions` and `layout` are required for the P7 entry
 * decorations (session chip / row marks / chat marker / scope switching). On
 * this Host, Cordis services only become visible to a plugin context through
 * `inject`; `ctx.get()` alone returns undefined. They are therefore part of
 * the service list again (v1.3): the standard Web profile always provides
 * them; a host without them cannot render the shell decorations anyway.
 */
export const inject = [
  'remote',
  'slots',
  'locale',
  'sidebarRight',
  'sidebarRightTabs',
  'uiConversation',
  'sessions',
  'layout',
  'uiWorkspace',
]

/**
 * @param {any} ctx
 * @param {string} name
 * @returns {any | null}
 */
function readOptionalService(ctx, name) {
  try {
    // Injected Cordis services are exposed as context properties on the client;
    // `ctx.get()` does not necessarily surface them there.
    const direct = ctx?.[name]
    if (direct !== undefined && direct !== null) return direct
  } catch {
    // Fall through to the registry read.
  }
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) ?? null : null
  } catch {
    return null
  }
}

/**
 * Best-effort session title for scope labels (client sessions snapshot).
 *
 * The Host Remote has no session titles; the browser sessions store does.
 * Unknown shapes fall back to `null` so callers can show the id prefix.
 *
 * @param {any} ctx
 * @param {string | null | undefined} sessionId
 * @returns {string | null}
 */
export function resolveSessionLabel(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return null
  try {
    // Cordis client services are only visible through `inject`; read the direct
    // context property first (`ctx.get` alone returns undefined for them).
    const sessions = ctx?.sessions ?? ctx?.get?.('sessions')
    const snapshot = sessions?.list?.getSnapshot?.()
    if (snapshot === null || typeof snapshot !== 'object') return null
    const pools = [snapshot.byId, snapshot.sessions, snapshot.items, snapshot.list]
    for (const pool of pools) {
      if (pool === null || typeof pool !== 'object') continue
      const entry = Array.isArray(pool)
        ? pool.find((candidate) => candidate?.id === sessionId || candidate?.sessionId === sessionId)
        : (pool[sessionId] ?? undefined)
      if (entry === null || typeof entry !== 'object') continue
      const label = entry.title ?? entry.name
      if (typeof label === 'string' && label.trim() !== '') return label.trim()
    }
  } catch {
    // No sessions service or unexpected snapshot shape: label is optional.
  }
  return null
}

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

    fiber = ctx.inject([
      'remote.trigger',
      'slots',
      'locale',
      'sidebarRight',
      'sidebarRightTabs',
      'uiConversation',
      'sessions',
      'layout',
      'uiWorkspace',
    ], (child) => {
      const t = safeT(child.locale.bind(MANAGER_NS))
      const tPanel = safeT(child.locale.bind(NS))

      // Optional UI packages: read them (never wait for them) so a profile
      // without conversation/sessions/layout still loads the manager + detail.
      const services = {
        uiConversation: readOptionalService(child, 'uiConversation'),
        sessions: readOptionalService(child, 'sessions'),
        layout: readOptionalService(child, 'layout'),
        uiWorkspace: readOptionalService(child, 'uiWorkspace'),
      }
      for (const name of Object.keys(services)) {
        if (services[name] === null) warnServiceUnavailable(name)
      }
      const hasConversation = services.uiConversation !== null
      const hasSessions = services.sessions !== null
      // Workspace-level archive state is optional: a host without the
      // `workspaces` service keeps showing every session in the sessions tab.
      // `ctx.inject` waits for the service instead of gating plugin activation.
      let isSessionArchived = () => false
      try {
        const workspaceFiber = child.inject(['workspaces'], (workspaceCtx) => {
          isSessionArchived = (sessionId) => {
            try {
              const workspaces = workspaceCtx.workspaces ?? workspaceCtx.get?.('workspaces')
              const snapshot = workspaces?.list?.getSnapshot?.()
              const ids = snapshot?.archivedSessionIds
              return Array.isArray(ids) && ids.includes(sessionId)
            } catch {
              return false
            }
          }
        })
        keep(disposers, () => workspaceFiber?.dispose?.())
      } catch {
        // Optional dependency: activation must not fail on an older host.
      }
      // P9 navigation: global keyed panel + per-session right-sidebar panel.
      const nav = createTriggerNav({
        layout: services.layout,
        uiWorkspace: services.uiWorkspace,
        sidebarRight: child.sidebarRight ?? null,
        sessions: child.sessions ?? services.sessions,
      })

      keep(disposers, child.locale.register(NS, DICTIONARIES))
      keep(disposers, child.locale.register(MANAGER_NS, DICTIONARIES))
      keep(disposers, injectStyles())

      const remote = createTriggerRemote({ ctx: child })
      const store = createTriggerStore({
        remote,
        visibility: typeof document === 'undefined' ? null : document,
        // v1.2: no auto-refresh from remote changes (tool calls / task runs).
        // Refresh happens on plugin start, manager entry, UI writes, manual button.
        polling: false,
      })
      // Registered before the UI slots so teardown unmounts them first (the
      // reverse-order disposer list releases slots before the store). Register
      // the disposer before start() so a failed start still tears the store down.
      keep(disposers, () => store.dispose())
      // The store belongs to the plugin lifecycle, not to the manager page:
      // start it now so the entry decorations (session chip, row mark, hover
      // card) have `sessions` data before the manager page is ever opened, and
      // keep polling (2s, paused while the page is hidden) until unload.
      // ManagerPage only calls the idempotent start() and never stops it.
      store.start()
      const sessionCache = createSessionTaskCache({ remote })
      keep(disposers, () => sessionCache.dispose())

      /** Collect one slot registration, warning instead of failing the manager. */
      function seat(name, definition, component) {
        return bindSlot(
          child.slots,
          name,
          definition,
          component,
          (dispose) => keep(disposers, dispose),
        )
      }

      // Chat attribution: a capture Definition plus a turn/end Definition that
      // feeds the turn-tail chip through `turn.data.get('trigger-delivery')`.
      // Only possible when the conversation UI package is mounted.
      if (hasConversation) {
        try {
          const eventRegistry = services.uiConversation?.events
          if (typeof eventRegistry?.register !== 'function') {
            throw new Error('uiConversation.events.register is unavailable')
          }
          keep(disposers, eventRegistry.register(createTriggerSourceDefinition()))
          keep(disposers, eventRegistry.register(createTriggerDeliveryDefinition()))
        } catch (error) {
          warnSlotUnavailable('conversation.chat.turnTail', error)
        }
      }

      keep(
        disposers,
        child.sidebarRightTabs.register({
          id: SESSION_PANEL_ID,
          kind: SESSION_PANEL_KIND,
          priority: 'extension',
          keepMounted: true,
          title: () => t('sessionPanel.title'),
        }),
      )

      keep(
        disposers,
        child.slots.inject('sidebar.right.pane.tab', () => child.slots.register({
          name: 'sidebar.right.pane.tab',
          key: SESSION_PANEL_ID,
          locale: MANAGER_NS,
          inject: () => ({
            remote,
            t,
            localeService: child.locale,
            getSessionLabel: (sessionId) => resolveSessionLabel(child, sessionId),
            onOpenGlobal: () => {
              // 互斥：先收起会话面板，再进全局页的日历汇总。
              try {
                nav.hideSessionPanels()
              } catch {
                // Best effort.
              }
              nav.openGlobalPage('calendar')
            },
            onWrote: () => {
              try {
                store.refreshNow()
              } catch {
                // Decorations refresh is best effort.
              }
            },
          }),
        }, SessionTriggerPanel)),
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
            pageNav: nav,
            getSessionLabel: (sessionId) => resolveSessionLabel(child, sessionId),
            isSessionArchived: (sessionId) => isSessionArchived(sessionId),
            onHideSessionPanels: () => nav.hideSessionPanels(),
          }),
        }, ManagerPage)),
      )

      // P7 entry decorations and the read-only settings section. Each seat is
      // independent: an older host missing one slot warns and keeps the rest.
      // Seats owned by an optional UI package are skipped (with a warning)
      // when that package is not mounted; the settings section always stays.
      if (hasConversation) {
        seat(
          'conversation.session.header.utilities',
          {
            name: 'conversation.session.header.utilities',
            id: 'trigger-chip',
            order: 5,
            locale: MANAGER_NS,
            inject: (sessionId) => ({
              sessionId: typeof sessionId === 'string' && sessionId !== ''
                ? sessionId
                : resolveActiveSessionId(child),
              // Slot injection can run before the main view retains a session;
              // the chip subscribes to sessions.list and resolves it live.
              sessions: child.sessions ?? null,
              getSessionId: () => resolveActiveSessionId(child),
              store,
              t,
              open: (sessionId) => nav.openSessionPanel(sessionId, { page: 'calendar' }),
            }),
          },
          SessionTriggerChip,
        )
      }

      if (hasSessions) {
        seat(
          'sidebar.session.row.leading',
          {
            name: 'sidebar.session.row.leading',
            id: 'trigger-mark',
            order: 12,
            locale: MANAGER_NS,
            inject: () => ({
              store,
              t,
              open: (sessionId) => nav.openSessionPanel(sessionId, { page: 'calendar' }),
            }),
          },
          SessionRowMark,
        )

        seat(
          'sidebar.session.row.hover',
          {
            name: 'sidebar.session.row.hover',
            id: 'trigger-tasks',
            order: 12,
            locale: MANAGER_NS,
            inject: () => ({
              store,
              cache: sessionCache,
              t,
              openTaskDetail: (options) => {
                const sessionId = options?.sessionId
                if (typeof sessionId !== 'string' || sessionId === '') return
                nav.openSessionPanel(sessionId, { page: 'list', taskId: options?.taskId })
              },
            }),
          },
          SessionHoverCard,
        )
      }

      if (hasConversation) {
        seat(
          'conversation.chat.turnTail',
          {
            name: 'conversation.chat.turnTail',
            id: 'trigger-delivery',
            order: 20,
            locale: MANAGER_NS,
            inject: (sessionId) => ({
              t,
              localeService: child.locale,
              open: (taskId) => {
                if (typeof sessionId !== 'string' || sessionId === '') return
                nav.openSessionPanel(sessionId, { page: 'list', taskId })
              },
            }),
          },
          TriggerDeliveryChip,
        )
      }

      if (hasConversation) {
        seat(
          'conversation.input.left',
          {
            name: 'conversation.input.left',
            id: 'trigger-calendar',
            order: 30,
            locale: MANAGER_NS,
            inject: (sessionId) => ({
              sessionId: typeof sessionId === 'string' && sessionId !== '' ? sessionId : null,
              t,
              onOpen: (sid) => nav.openSessionPanel(sid, { page: 'calendar' }),
            }),
          },
          ComposerCalendarButton,
        )
      }

      seat(
        'settings.section',
        {
          name: 'settings.section',
          id: 'trigger',
          order: 120,
          label: () => t('settings.title'),
          locale: MANAGER_NS,
          inject: () => ({ remote, t, localeService: child.locale }),
        },
        TriggerSettingsSection,
      )

      seat(
        'settings.section.icon',
        {
          name: 'settings.section.icon',
          id: 'trigger',
          order: 120,
          label: () => t('settings.title'),
          locale: MANAGER_NS,
        },
        TriggerPanelIcon,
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
