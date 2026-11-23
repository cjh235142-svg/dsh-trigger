/**
 * P9 composer calendar icon — opens the current session's trigger calendar page.
 *
 * 设计见《P9-全局与会话分离重构详细设计》§4.5：坐在
 * `conversation.input.left`（order 30，紧跟 cosplay 的 20），渲染 shared/ui.jsx
 * 的 `CalendarIcon` 小按钮；`sessionId` 为空不渲染；点击回调 `onOpen(sessionId)`。
 *
 * @module dsh-trigger/client/decorations/ComposerCalendarButton
 */

import { CalendarIcon } from '../shared/ui.jsx'

/**
 * @param {{
 *   sessionId?: string | null,
 *   onOpen?: (sessionId: string) => void,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 * }} props
 */
export function ComposerCalendarButton({ sessionId = null, onOpen = undefined, t }) {
  if (typeof sessionId !== 'string' || sessionId === '') return null
  const label = t('composer.calendarTitle')
  return (
    <button
      type="button"
      className="dsh-trigger-composer-calendar"
      aria-label={label}
      title={label}
      onClick={() => {
        if (typeof onOpen === 'function') onOpen(sessionId)
      }}
    >
      <CalendarIcon size={16} />
    </button>
  )
}
