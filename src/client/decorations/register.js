/**
 * Defensive slot registration for P7 decorations/settings.
 *
 * Older Hosts (or profiles without a given UI package) may not expose a slot.
 * `slots.inject` can throw (or simply never call back); either way the manager
 * page must keep working. `bindSlot` isolates that failure, reports it once as
 * a warning and leaves a disposer when the Host accepted the registration.
 */

/**
 * @param {string} name
 * @param {unknown} error
 */
export function warnSlotUnavailable(name, error) {
  try {
    console.warn(`[dsh-trigger] slot "${name}" unavailable`, error)
  } catch {
    // Console may be unavailable in exotic environments.
  }
}

/**
 * Report an optional UI package that is not mounted in this profile.
 *
 * The manager page, task detail tab and sidebar entry do not need these
 * services; only the decorations owned by that package are skipped.
 *
 * @param {string} name
 * @param {unknown} [detail]
 */
export function warnServiceUnavailable(name, detail = undefined) {
  try {
    console.warn(
      `[dsh-trigger] optional service "${name}" unavailable; its decorations are skipped`,
      detail,
    )
  } catch {
    // Console may be unavailable in exotic environments.
  }
}

/**
 * @param {{
 *   inject: (name: string, factory: () => any) => any,
 *   register: (definition: Record<string, any>, component: any) => any,
 * } | null | undefined} slots
 * @param {string} name - slot seat name.
 * @param {Record<string, any>} definition - `slots.register` registration shape.
 * @param {any} component - React component rendered by the seat.
 * @param {(dispose: unknown) => void} [collect] - receives the injected disposer.
 * @param {(name: string, error: unknown) => void} [onError]
 * @returns {boolean} whether the registration attempt succeeded.
 */
export function bindSlot(slots, name, definition, component, collect = () => {}, onError = warnSlotUnavailable) {
  try {
    if (slots === null || slots === undefined || typeof slots.inject !== 'function') {
      throw new Error('slots.inject is unavailable')
    }
    const dispose = slots.inject(name, () => slots.register(definition, component))
    try {
      collect(dispose)
    } catch {
      // Disposer collection is the caller's concern; don't fail the seat.
    }
    return true
  } catch (error) {
    onError(name, error)
    return false
  }
}
