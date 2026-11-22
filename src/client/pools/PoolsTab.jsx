/**
 * P6 pools tab — prompt/event pools, entry CRUD and weighted preview.
 *
 * `pools()` gives both kinds plus their revisions; the selected pool is read
 * with `poolView({kind,name})`. Every write is confirmable (contract §5: pool
 * writes always ask) and, on success, refetches both the list and the current
 * view — the contract does not promise a pool revision bump in `changes`
 * (design D-P6-4). Preview counts are the fixed 1/3/5 choices, clamped 1..20.
 *
 * Buckets keep a latest-token reducer so switching pools (or a post-write
 * refresh) cannot publish a slower, older response. The rendered pool is also
 * validated against the current kind, so a same-name pool of the other kind is
 * never shown while switching. Dialog write errors render inside the dialog
 * and keep the input on failure (design D-P6-12).
 */

import { useEffect, useId, useRef, useState } from 'react'

import { errorLabel } from '../shared/format.js'
import { useConfirm } from '../shared/hooks.js'
import { normalizeRemoteError } from '../shared/remote.js'
import {
  Button,
  ConfirmDialog,
  Dialog,
  Empty,
  ErrorBar,
  Field,
  Input,
  Loading,
  NumberInput,
  Table,
  Textarea,
} from '../shared/ui.jsx'
import { runConfirmedWrite } from '../shared/write.js'
import { hasRemoteMethod } from '../tasks/actions.js'
import { confirmKeyForAction } from '../tasks/model.js'
import {
  POOL_KIND_KEYS,
  POOL_KINDS,
  PREVIEW_COUNTS,
  activePoolView,
  createPoolListState,
  createPoolViewState,
  entryDraft,
  entryError,
  entryLabel,
  entrySetRequest,
  poolConfirmKey,
  poolDialogIds,
  poolPreviewRequest,
  poolViewRequest,
  reducePoolList,
  reducePoolView,
  shortEntryId,
  summarizePools,
} from './model.js'

/**
 * @param {{
 *   remote?: Record<string, (request?: any) => Promise<any>>,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 * }} props
 */
export function PoolsTab({ remote = undefined, t }) {
  const remoteReady = hasRemoteMethod(remote, 'pools')
  const confirmation = useConfirm()
  const uid = useId()
  const ids = poolDialogIds(uid)

  /** @type {['prompt' | 'event', Function]} */
  const [kind, setKind] = useState('prompt')
  /** @type {[{ kind: 'prompt' | 'event', name: string } | null, Function]} */
  const [selection, setSelection] = useState(null)
  const [listState, setListState] = useState(createPoolListState)
  const [viewState, setViewState] = useState(createPoolViewState)
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState(null)
  const [writeError, setWriteError] = useState(null)
  const [busy, setBusy] = useState(false)
  /** @type {[{ count: number, status: 'loading' | 'ready' | 'error', entries: any[], error: any } | null, Function]} */
  const [preview, setPreview] = useState(null)
  /** @type {[{ mode: 'create' | 'edit', submitted: boolean, draft: { id: string | null, value: string, weight: string } } | null, Function]} */
  const [entryModal, setEntryModal] = useState(null)
  /** @type {[{ name: string } | null, Function]} */
  const [poolModal, setPoolModal] = useState(null)
  /** Errors raised from inside a dialog stay in that dialog (design D-P6-12). */
  const [poolModalError, setPoolModalError] = useState(null)
  const [entryModalError, setEntryModalError] = useState(null)

  const listTokenRef = useRef(0)
  const viewTokenRef = useRef(0)
  const previewTokenRef = useRef(0)
  const notFoundRef = useRef(null)

  const listSummary = summarizePools(listState.data, kind)
  const listItems = listSummary.items
  const selectedName = selection !== null && selection.kind === kind ? selection.name : null
  const activeName = selectedName !== null && listItems.some((pool) => pool.name === selectedName)
    ? selectedName
    : (listItems[0]?.name ?? null)
  const activeSummary = listItems.find((pool) => pool.name === activeName) ?? null
  const kindLabel = t(POOL_KIND_KEYS[kind])

  // List read: kind switch, manual retry and every successful write.
  useEffect(() => {
    if (!remoteReady) return undefined
    const token = listTokenRef.current + 1
    listTokenRef.current = token
    setListState((previous) => reducePoolList(previous, { type: 'load', token }))
    let cancelled = false
    remote.pools().then(
      (result) => {
        if (cancelled) return
        setListState((previous) => reducePoolList(previous, { type: 'success', token, data: result }))
      },
      (error) => {
        if (cancelled) return
        setListState((previous) => reducePoolList(previous, { type: 'error', token, error }))
      },
    )
    return () => {
      cancelled = true
    }
  }, [remote, remoteReady, reload])

  // View read for the active pool; a pool switch also drops the preview.
  useEffect(() => {
    previewTokenRef.current += 1
    setPreview(null)
    if (!remoteReady || activeName === null) return undefined
    const token = viewTokenRef.current + 1
    viewTokenRef.current = token
    setViewState((previous) => reducePoolView(previous, { type: 'open', token, kind, name: activeName }))
    let cancelled = false
    remote.poolView(poolViewRequest(kind, activeName)).then(
      (result) => {
        if (cancelled) return
        setViewState((previous) => reducePoolView(previous, { type: 'success', token, pool: result }))
      },
      (error) => {
        if (cancelled) return
        setViewState((previous) => reducePoolView(previous, { type: 'error', token, error }))
      },
    )
    return () => {
      cancelled = true
    }
  }, [remote, remoteReady, kind, activeName, reload])

  // A pool deleted elsewhere must not leave the pane stuck on a 404: refresh
  // the list once per missing name (the guard prevents a reload loop when the
  // list itself is stale).
  useEffect(() => {
    const missing = viewState.status === 'error'
      && viewState.kind === kind
      && viewState.name === activeName
      && normalizeRemoteError(viewState.error).code === 'trigger/not-found'
    if (!missing || activeName === null) {
      notFoundRef.current = null
      return
    }
    if (notFoundRef.current === activeName) return
    notFoundRef.current = activeName
    setReload((value) => value + 1)
  }, [viewState, kind, activeName])

  useEffect(() => {
    if (notice === null) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  if (!remoteReady) {
    return (
      <Empty
        title={t('pools.unavailableTitle')}
        description={t('pools.unavailableDescription')}
      />
    )
  }

  // Validate both kind and name: two pools can share a name across kinds.
  const pool = activePoolView(viewState, kind, activeName)
  const entries = Array.isArray(pool?.entries) ? pool.entries : []
  const entriesReady = pool !== null
  const viewError = viewState.status === 'error' && viewState.kind === kind && viewState.name === activeName
    ? normalizeRemoteError(viewState.error)
    : null
  const listError = listState.status === 'error' ? normalizeRemoteError(listState.error) : null
  const listLoading = (listState.status === 'loading' || listState.status === 'idle')
  // A pool switch renders once before the view effect opens the new pool;
  // treat "view state still names another pool" as loading instead of flashing
  // the previous pool's empty table.
  const viewLoading = activeName !== null
    && (viewState.kind !== kind || viewState.name !== activeName || viewState.status === 'loading')
  const kindButtons = POOL_KINDS.map((candidate) => ({
    key: candidate,
    label: t(POOL_KIND_KEYS[candidate]),
  }))
  const hasModifiedWeights = entries.some((entry) => entry.weight === 0)

  /**
   * @param {any} outcome - runConfirmedWrite result.
   * @param {{ setError?: (error: any) => void }} [options] - dialog error slot
   *   for writes started from a dialog; defaults to the page-level bar.
   * @returns {boolean} whether the write succeeded.
   */
  function handleFailure(outcome, options = {}) {
    if (outcome.cancelled === true) return false
    const setError = typeof options.setError === 'function' ? options.setError : setWriteError
    setError(outcome.error)
    if (outcome.error.code === 'trigger/not-found' || outcome.error.code === 'trigger/conflict') {
      setReload((value) => value + 1)
    }
    return false
  }

  function switchKind(next) {
    if (next === kind) return
    setKind(next)
    setSelection(null)
    setNotice(null)
    setWriteError(null)
  }

  function openPool(name) {
    setSelection({ kind, name })
    setNotice(null)
    setWriteError(null)
  }

  function beginCreatePool() {
    setPoolModal({ name: '' })
    setPoolModalError(null)
    setWriteError(null)
    setNotice(null)
  }

  function closePoolModal() {
    setPoolModal(null)
    setPoolModalError(null)
  }

  async function createPool() {
    if (poolModal === null || busy) return
    const name = poolModal.name.trim()
    if (name === '') {
      setPoolModalError({ code: 'trigger/invalid-input', message: t('pools.invalidName') })
      return
    }
    setPoolModalError(null)
    setBusy(true)
    const outcome = await runConfirmedWrite({
      remote,
      method: 'createPool',
      request: { kind, name },
      confirm: confirmation.confirm,
      confirmParams: { name, target: kindLabel, messageKey: poolConfirmKey('create') },
    })
    setBusy(false)
    if (outcome.ok === true) {
      setPoolModal(null)
      setSelection({ kind, name })
      setNotice(t('pools.created'))
      setReload((value) => value + 1)
      return
    }
    handleFailure(outcome, { setError: setPoolModalError })
  }

  async function deletePool(target) {
    if (busy) return
    setBusy(true)
    setWriteError(null)
    const outcome = await runConfirmedWrite({
      remote,
      method: 'deletePool',
      request: { kind, name: target.name },
      confirm: confirmation.confirm,
      confirmParams: {
        name: target.name,
        target: kindLabel,
        messageKey: poolConfirmKey('delete'),
      },
    })
    setBusy(false)
    if (outcome.ok === true) {
      if (selectedName === target.name) setSelection(null)
      setPreview(null)
      setNotice(t('pools.deleted'))
      setReload((value) => value + 1)
      return
    }
    handleFailure(outcome)
  }

  function beginCreateEntry() {
    setEntryModal({ mode: 'create', submitted: false, draft: entryDraft() })
    setEntryModalError(null)
    setWriteError(null)
  }

  /** @param {any} entry */
  function beginEditEntry(entry) {
    setEntryModal({ mode: 'edit', submitted: false, draft: entryDraft(entry) })
    setEntryModalError(null)
    setWriteError(null)
  }

  function closeEntryModal() {
    setEntryModal(null)
    setEntryModalError(null)
  }

  function patchEntryDraft(patch) {
    setEntryModal((previous) => (previous === null
      ? previous
      : { ...previous, draft: { ...previous.draft, ...patch } }))
  }

  async function saveEntry() {
    if (entryModal === null || activeName === null || busy) return
    const validation = entryError(entryModal.draft)
    if (validation !== null) {
      setEntryModal((previous) => (previous === null ? previous : { ...previous, submitted: true }))
      return
    }
    const request = entrySetRequest(kind, activeName, entryModal.draft)
    if (request === null) return
    setBusy(true)
    setWriteError(null)
    setEntryModalError(null)
    const outcome = await runConfirmedWrite({
      remote,
      method: 'poolEntrySet',
      request,
      confirm: confirmation.confirm,
      confirmParams: {
        pool: activeName,
        entry: entryLabel(entryModal.draft.value),
        target: kindLabel,
        messageKey: poolConfirmKey('entrySet'),
      },
    })
    setBusy(false)
    if (outcome.ok === true) {
      closeEntryModal()
      setNotice(t('pools.entrySaved'))
      setReload((value) => value + 1)
      return
    }
    handleFailure(outcome, { setError: setEntryModalError })
  }

  /** @param {any} entry */
  async function deleteEntry(entry) {
    if (activeName === null || busy) return
    setBusy(true)
    setWriteError(null)
    const outcome = await runConfirmedWrite({
      remote,
      method: 'poolEntryDelete',
      request: { kind, name: activeName, id: entry.id },
      confirm: confirmation.confirm,
      confirmParams: {
        pool: activeName,
        entry: entryLabel(entry.value),
        target: kindLabel,
        messageKey: poolConfirmKey('entryDelete'),
      },
    })
    setBusy(false)
    if (outcome.ok === true) {
      setNotice(t('pools.entryDeleted'))
      setReload((value) => value + 1)
      return
    }
    handleFailure(outcome)
  }

  /** @param {number} count */
  async function runPreview(count) {
    if (activeName === null) return
    const token = previewTokenRef.current + 1
    previewTokenRef.current = token
    const request = poolPreviewRequest(kind, activeName, count)
    setPreview({ count: request.count, status: 'loading', entries: [], error: null })
    try {
      const result = await remote.poolPreview(request)
      if (previewTokenRef.current !== token) return
      setPreview({
        count: request.count,
        status: 'ready',
        entries: Array.isArray(result?.entries) ? result.entries : [],
        error: null,
      })
    } catch (error) {
      if (previewTokenRef.current !== token) return
      setPreview({ count: request.count, status: 'error', entries: [], error: normalizeRemoteError(error) })
    }
  }

  const entryColumns = [
    {
      key: 'id',
      title: t('pools.col.id'),
      width: '96px',
      render: (entry) => <code className="dsh-trigger-row-meta">{shortEntryId(entry.id)}</code>,
    },
    {
      key: 'value',
      title: t('pools.col.value'),
      render: (entry) => (
        <span className="dsh-trigger-pool-entry-value" title={entry.value}>
          {entryLabel(entry.value, 120)}
        </span>
      ),
    },
    {
      key: 'weight',
      title: t('pools.col.weight'),
      width: '90px',
      render: (entry) => (
        <span className={entry.weight === 0 ? 'dsh-trigger-row-meta' : undefined}>{entry.weight}</span>
      ),
    },
    {
      key: 'actions',
      title: t('pools.col.actions'),
      width: '160px',
      render: (entry) => (
        <span className="dsh-trigger-pool-entry-actions">
          <Button variant="quiet" disabled={busy} onClick={() => beginEditEntry(entry)}>
            {t('pools.action.edit')}
          </Button>
          <Button
            variant="quiet"
            className="dsh-trigger-btn-danger"
            disabled={busy}
            onClick={() => { void deleteEntry(entry) }}
          >
            {t('pools.action.delete')}
          </Button>
        </span>
      ),
    },
  ]

  const entryValidation = entryModal === null || entryModal.submitted !== true
    ? null
    : entryError(entryModal.draft)

  return (
    <div className="dsh-trigger-pools">
      <div className="dsh-trigger-kind-switch" role="group" aria-label={t('pools.listTitle')}>
        {kindButtons.map((candidate) => (
          <button
            key={candidate.key}
            type="button"
            className="dsh-trigger-kind-btn"
            aria-pressed={candidate.key === kind}
            onClick={() => switchKind(candidate.key)}
          >
            {candidate.label}
          </button>
        ))}
        <span className="dsh-trigger-footnote">
          {t('pools.count', { pools: listSummary.count, entries: listSummary.entries })}
        </span>
      </div>

      {writeError === null ? null : (
        <ErrorBar
          error={writeError}
          label={errorLabel(t, writeError.code)}
          onRetry={() => setReload((value) => value + 1)}
          retryLabel={t('common.retry')}
        />
      )}
      {notice === null ? null : <p className="dsh-trigger-notice" role="status">{notice}</p>}

      <div className="dsh-trigger-pools-layout">
        <aside className="dsh-trigger-pools-list">
          <header className="dsh-trigger-pools-list-head">
            <h3 className="dsh-trigger-card-title">{t('pools.listTitle')}</h3>
            <Button variant="quiet" onClick={beginCreatePool}>{t('pools.newPool')}</Button>
          </header>
          {listError === null ? null : (
            <ErrorBar
              error={listError}
              label={errorLabel(t, listError.code)}
              onRetry={() => setReload((value) => value + 1)}
              retryLabel={t('common.retry')}
            />
          )}
          {listLoading && listItems.length === 0 ? (
            <Loading label={t('pools.loading')} lines={3} />
          ) : listItems.length === 0 && listError === null ? (
            <Empty
              title={t('pools.emptyTitle')}
              description={t('pools.emptyDescription')}
              action={<Button variant="primary" onClick={beginCreatePool}>{t('pools.emptyAction')}</Button>}
            />
          ) : (
            <ul className="dsh-trigger-pool-items">
              {listItems.map((item) => (
                <li key={item.name} className="dsh-trigger-pool-item-row">
                  <button
                    type="button"
                    className={`dsh-trigger-pool-item${item.name === activeName ? ' is-active' : ''}`}
                    aria-pressed={item.name === activeName}
                    onClick={() => openPool(item.name)}
                  >
                    <span className="dsh-trigger-pool-item-name">{item.name}</span>
                    <span className="dsh-trigger-pool-item-meta">
                      {t('pools.entryCount', { count: item.entries })}
                      {' · '}
                      {t('pools.weightSumLabel', { sum: item.weightSum })}
                      {' · '}
                      {t('pools.revisionLabel', { revision: item.revision })}
                    </span>
                  </button>
                  <Button
                    variant="quiet"
                    className="dsh-trigger-btn-danger"
                    disabled={busy}
                    aria-label={`${t('pools.action.delete')}: ${item.name}`}
                    onClick={() => { void deletePool(item) }}
                  >
                    {t('pools.action.delete')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="dsh-trigger-pools-detail">
          {activeName === null ? (
            <Empty
              title={t('pools.noSelectionTitle')}
              description={t('pools.noSelectionDescription')}
              action={<Button onClick={beginCreatePool}>{t('pools.newPool')}</Button>}
            />
          ) : (
            <>
              <header className="dsh-trigger-pools-head">
                <div className="dsh-trigger-pools-title">
                  <h3>{activeName}</h3>
                  <p className="dsh-trigger-footnote">
                    {kindLabel}
                    {' · '}
                    {t('pools.revisionLabel', { revision: activeSummary?.revision ?? 0 })}
                    {' · '}
                    {t('pools.weightSumLabel', { sum: activeSummary?.weightSum ?? 0 })}
                  </p>
                </div>
                <div className="dsh-trigger-pools-head-actions">
                  <Button variant="primary" disabled={busy} onClick={beginCreateEntry}>
                    {t('pools.entryNew')}
                  </Button>
                  {PREVIEW_COUNTS.map((count) => (
                    <Button
                      key={count}
                      variant="quiet"
                      disabled={busy}
                      onClick={() => { void runPreview(count) }}
                    >
                      {t('pools.previewCount', { count })}
                    </Button>
                  ))}
                </div>
              </header>

              {viewError === null ? null : (
                <ErrorBar
                  error={viewError}
                  label={errorLabel(t, viewError.code)}
                  onRetry={() => setReload((value) => value + 1)}
                  retryLabel={t('common.retry')}
                />
              )}

              {viewError?.code === 'trigger/not-found' ? (
                <p className="dsh-trigger-notice" role="status">{t('pools.notFound')}</p>
              ) : null}

              {viewLoading && !entriesReady ? (
                <Loading label={t('pools.loading')} lines={4} />
              ) : (
                <div className="dsh-trigger-table-wrap">
                  <Table
                    columns={entryColumns}
                    rows={entries}
                    rowKey={(entry, index) => `${entry.id ?? index}`}
                    empty={viewError === null ? (
                      <Empty title={t('pools.entriesEmpty')} description={t('pools.entryWeightHint')} />
                    ) : null}
                  />
                </div>
              )}

              {hasModifiedWeights && entries.length > 0 ? (
                <p className="dsh-trigger-footnote">{t('pools.entryWeightHint')}</p>
              ) : null}

              {preview === null ? null : (
                <section className="dsh-trigger-preview">
                  <header className="dsh-trigger-preview-head">
                    <h4>{t('pools.previewTitle')}</h4>
                    <span className="dsh-trigger-footnote">
                      {t('pools.previewCount', { count: preview.count })}
                    </span>
                    <Button variant="quiet" onClick={() => setPreview(null)}>
                      {t('common.close')}
                    </Button>
                  </header>
                  {preview.status === 'loading' ? (
                    <Loading label={t('pools.previewLoading')} lines={2} />
                  ) : preview.status === 'error' ? (
                    <ErrorBar
                      error={preview.error}
                      label={errorLabel(t, preview.error?.code)}
                      onRetry={() => { void runPreview(preview.count) }}
                      retryLabel={t('common.retry')}
                    />
                  ) : preview.entries.length === 0 ? (
                    <p className="dsh-trigger-footnote">{t('pools.previewEmpty')}</p>
                  ) : (
                    <ol className="dsh-trigger-preview-list">
                      {preview.entries.map((entry, index) => (
                        <li key={`${entry.id}:${index}`} className="dsh-trigger-preview-item">
                          <span className="dsh-trigger-preview-value">{entryLabel(entry.value, 160)}</span>
                          <span className="dsh-trigger-row-meta">{`w=${entry.weight}`}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                  <p className="dsh-trigger-footnote">{t('pools.previewHint')}</p>
                </section>
              )}
            </>
          )}
        </section>
      </div>

      <Dialog
        open={poolModal !== null}
        title={t('pools.newPoolTitle', { target: kindLabel })}
        onClose={closePoolModal}
        closeLabel={t('common.close')}
        footer={(
          <>
            <Button onClick={closePoolModal}>{t('pools.action.cancel')}</Button>
            <Button variant="primary" disabled={busy} onClick={() => { void createPool() }}>
              {t('pools.action.create')}
            </Button>
          </>
        )}
      >
        {poolModalError === null ? null : (
          <ErrorBar error={poolModalError} label={errorLabel(t, poolModalError.code)} />
        )}
        <Field label={t('pools.name')} htmlFor={ids.poolName}>
          <Input
            id={ids.poolName}
            autoFocus
            value={poolModal?.name ?? ''}
            placeholder={t('pools.namePlaceholder')}
            onChange={(event) => setPoolModal({ name: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void createPool()
              }
            }}
          />
        </Field>
      </Dialog>

      <Dialog
        open={entryModal !== null}
        title={entryModal?.mode === 'edit' ? t('pools.entryEditTitle') : t('pools.entryNewTitle')}
        onClose={closeEntryModal}
        closeLabel={t('common.close')}
        className="dsh-trigger-dialog-pool-entry"
        initialFocusSelector="textarea"
        footer={(
          <>
            <Button onClick={closeEntryModal}>{t('pools.action.cancel')}</Button>
            <Button variant="primary" disabled={busy} onClick={() => { void saveEntry() }}>
              {t('pools.action.save')}
            </Button>
          </>
        )}
      >
        {entryModalError === null ? null : (
          <ErrorBar error={entryModalError} label={errorLabel(t, entryModalError.code)} />
        )}
        <Field
          label={t('pools.entryValue')}
          htmlFor={ids.entryValue}
          error={entryValidation === 'pools.valueRequired' ? t('pools.valueRequired') : undefined}
        >
          <Textarea
            id={ids.entryValue}
            rows={4}
            value={entryModal?.draft.value ?? ''}
            placeholder={t('pools.entryValuePlaceholder')}
            onChange={(event) => patchEntryDraft({ value: event.target.value })}
          />
        </Field>
        <Field
          label={t('pools.entryWeight')}
          htmlFor={ids.entryWeight}
          hint={t('pools.entryWeightHint')}
          error={entryValidation === 'pools.invalidWeight' ? t('pools.invalidWeight') : undefined}
        >
          <NumberInput
            id={ids.entryWeight}
            step="any"
            min="0"
            value={entryModal?.draft.weight ?? '1'}
            onChange={(event) => patchEntryDraft({ weight: event.target.value })}
          />
        </Field>
      </Dialog>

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
