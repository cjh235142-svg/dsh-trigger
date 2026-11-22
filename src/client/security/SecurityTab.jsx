/**
 * P6 security tab — shell/web allowlists and fake-IP ranges, one entry per
 * line (design D-P6-5).
 *
 * Saving is a dangerous write and always confirms (design D-P6-3): the dialog
 * shows the entry counts and the added/removed diff. Only changed fields are
 * sent in the patch, the server message is mapped back to its field when
 * possible, and a successful save refetches `security` (the draft is rebuilt
 * from the Host's normalized lists only when no concurrent edit happened). A
 * failed save keeps the draft; only the explicit "reload" button discards it
 * (design D-P6-12).
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { errorLabel } from '../shared/format.js'
import { useAsync, useConfirm } from '../shared/hooks.js'
import { normalizeRemoteError } from '../shared/remote.js'
import {
  Button,
  ConfirmDialog,
  Empty,
  ErrorBar,
  Field,
  Loading,
  Textarea,
} from '../shared/ui.jsx'
import { runConfirmedWrite } from '../shared/write.js'
import { hasRemoteMethod } from '../tasks/actions.js'
import { confirmKeyForAction } from '../tasks/model.js'
import {
  SECURITY_SECTIONS,
  diffSummary,
  fieldForSecurityMessage,
  linesToList,
  nextSecurityDraft,
  sandboxMeta,
  securityDraft,
  securityPatch,
} from './model.js'

/** Stable empty draft so hooks never see a null draft mid-render. */
const EMPTY_DRAFT = securityDraft(null)

/**
 * @param {{
 *   remote?: Record<string, (request?: any) => Promise<any>>,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 * }} props
 */
export function SecurityTab({ remote = undefined, t }) {
  const remoteReady = hasRemoteMethod(remote, 'security')
  const confirmation = useConfirm()
  const [reloadToken, setReloadToken] = useState(0)
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [writeError, setWriteError] = useState(null)
  /** @type {[{ field: string, message: string } | null, Function]} */
  const [fieldError, setFieldError] = useState(null)
  /** True only for an explicit "reload" click; a reload rebuilds from the Host. */
  const forceReloadRef = useRef(false)
  /** Draft that was on screen when the save started (concurrent-edit guard). */
  const savedSnapshotRef = useRef(null)
  const initializedRef = useRef(false)

  const state = useAsync(
    async () => {
      if (!hasRemoteMethod(remote, 'security')) return null
      return remote.security({})
    },
    [remote, reloadToken],
    { initial: null },
  )
  const view = state.data

  // The initial read and an explicit reload rebuild the editor; a successful
  // save rebuilds only if the draft still matches the saved snapshot, and any
  // other refresh (e.g. after a failed write) preserves the user's input.
  useEffect(() => {
    if (view === null || view === undefined) return
    const options = forceReloadRef.current
      ? { force: true }
      : savedSnapshotRef.current !== null
        ? { savedSnapshot: savedSnapshotRef.current }
        : { initialized: initializedRef.current }
    forceReloadRef.current = false
    savedSnapshotRef.current = null
    initializedRef.current = true
    setDraft((current) => nextSecurityDraft(current, view, options))
    setFieldError(null)
  }, [view])

  useEffect(() => {
    if (notice === null) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  const result = useMemo(() => securityPatch(draft, view), [draft, view])
  const loadError = state.status === 'error' ? normalizeRemoteError(state.error) : null
  const loading = (state.status === 'loading' || state.status === 'idle') && view === null
  const meta = sandboxMeta(view?.sandbox)

  if (!remoteReady) {
    return (
      <Empty
        title={t('security.unavailableTitle')}
        description={t('security.unavailableDescription')}
      />
    )
  }

  async function save() {
    if (busy || result.patch === null) return
    const savedSnapshot = draft
    setBusy(true)
    setWriteError(null)
    setFieldError(null)
    const outcome = await runConfirmedWrite({
      remote,
      method: 'saveSecurity',
      request: { patch: result.patch },
      confirm: confirmation.confirm,
      confirmParams: {
        target: t('confirm.targetGlobal'),
        shell: result.summary.counts.shellWhitelist,
        web: result.summary.counts.webWhitelist,
        cidr: result.summary.counts.fakeIpCidrs,
        added: result.summary.addedCount,
        removed: result.summary.removedCount,
      },
    })
    setBusy(false)
    if (outcome.ok === true) {
      savedSnapshotRef.current = savedSnapshot
      setNotice(t('security.saved'))
      setReloadToken((value) => value + 1)
      return
    }
    if (outcome.cancelled === true) return
    setWriteError(outcome.error)
    if (outcome.error.code === 'trigger/invalid-input') {
      const field = fieldForSecurityMessage(outcome.error.message)
      if (field !== null) setFieldError({ field, message: outcome.error.message })
    }
    if (outcome.error.code === 'trigger/not-found' || outcome.error.code === 'trigger/conflict') {
      setReloadToken((value) => value + 1)
    }
  }

  /** Retry the save; if the view caught up meanwhile, just ask the Host again. */
  function retrySave() {
    if (result.patch === null) {
      reloadFromServer()
      return
    }
    void save()
  }

  /** The only action that discards user input and rebuilds from the Host. */
  function reloadFromServer() {
    if (busy) return
    forceReloadRef.current = true
    setWriteError(null)
    setFieldError(null)
    setReloadToken((value) => value + 1)
  }

  return (
    <div className="dsh-trigger-security">
      {view === null ? null : (
        <div className={`dsh-trigger-sandbox is-${meta.tone}`} role="status">
          {t(meta.key)}
        </div>
      )}

      {loadError === null ? null : (
        <ErrorBar
          error={loadError}
          label={errorLabel(t, loadError.code)}
          onRetry={() => setReloadToken((value) => value + 1)}
          retryLabel={t('common.retry')}
        />
      )}
      {writeError === null ? null : (
        <ErrorBar
          error={writeError}
          label={errorLabel(t, writeError.code)}
          onRetry={retrySave}
          retryLabel={t('common.retry')}
        />
      )}
      {notice === null ? null : <p className="dsh-trigger-notice" role="status">{notice}</p>}

      {loading ? (
        <Loading label={t('security.loading')} lines={5} />
      ) : loadError !== null && view === null ? null : (
        <>
          <div className="dsh-trigger-security-grid">
            {SECURITY_SECTIONS.map((section) => {
              const lines = linesToList(draft[section.field])
              const diff = diffSummary(view?.[section.field], lines)
              const changed = diff.added.length > 0 || diff.removed.length > 0
              return (
                <Field
                  key={section.field}
                  label={t(section.titleKey)}
                  hint={t(section.hintKey)}
                  error={fieldError !== null && fieldError.field === section.field
                    ? fieldError.message
                    : undefined}
                  className="dsh-trigger-security-section"
                >
                  <Textarea
                    rows={section.rows}
                    spellCheck={false}
                    disabled={busy}
                    aria-label={t(section.titleKey)}
                    value={draft[section.field]}
                    onChange={(event) => {
                      const value = event.target.value
                      setDraft((previous) => ({ ...previous, [section.field]: value }))
                    }}
                  />
                  <span className="dsh-trigger-security-meta">
                    <span className="dsh-trigger-footnote">
                      {t('security.lines', { count: lines.length })}
                    </span>
                    {changed ? (
                      <span className="dsh-trigger-footnote">
                        {t('security.diff', { added: diff.added.length, removed: diff.removed.length })}
                      </span>
                    ) : null}
                  </span>
                </Field>
              )
            })}
          </div>

          <div className="dsh-trigger-security-actions">
            <p className="dsh-trigger-footnote dsh-trigger-security-danger">{t('security.dangerHint')}</p>
            <span className="dsh-trigger-footnote">
              {result.changed ? t('security.unsaved') : t('security.noChanges')}
            </span>
            <Button variant="quiet" disabled={busy} onClick={reloadFromServer}>
              {t('security.reload')}
            </Button>
            <Button
              variant="primary"
              disabled={busy || !result.changed}
              onClick={() => { void save() }}
            >
              {busy ? t('security.saving') : t('security.save')}
            </Button>
          </div>
        </>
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
