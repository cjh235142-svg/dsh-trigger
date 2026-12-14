/**
 * Injected stylesheet (no CSS artifact).
 *
 * Only host theme tokens (`--dsw-alias-*`) with safe fallbacks are used, so the
 * manager follows light/dark themes automatically. Every class is prefixed
 * with `dsh-trigger-` to avoid touching host styles.
 */

export const STYLE_ELEMENT_ID = 'dsh-trigger-styles'

export const STYLE_TEXT = `
.dsh-trigger-page {
  display: flex;
  flex-direction: column;
  gap: 18px;
  box-sizing: border-box;
  height: 100%;
  padding: 24px clamp(16px, 3vw, 36px) 40px;
  overflow: auto;
  color: var(--dsw-alias-label-primary, #1f2329);
  background: var(--dsw-alias-bg-base, transparent);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.5;
  /* P10b #14/#15: one derived width scale.
     cell = 88px square → grid = 7*88 + 6*4 = 640
     calendar main = grid + card padding/border = 668
     content max = main + gap 16 + selected-day pane 316 = 1000 */
  --dsh-trigger-cal-cell: 88px;
  --dsh-trigger-cal-gap: 4px;
  --dsh-trigger-cal-grid: calc(7 * var(--dsh-trigger-cal-cell) + 6 * var(--dsh-trigger-cal-gap));
  --dsh-trigger-cal-main: calc(var(--dsh-trigger-cal-grid) + 28px);
  --dsh-trigger-content-max: calc(var(--dsh-trigger-cal-main) + 16px + 316px);
}
/* Every tab shares this width; wide windows center it instead of stretching
   the calendar cells into wide rectangles (#14/#15). */
.dsh-trigger-page-inner {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  max-width: var(--dsh-trigger-content-max);
  margin-inline: auto;
  min-width: 0;
  /* 高度不足时整页滚动，而不是把日历/卡片压扁（#5）。 */
  flex: 0 0 auto;
}
.dsh-trigger-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.dsh-trigger-title-group { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-trigger-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; }
.dsh-trigger-subtitle { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 12px; }
.dsh-trigger-panel-icon { color: inherit; }
.dsh-trigger-panel-icon.is-active { color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

.dsh-trigger-scope {
  display: inline-flex;
  padding: 2px;
  gap: 2px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.03));
}
.dsh-trigger-scope-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 13px;
  padding: 5px 12px;
  border-radius: 7px;
  cursor: pointer;
}
.dsh-trigger-scope-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-scope-btn[aria-pressed='true'] {
  background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-base, #fff));
  color: var(--dsw-alias-label-primary, #1f2329);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}
.dsh-trigger-scope-btn:disabled { opacity: 0.45; cursor: not-allowed; }

.dsh-trigger-scope-summary {
  margin-top: 2px;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.dsh-trigger-scope-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 0 0 10px;
  padding: 6px 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
}
.dsh-trigger-refresh-label { margin-left: 4px; }

.dsh-trigger-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  padding: 4px 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, transparent);
  color: var(--dsw-alias-label-primary, #1f2329);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.dsh-trigger-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dsh-trigger-btn:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }
.dsh-trigger-btn-primary {
  border-color: transparent;
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
.dsh-trigger-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, #3f59d6); }
.dsh-trigger-btn-icon { padding: 4px; width: 30px; }
.dsh-trigger-btn-quiet { border-color: transparent; background: transparent; }
.dsh-trigger-btn-danger { color: var(--dsw-alias-state-error-primary, #d93026); }

.dsh-trigger-tabs {
  display: flex;
  flex: 0 0 auto;
  min-height: 39px;
  align-items: center;
  gap: 4px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  overflow-x: auto;
  overflow-y: hidden;
}
.dsh-trigger-tab {
  appearance: none;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 13px;
  padding: 8px 12px;
  cursor: pointer;
  white-space: nowrap;
}
.dsh-trigger-tab:hover { color: var(--dsw-alias-label-primary, #1f2329); }
.dsh-trigger-tab[aria-selected='true'] {
  color: var(--dsw-alias-label-primary, #1f2329);
  border-bottom-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font-weight: 600;
}
.dsh-trigger-tab:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: -2px; }

.dsh-trigger-tabpanel { display: flex; flex-direction: column; gap: 16px; }

.dsh-trigger-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1, rgba(255, 255, 255, 0.6));
  overflow: hidden;
}
.dsh-trigger-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 0;
}
.dsh-trigger-card-title { margin: 0; font-size: 13px; font-weight: 600; }
.dsh-trigger-card-sub { margin: 2px 0 0; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; }
.dsh-trigger-card-actions { display: flex; align-items: center; gap: 4px; }
.dsh-trigger-card-body { padding: 10px 14px 14px; min-width: 0; }

.dsh-trigger-dashboard {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr);
  gap: 16px;
  align-items: start;
}
.dsh-trigger-dashboard-main { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.dsh-trigger-dashboard-side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }

.dsh-trigger-cal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-cal-title { margin: 0; font-size: 14px; font-weight: 600; }
.dsh-trigger-cal-controls { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dsh-trigger-seg { display: inline-flex; border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12)); border-radius: 8px; overflow: hidden; }
.dsh-trigger-seg-btn {
  appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit; font-size: 12px; padding: 4px 10px; cursor: pointer;
}
.dsh-trigger-seg-btn[aria-pressed='true'] { background: var(--dsw-alias-bg-layer-3, #fff); color: var(--dsw-alias-label-primary, #1f2329); font-weight: 600; }

.dsh-trigger-cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
  margin-top: 10px;
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 11px;
  text-align: center;
}
.dsh-trigger-cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; margin-top: 4px; }
/* #14: inside the manager page, cap the month grid at the max width where a
   date cell is a square and center it; the cell keeps width == height. */
.dsh-trigger-page .dsh-trigger-cal-grid,
.dsh-trigger-page .dsh-trigger-cal-weekdays {
  max-width: var(--dsh-trigger-cal-grid);
  margin-inline: auto;
}
.dsh-trigger-page .dsh-trigger-cal-cell {
  aspect-ratio: 1 / 1;
  min-height: 0;
  height: auto;
}
.dsh-trigger-cal-cell {
  appearance: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 76px;
  padding: 4px 5px;
  /* Constant 2px border on every cell: the selected state only changes the
     border color, so its content never shifts. */
  border: 2px solid transparent;
  border-radius: 8px;
  /* Slightly lighter than the calendar card so standalone day tiles read as
     separate squares even though weekday labels are centered. */
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05));
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
}
.dsh-trigger-cal-cell:hover { border-color: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.16)); }
.dsh-trigger-cal-cell:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }
.dsh-trigger-cal-cell.is-outside { opacity: 0.45; background: transparent; }
.dsh-trigger-cal-cell.is-today {
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  border-color: transparent;
  color: #fff;
}
.dsh-trigger-cal-cell.is-selected {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dsh-trigger-cal-day { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary, #5c626b); }
.dsh-trigger-cal-cell.is-today .dsh-trigger-cal-day { color: #fff; }
.dsh-trigger-cal-cell.is-today .dsh-trigger-cal-chip { background: rgba(255, 255, 255, 0.22); color: #fff; }
.dsh-trigger-cal-cell.is-today .dsh-trigger-cal-more { color: rgba(255, 255, 255, 0.88); }
.dsh-trigger-cal-chip {
  display: flex;
  align-items: baseline;
  gap: 4px;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-3, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 10px;
  line-height: 1.35;
}
.dsh-trigger-cal-chip.is-approx { font-style: italic; }
.dsh-trigger-cal-chip-time { flex: 0 0 auto; font-variant-numeric: tabular-nums; opacity: 0.75; }
.dsh-trigger-cal-chip-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-cal-more { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 10px; }

.dsh-trigger-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin-top: 8px; }
.dsh-trigger-week-day {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 120px;
  padding: 5px;
  border: 2px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
  border-radius: 8px;
}
.dsh-trigger-week-day.is-today { background: var(--dsw-alias-state-business-primary, #4d6bfe); border-color: transparent; color: #fff; }
.dsh-trigger-week-day.is-selected { border-color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-week-day.is-today .dsh-trigger-week-head { color: #fff; }
.dsh-trigger-week-day.is-today .dsh-trigger-cal-chip { background: rgba(255, 255, 255, 0.22); color: #fff; }
.dsh-trigger-week-head { font-size: 11px; color: var(--dsw-alias-label-secondary, #5c626b); }

.dsh-trigger-list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-list-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 4px;
  border-radius: 6px;
  min-width: 0;
}
.dsh-trigger-list-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04)); }
.dsh-trigger-row-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.dsh-trigger-row-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.dsh-trigger-row-meta { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-row-time.is-expired { color: var(--dsw-alias-state-warn-primary, #d97706); }
.dsh-trigger-row-time { color: var(--dsw-alias-label-secondary, #5c626b); font-size: 11px; white-space: nowrap; }

.dsh-trigger-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.dsh-trigger-stat {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02));
}
.dsh-trigger-stat-value { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.dsh-trigger-stat-label { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 10px; }
.dsh-trigger-stat-wide { grid-column: span 2; }
.dsh-trigger-type-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }

.dsh-trigger-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 10px;
  white-space: nowrap;
}
.dsh-trigger-chip.is-accent { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 14%, transparent); color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-chip.is-muted { color: var(--dsw-alias-label-tertiary, #8a9099); }
.dsh-trigger-chip.is-danger { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93026) 14%, transparent); color: var(--dsw-alias-state-error-primary, #d93026); }

.dsh-trigger-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 28px 16px;
  text-align: center;
}
.dsh-trigger-empty-art { color: var(--dsw-alias-illustration-detail, var(--dsw-alias-label-tertiary, #8a9099)); opacity: 0.8; }
.dsh-trigger-empty-title { margin: 0; font-size: 14px; font-weight: 600; }
.dsh-trigger-empty-desc { margin: 0; max-width: 42ch; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 12px; }

.dsh-trigger-loading { display: flex; flex-direction: column; gap: 8px; padding: 10px 0; }
.dsh-trigger-skeleton {
  height: 12px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-skeleton, rgba(0, 0, 0, 0.08));
  animation: dsh-trigger-pulse 1.4s ease-in-out infinite;
}
.dsh-trigger-skeleton.is-wide { width: 78%; }
.dsh-trigger-skeleton.is-narrow { width: 46%; }
@keyframes dsh-trigger-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
.dsh-trigger-loading-label { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 12px; }

.dsh-trigger-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93026) 35%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93026) 8%, transparent);
  color: var(--dsw-alias-state-error-primary, #d93026);
  font-size: 12px;
}
.dsh-trigger-error-text { min-width: 0; overflow-wrap: anywhere; }
.dsh-trigger-error-actions { display: flex; gap: 6px; flex: 0 0 auto; }

.dsh-trigger-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.38);
}
.dsh-trigger-dialog {
  width: min(520px, 100%);
  max-height: min(70vh, 640px);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.1));
  border-radius: 12px;
  background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base, #fff));
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22);
  overflow: hidden;
}
.dsh-trigger-dialog:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dsh-trigger-dialog-head { display: flex; align-items: flex-start; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08)); }
.dsh-trigger-dialog-head-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.dsh-trigger-dialog-title { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 600; }
.dsh-trigger-dialog-subtitle { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; font-weight: 400; color: var(--dsw-alias-label-tertiary, #8a9099); }
.dsh-trigger-dialog-head-extra { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex: 0 0 auto; min-width: 0; }
.dsh-trigger-dialog-head > .dsh-trigger-btn-icon { margin-left: auto; }
.dsh-trigger-config-head-extra { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
.dsh-trigger-duration { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dsh-trigger-duration-value { flex: 1 1 auto; min-width: 0; }
.dsh-trigger-duration-unit { flex: 0 0 92px; width: 92px; }
.dsh-trigger-dialog-body { padding: 12px 16px; overflow: auto; }
.dsh-trigger-dialog-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08)); }

.dsh-trigger-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 34px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.2));
  cursor: pointer;
  transition: background 120ms ease;
}
.dsh-trigger-switch[aria-checked='true'] { background: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-switch:disabled { opacity: 0.5; cursor: not-allowed; }
.dsh-trigger-switch-knob { width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); transition: transform 120ms ease; }
.dsh-trigger-switch[aria-checked='true'] .dsh-trigger-switch-knob { transform: translateX(14px); }

.dsh-trigger-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.dsh-trigger-table th, .dsh-trigger-table td { padding: 6px 8px; text-align: left; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06)); }
.dsh-trigger-table th { color: var(--dsw-alias-label-tertiary, #8a9099); font-weight: 500; font-size: 11px; }
.dsh-trigger-table tbody tr:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.03)); }
.dsh-trigger-table tbody tr[tabindex] { cursor: pointer; }
.dsh-trigger-table tbody tr[tabindex]:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: -2px; }
.dsh-trigger-sessions-tab { display: flex; flex-direction: column; gap: 8px; }
.dsh-trigger-session-cell { display: inline-flex; align-items: baseline; gap: 6px; }
.dsh-trigger-session-name { font-weight: 500; }

.dsh-trigger-placeholder {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 24px;
  border: 1px dashed var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));
  border-radius: 12px;
  color: var(--dsw-alias-label-secondary, #5c626b);
}
.dsh-trigger-placeholder-title { margin: 0; font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, #1f2329); }
.dsh-trigger-placeholder-desc { margin: 0; font-size: 12px; max-width: 70ch; }

.dsh-trigger-legend { display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; }
.dsh-trigger-footnote { margin: 0; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; }

.dsh-trigger-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}


/* ------------------------------------------------------------- P4 forms */

.dsh-trigger-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.dsh-trigger-toolbar-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-filter-labeled { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-trigger-filter-label { font-size: 11px; color: var(--dsw-alias-label-tertiary, #8a9099); white-space: nowrap; }
.dsh-trigger-type-filter { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; }
.dsh-trigger-filter-btn {
  appearance: none;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 11px;
  padding: 2px 8px;
  cursor: pointer;
  white-space: nowrap;
}
.dsh-trigger-filter-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-filter-btn[aria-pressed='true'] {
  border-color: transparent;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 16%, transparent);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font-weight: 600;
}
.dsh-trigger-search { min-width: 180px; flex: 1 1 180px; max-width: 320px; }
.dsh-trigger-table-wrap { width: 100%; overflow-x: auto; }
.dsh-trigger-task-name { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-trigger-task-name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-link {
  appearance: none;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font: inherit;
  font-size: inherit;
  text-align: left;
  cursor: pointer;
  max-width: 22ch;
}
.dsh-trigger-link:hover { text-decoration: underline; }
.dsh-trigger-link:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; border-radius: 3px; }
.dsh-trigger-task-actions { display: inline-flex; align-items: center; gap: 2px; }
.dsh-trigger-status-cell { display: inline-flex; align-items: center; gap: 5px; }
.dsh-trigger-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-alias-label-tertiary, #8a9099);
  flex: 0 0 auto;
}
.dsh-trigger-dot.is-on { background: var(--dsw-alias-state-business-primary, #4d6bfe); }

.dsh-trigger-notice {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 30%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 8%, transparent);
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 12px;
}

.dsh-trigger-input,
.dsh-trigger-textarea,
.dsh-trigger-select {
  box-sizing: border-box;
  width: 100%;
  min-height: 30px;
  padding: 5px 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));
  border-radius: 8px;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1f2329);
  font: inherit;
  font-size: 13px;
}
.dsh-trigger-textarea { resize: vertical; min-height: 64px; line-height: 1.45; }
.dsh-trigger-select { padding-right: 24px; }
.dsh-trigger-input:focus-visible,
.dsh-trigger-textarea:focus-visible,
.dsh-trigger-select:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: 1px;
}
.dsh-trigger-input:disabled,
.dsh-trigger-textarea:disabled,
.dsh-trigger-select:disabled { opacity: 0.55; }
.dsh-trigger-code-input,
.dsh-trigger-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
.dsh-trigger-number { text-align: right; font-variant-numeric: tabular-nums; }

.dsh-trigger-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-trigger-field-label {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
  font-weight: 500;
}
.dsh-trigger-field-required { color: var(--dsw-alias-state-error-primary, #d93026); }
.dsh-trigger-field-hint { margin: 0; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; }
.dsh-trigger-field-error { margin: 0; color: var(--dsw-alias-state-error-primary, #d93026); font-size: 11px; }
.dsh-trigger-fieldset {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  margin: 0;
  padding: 10px 12px 12px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  border-radius: 10px;
}
.dsh-trigger-fieldset-legend {
  padding: 0 4px;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
  font-weight: 600;
}
.dsh-trigger-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 13px;
  cursor: pointer;
}
.dsh-trigger-checkbox input { accent-color: var(--dsw-alias-state-business-primary, #4d6bfe); }

.dsh-trigger-form { display: flex; flex-direction: column; gap: 12px; }
.dsh-trigger-form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.dsh-trigger-form-more { display: flex; justify-content: flex-start; }
.dsh-trigger-form-optional {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px dashed var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));
  border-radius: 10px;
}
.dsh-trigger-form-invalid { margin: 0; color: var(--dsw-alias-state-error-primary, #d93026); font-size: 12px; }
.dsh-trigger-dialog-form { width: min(840px, 100%); max-height: min(88vh, 900px); }
.dsh-trigger-trigger-fields { display: flex; flex-direction: column; gap: 10px; }

.dsh-trigger-actions-editor { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dsh-trigger-actions-editor-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-trigger-action-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-action-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.015));
}
.dsh-trigger-action-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-action-head .dsh-trigger-select { flex: 1 1 180px; }
.dsh-trigger-action-index { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; font-variant-numeric: tabular-nums; }
.dsh-trigger-action-buttons { display: inline-flex; align-items: center; gap: 2px; margin-left: auto; }

.dsh-trigger-list-editor { display: flex; flex-direction: column; gap: 6px; }
.dsh-trigger-list-editor-items { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-list-editor-item { display: flex; align-items: center; gap: 6px; }

.dsh-trigger-taginput { display: flex; flex-direction: column; gap: 6px; }
.dsh-trigger-taginput-tags { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 4px 1px 8px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05));
  font-size: 11px;
}
.dsh-trigger-tag-remove {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font: inherit;
  line-height: 1;
  cursor: pointer;
  padding: 2px 4px;
}
.dsh-trigger-taginput-row { display: flex; align-items: center; gap: 6px; }
.dsh-trigger-inline-edit {
  appearance: none;
  border: 1px dashed transparent;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  padding: 1px 4px;
  cursor: text;
}
.dsh-trigger-inline-edit:hover { border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14)); }

.dsh-trigger-confirm-body { color: var(--dsw-alias-label-primary, #1f2329); font-size: 13px; line-height: 1.5; }

/* ------------------------------------------------------------ P4 detail */

.dsh-trigger-detail { display: flex; flex-direction: column; gap: 12px; padding: 12px; min-width: 0; }
.dsh-trigger-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-detail-title { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-trigger-detail-title h3 { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.dsh-trigger-detail-badges { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dsh-trigger-detail-actions { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
.dsh-trigger-detail-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding-top: 8px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.dsh-trigger-detail-section h4 {
  margin: 0;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.dsh-trigger-detail-summary { margin: 0; font-size: 12px; overflow-wrap: anywhere; }
.dsh-trigger-detail-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.dsh-trigger-stat-value-small { font-size: 11px; font-weight: 500; overflow-wrap: anywhere; }
.dsh-trigger-code {
  margin: 0;
  padding: 8px;
  max-height: 180px;
  overflow: auto;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05));
  color: var(--dsw-alias-label-primary, #1f2329);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dsh-trigger-kv { display: flex; flex-direction: column; gap: 4px; margin: 0; }
.dsh-trigger-kv-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 12px; }
.dsh-trigger-kv-row dt { color: var(--dsw-alias-label-tertiary, #8a9099); }
.dsh-trigger-kv-row dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }

/* ---------------------------------------------------------- P5 records */

.dsh-trigger-chip.is-success {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 14%, transparent);
  color: var(--dsw-alias-state-success-primary, #1a9c5b);
}
.dsh-trigger-records { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-trigger-records .dsh-trigger-select { width: auto; max-width: 220px; }
.dsh-trigger-records-dates { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-records-dates .dsh-trigger-input { width: auto; }
.dsh-trigger-records-time {
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-variant-numeric: tabular-nums;
}
.dsh-trigger-records-summary {
  display: block;
  max-width: 44ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-trigger-records-result { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.dsh-trigger-records-loadmore { display: flex; justify-content: center; padding: 4px 0; }
.dsh-trigger-dialog-records { width: min(680px, 100%); max-height: min(86vh, 880px); }
.dsh-trigger-records-detail { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-trigger-records-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dsh-trigger-records-detail-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-trigger-records-detail-title h4 { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.dsh-trigger-records-detail .dsh-trigger-kv-row { align-items: flex-start; }
.dsh-trigger-records-detail .dsh-trigger-kv-row dt { flex: 0 0 auto; }
.dsh-trigger-records-detail .dsh-trigger-kv-row dd {
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}
.dsh-trigger-records-list { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.dsh-trigger-records-json-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dsh-trigger-records-json { max-height: 260px; }

/* ------------------------------------------------------ P6 variables/pools/security */

.dsh-trigger-variables { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-trigger-var-name { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-trigger-var-name-text { font-size: 12px; overflow-wrap: anywhere; }
.dsh-trigger-var-name-input { width: 240px; min-width: 240px; max-width: 100%; }
.dsh-trigger-var-value { display: block; max-width: 48ch; overflow-wrap: anywhere; }
.dsh-trigger-var-editor { display: flex; flex-direction: column; gap: 4px; width: 240px; min-width: 0; max-width: 340px; }
.dsh-trigger-var-editor-row { display: flex; align-items: center; gap: 4px; width: 100%; min-width: 0; }
.dsh-trigger-var-editor-row .dsh-trigger-select { flex: 0 0 82px; width: 82px; min-width: 0; }
.dsh-trigger-var-editor-row .dsh-trigger-var-value-control { flex: 1 1 auto; width: auto; min-width: 0; }
.dsh-trigger-var-actions { display: flex; align-items: center; gap: 4px; }

.dsh-trigger-pools { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-trigger-kind-switch {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 2px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 9px;
  align-self: flex-start;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.03));
}
.dsh-trigger-kind-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 13px;
  padding: 5px 12px;
  border-radius: 7px;
  cursor: pointer;
}
.dsh-trigger-kind-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-kind-btn[aria-pressed='true'] {
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1f2329);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}
.dsh-trigger-kind-switch .dsh-trigger-footnote { padding: 0 8px 0 2px; }
.dsh-trigger-pools-layout {
  display: grid;
  grid-template-columns: minmax(200px, 260px) minmax(0, 1fr);
  gap: 12px;
  align-items: stretch;
  min-width: 0;
  min-height: 360px;
}
.dsh-trigger-pools-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02));
}
.dsh-trigger-pools-list-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.dsh-trigger-pool-items { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-pool-item-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
.dsh-trigger-pool-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-trigger-pool-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-pool-item.is-active {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  background: var(--dsw-alias-bg-base, #fff);
}
.dsh-trigger-pool-item-name { font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
.dsh-trigger-pool-item-meta {
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dsh-trigger-pools-detail {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 10px;
}
.dsh-trigger-pools-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-pools-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-trigger-pools-title h3 { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.dsh-trigger-pools-head-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dsh-trigger-pool-entry-value { display: block; max-width: 52ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-pool-entry-actions { display: flex; align-items: center; gap: 4px; }
.dsh-trigger-preview {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05));
}
.dsh-trigger-preview-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-preview-head h4 { margin: 0; font-size: 12px; font-weight: 600; }
.dsh-trigger-preview-head .dsh-trigger-btn { margin-left: auto; }
.dsh-trigger-preview-list { display: flex; flex-direction: column; gap: 3px; margin: 0; padding-left: 18px; }
.dsh-trigger-preview-item { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 12px; }
.dsh-trigger-preview-value { min-width: 0; overflow-wrap: anywhere; }
.dsh-trigger-dialog-pool-entry { width: min(560px, 100%); }
.dsh-trigger-dialog-action-editor { width: min(640px, 100%); max-height: min(82vh, 760px); }
.dsh-trigger-dialog-filter-editor { width: min(680px, 100%); max-height: min(82vh, 760px); }

/* P10c visual action / filter editors */
.dsh-trigger-config-summary {
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.dsh-trigger-config-summary.is-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; max-height: 96px; overflow: auto; }
.dsh-trigger-editor { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dsh-trigger-editor-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 46px;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02));
  min-width: 0;
}
.dsh-trigger-editor-row { display: flex; align-items: center; gap: 4px; min-width: 0; border-radius: 6px; }
.dsh-trigger-editor-row.is-editing { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 12%, transparent); }
.dsh-trigger-editor-row-main {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  align-items: baseline;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 5px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-trigger-editor-row-main:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-editor-kind { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-trigger-editor-value { min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-filter-row-main { grid-template-columns: minmax(0, 1fr) 56px minmax(0, 1fr); }
.dsh-trigger-filter-op { color: var(--dsw-alias-label-secondary, #5c626b); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; text-align: center; }
.dsh-trigger-editor-add {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
}
.dsh-trigger-editor-add-actions { display: flex; justify-content: flex-end; gap: 8px; }
.dsh-trigger-filter-inputs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-filter-inputs .dsh-trigger-input { flex: 1 1 120px; min-width: 90px; }
.dsh-trigger-filter-inputs .dsh-trigger-select { flex: 0 0 76px; width: 76px; }

.dsh-trigger-security { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dsh-trigger-sandbox {
  display: block;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  font-size: 12px;
}
.dsh-trigger-sandbox.is-success {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 12%, transparent);
  color: var(--dsw-alias-state-success-primary, #1a9c5b);
}
.dsh-trigger-sandbox.is-warning {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 12%, transparent);
  color: var(--dsw-alias-state-warning-primary, #b45309);
}
.dsh-trigger-security-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
  align-items: start;
}
.dsh-trigger-security-section { min-width: 0; }
.dsh-trigger-security-section .dsh-trigger-textarea { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.dsh-trigger-security-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-security-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.dsh-trigger-security-danger { flex: 1 1 240px; color: var(--dsw-alias-state-warning-primary, #b45309); }

.dsh-trigger-session-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 240px;
  min-width: 0;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 13px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.dsh-trigger-session-chip:hover {
  color: var(--dsw-alias-label-primary, #1f2329);
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06));
}
.dsh-trigger-session-chip:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: 2px;
}
.dsh-trigger-session-chip-glyph { flex: none; font-size: 12px; }
.dsh-trigger-session-chip-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-session-chip.is-idle { color: var(--dsw-alias-label-tertiary, #8a9099); }

.dsh-trigger-session-mark-button {
  padding: 0;
  border: 0;
  cursor: pointer;
}
.dsh-trigger-session-mark-button:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: 2px;
}
.dsh-trigger-session-mark {
  display: inline-flex;
  width: 7px;
  height: 7px;
  margin: 0 auto;
  border-radius: 50%;
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 18%, transparent);
}

.dsh-trigger-session-hover {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 12px;
}
.dsh-trigger-session-hover-title {
  padding: 2px 0 3px;
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 11px;
  font-weight: 500;
}
.dsh-trigger-session-hover-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 3px 4px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-trigger-session-hover-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06)); }
.dsh-trigger-session-hover-row:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: -2px;
}
.dsh-trigger-session-hover-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-session-hover-meta,
.dsh-trigger-session-hover-note,
.dsh-trigger-session-hover-more {
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 11px;
  line-height: 16px;
}
.dsh-trigger-session-hover-note { padding: 2px 4px; }
.dsh-trigger-session-hover-more { padding: 2px 4px 0; }
.dsh-trigger-session-hover-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px;
  color: var(--dsw-alias-state-error-primary, #d93026);
  font-size: 11px;
}
.dsh-trigger-session-hover-retry {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
  padding: 0;
}

.dsh-trigger-turn-tail { display: flex; margin: 4px 0; }

.dsh-trigger-settings {
  display: flex;
  flex-direction: column;
  gap: 14px;
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 14px;
  line-height: 1.5;
}
.dsh-trigger-settings-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.dsh-trigger-settings-title-group { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-trigger-settings-title { margin: 0; font-size: 18px; font-weight: 600; }
.dsh-trigger-settings-subtitle { margin: 0; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 12px; }
.dsh-trigger-settings-list {
  margin: 0;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 12px;
  overflow: hidden;
}
.dsh-trigger-settings-row {
  display: grid;
  grid-template-columns: minmax(120px, 34%) minmax(0, 1fr);
  gap: 12px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.dsh-trigger-settings-row:last-child { border-bottom: 0; }
.dsh-trigger-settings-label { color: var(--dsw-alias-label-tertiary, #8a9099); }
.dsh-trigger-settings-value {
  margin: 0;
  overflow-wrap: anywhere;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
}
.dsh-trigger-settings-value.is-warning { color: var(--dsw-alias-state-warning-primary, #b45309); }
.dsh-trigger-settings-warning {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 12%, transparent);
  color: var(--dsw-alias-state-warning-primary, #b45309);
  font-size: 12px;
}
.dsh-trigger-settings-note,
.dsh-trigger-settings-docs {
  margin: 0;
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 12px;
}
.dsh-trigger-settings-docs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-settings-docs code {
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.04));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 11px;
  overflow-wrap: anywhere;
}

/* Below the width where 88px squares fit (viewport ≈ 1320px with the shell
   sidebar), keep the old natural-height cells so chips never clip. */
@media (max-width: 1320px) {
  .dsh-trigger-page .dsh-trigger-cal-cell { aspect-ratio: auto; min-height: 76px; }
}
@media (max-width: 720px) {
  .dsh-trigger-dialog-action-editor,
  .dsh-trigger-dialog-filter-editor { width: min(100%, 100vw); }
  .dsh-trigger-page { padding: 16px 12px 32px; }
  .dsh-trigger-dashboard { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-dashboard-main, .dsh-trigger-dashboard-side { gap: 12px; }
  .dsh-trigger-cal-cell { min-height: 58px; padding: 3px 4px; }
  .dsh-trigger-cal-chip { display: none; }
  .dsh-trigger-cal-more { font-size: 9px; }
  .dsh-trigger-week { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-week-day { min-height: 0; }
  .dsh-trigger-header { align-items: stretch; }
  .dsh-trigger-dialog-form { width: min(100%, 100vw); max-height: 92vh; }
  .dsh-trigger-form-row { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-toolbar { align-items: stretch; }
  .dsh-trigger-toolbar-group { justify-content: flex-start; }
  .dsh-trigger-search { max-width: none; }
  .dsh-trigger-detail-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-trigger-pools-layout { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-var-editor { width: 100%; max-width: none; }
  .dsh-trigger-var-name-input { width: 100%; min-width: 0; }
  .dsh-trigger-security-grid { grid-template-columns: minmax(0, 1fr); }
}

/* ------------------------------------------------------------------ P9 */
.dsh-trigger-calendar-page { display: flex; flex-direction: column; gap: 12px; min-height: 0; flex: 0 0 auto; }
.dsh-trigger-calendar-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.dsh-trigger-calendar-heading { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dsh-trigger-calendar-title { font-size: 16px; font-weight: 600; margin: 0; }
.dsh-trigger-calendar-counters { display: flex; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-calendar-header-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dsh-trigger-calendar-body { display: flex; gap: 16px; align-items: stretch; min-height: 0; }
.dsh-trigger-calendar-page.is-single .dsh-trigger-calendar-body { flex-direction: column; align-items: stretch; }
.dsh-trigger-calendar-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.dsh-trigger-calendar-summaries {
  display: grid;
  gap: 12px;
  align-items: stretch;
}
/* All three in one row, or all stacked — never 2+1 (design P9 §12). */
.dsh-trigger-calendar-summaries.is-three-cols { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.dsh-trigger-calendar-summaries.is-one-col { grid-template-columns: minmax(0, 1fr); }
.dsh-trigger-calendar-summaries > .dsh-trigger-card { display: flex; flex-direction: column; min-width: 0; }
.dsh-trigger-calendar-summaries .dsh-trigger-card-body {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
}
.dsh-trigger-calendar-summaries .dsh-trigger-list { flex: 0 1 auto; }
.dsh-trigger-calendar-selected {
  box-sizing: border-box;
  flex: 0 0 316px;
  max-width: 316px;
  min-width: 0;
  border-left: 1px solid var(--dsw-alias-border-l2, #ffffff1f);
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dsh-trigger-calendar-selected > .dsh-trigger-card {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}
.dsh-trigger-calendar-selected .dsh-trigger-card-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
.dsh-trigger-calendar-page.is-single .dsh-trigger-calendar-selected { flex-basis: auto; max-width: none; border-left: 0; border-top: 1px solid var(--dsw-alias-border-l2, #ffffff1f); padding-left: 0; padding-top: 12px; align-self: auto; }
.dsh-trigger-calendar-page.is-single .dsh-trigger-calendar-selected > .dsh-trigger-card { flex: 0 0 auto; }
.dsh-trigger-calendar-page.is-single .dsh-trigger-calendar-selected .dsh-trigger-card-body { overflow: visible; }

.dsh-trigger-session-panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  padding: 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.dsh-trigger-session-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dsh-trigger-session-head-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-trigger-session-title { font-size: 14px; font-weight: 600; margin: 0; }
.dsh-trigger-session-id { font-size: 11px; color: var(--dsw-alias-label-tertiary, #8a9099); overflow-wrap: anywhere; }
.dsh-trigger-session-stats { display: flex; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-session-head-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-session-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dsh-trigger-session-toolbar-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-session-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  /* 高度不足时让面板整体滚动，避免日历被压缩/裁切（#5）。 */
  flex: 0 0 auto;
}

.dsh-trigger-config-dialog { display: flex; flex-direction: column; gap: 12px; width: min(720px, 92vw); max-height: 88vh; overflow: auto; }
.dsh-trigger-config-infobar { display: flex; align-items: center; gap: 8px; justify-content: space-between; flex-wrap: wrap; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-interactive-bg-hover, #ffffff0a); font-size: 12px; }
.dsh-trigger-config-infobar-actions { display: flex; gap: 6px; }
.dsh-trigger-config-fields { display: flex; flex-direction: column; gap: 12px; min-width: 0; margin: 0; padding: 0; border: 0; }
.dsh-trigger-config-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.08));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(255, 255, 255, 0.02));
}
.dsh-trigger-config-section-title {
  margin: 0;
  color: var(--dsw-alias-label-secondary, #b8bcc4);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.dsh-trigger-config-section fieldset { border: 0; margin: 0; padding: 0; }
.dsh-trigger-config-fields fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.dsh-trigger-config-readonly { opacity: .86; }
.dsh-trigger-config-name, .dsh-trigger-config-filter, .dsh-trigger-config-actions { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dsh-trigger-config-type { display: flex; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-config-delay { display: flex; gap: 8px; align-items: flex-end; }
.dsh-trigger-config-delay-unit { width: 96px; }
.dsh-trigger-config-foot-spacer { flex: 1 1 auto; }
.dsh-trigger-btn-danger { color: var(--dsw-alias-state-error-primary, #e5484d); }
.dsh-trigger-event-rows { display: flex; flex-direction: column; gap: 6px; }
.dsh-trigger-event-row { display: flex; gap: 6px; align-items: center; }
.dsh-trigger-event-row > .dsh-trigger-input { flex: 1 1 auto; min-width: 0; }
.dsh-trigger-var-global-marked { opacity: .72; }

.dsh-trigger-composer-calendar { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 999px; border: 0; background: 0 0; color: var(--dsw-alias-label-tertiary, #8a9099); cursor: pointer; padding: 0; }
.dsh-trigger-composer-calendar:hover { background: var(--dsw-alias-interactive-bg-hover, #ffffff0a); color: var(--dsw-alias-label-secondary, #b8bcc4); }
.dsh-trigger-composer-calendar:focus-visible { outline: 1.5px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d8dff)); outline-offset: 2px; }
.dsh-trigger-turn-tail-button { border: 0; background: 0 0; padding: 0; cursor: pointer; display: inline-flex; }
.dsh-trigger-turn-tail-button:focus-visible { outline: 1.5px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d8dff)); outline-offset: 2px; border-radius: 6px; }

`

/**
 * Inject the stylesheet once per document; returns a disposer that removes the
 * element when this plugin instance unloads.
 *
 * @param {Document | null | undefined} documentObject
 * @returns {() => void}
 */
export function injectStyles(documentObject = globalThis.document) {
  if (documentObject === null || documentObject === undefined || !documentObject.head) {
    return () => {}
  }
  const existing = documentObject.getElementById?.(STYLE_ELEMENT_ID)
  if (existing !== null && existing !== undefined) return () => {}
  const element = documentObject.createElement('style')
  element.id = STYLE_ELEMENT_ID
  element.setAttribute('data-plugin', 'dsh-trigger-task')
  element.textContent = STYLE_TEXT
  documentObject.head.appendChild(element)
  return () => {
    element.remove()
  }
}
