/**
 * P6 variables tab — list, local search, inline editing and deletion.
 *
 * Scope follows the manager store (contract §4: session scope already merges
 * global items and each item carries its own `scope`). The search box filters
 * the bare name locally after a 250ms debounce; writes use the shared §6
 * confirm flow and always refetch `variables`, with a latest-token reducer so a
 * pre-write read cannot overwrite the post-write one (design D-P6-4).
 *
 * Each row writes to its own `scope` (a session view merges global rows, design
 * D-P6-11); deletion always asks the client confirmation dialog first because
 * the Host allows session writes without an ask.
 *
 * The Host stays authoritative for names: the client only shows an early hint
 * for reserved/`sys/` names and echoes the server `trigger/invalid-input`
 * message inline plus in the top error bar.
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { errorLabel } from '../shared/format.js'
import { useConfirm } from '../shared/hooks.js'
import { normalizeRemoteError } from '../shared/remote.js'
import {
  Button,
  Chip,
  ConfirmDialog,
  Empty,
  ErrorBar,
  Input,
  Loading,
  Select,
  Table,
} from '../shared/ui.jsx'
import { runConfirmedWrite, runClientConfirmedWrite } from '../shared/write.js'
import { variableRowMode } from '../session/session-model.js'
import { hasRemoteMethod } from '../tasks/actions.js'
import { confirmKeyForAction, confirmTarget } from '../tasks/model.js'
import {
  VAR_VALUE_LIMIT,
  VAR_VALUE_TYPES,
  VARIABLES_DEBOUNCE_MS,
  createVariablesState,
  filterVars,
  formatVarValue,
  parseVarValue,
  readOnlyHintKey,
  reduceVariables,
  truncateVarValue,
  valueTypeOf,
  varConfirmKey,
  varScopeMeta,
  variableWriteRequest,
  withValueType,
  writeScopeForItem,
} from './model.js'

/**
 * Editable text for a scalar value (null renders as an empty control).
 *
 * @param {unknown} value
 * @returns {string}
 */
function editableText(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  return String(value)
}

/**
 * @param {{
 *   draft: { type: string, input: string },
 *   onChange: (patch: { type?: string, input?: string }) => void,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   error: string | null,
 *   hint: string | null,
 * }} props
 */
function ValueEditor({ draft, onChange, t, error, hint }) {
  const typeOptions = VAR_VALUE_TYPES.map((type) => ({
    value: type,
    label: t(`variables.type.${type}`),
  }))
  return (
    <span className="dsh-trigger-var-editor">
      <span className="dsh-trigger-var-editor-row">
        <Select
          className="dsh-trigger-var-type"
          aria-label={t('variables.type')}
          value={draft.type}
          options={typeOptions}
          onChange={(event) => onChange(withValueType(draft, event.target.value))}
        />
        {draft.type === 'boolean' ? (
          <Select
            className="dsh-trigger-var-value-control"
            aria-label={t('variables.value')}
            value={draft.input}
            options={[
              { value: '', label: t('variables.nullValue') },
              { value: 'true', label: t('variables.valueTrue') },
              { value: 'false', label: t('variables.valueFalse') },
            ]}
            onChange={(event) => onChange({ input: event.target.value })}
          />
        ) : draft.type === 'null' ? (
          <span className="dsh-trigger-footnote dsh-trigger-var-value-control">{t('variables.nullValue')}</span>
        ) : (
          <Input
            className="dsh-trigger-var-value-control"
            aria-label={t('variables.value')}
            type={draft.type === 'number' ? 'number' : 'text'}
            inputMode={draft.type === 'number' ? 'numeric' : undefined}
            value={draft.input}
            placeholder={draft.type === 'number' ? '0' : undefined}
            onChange={(event) => onChange({ input: event.target.value })}
          />
        )}
      </span>
      {hint === null ? null : <span className="dsh-trigger-field-hint">{hint}</span>}
      {error === null ? null : (
        <span className="dsh-trigger-field-error" role="alert">{error}</span>
      )}
    </span>
  )
}

/**
 * @param {{
 *   remote?: Record<string, (request?: any) => Promise<any>>,
 *   snapshot: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   sessionId?: string | null,
 *   sessionLabel?: string | null,
 *   markGlobalScope?: boolean,
 * }} props
 */
export function VariablesTab({
  remote = undefined,
  snapshot = undefined,
  t,
  sessionId = null,
  sessionLabel = null,
  markGlobalScope = false,
  hideToolbarCreate = false,
  createSignal = 0,
}) {
  const remoteReady = hasRemoteMethod(remote, 'variables')
  const confirmation = useConfirm()
  const scope = snapshot?.scope === 'session' ? 'session' : 'global'
  const scopeSessionId = scope === 'session'
    ? (snapshot?.sessionId ?? sessionId ?? null)
    : null
  const scopeInfo = scope === 'session'
    && typeof scopeSessionId === 'string'
    && scopeSessionId !== ''
    ? { kind: 'session', sessionId: scopeSessionId }
    : { kind: 'global', sessionId: null }
  const scopeKey = `${scopeInfo.kind}:${scopeInfo.sessionId ?? ''}`
  const revision = typeof snapshot?.revision === 'number' ? snapshot.revision : 0

  const [state, setState] = useState(createVariablesState)
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [notice, setNotice] = useState(null)
  const [writeError, setWriteError] = useState(null)
  const [busy, setBusy] = useState(false)
  /** @type {{ mode: 'create' | 'edit', name: string, scope?: 'session' | 'global', type: string, input: string } | null} */
  const [editor, setEditor] = useState(null)
  /** @type {{ name: string, scope?: string, key?: string, message?: string } | null} */
  const [rowError, setRowError] = useState(null)

  const tokenRef = useRef(0)
  const previousScopeRef = useRef(scopeKey)

  // Session-panel toolbar owns the create button (P9 UI alignment); the panel
  // bumps `createSignal` to open the same editor this tab owns.
  useEffect(() => {
    if (createSignal > 0) beginCreate()
    // `createSignal` is the only trigger; `beginCreate` is a hoisted function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal])

  // Debounced local search (design §1: 250ms).
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(query), VARIABLES_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  // Leaving a scope drops the open editor and any stale inline/server error.
  useEffect(() => {
    if (previousScopeRef.current === scopeKey) return
    previousScopeRef.current = scopeKey
    setEditor(null)
    setRowError(null)
    setWriteError(null)
  }, [scopeKey])

  useEffect(() => {
    if (!remoteReady) return undefined
    const token = tokenRef.current + 1
    tokenRef.current = token
    setState((previous) => reduceVariables(previous, { type: 'load', token }))
    const request = scopeInfo.kind === 'session'
      ? { scope: 'session', sessionId: scopeInfo.sessionId }
      : { scope: 'global' }
    let cancelled = false
    remote.variables(request).then(
      (result) => {
        if (cancelled) return
        setState((previous) => reduceVariables(previous, {
          type: 'success',
          token,
          items: result?.items,
          sessionId: result?.sessionId ?? null,
        }))
      },
      (error) => {
        if (cancelled) return
        setState((previous) => reduceVariables(previous, { type: 'error', token, error }))
      },
    )
    return () => {
      cancelled = true
    }
  }, [remote, remoteReady, scopeKey, revision, reload, scopeInfo.kind, scopeInfo.sessionId])

  useEffect(() => {
    if (notice === null) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  const visible = useMemo(
    () => filterVars(state.items, searchQuery),
    [state.items, searchQuery],
  )
  const loadError = state.status === 'error' ? normalizeRemoteError(state.error) : null
  const loading = (state.status === 'loading' || state.status === 'idle')
    && state.items.length === 0

  if (!remoteReady) {
    return (
      <Empty
        title={t('variables.unavailableTitle')}
        description={t('variables.unavailableDescription')}
      />
    )
  }

  /**
   * Scope of a rendered row. The inline create row follows the dashboard; a
   * merged item keeps its own scope (contract §4).
   *
   * @param {{ scope?: unknown, creating?: boolean }} row
   * @returns {'session' | 'global'}
   */
  function rowScopeFor(row) {
    return row.scope === 'global' || row.scope === 'session' ? row.scope : scopeInfo.kind
  }

  /**
   * P9 session panel: merged global rows are read-only and visually marked.
   * The global page keeps today's editable behaviour (`markGlobalScope=false`).
   *
   * @param {{ scope?: unknown }} row
   * @returns {{ marked: boolean, readonly: boolean, badgeKey: string | null }}
   */
  function rowMode(row) {
    return variableRowMode(row, { markGlobalScope, scopeKind: scopeInfo.kind })
  }

  /**
   * The open editor, but only for the row it belongs to.
   *
   * Names alone are not unique in a session-scope view: the Host merges the
   * global items, so `counter` can exist both globally and in the session.
   * Comparing the scope as well keeps the editor on exactly one row.
   *
   * @param {{ name: string, scope?: unknown, creating?: boolean }} row
   * @returns {typeof editor}
   */
  function activeEditorFor(row) {
    if (editor === null) return null
    if (row.creating === true) return editor.mode === 'create' ? editor : null
    return editor.mode === 'edit'
      && editor.name === row.name
      && editor.scope === rowScopeFor(row)
      ? editor
      : null
  }

  /** @param {{ name: string, value: unknown, scope?: string }} item */
  function beginEdit(item) {
    // A merged global row is read-only inside the session panel (P9 §2.2).
    if (rowMode(item).readonly) return
    setEditor({
      mode: 'edit',
      name: item.name,
      scope: rowScopeFor(item),
      type: valueTypeOf(item.value),
      input: editableText(item.value),
    })
    setRowError(null)
    setWriteError(null)
  }

  function beginCreate() {
    setEditor({ mode: 'create', name: '', scope: scopeInfo.kind, type: 'string', input: '' })
    setRowError(null)
    setWriteError(null)
    setNotice(null)
  }

  function closeEditor() {
    setEditor(null)
    setRowError(null)
  }

  /** @param {any} outcome - runConfirmedWrite result. */
  function handleFailure(outcome, name, itemScope) {
    if (outcome.cancelled === true) return
    setWriteError(outcome.error)
    if (outcome.error.code === 'trigger/invalid-input') {
      // Contract §7: the message is display text; the Host owns the rule.
      setRowError({ name, scope: itemScope, message: outcome.error.message })
    }
    if (outcome.error.code === 'trigger/not-found' || outcome.error.code === 'trigger/conflict') {
      setReload((value) => value + 1)
    }
  }

  async function saveEditor() {
    if (editor === null || busy) return
    const name = editor.mode === 'create' ? editor.name.trim() : editor.name
    if (name === '') {
      setRowError({ name: editor.name, scope: editor.scope, key: 'variables.invalidName' })
      return
    }
    const parsed = parseVarValue(editor.type, editor.input)
    if (parsed.ok !== true) {
      setRowError({ name, scope: editor.scope, key: parsed.error })
      return
    }
    // The row's own scope wins (design D-P6-11): a merged global row must not
    // be written through the session scope.
    const writeScope = writeScopeForItem(scopeInfo, { scope: editor.scope })
    setBusy(true)
    setWriteError(null)
    const outcome = await runConfirmedWrite({
      remote,
      method: 'setVariable',
      request: variableWriteRequest(writeScope, name, parsed.value),
      confirm: confirmation.confirm,
      confirmParams: {
        name,
        target: confirmTarget(writeScope.kind, writeScope.sessionId, t, sessionLabel),
        messageKey: varConfirmKey('write'),
      },
    })
    setBusy(false)
    if (outcome.ok === true) {
      setEditor(null)
      setRowError(null)
      setNotice(t('variables.saved'))
      setReload((value) => value + 1)
      return
    }
    handleFailure(outcome, editor.mode === 'create' ? editor.name : name, writeScope.kind)
  }

  /** @param {{ name: string, value: unknown, scope?: string }} item */
  async function removeVariable(item) {
    if (busy) return
    const writeScope = writeScopeForItem(scopeInfo, item)
    // Deleting always asks the client first (any scope): the Host allows
    // session-scope writes without asking, so it cannot be the only gate.
    setBusy(true)
    setWriteError(null)
    setRowError(null)
    const outcome = await runClientConfirmedWrite({
      remote,
      method: 'setVariable',
      request: variableWriteRequest(writeScope, item.name, null),
      confirm: confirmation.confirm,
      confirmParams: {
        name: item.name,
        target: confirmTarget(writeScope.kind, writeScope.sessionId, t, sessionLabel),
        messageKey: varConfirmKey('delete'),
      },
    })
    setBusy(false)
    if (outcome.ok === true) {
      setNotice(t('variables.deleted'))
      setReload((value) => value + 1)
      return
    }
    handleFailure(outcome, item.name, writeScope.kind)
  }

  /**
   * @param {{ name: string, value: unknown, scope?: string, creating?: boolean }} row
   * @returns {any}
   */
  function renderValue(row) {
    const active = activeEditorFor(row) !== null
    if (!active) {
      const text = formatVarValue(row.value, t)
      const display = typeof row.value === 'string' && row.value.length > VAR_VALUE_LIMIT
        ? truncateVarValue(row.value, VAR_VALUE_LIMIT)
        : text
      const mode = rowMode(row)
      return (
        <span
          className={`dsh-trigger-var-value${mode.marked ? ' dsh-trigger-var-global-marked' : ''}`}
          title={text}
        >
          {display}
        </span>
      )
    }
    const error = rowError !== null
      && rowError.name === row.name
      && rowError.scope === editor.scope
      ? (rowError.message ?? t(rowError.key))
      : null
    // Read-only names get the same early hint while editing an existing row,
    // not only on the inline create row (audit P2-7).
    const hintKey = readOnlyHintKey(editor.name)
    const hint = hintKey === null ? null : t(hintKey)
    return (
      <ValueEditor
        draft={{ type: editor.type, input: editor.input }}
        onChange={(patch) => setEditor((previous) => (previous === null ? previous : { ...previous, ...patch }))}
        t={t}
        error={error}
        hint={hint}
      />
    )
  }

  /**
   * @param {{ name: string, creating?: boolean }} row
   * @returns {any}
   */
  function renderName(row) {
    const active = activeEditorFor(row) !== null
    if (active && editor.mode === 'create') {
      return (
        <Input
          autoFocus
          aria-label={t('variables.name')}
          className="dsh-trigger-var-name-input"
          value={editor.name}
          placeholder={t('variables.namePlaceholder')}
          onChange={(event) => setEditor((previous) => (previous === null ? previous : { ...previous, name: event.target.value }))}
        />
      )
    }
    const mode = rowMode(row)
    if (mode.marked && mode.badgeKey !== null) {
      return (
        <span className="dsh-trigger-var-name dsh-trigger-var-global-marked">
          <Chip tone="muted" title={t(mode.badgeKey)}>{t(mode.badgeKey)}</Chip>
          <code className="dsh-trigger-var-name-text">{`${t(mode.badgeKey)} / ${row.name}`}</code>
        </span>
      )
    }
    const meta = varScopeMeta(row.scope)
    return (
      <span className="dsh-trigger-var-name">
        <code className="dsh-trigger-var-name-text">{row.name}</code>
        <Chip tone={meta.tone}>{t(meta.key)}</Chip>
      </span>
    )
  }

  /**
   * @param {{ name: string, value: unknown, scope?: string, creating?: boolean }} row
   * @returns {any}
   */
  function renderActions(row) {
    const active = activeEditorFor(row) !== null
    if (active) {
      return (
        <span className="dsh-trigger-var-actions">
          <Button variant="primary" disabled={busy} onClick={() => { void saveEditor() }}>
            {t('variables.action.save')}
          </Button>
          <Button variant="quiet" disabled={busy} onClick={closeEditor}>
            {t('variables.action.cancel')}
          </Button>
        </span>
      )
    }
    const mode = rowMode(row)
    if (mode.marked) {
      return (
        <span className="dsh-trigger-var-actions dsh-trigger-var-global-marked">
          <span className="dsh-trigger-footnote">{t('sessionPanel.globalVar')}</span>
        </span>
      )
    }
    return (
      <span className="dsh-trigger-var-actions">
        <Button variant="quiet" disabled={busy} onClick={() => beginEdit(row)}>
          {t('variables.action.edit')}
        </Button>
        <Button
          variant="quiet"
          className="dsh-trigger-btn-danger"
          disabled={busy}
          onClick={() => { void removeVariable(row) }}
        >
          {t('variables.action.delete')}
        </Button>
      </span>
    )
  }

  const columns = [
    {
      key: 'name',
      title: t('variables.col.name'),
      render: (row) => renderName(row),
    },
    {
      key: 'value',
      title: t('variables.col.value'),
      render: (row) => renderValue(row),
    },
    {
      key: 'actions',
      title: t('variables.col.actions'),
      width: '180px',
      render: (row) => renderActions(row),
    },
  ]

  const rows = editor !== null && editor.mode === 'create'
    ? [{ creating: true, name: editor.name, value: null, scope: scopeInfo.kind }, ...visible]
    : visible
  const activeFilters = searchQuery !== ''

  return (
    <div className="dsh-trigger-variables">
      <div className="dsh-trigger-toolbar">
        <div className="dsh-trigger-toolbar-group">
          <Input
            type="search"
            className="dsh-trigger-search"
            aria-label={t('variables.search')}
            placeholder={t('variables.searchPlaceholder')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {activeFilters ? (
            <Button variant="quiet" onClick={() => { setQuery(''); setSearchQuery('') }}>
              {t('variables.clearSearch')}
            </Button>
          ) : null}
        </div>
        <div className="dsh-trigger-toolbar-group">
          <span className="dsh-trigger-footnote">
            {t('variables.count', { count: visible.length })}
          </span>
          {hideToolbarCreate ? null : (
            <Button variant="primary" disabled={busy} onClick={beginCreate}>
              {t('variables.new')}
            </Button>
          )}
        </div>
      </div>

      {writeError === null ? null : (
        <ErrorBar
          error={writeError}
          label={errorLabel(t, writeError.code)}
          onRetry={() => setReload((value) => value + 1)}
          retryLabel={t('common.retry')}
        />
      )}
      {loadError === null ? null : (
        <ErrorBar
          error={loadError}
          label={errorLabel(t, loadError.code)}
          onRetry={() => setReload((value) => value + 1)}
          retryLabel={t('common.retry')}
        />
      )}
      {notice === null ? null : <p className="dsh-trigger-notice" role="status">{notice}</p>}

      {loading ? (
        <Loading label={t('variables.loading')} lines={4} />
      ) : loadError !== null && state.items.length === 0 ? null : (
        <div className="dsh-trigger-table-wrap">
          <Table
            columns={columns}
            rows={rows}
            rowKey={(row, index) => (row.creating === true ? 'new' : `${row.name}:${row.scope ?? ''}:${index}`)}
            empty={editor === null || editor.mode !== 'create' ? (
              <Empty
                title={activeFilters ? t('variables.emptyFilteredTitle') : t('variables.emptyTitle')}
                description={activeFilters
                  ? t('variables.emptyFilteredDescription')
                  : t('variables.emptyDescription')}
                action={activeFilters ? (
                  <Button onClick={() => { setQuery(''); setSearchQuery('') }}>
                    {t('variables.clearSearch')}
                  </Button>
                ) : (
                  <Button variant="primary" onClick={beginCreate}>{t('variables.new')}</Button>
                )}
              />
            ) : null}
          />
        </div>
      )}

      <ConfirmDialog
        open={confirmation.pending !== null}
        title={t('confirm.title')}
        message={t(
          confirmation.pending?.params?.messageKey ?? confirmKeyForAction(confirmation.pending?.action),
          confirmation.pending?.params ?? {},
        )}
        confirmLabel={t('confirm.confirm')}
        cancelLabel={t('confirm.cancel')}
        closeLabel={t('common.close')}
        onConfirm={() => confirmation.resolve(true)}
        onCancel={() => confirmation.resolve(false)}
        tone="danger"
      />
    </div>
  )
}
