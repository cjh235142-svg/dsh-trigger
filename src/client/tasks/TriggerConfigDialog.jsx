/**
 * P9 trigger config dialog — create/view/edit one trigger in place.
 *
 * 设计见《P9-全局与会话分离重构详细设计》§4.3/§5：
 * - `mode='create'`：空表单、直接可编辑；
 * - `mode='view'`：先读 `remote.task(...)`，默认只读，点「编辑」进入编辑态，点「保存」提交；
 * - 名称 / 启用 / 触发器类型 / 类型设置 / 过滤配置 / 可选延时(数值+单位) / 动作配置；
 * - 事件触发器用可增删的事件行列表，变量触发器为单值输入；
 * - 过滤器/动作可视化按钮先占位（disabled + title 提示）；
 * - 底部：触发记录 / 编辑(保存) / 退出；信息栏右侧：删除。
 *
 * 纯逻辑（状态机、单位换算、事件行、空表单、请求构造、校验）都在
 * `config-dialog-model.js`；写操作复用 `tasks/actions.js` 的确认流程，成功后
 * `store.refreshNow()` 由 action helper 完成并回调 `onSaved`。
 *
 * @module dsh-trigger/client/tasks/TriggerConfigDialog
 */

import { useEffect, useState } from 'react'

import { errorLabel } from '../shared/format.js'
import { useConfirm } from '../shared/hooks.js'
import { normalizeRemoteError } from '../shared/remote.js'
import {
  Button,
  Checkbox,
  CodeInput,
  ConfirmDialog,
  Dialog,
  Empty,
  ErrorBar,
  Field,
  Loading,
  Select,
} from '../shared/ui.jsx'
import { hasRemoteMethod, runTaskCreate, runTaskWrite } from './actions.js'
import { ActionEditorDialog } from './ActionEditorDialog.jsx'
import { DurationInput } from './DurationInput.jsx'
import { FilterEditorDialog } from './FilterEditorDialog.jsx'
import { TriggerFields } from './TriggerFields.jsx'
import {
  actionsText,
  buildCreateRequest,
  buildUpdateRequest,
  createEmptyForm,
  dialogChrome,
  displayName,
  eventRowsFromText,
  eventRowsToEvents,
  initialDialogState,
  parseActionsText,
  reduceDialogState,
  validateDialogForm,
} from './config-dialog-model.js'
import {
  TRIGGER_TYPES,
  confirmKeyForAction,
  confirmTarget,
  fieldForServerMessage,
  formFromDetail,
  isFormDirty,
} from './model.js'

/**
 * @param {{
 *   mode: 'create' | 'view',
 *   scope: 'global' | 'session',
 *   sessionId?: string | null,
 *   sessionLabel?: string | null,
 *   taskId?: string | null,
 *   remote?: Record<string, (request?: any) => Promise<any>> | undefined,
 *   store?: { refreshNow?: () => void } | null,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   onClose: () => void,
 *   onSaved?: (task: any) => void,
 *   onOpenRecords?: (taskId: string | null) => void,
 * }} props
 */
export function TriggerConfigDialog({
  mode,
  scope,
  sessionId = null,
  sessionLabel = null,
  taskId = null,
  remote = undefined,
  store = null,
  t,
  onClose,
  onSaved = undefined,
  onOpenRecords = undefined,
}) {
  const confirmation = useConfirm()
  const [dialogState, setDialogState] = useState(() => initialDialogState(mode))
  const [form, setForm] = useState(() =>
    dialogState.mode === 'create' ? createEmptyForm({ scope, sessionId }) : null,
  )
  const [initialForm, setInitialForm] = useState(() => form)
  const [eventRows, setEventRows] = useState(() => eventRowsFromText(form?.trigger?.eventsText))
  const [actionText, setActionText] = useState(() => actionsText(form?.actions))
  // 输入框文本是否被手改：未手改时保存只校验结构化 actions（展示文本可能含占位符）。
  const [actionTextEdited, setActionTextEdited] = useState(false)
  const [loadStatus, setLoadStatus] = useState(dialogState.mode === 'create' ? 'ready' : 'loading')
  const [loadError, setLoadError] = useState(null)
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [reload, setReload] = useState(0)

  const [confirmClose, setConfirmClose] = useState(false)
  const [actionEditorOpen, setActionEditorOpen] = useState(false)
  const [filterEditorOpen, setFilterEditorOpen] = useState(false)

  const chrome = dialogChrome(dialogState)
  const readonly = chrome.readonly
  // Write target comes from the loaded detail (authoritative), while the read
  // request must use the dialog props: the form is still null before the first
  // read, and deriving the scope from it would fetch the wrong scope first.
  const targetScope = form?.scope === 'session' ? 'session' : 'global'
  const targetSessionId = targetScope === 'session' ? form.sessionId : null
  const readScope = scope === 'session' && typeof sessionId === 'string' && sessionId !== ''
    ? 'session'
    : 'global'
  const readSessionId = readScope === 'session' ? sessionId : null
  const dirty = form !== null && initialForm !== null && isFormDirty(form, initialForm)
  const remoteReady = hasRemoteMethod(remote, 'task')

  // View/edit: read the detail once (and after a successful save or a reload).
  useEffect(() => {
    if (dialogState.mode !== 'view') return undefined
    if (typeof taskId !== 'string' || taskId === '' || !remoteReady) {
      if (!remoteReady) {
        setLoadStatus('error')
        setLoadError(normalizeRemoteError(new Error('remote.task is unavailable')))
      }
      return undefined
    }
    let cancelled = false
    setLoadStatus('loading')
    setLoadError(null)
    const request = readScope === 'session'
      ? { scope: 'session', sessionId: readSessionId, taskId }
      : { scope: 'global', taskId }
    Promise.resolve()
      .then(() => remote.task(request))
      .then((detail) => {
        if (cancelled) return
        const next = formFromDetail(detail)
        setForm(next)
        setInitialForm(next)
        setEventRows(eventRowsFromText(next.trigger?.eventsText))
        setActionText(actionsText(next.actions))
        setActionTextEdited(false)
        setLoadStatus('ready')
      })
      .catch((failure) => {
        if (cancelled) return
        const normalized = normalizeRemoteError(failure)
        // A deleted/stale row must not keep showing a generic transport error:
        // mark it missing, drop it from the parent list after the next refresh.
        if (normalized?.code === 'trigger/not-found') {
          setLoadStatus('missing')
          setLoadError(normalized)
          try {
            store?.refreshNow?.()
          } catch {
            // Best effort.
          }
          return
        }
        setLoadStatus('error')
        setLoadError(normalized)
      })
    return () => {
      cancelled = true
    }
    // `reload` is the explicit retry/save token; scope/session/task changes remount.
  }, [dialogState.mode, taskId, remoteReady, reload, readScope, readSessionId, remote])

  /** @param {string} key @returns {string | undefined} */
  function errorOf(key) {
    const value = errors[key]
    if (typeof value !== 'string' || value === '') return undefined
    return value.startsWith('validation.') || value.startsWith('form.') ? t(value) : value
  }

  /** @param {Record<string, any>} patch */
  function update(patch) {
    setForm((previous) => (previous === null ? previous : { ...previous, ...patch }))
    setServerError(null)
  }

  /** @param {Record<string, any>} patch @param {string[]} fields */
  function clearAndUpdate(patch, fields) {
    setErrors((previous) => {
      const next = { ...previous }
      for (const field of fields) delete next[field]
      return next
    })
    update(patch)
  }

  /** @param {string} key @param {any} value */
  function setTrigger(key, value) {
    clearAndUpdate(
      { trigger: { ...form.trigger, [key]: value } },
      key === 'eventsText' ? ['trigger.events'] : [`trigger.${key}`],
    )
  }

  /** @param {string} key @param {any} value */
  function setFormField(key, value) {
    const fields = key === 'triggerType'
      ? Object.keys(errors).filter((field) => field === 'triggerType' || field.startsWith('trigger.'))
      : [key]
    clearAndUpdate({ [key]: value }, fields)
  }

  /**
   * 动作表达式输入框的直接编辑：能解析就同步回可提交的动作列表；解析失败保留旧列表，
   * 保存时由 validateDialogForm 的 actionText 校验给出具体错误（E2E 需求 1）。
   *
   * @param {string} text
   */
  function changeActionText(text) {
    setActionText(text)
    setActionTextEdited(true)
    setServerError(null)
    setErrors((previous) => {
      const next = { ...previous }
      delete next.actions
      return next
    })
    const parsed = parseActionsText(text)
    if (parsed.ok === true) {
      setForm((previous) => (previous === null ? previous : { ...previous, actions: parsed.actions }))
    }
  }

  /** @param {string[]} rows */
  function changeEventRows(rows) {
    const { events, duplicate } = eventRowsToEvents(rows)
    setEventRows(rows.length === 0 ? [''] : rows)
    // Mirrors the model's `trigger.eventsText` wire field; the duplicate flag
    // becomes a field error so a repeated name cannot be saved silently.
    setErrors((previous) => {
      const next = { ...previous }
      if (duplicate) next['trigger.events'] = 'validation.events'
      else delete next['trigger.events']
      return next
    })
    update({ trigger: { ...form.trigger, eventsText: events.join('\n') } })
  }

  /** @param {'edit' | 'save'} action */
  function transition(action) {
    setDialogState((previous) => reduceDialogState(previous, action))
  }

  function requestClose() {
    if (submitting) return
    // Escape closes the top-most editor dialog first (P10c): both dialogs listen
    // on document, so the main dialog must not close while an editor is open.
    if (actionEditorOpen) {
      setActionEditorOpen(false)
      return
    }
    if (filterEditorOpen) {
      setFilterEditorOpen(false)
      return
    }
    if (dirty) {
      setConfirmClose(true)
      return
    }
    onClose()
  }

  async function save() {
    if (form === null || submitting) return
    const checked = validateDialogForm(form, {
      editing: dialogState.mode === 'view',
      initialName: initialForm?.name,
      actionText: actionTextEdited ? actionText : undefined,
    })
    if (!checked.ok) {
      setErrors(checked.errors)
      setServerError(null)
      return
    }
    setErrors({})
    setServerError(null)
    setSubmitting(true)
    try {
      if (dialogState.mode === 'create') {
        const { request } = buildCreateRequest({ form, scope: targetScope, sessionId: targetSessionId })
        const outcome = await runTaskCreate({ remote, store, request })
        if (outcome.ok === true) {
          onSaved?.(outcome.value?.task ?? outcome.value)
          onClose()
        } else {
          setServerError(outcome.error)
          const field = fieldForServerMessage(outcome.error?.message)
          if (field !== null) setErrors({ [field]: t('form.submitError') })
        }
        return
      }
      const { request } = buildUpdateRequest({
        form,
        scope: targetScope,
        sessionId: targetSessionId,
        taskId: form.taskId ?? taskId,
      })
      const outcome = await runTaskWrite({
        remote,
        store,
        confirm: confirmation.confirm,
        method: 'updateTask',
        request,
        confirmParams: {
          name: displayName(form, taskId),
          target: confirmTarget(targetScope, targetSessionId, t, sessionLabel),
        },
      })
      if (outcome.ok === true) {
        onSaved?.(outcome.value?.task ?? outcome.value)
        // Back to the read-only view using the detail the write already
        // returned; re-reading by id raced a one-shot task's auto-delete and
        // showed a confusing "task not found" right after a successful save
        // (bug #11).
        const saved = outcome.value?.task
        if (saved !== null && saved !== undefined && typeof saved === 'object') {
          const next = formFromDetail(saved)
          setForm(next)
          setInitialForm(next)
          setEventRows(eventRowsFromText(next.trigger?.eventsText))
          setActionText(actionsText(next.actions))
          setLoadStatus('ready')
        } else {
          setInitialForm(form)
          setReload((value) => value + 1)
        }
        setErrors({})
        setServerError(null)
        transition('save')
        return
      }
      if (outcome.cancelled === true) return
      if (outcome.error?.code === 'trigger/not-found') {
        // One-shot tasks delete themselves when they fire; explain it instead
        // of leaving a raw "task not found: <id>" error bar in edit mode.
        setLoadStatus('missing')
        setLoadError(outcome.error)
        try {
          store?.refreshNow?.()
        } catch {
          // Best effort.
        }
        return
      }
      setServerError(outcome.error)
      const field = fieldForServerMessage(outcome.error?.message)
      if (field !== null) setErrors({ [field]: t('form.submitError') })
    } finally {
      setSubmitting(false)
    }
  }

  async function remove() {
    if (submitting || form === null) return
    setSubmitting(true)
    setServerError(null)
    try {
      const outcome = await runTaskWrite({
        remote,
        store,
        confirm: confirmation.confirm,
        method: 'deleteTask',
        request: targetScope === 'session'
          ? { scope: 'session', sessionId: targetSessionId, taskId }
          : { scope: 'global', taskId },
        confirmParams: {
          name: displayName(form, taskId),
          target: confirmTarget(targetScope, targetSessionId, t, sessionLabel),
        },
      })
      if (outcome.ok === true) {
        onSaved?.(undefined)
        onClose()
        return
      }
      if (outcome.cancelled === true) return
      setServerError(outcome.error)
    } finally {
      setSubmitting(false)
    }
  }

  const taskLabel = (typeof form?.name === 'string' && form.name.trim() !== '')
    ? form.name.trim()
    : t('config.untitledTask')

  const scopeText = targetScope === 'global'
    ? t('scope.globalFixed')
    : t('config.sessionLine', {
        label: sessionLabel !== null && sessionLabel !== undefined && sessionLabel !== ''
          ? sessionLabel
          : t('sessionPanel.untitled'),
      })
  const typeOptions = TRIGGER_TYPES.map((type) => ({ value: type, label: t(`triggerType.${type}`) }))

  if (dialogState.mode === 'view' && loadStatus === 'loading') {
    return (
      <Dialog open title={t('config.viewTitle')} onClose={requestClose} closeLabel={t('config.exit')}>
        <Loading label={t('loading.dashboard')} lines={5} />
      </Dialog>
    )
  }

  if (dialogState.mode === 'view' && loadStatus === 'missing') {
    return (
      <Dialog open title={t('config.viewTitle')} onClose={onClose} closeLabel={t('config.exit')}>
        <Empty
          title={t('detail.deletedTitle')}
          description={t('detail.deletedByOneShot')}
          action={(
            <Button variant="primary" onClick={onClose}>
              {t('config.exit')}
            </Button>
          )}
        />
      </Dialog>
    )
  }

  if (dialogState.mode === 'view' && loadStatus === 'error') {
    return (
      <Dialog open title={t('config.viewTitle')} onClose={requestClose} closeLabel={t('config.exit')}>
        <ErrorBar
          error={loadError}
          label={errorLabel(t, loadError?.code)}
          onRetry={() => setReload((value) => value + 1)}
          retryLabel={t('common.retry')}
        />
      </Dialog>
    )
  }

  if (form === null) return null

  return (
    <>
      <Dialog
        open
        className="dsh-trigger-config-dialog"
        initialFocusSelector="[data-config-focus]"
        title={t(chrome.titleKey)}
        subtitle={scopeText}
        onClose={requestClose}
        closeLabel={t('config.exit')}
        headExtra={chrome.canDelete ? (
          <div className="dsh-trigger-config-head-extra">
            <Button variant="quiet" className="dsh-trigger-btn-danger" disabled={submitting} onClick={() => { void remove() }}>
              {t('config.delete')}
            </Button>
          </div>
        ) : null}
        footer={(
          <>
            <Button
              variant="quiet"
              disabled={submitting || taskId === null || taskId === undefined}
              onClick={() => {
                onOpenRecords?.(taskId ?? form.taskId ?? null)
                onClose()
              }}
            >
              {t('config.records')}
            </Button>
            <span className="dsh-trigger-config-foot-spacer" />
            <Button onClick={requestClose} disabled={submitting}>{t('config.exit')}</Button>
            {chrome.canEdit ? (
              <Button variant="primary" disabled={submitting} onClick={() => transition('edit')}>
                {t('config.edit')}
              </Button>
            ) : null}
            {chrome.canSave ? (
              <Button variant="primary" disabled={submitting} onClick={() => { void save() }}>
                {submitting ? t('form.submitting') : t('config.save')}
              </Button>
            ) : null}
          </>
        )}
      >
        <div className="dsh-trigger-config">
          {serverError === null ? null : (
            <ErrorBar error={serverError} label={errorLabel(t, serverError.code)} />
          )}
          {Object.keys(errors).length === 0 ? null : (
            <p className="dsh-trigger-form-invalid" role="alert">{t('form.invalidTitle')}</p>
          )}

          <fieldset
            className={`dsh-trigger-config-fields${readonly ? ' dsh-trigger-config-readonly' : ''}`}
            disabled={readonly || submitting}
          >
            <section className="dsh-trigger-config-section">
              <h3 className="dsh-trigger-config-section-title">{t('config.sectionTrigger')}</h3>
              <Field label={t('config.name')} htmlFor="dsh-trigger-config-name" hint={t('config.namePlaceholder')} error={errorOf('name')}>
              <input
                id="dsh-trigger-config-name"
                data-config-focus="true"
                className="dsh-trigger-input"
                value={form.name ?? ''}
                placeholder={displayName(form, taskId) === '—' ? undefined : displayName(form, taskId)}
                onChange={(event) => setFormField('name', event.target.value)}
              />
            </Field>

            <div className="dsh-trigger-field">
              <Checkbox
                label={t('config.enabled')}
                checked={form.available !== false}
                onChange={(checked) => setFormField('available', checked)}
              />
            </div>

            <Field label={t('config.triggerType')} htmlFor="dsh-trigger-config-type" required error={errorOf('triggerType')}>
              <Select
                id="dsh-trigger-config-type"
                value={form.triggerType}
                options={typeOptions}
                onChange={(event) => setFormField('triggerType', event.target.value)}
              />
            </Field>

            <TriggerFields
              form={form}
              errors={errors}
              t={t}
              setTrigger={setTrigger}
              setFormField={setFormField}
              showTypeSelect={false}
              eventRows={form.triggerType === 'event' ? eventRows : undefined}
              onEventRowsChange={form.triggerType === 'event' ? changeEventRows : undefined}
              />

            </section>

            <section className="dsh-trigger-config-section">
              <h3 className="dsh-trigger-config-section-title">{t('config.sectionFilter')}</h3>
              <div className="dsh-trigger-field">
                <span className="dsh-trigger-field-label">{t('config.filter')}</span>
                <CodeInput
                  aria-label={t('config.filterExpression')}
                  rows={3}
                  value={form.filter ?? ''}
                  placeholder={t('config.filterPlaceholder')}
                  spellCheck={false}
                  onChange={(event) => clearAndUpdate({ filter: event.target.value }, ['filter'])}
                />
                <p className="dsh-trigger-field-hint">{t('config.filterVisualHint')}</p>
                {errorOf('filter') === undefined ? null : (
                  <p className="dsh-trigger-field-error" role="alert">{errorOf('filter')}</p>
                )}
                <div>
                  <Button
                    variant="quiet"
                    disabled={readonly || submitting}
                    onClick={() => setFilterEditorOpen(true)}
                  >
                    {t('config.openFilterEditor')}
                  </Button>
                </div>
              </div>
            </section>

            <section className="dsh-trigger-config-section">
              <h3 className="dsh-trigger-config-section-title">{t('config.sectionDelay')}</h3>
            <div className="dsh-trigger-field">
              <Field label={t('config.delay')} htmlFor="dsh-trigger-config-delay" error={errorOf('delayMs')}>
                <DurationInput
                  id="dsh-trigger-config-delay"
                  min={0}
                  t={t}
                  value={form.delayMs ?? ''}
                  onChange={(value) => clearAndUpdate({ delayMs: value }, ['delayMs'])}
                />
              </Field>
            </div>
            </section>

            <section className="dsh-trigger-config-section">
              <h3 className="dsh-trigger-config-section-title">{t('config.sectionActions')}</h3>
            <div className="dsh-trigger-field">
              <Checkbox
                label={t('form.deliveryHint')}
                checked={form.deliveryHint !== false}
                onChange={(checked) => setFormField('deliveryHint', checked)}
              />
              <p className="dsh-trigger-field-hint">{t('form.deliveryHintHint')}</p>
            </div>
            <div className="dsh-trigger-field">
              <span className="dsh-trigger-field-label">{t('config.actions')}</span>
              <CodeInput
                aria-label={t('config.actionsExpression')}
                rows={5}
                value={actionText}
                placeholder={t('config.actionsPlaceholder')}
                spellCheck={false}
                onChange={(event) => changeActionText(event.target.value)}
              />
              <p className="dsh-trigger-field-hint">{t('config.actionsVisualHint')}</p>
              {errorOf('actions') === undefined ? null : (
                <p className="dsh-trigger-field-error" role="alert">{errorOf('actions')}</p>
              )}
              <div>
                <Button
                  variant="quiet"
                  disabled={readonly || submitting}
                  onClick={() => setActionEditorOpen(true)}
                >
                  {t('config.openActionEditor')}
                </Button>
              </div>
            </div>
            </section>
          </fieldset>
        </div>
      </Dialog>

      {actionEditorOpen && form !== null ? (
        <ActionEditorDialog
          actions={form.actions}
          scope={targetScope}
          sessionId={targetSessionId}
          remote={remote}
          taskLabel={taskLabel}
          sessionLabel={sessionLabel}
          t={t}
          onClose={() => setActionEditorOpen(false)}
          onSave={(actions) => {
            setActionEditorOpen(false)
            setActionText(actionsText(actions))
            setActionTextEdited(false)
            update({ actions })
            setErrors((previous) => {
              const next = { ...previous }
              delete next.actions
              return next
            })
          }}
        />
      ) : null}

      {filterEditorOpen && form !== null ? (
        <FilterEditorDialog
          filter={form.filter ?? ''}
          scope={targetScope}
          taskLabel={taskLabel}
          sessionLabel={sessionLabel}
          t={t}
          onClose={() => setFilterEditorOpen(false)}
          onSave={(source) => {
            setFilterEditorOpen(false)
            clearAndUpdate({ filter: source }, ['filter'])
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirmation.pending !== null}
        title={t('confirm.title')}
        message={t(
          confirmation.pending?.params?.messageKey ?? confirmKeyForAction(confirmation.pending?.action),
          confirmation.pending?.params ?? {},
        )}
        confirmLabel={t('confirm.confirm')}
        cancelLabel={t('confirm.cancel')}
        closeLabel={t('config.exit')}
        onConfirm={() => confirmation.resolve(true)}
        onCancel={() => confirmation.resolve(false)}
        tone="danger"
      />


      <ConfirmDialog
        open={confirmClose}
        title={t('config.unsavedTitle')}
        message={t('config.unsavedDescription')}
        confirmLabel={t('config.unsavedConfirm')}
        cancelLabel={t('config.unsavedCancel')}
        closeLabel={t('config.exit')}
        onConfirm={() => {
          setConfirmClose(false)
          onClose()
        }}
        onCancel={() => setConfirmClose(false)}
        tone="danger"
      />
    </>
  )
}
