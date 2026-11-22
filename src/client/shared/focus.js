/**
 * Focus helpers for the dialog (and any future overlay).
 *
 * Kept DOM-agnostic and free of React so the Tab-cycle logic is testable in
 * plain Node: callers pass a container that only has to implement
 * `querySelectorAll()`, and every returned node only needs the small subset of
 * properties this module reads (`disabled`, `hidden`, `tabIndex`,
 * `getAttribute`, `focus`).
 */

/**
 * Elements the browser considers keyboard focusable by default. `tabindex`
 * values are filtered again in `isFocusable` (e.g. a `<button tabindex="-1">`).
 */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  '[tabindex]',
].join(',')

/**
 * @param {any} element
 * @returns {boolean}
 */
export function isFocusable(element) {
  if (element === null || typeof element !== 'object') return false
  if (element.disabled === true) return false
  if (element.hidden === true) return false
  if (typeof element.tabIndex === 'number' && element.tabIndex < 0) return false
  if (element.getAttribute?.('hidden') !== null && element.getAttribute?.('hidden') !== undefined) return false
  if (element.getAttribute?.('aria-hidden') === 'true') return false
  if (element.type === 'hidden') return false
  return true
}

/**
 * Collect focusable nodes in document order.
 *
 * @param {any} container
 * @returns {any[]}
 */
export function focusableElements(container) {
  if (container === null || container === undefined) return []
  if (typeof container.querySelectorAll !== 'function') return []
  const nodes = container.querySelectorAll(FOCUSABLE_SELECTOR)
  if (nodes === null || nodes === undefined || typeof nodes[Symbol.iterator] !== 'function') return []
  return Array.from(nodes).filter(isFocusable)
}

/**
 * Index the next Tab / Shift+Tab target lands on.
 *
 * `-1` means "nothing focusable". A current index outside the list (focus on
 * the dialog container itself, or a detached element) falls back to the first
 * element for Tab and the last for Shift+Tab.
 *
 * @param {number} currentIndex
 * @param {number} count
 * @param {boolean} shiftKey
 * @returns {number}
 */
export function tabTargetIndex(currentIndex, count, shiftKey) {
  if (!Number.isInteger(count) || count <= 0) return -1
  const backwards = shiftKey === true
  if (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= count) {
    return backwards ? count - 1 : 0
  }
  return backwards
    ? (currentIndex - 1 + count) % count
    : (currentIndex + 1) % count
}

/**
 * Resolve the Tab target for a dialog: the focusable list, the current index
 * and the node to focus (wrapping at both ends).
 *
 * @param {any} container
 * @param {any} activeElement
 * @param {boolean} shiftKey
 * @returns {{ items: any[], index: number, targetIndex: number, target: any | null }}
 */
export function nextFocusTarget(container, activeElement, shiftKey) {
  const items = focusableElements(container)
  const index = items.indexOf(activeElement)
  const targetIndex = tabTargetIndex(index, items.length, shiftKey)
  return {
    items,
    index,
    targetIndex,
    target: targetIndex < 0 ? null : items[targetIndex],
  }
}
