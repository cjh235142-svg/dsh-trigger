/**
 * Interaction props for a clickable data-table row.
 *
 * Kept framework-free so the keyboard contract can be unit-tested without a DOM.
 * The row keeps its implicit/`row` semantics instead of becoming `role="button"`:
 * task rows contain real buttons and links, and a button role would hide those
 * interactive children from assistive technology. Focusability + Enter/Space
 * activation gives the same keyboard reachability without that cost.
 */

/** Keys that activate the focused row. `Spacebar` is the legacy IE/Edge name. */
export const ROW_ACTIVATION_KEYS = Object.freeze(['Enter', ' ', 'Spacebar'])

/**
 * @param {unknown} row
 * @param {((row: any) => void) | undefined} onRowClick
 * @returns {Record<string, any>}
 */
export function tableRowProps(row, onRowClick) {
  if (typeof onRowClick !== 'function') return {}
  return {
    role: 'row',
    tabIndex: 0,
    style: { cursor: 'pointer' },
    onClick: () => onRowClick(row),
    onKeyDown: (event) => {
      const key = event?.key
      if (!ROW_ACTIVATION_KEYS.includes(key)) return
      // Key events bubble from the row's own buttons/links (e.g. Delete):
      // activating the row for those would fire both actions. Only handle keys
      // originating from the focused row itself.
      const target = event?.target
      const currentTarget = event?.currentTarget
      if (target !== undefined && currentTarget !== undefined && target !== currentTarget) return
      event.preventDefault?.()
      onRowClick(row)
    },
  }
}
