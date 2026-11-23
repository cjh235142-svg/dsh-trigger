/**
 * `conversation.chat.turnTail` seat — the trigger attribution chip beneath a
 * Turn whose user message was delivered by a trigger task (P7 §1.3).
 *
 * The Host already renders its own trigger notice; this chip only adds the
 * task/trigger/time attribution and never replaces the host renderer. Turns
 * without `turn.data.get('trigger-delivery')` render nothing.
 *
 * P8 browser verification item: a real trigger-delivered Turn (live Host event
 * log) must be observed to confirm the capture Definition sees the persisted
 * `source` metadata and that the chip renders under the real turn tail. Unit
 * tests cover the projection only; no browser/event-log assertion exists yet.
 */

import { useLocale, useNow } from '../shared/hooks.js'
import { Chip } from '../shared/ui.jsx'
import { triggerSourceLabel } from './model.js'

/**
 * @param {{
 *   turn?: { data?: { get?: (key: string) => any } } | null,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   localeService?: { subscribe: Function, getSnapshot: Function } | null,
 *   open?: (taskId: string) => void,
 * }} props
 */
export function TriggerDeliveryChip({ turn, t, localeService = null, open = undefined }) {
  const locale = useLocale(localeService)
  const now = useNow(30000)
  const state = turn?.data?.get?.('trigger-delivery')
  if (state === null || typeof state !== 'object') return null
  const source = state.source
  if (source === null || typeof source !== 'object') return null
  const firedAt = typeof source.firedAt === 'number' ? source.firedAt : state.firedAt
  const view = triggerSourceLabel(
    typeof firedAt === 'number' ? { ...source, firedAt } : source,
    now,
    t,
    locale,
  )
  if (view === null) return null
  const taskId = typeof source.taskId === 'string' && source.taskId !== '' ? source.taskId : null
  const label = (
    <Chip tone="accent" title={view.title}>
      {view.label}
    </Chip>
  )
  // P9: the attribution chip opens that session's trigger list (when the host
  // seat supplies a navigation callback).
  if (typeof open !== 'function' || taskId === null) {
    return (
      <div className="dsh-trigger-turn-tail" data-trigger-turn-tail="">
        {label}
      </div>
    )
  }
  return (
    <div className="dsh-trigger-turn-tail" data-trigger-turn-tail="">
      <button
        type="button"
        className="dsh-trigger-turn-tail-button"
        title={view.title}
        onClick={() => open(taskId)}
      >
        {label}
      </button>
    </div>
  )
}
