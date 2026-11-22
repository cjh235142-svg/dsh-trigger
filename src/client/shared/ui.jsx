/**
 * Small, dependency-free UI primitives for the manager page.
 *
 * Only React + the injected `dsh-trigger-*` stylesheet are used — no host
 * primitive packages, so the client bundle can stay limited to `react` and
 * `react/jsx-runtime`.
 */

import { useEffect, useId, useRef } from 'react'

import { focusableElements, nextFocusTarget } from './focus.js'

/* ------------------------------------------------------------------ icons */

/** 24×24 panel glyph: clock face with a trigger bolt. */
export function TriggerIcon({ size = 24, className = undefined }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="11" cy="12" r="7.5" />
      <path d="M11 7.5V12l3 2" />
      <path d="M18.5 3.5 21 6l-2.5 2.5" />
    </svg>
  )
}

/**
 * Sidebar panel entry glyph.
 *
 * The Shell passes `{ size, active }` to `sidebar.panellist` icons; honor both
 * instead of hard-coding a 24px inactive mark.
 *
 * @param {{ size?: number, active?: boolean, className?: string }} props
 */
export function TriggerPanelIcon({ size = 24, active = false, className = undefined }) {
  const classes = ['dsh-trigger-panel-icon']
  if (active === true) classes.push('is-active')
  if (typeof className === 'string' && className !== '') classes.push(className)
  return <TriggerIcon size={size} className={classes.join(' ')} />
}

export function RefreshIcon({ size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </svg>
  )
}

export function ChevronLeftIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
    </svg>
  )
}

export function ChevronRightIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 18 6-6-6-6" />
    </svg>
  )
}

export function CloseIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

export function CalendarIcon({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M8 3v4M16 3v4M3 10h18M8 14h2M14 14h2M8 17.5h2" />
    </svg>
  )
}

/* ------------------------------------------------------------- primitives */

/**
 * @param {{ type?: 'button' | 'submit', variant?: 'default' | 'primary' | 'quiet' | 'danger' | 'icon', className?: string, children?: any }} props
 */
export function Button({ type = 'button', variant = 'default', className = '', children, ...rest }) {
  const variantClass = variant === 'default' ? '' : ` dsh-trigger-btn-${variant}`
  return (
    <button type={type} className={`dsh-trigger-btn${variantClass}${className === '' ? '' : ` ${className}`}`} {...rest}>
      {children}
    </button>
  )
}

export function Card({ title, subtitle, actions = null, children, className = '', labelledBy = undefined }) {
  return (
    <section className={`dsh-trigger-card${className === '' ? '' : ` ${className}`}`} aria-labelledby={labelledBy}>
      {title === undefined && subtitle === undefined && actions === null ? null : (
        <header className="dsh-trigger-card-head">
          <div>
            {title === undefined ? null : <h3 className="dsh-trigger-card-title">{title}</h3>}
            {subtitle === undefined ? null : <p className="dsh-trigger-card-sub">{subtitle}</p>}
          </div>
          {actions === null ? null : <div className="dsh-trigger-card-actions">{actions}</div>}
        </header>
      )}
      <div className="dsh-trigger-card-body">{children}</div>
    </section>
  )
}

/**
 * Keyboard-accessible tab bar (Arrow/Home/End, roving focus).
 *
 * @param {{ tabs: Array<{ key: string, label: string, disabled?: boolean }>, value: string, onChange: (key: string) => void, ariaLabel?: string }} props
 */
export function Tabs({ tabs, value, onChange, ariaLabel }) {
  const refs = useRef([])
  const enabled = tabs.map((tab, index) => ({ tab, index })).filter(({ tab }) => tab.disabled !== true)
  const currentIndex = tabs.findIndex((tab) => tab.key === value)

  function move(delta, absolute = undefined) {
    if (enabled.length === 0) return
    let position = enabled.findIndex(({ index }) => index === currentIndex)
    if (position === -1) position = 0
    const next = absolute === undefined
      ? (position + delta + enabled.length) % enabled.length
      : Math.max(0, Math.min(enabled.length - 1, absolute))
    const target = enabled[next]
    onChange(target.tab.key)
    refs.current[target.index]?.focus()
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      move(1)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      move(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      move(0, 0)
    } else if (event.key === 'End') {
      event.preventDefault()
      move(0, enabled.length - 1)
    }
  }

  return (
    <div className="dsh-trigger-tabs" role="tablist" aria-label={ariaLabel} onKeyDown={onKeyDown}>
      {tabs.map((tab, index) => (
        <button
          key={tab.key}
          ref={(element) => {
            refs.current[index] = element
          }}
          type="button"
          role="tab"
          id={`dsh-trigger-tab-${tab.key}`}
          className="dsh-trigger-tab"
          aria-selected={tab.key === value}
          aria-controls={`dsh-trigger-panel-${tab.key}`}
          tabIndex={tab.key === value ? 0 : -1}
          disabled={tab.disabled === true}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

/**
 * @param {{ columns: Array<{ key: string, title: string, render?: (row: any) => any, width?: string }>, rows: any[], rowKey: (row: any, index: number) => string, onRowClick?: (row: any) => void, empty?: any }} props
 */
export function Table({ columns, rows, rowKey, onRowClick = undefined, empty = null }) {
  if (!Array.isArray(rows) || rows.length === 0) return empty
  return (
    <table className="dsh-trigger-table">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.key} scope="col" style={column.width === undefined ? undefined : { width: column.width }}>
              {column.title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr
            key={rowKey(row, index)}
            onClick={onRowClick === undefined ? undefined : () => onRowClick(row)}
            style={onRowClick === undefined ? undefined : { cursor: 'pointer' }}
          >
            {columns.map((column) => (
              <td key={column.key}>{column.render === undefined ? row[column.key] : column.render(row)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * @param {{ title: string, description?: string, icon?: any, action?: any }} props
 */
export function Empty({ title, description = undefined, icon = <CalendarIcon />, action = null }) {
  return (
    <div className="dsh-trigger-empty">
      <span className="dsh-trigger-empty-art" aria-hidden="true">{icon}</span>
      <p className="dsh-trigger-empty-title">{title}</p>
      {description === undefined ? null : <p className="dsh-trigger-empty-desc">{description}</p>}
      {action}
    </div>
  )
}

/**
 * @param {{ label?: string, lines?: number }} props
 */
export function Loading({ label = undefined, lines = 3 }) {
  return (
    <div className="dsh-trigger-loading" role="status" aria-live="polite">
      {Array.from({ length: lines }, (_, index) => (
        <div
          key={index}
          className={`dsh-trigger-skeleton${index === 0 ? '' : index % 2 === 0 ? ' is-wide' : ' is-narrow'}`}
        />
      ))}
      {label === undefined ? null : <span className="dsh-trigger-loading-label">{label}</span>}
    </div>
  )
}

/**
 * @param {{ error: { code: string, message?: string, action?: string } | null, onRetry?: () => void, retryLabel?: string, label?: string }} props
 */
export function ErrorBar({ error, onRetry = undefined, retryLabel = undefined, label = undefined }) {
  if (error === null || error === undefined) return null
  const codeLabel = typeof label === 'string' && label !== '' ? label : error.code
  const message = typeof error.message === 'string' && error.message !== '' ? error.message : null
  return (
    <div className="dsh-trigger-error" role="alert">
      <span className="dsh-trigger-error-text">
        {codeLabel}
        {message === null ? null : ` · ${message}`}
      </span>
      <span className="dsh-trigger-error-actions">
        {onRetry === undefined ? null : (
          <Button variant="quiet" onClick={onRetry}>{retryLabel}</Button>
        )}
      </span>
    </div>
  )
}

/**
 * @param {{ open: boolean, title: string, onClose: () => void, children?: any, footer?: any, closeLabel?: string }} props
 */
export function Dialog({ open, title, onClose, children = null, footer = null, closeLabel = 'Close' }) {
  const titleId = useId()
  const dialogRef = useRef(null)
  const restoreFocusRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return undefined
    const dialog = dialogRef.current
    if (dialog === null) return undefined
    const documentObject = typeof document === 'undefined' ? null : document

    // Remember what opened the dialog so closing can return the user there.
    const active = documentObject?.activeElement ?? null
    restoreFocusRef.current =
      active !== null && active !== documentObject?.body && typeof active.focus === 'function'
        ? active
        : null

    // Focus the first focusable element, falling back to the dialog container
    // itself (`tabIndex={-1}` makes it programmatically focusable).
    const initial = focusableElements(dialog)[0] ?? dialog
    if (typeof initial.focus === 'function') initial.focus()

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault?.()
        onCloseRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const { items, target } = nextFocusTarget(
        dialog,
        documentObject?.activeElement ?? null,
        event.shiftKey === true,
      )
      event.preventDefault?.()
      if (items.length === 0) {
        if (typeof dialog.focus === 'function') dialog.focus()
      } else if (target !== null && typeof target.focus === 'function') {
        target.focus()
      }
    }

    documentObject?.addEventListener?.('keydown', onKeyDown)
    return () => {
      documentObject?.removeEventListener?.('keydown', onKeyDown)
      const restore = restoreFocusRef.current
      restoreFocusRef.current = null
      if (restore !== null && typeof restore.focus === 'function') restore.focus()
    }
  }, [open])

  if (!open) return null
  return (
    <div className="dsh-trigger-dialog-backdrop" onClick={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <div
        ref={dialogRef}
        className="dsh-trigger-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="dsh-trigger-dialog-head">
          <h3 className="dsh-trigger-dialog-title" id={titleId}>{title}</h3>
          <Button variant="icon" aria-label={closeLabel} onClick={onClose}>
            <CloseIcon />
          </Button>
        </div>
        <div className="dsh-trigger-dialog-body">{children}</div>
        {footer === null ? null : <div className="dsh-trigger-dialog-foot">{footer}</div>}
      </div>
    </div>
  )
}

/**
 * @param {{ checked: boolean, onChange: (checked: boolean) => void, label: string, disabled?: boolean }} props
 */
export function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      className="dsh-trigger-switch"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="dsh-trigger-switch-knob" />
    </button>
  )
}

/**
 * @param {{ children?: any, tone?: 'default' | 'accent' | 'muted' | 'danger', title?: string, className?: string }} props
 */
export function Chip({ children, tone = 'default', title = undefined, className = '' }) {
  const toneClass = tone === 'default' ? '' : ` is-${tone}`
  return (
    <span className={`dsh-trigger-chip${toneClass}${className === '' ? '' : ` ${className}`}`} title={title}>
      {children}
    </span>
  )
}
