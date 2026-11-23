/**
 * P9 navigation service — the single place that knows how the global page and a
 * session's right-sidebar trigger panel are opened, hidden and retargeted.
 *
 * 设计见《P9-全局与会话分离重构详细设计》§3/§4.6：
 * - 全局页不是普通页面跳转：它是 `main` keyed panel，进入时通过 `layout.selectPanel`；
 *   目标 tab 用一个小 external-store 传给 ManagerPage（挂载后再消费，避免时序竞争）。
 * - 会话面板是右侧边栏 tab（kind `trigger-session`）；打开前必须确认右栏当前
 *   “在屏会话”就是目标会话，否则 `openTab` 会落到错误的会话里。
 * - 进入全局页时隐藏本插件已打开的会话面板，保证“全局页与会话面板互斥”。
 */

/** 全局页在 `main` 槽里的 key（沿用现有 panel id，侧栏图标不变）。 */
export const GLOBAL_PANEL_KEY = 'triggers'

/** 会话触发器面板的 tab kind / 注册 id。 */
export const SESSION_PANEL_KIND = 'trigger-session'
export const SESSION_PANEL_ID = 'trigger-session'

/** 会话面板允许的页面 key（顺序 = 页内导航顺序）。 */
export const SESSION_PAGES = Object.freeze(['calendar', 'list', 'variables', 'records'])

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function nonEmptyString(value) {
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * 读取右侧边栏当前“在屏会话”。
 *
 * @param {{ mounted?: { getSnapshot?: Function } } | null | undefined} sidebarRight
 * @returns {string | null}
 */
function mountedSessionId(sidebarRight) {
  try {
    return nonEmptyString(sidebarRight?.mounted?.getSnapshot?.())
  } catch {
    return null
  }
}

/**
 * 从 sessions 服务快照里取出会话 id 列表（用于隐藏面板时枚举各会话的 tab）。
 *
 * @param {{ list?: { getSnapshot?: Function } } | null | undefined} sessions
 * @returns {string[]}
 */
export function sessionIdsOf(sessions) {
  try {
    const rows = sessions?.list?.getSnapshot?.()?.byId
    if (rows === null || typeof rows !== 'object') return []
    return Object.keys(rows).filter((id) => typeof id === 'string' && id !== '')
  } catch {
    return []
  }
}

/**
 * 创建导航服务。
 *
 * @param {{
 *   layout?: { selectPanel?: (key: string | null) => unknown } | null,
 *   uiWorkspace?: { openSession?: (sessionId: string) => unknown } | null,
 *   sidebarRight?: {
 *     openTab?: (kind: string, options?: object) => unknown,
 *     hide?: (tabId: string) => unknown,
 *     tabsIn?: (sessionId: string) => readonly any[] | unknown,
 *     mounted?: { getSnapshot?: Function },
 *   } | null,
 *   sessions?: { list?: { getSnapshot?: Function } } | null,
 * }} [services]
 * @returns {{
 *   requestGlobalTab: (tab: string) => void,
 *   takeGlobalTab: () => string | null,
 *   subscribe: (listener: () => void) => () => void,
 *   getSnapshot: () => string | null,
 *   openGlobalPage: (tab?: string) => boolean,
 *   openSessionPanel: (sessionId: string, options?: { page?: string, taskId?: string | null }) => boolean,
 *   hideSessionPanels: (sessionIds?: string[]) => number,
 * }}
 */
export function createTriggerNav(services = {}) {
  const { layout = null, uiWorkspace = null, sidebarRight = null, sessions = null } = services
  /** @type {string | null} */
  let pendingGlobalTab = null
  /** @type {Set<() => void>} */
  const listeners = new Set()

  function emit() {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // A subscriber must not break navigation.
      }
    }
  }

  /** @param {string} tab */
  function requestGlobalTab(tab) {
    if (typeof tab !== 'string' || tab === '') return
    pendingGlobalTab = tab
    emit()
  }

  /** ManagerPage 挂载后消费一次；返回后状态清空。 */
  function takeGlobalTab() {
    const tab = pendingGlobalTab
    pendingGlobalTab = null
    return tab
  }

  /** @param {() => void} listener */
  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function getSnapshot() {
    return pendingGlobalTab
  }

  /**
   * 打开全局页并请求目标 tab。
   *
   * @param {string} [tab]
   * @returns {boolean}
   */
  function openGlobalPage(tab = 'calendar') {
    try {
      layout?.selectPanel?.(GLOBAL_PANEL_KEY)
    } catch {
      // Older host without the layout service: the panel may still open by key.
    }
    requestGlobalTab(tab)
    return true
  }

  /**
   * 打开某会话的触发器面板（必要时先切到该会话）。
   *
   * @param {string} sessionId
   * @param {{ page?: string, taskId?: string | null }} [options]
   * @returns {boolean}
   */
  function openSessionPanel(sessionId, options = {}) {
    const target = nonEmptyString(sessionId)
    if (target === null) return false
    const page = SESSION_PAGES.includes(options.page) ? options.page : 'calendar'
    /** @type {Record<string, unknown>} */
    const params = { page, sessionId: target }
    const taskId = nonEmptyString(options.taskId)
    if (taskId !== null) params.taskId = taskId

    const open = () => {
      if (sidebarRight === null || sidebarRight === undefined || typeof sidebarRight.openTab !== 'function') {
        throw new Error('sidebarRight.openTab is unavailable')
      }
      sidebarRight.openTab(SESSION_PANEL_KIND, { params, revealIfOpened: true })
    }

    // Already on screen in that session: opening is synchronous.
    if (mountedSessionId(sidebarRight) === target) {
      try {
        open()
        return true
      } catch {
        // Fall through to the session-switch path.
      }
    }

    try {
      layout?.selectPanel?.(null)
    } catch {
      // No layout service: try the workspace switch anyway.
    }
    if (uiWorkspace === null || uiWorkspace === undefined || typeof uiWorkspace.openSession !== 'function') {
      return false
    }
    try {
      uiWorkspace.openSession(target)
    } catch {
      return false
    }
    // The conversation (and its right sidebar) mounts on a later frame.
    setTimeout(() => {
      try {
        open()
      } catch {
        // No right sidebar in this profile: the session switch still happened.
      }
    }, 200)
    return true
  }

  /**
   * 隐藏本插件所有已打开的会话面板（进入全局页时调用，保证互斥）。
   *
   * @param {string[]} [ids] 省略时从 sessions 快照枚举。
   * @returns {number} 隐藏的 tab 数
   */
  function hideSessionPanels(ids = undefined) {
    if (
      sidebarRight === null
      || sidebarRight === undefined
      || typeof sidebarRight.tabsIn !== 'function'
      || typeof sidebarRight.hide !== 'function'
    ) {
      return 0
    }
    const sessionIds = Array.isArray(ids) ? ids : sessionIdsOf(sessions)
    let hidden = 0
    for (const sessionId of sessionIds) {
      if (typeof sessionId !== 'string' || sessionId === '') continue
      let tabs
      try {
        tabs = sidebarRight.tabsIn(sessionId)
      } catch {
        continue
      }
      if (!Array.isArray(tabs)) continue
      for (const tab of tabs) {
        if (tab?.kind !== SESSION_PANEL_KIND) continue
        const tabId = nonEmptyString(tab.id)
        if (tabId === null) continue
        try {
          sidebarRight.hide(tabId)
          hidden += 1
        } catch {
          // A tab that already closed itself needs no error.
        }
      }
    }
    return hidden
  }

  return { requestGlobalTab, takeGlobalTab, subscribe, getSnapshot, openGlobalPage, openSessionPanel, hideSessionPanels }
}
