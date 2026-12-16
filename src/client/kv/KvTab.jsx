/**
 * P11 KV tab — list, local search, create/edit dialog and deletion.
 *
 * Scope follows the manager store (the Session panel merges global rows and
 * marks them read-only, exactly like the variables tab). Writes go through the
 * shared §6 confirm flow: `kvSet` for create/edit and `kvDelete` for deletion
 * (the client asks before deleting in every scope).
 *
 * The Host stays authoritative for key grammar and limits; the client only
 * shows an early hint and echoes `trigger/invalid-input` messages inline.
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { errorLabel, formatDateTime } from '../shared/format.js'
import { useConfirm } from '../shared/hooks.js'
import { normalizeRemoteError } from '../shared/remote.js'
import {
  Button,
  Chip,
  ConfirmDialog,
  Dialog,
  Empty,
  ErrorBar,
  Field,
  Input,
  Loading,
  Select,
  Table,
  Textarea,
} from '../shared/ui.jsx'
import { runClientConfirmedWrite, runConfirmedWrite } from '../shared/write.js'
import { confirmKeyForAction, confirmTarget } from '../tasks/model.js'
import { hasRemoteMethod } from '../tasks/actions.js'
import {
  KV_DEBOUNCE_MS,
  KV_VALUE_LIMIT,
  KV_VALUE_TYPES,
  createKvState,
  filterKv,
  formatKvValue,
  kvConfirmKey,
  kvDeleteRequest,
  kvScopeMeta,
  kvWriteRequest,
  parseKvValue,
  reduceKv,
  truncateKvValue,
  validateKvKey,
  valueTypeOf,
  writeScopeForItem,
} from './model.js'

/** Editable text for a scalar value (the dialog only edits set values). */
function editableText(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  return String(value)
}

/**
 * Create/edit dialog body.
 *
 * @param {{
 *   open: boolean,
 *   mode: 'create' | 'edit',
 *   draft: { key: string, type: string, input: string },
 *   error: string | null,
 *   busy: boolean,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   onChange: (patch: { key?: string, type?: string, input?: string }) => void,
 *   onSave: () => void,
 *   onClose: () => void,
 * }} props
 */
function KvDialog({ open, mode, draft, error, busy, t, onChange, onSave, onClose }) {
  if (!open) return null
  const typeOptions = KV_VALUE_TYPES.map((type) => ({
    value: type,
    label: t(`kv.type.${type}`),
  }))
  const footer = (
    <>
      <Button variant="quiet" disabled={busy} onClick={onClose}>{t('common.close')}</Button>
      <Button variant="primary" disabled={busy} onClick={onSave}>{t('kv.action.save')}</Button>
    </>
  )
  return (
    <Dialog
      open
      title={mode === 'create' ? t('kv.new') : t('kv.editTitle')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={footer}
    >
      <Field label={t('kv.key')} required>
        <Input
          autoFocus
          aria-label={t('kv.key')}
          value={draft.key}
          placeholder={t('kv.keyPlaceholder')}
          disabled={mode === 'edit'}
          onChange={(event) => onChange({ key: event.target.value })}
        />
      </Field>
      <Field label={t('kv.type')}>
        <Select
          aria-label={t('kv.type')}
          value={draft.type}
          options={typeOptions}
          onChange={(event) => onChange({ type: event.target.value, input: '' })}
        />
      </Field>
      <Field label={t('kv.value')} error={error}>
        {draft.type === 'boolean' ? (
          <Select
            aria-label={t('kv.value')}
            value={draft.input}
            options={[
              { value: '', label: t('kv.pickBoolean') },
              { value: 'true', label: t('kv.valueTrue') },
              { value: 'false', label: t('kv.valueFalse') },
            ]}
            onChange={(event) => onChange({ input: event.target.value })}
          />
        ) : (
          <Textarea
            aria-label={t('kv.value')}
            rows={3}
            value={draft.input}
            placeholder={draft.type === 'number' ? '0' : t('kv.valuePlaceholder')}
            onChange={(event) => onChange({ input: event.target.value })}
          />
        )}
      </Field>
      {error === null ? null : <p className="dsh-trigger-field-error" role="alert">{error}</p>}
    </Dialog>
  )
}

/**
 * @param {{
 *   remote?: Record<string, (request?: any) => Promise<any>>,
 *   snapshot: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   locale?: 'zh' | 'en',
 *   sessionId?: string | null,
 *   sessionLabel?: string | null,
 *   markGlobalScope?: boolean,
 * }} props
 */
export function KvTab({
  remote = undefined,
  snapshot = undefined,
  t,
  locale = 'zh',
  sessionId = null,
  sessionLabel = null,
  markGlobalScope = false,
}) {
  const remoteReady = hasRemoteMethod(remote, 'kv')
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

  const [state, setState] = useState(createKvState)
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [notice, setNotice] = useState(null)
  const [writeError, setWriteError] = useState(null)
  const [busy, setBusy] = useState(false)
  /** @type {{ mode: 'create' | 'edit', key: string, scope?: 'session' | 'global', type: string, input: string } | null} */
  const [editor, setEditor] = useState(null)
  /** @type {{ key: string, message?: string, keyOfMessage?: string } | null} */
  const [rowError, setRowError] = useState(null)

  const tokenRef = useRef(0)
  const previousScopeRef = useRef(scopeKey)

  // Debounced local search.
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(query), KV_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  // Leaving a scope drops the open editor and any stale errors.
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
    setState((previous) => reduceKv(previous, { type: 'load', token }))
    const request = scopeInfo.kind === 'session'
      ? { scope: 'session', sessionId: scopeInfo.sessionId }
      : { scope: 'global' }
    let cancelled = false
    remote.kv(request).then(
      (result) => {
        if (cancelled) return
        setState((previous) => reduceKv(previous, {
          type: 'success',
          token,
          items: result?.items,
          sessionId: result?.sessionId ?? null,
        }))
      },
      (error) => {
        if (cancelled) return
        setState((previous) => reduceKv(previous, { type: 'error', token, error }))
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
    () => filterKv(state.items, searchQuery),
    [state.items, searchQuery],
  )
  const loadError = state.status === 'error' ? normalizeRemoteError(state.error) : null
  const loading = (state.status === 'loading' || state.status === 'idle')
    && state.items.length === 0

  if (!remoteReady) {
    return (
      <Empty
        title={t('kv.unavailableTitle')}
        description={t('kv.unavailableDescription')}
      />
    )
  }

  /**
   * Scope of a rendered row (merged global rows keep their own scope).
   *
   * @param {{ scope?: unknown }} row
   * @returns {'session' | 'global'}
   */
  function rowScopeFor(row) {
    return row.scope === 'global' || row.scope === 'session' ? row.scope : scopeInfo.kind
  }

  /** Merged global rows are read-only and marked inside the session panel. */
  function rowMode(row) {
    const marked = markGlobalScope && row.scope === 'global'
    return { marked, readonly: marked }
  }

  function beginCreate() {
    setEditor({ mode: 'create', key: '', scope: scopeInfo.kind, type: 'string', input: '' })
    setRowError(null)
    setWriteError(null)
    setNotice(null)
  }

  /** @param {{ key: string, value: unknown, scope?: string }} item */
  function beginEdit(item) {
    if (rowMode(item).readonly) return
    setEditor({
      mode: 'edit',
      key: item.key,
      scope: rowScopeFor(item),
      type: valueTypeOf(item.value),
      input: editableText(item.value),
    })
    setRowError(null)
    setWriteError(null)
  }

  function closeEditor() {
    setEditor(null)
    setRowError(null)
  }

  /** @param {any} outcome - runConfirmedWrite result. */
  function handleFailure(outcome, key) {
    if (outcome.cancelled === true) return
    setWriteError(outcome.error)
    if (outcome.error.code === 'trigger/invalid-input') {
      setRowError({ key, message: outcome.error.message })
    }
    if (outcome.error.code === 'trigger/not-found' || outcome.error.code === 'trigger/conflict') {
      setReload((value) => value + 1)
    }
  }

  async function saveEditor() {
    if (editor === null || busy) return
    const key = editor.mode === 'create' ? editor.key.trim() : editor.key
    const keyError = validateKvKey(key)
    if (keyError !== null) {
      setRowError({ key, keyOfMessage: keyError })
      return
    }
    const parsed = parseKvValue(editor.type, editor.input)
    if (parsed.ok !== true) {
      setRowError({ key, keyOfMessage: parsed.error })
      return
    }
    const writeScope = writeScopeForItem(scopeInfo, { scope: editor.scope })
    setBusy(true)
    setWriteError(null)
    const outcome = await runConfirmedWrite({
      remote,
      method: 'kvSet',
      request: kvWriteRequest(writeScope, key, parsed.value),
      confirm: confirmation.confirm,
      confirmParams: {
        key,
        target: confirmTarget(writeScope.kind, writeScope.sessionId, t, sessionLabel),
        messageKey: kvConfirmKey('write'),
      },
    })
    setBusy(false)
    if (outcome.ok === true) {
      setEditor(null)
      setRowError(null)
      setNotice(t('kv.saved'))
      setReload((value) => value + 1)
      return
    }
    handleFailure(outcome, key)
  }

  /** @param {{ key: string, value: unknown, scope?: string }} item */
  async function removeItem(item) {
    if (busy) return
    const writeScope = writeScopeForItem(scopeInfo, item)
    setBusy(true)
    setWriteError(null)
    setRowError(null)
    const outcome = await runClientConfirmedWrite({
      remote,
      method: 'kvDelete',
      request: kvDeleteRequest(writeScope, item.key),
      confirm: confirmation.confirm,
      confirmParams: {
        key: item.key,
        target: confirmTarget(writeScope.kind, writeScope.sessionId, t, sessionLabel),
        messageKey: kvConfirmKey('delete'),
      },
    })
    setBusy(false)
    if (outcome.ok === true) {
      setNotice(t('kv.deleted'))
      setReload((value) => value + 1)
      return
    }
    handleFailure(outcome, item.key)
  }

  /**
   * @param {{ key: string, value: unknown, scope?: string }} row
   * @returns {any}
   */
  function renderValue(row) {
    const text = formatKvValue(row.value, t)
    const display = typeof row.value === 'string' && row.value.length > KV_VALUE_LIMIT
      ? truncateKvValue(row.value, KV_VALUE_LIMIT)
      : text
    return <span className="dsh-trigger-kv-value" title={text}>{display}</span>
  }

  /** @param {{ key: string, scope?: string }} row */
  function renderKey(row) {
    const meta = kvScopeMeta(row.scope)
    return (
      <span className="dsh-trigger-kv-key">
        <code className="dsh-trigger-kv-key-text">{row.key}</code>
        <Chip tone={meta.tone}>{t(meta.key)}</Chip>
      </span>
    )
  }

  /** @param {{ key: string, value: unknown, scope?: string }} row */
  function renderActions(row) {
    if (rowMode(row).readonly) {
      return (
        <span className="dsh-trigger-kv-actions">
          <span className="dsh-trigger-footnote">{t('kv.readonlyHint')}</span>
        </span>
      )
    }
    return (
      <span className="dsh-trigger-kv-actions">
        <Button variant="quiet" disabled={busy} onClick={() => beginEdit(row)}>
          {t('kv.action.edit')}
        </Button>
        <Button
          variant="quiet"
          className="dsh-trigger-btn-danger"
          disabled={busy}
          onClick={() => { void removeItem(row) }}
        >
          {t('kv.action.delete')}
        </Button>
      </span>
    )
  }

  const columns = [
    {
      key: 'key',
      title: t('kv.col.key'),
      render: (row) => renderKey(row),
    },
    {
      key: 'type',
      title: t('kv.col.type'),
      width: '90px',
      render: (row) => <span className="dsh-trigger-footnote">{t(`kv.type.${valueTypeOf(row.value)}`)}</span>,
    },
    {
      key: 'value',
      title: t('kv.col.value'),
      render: (row) => renderValue(row),
    },
    {
      key: 'updatedAt',
      title: t('kv.col.updated'),
      width: '160px',
      render: (row) => (
        <span className="dsh-trigger-footnote">
          {typeof row.updatedAt === 'number' ? formatDateTime(row.updatedAt, locale) : t('kv.updatedNever')}
        </span>
      ),
    },
    {
      key: 'actions',
      title: t('kv.col.actions'),
      width: '180px',
      render: (row) => renderActions(row),
    },
  ]

  const activeFilters = searchQuery !== ''
  const editorError = rowError === null
    ? null
    : (rowError.message ?? t(rowError.keyOfMessage))

  return (
    <div className="dsh-trigger-kv">
      <div className="dsh-trigger-toolbar">
        <div className="dsh-trigger-toolbar-group">
          <Input
            type="search"
            className="dsh-trigger-search"
            aria-label={t('kv.search')}
            placeholder={t('kv.searchPlaceholder')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {activeFilters ? (
            <Button variant="quiet" onClick={() => { setQuery(''); setSearchQuery('') }}>
              {t('kv.clearSearch')}
            </Button>
          ) : null}
        </div>
        <div className="dsh-trigger-toolbar-group">
          <span className="dsh-trigger-footnote">
            {t('kv.count', { count: visible.length })}
          </span>
          <Button variant="primary" disabled={busy} onClick={beginCreate}>
            {t('kv.new')}
          </Button>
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
        <Loading label={t('kv.loading')} lines={4} />
      ) : loadError !== null && state.items.length === 0 ? null : (
        <div className="dsh-trigger-table-wrap">
          <Table
            columns={columns}
            rows={visible}
            rowKey={(row, index) => `${row.key}:${row.scope ?? ''}:${index}`}
            empty={(
              <Empty
                title={activeFilters ? t('kv.emptyFilteredTitle') : t('kv.emptyTitle')}
                description={activeFilters
                  ? t('kv.emptyFilteredDescription')
                  : t('kv.emptyDescription')}
                action={activeFilters ? (
                  <Button onClick={() => { setQuery(''); setSearchQuery('') }}>
                    {t('kv.clearSearch')}
                  </Button>
                ) : (
                  <Button variant="primary" onClick={beginCreate}>{t('kv.new')}</Button>
                )}
              />
            )}
          />
        </div>
      )}

      <KvDialog
        open={editor !== null}
        mode={editor?.mode ?? 'create'}
        draft={editor ?? { key: '', type: 'string', input: '' }}
        error={editorError}
        busy={busy}
        t={t}
        onChange={(patch) => setEditor((previous) => (previous === null ? previous : { ...previous, ...patch }))}
        onSave={() => { void saveEditor() }}
        onClose={closeEditor}
      />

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
