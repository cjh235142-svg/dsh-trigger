/**
 * Create/edit task dialog.
 *
 * The dialog owns form state, client validation, dirty tracking and the
 * create/update Remote calls; the trigger/action field trees are separate so
 * the nine-kind branch lives in one component. The Host stays authoritative for
 * business validation: its `trigger/*` error message is mapped back to the most
 * likely field when recognizable (D-P4-5).
 */

import { useId, useState } from 'react'

import { errorLabel, taskLabel } from '../shared/format.js'
import { useConfirm } from '../shared/hooks.js'
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  ErrorBar,
  Field,
  Fieldset,
  Input,
  NumberInput,
  Textarea,
} from '../shared/ui.jsx'
import { runTaskCreate, runTaskWrite } from './actions.js'
import { ActionFields } from './ActionFields.jsx'
import { TriggerFields } from './TriggerFields.jsx'
import {
  buildPatch,
  buildSpec,
  confirmKeyForAction,
  confirmTarget,
  emptyForm,
  fieldForServerMessage,
  isFormDirty,
  validateForm,
} from './model.js'

/**
 * @param {{
 *   mode?: 'create' | 'edit',
 *   initial?: Record<string, any> | null,
 *   scope?: 'session' | 'global',
 *   sessionId?: string | null,
 *   taskId?: string | null,
 *   remote: Record<string, (request?: any) => Promise<any>>,
 *   store?: { refreshNow?: () => void } | null,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   onClose: () => void,
 *   onSaved?: (task: Record<string, any>) => void,
 * }} props
 */
export function TaskForm({
  mode = 'create',
  initial = null,
  scope = 'global',
  sessionId = null,
  taskId = null,
  remote,
  store = null,
  t,
  onClose,
  onSaved = undefined,
}) {
  const uid = useId()
  // The baseline is frozen for the dialog's lifetime; the dirty flag is derived
  // from it on every render so editing a field back to its original value stops
  // counting as an unsaved change (P4 audit fix). `moreOpen` is UI-only and
  // deliberately excluded by `isFormDirty`.
  const [initialForm] = useState(() => initial ?? emptyForm({ scope, sessionId }))
  const [form, setForm] = useState(initialForm)
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const confirmation = useConfirm()

  const dirty = isFormDirty(form, initialForm)
  const editing = mode === 'edit'
  const targetScope = form.scope === 'session' ? 'session' : 'global'
  const targetSessionId = targetScope === 'session' ? form.sessionId : null

  /** @param {string[]} fields */
  function clearErrors(fields) {
    setErrors((previous) => {
      let next = previous
      for (const field of fields) {
        if (!Object.prototype.hasOwnProperty.call(next, field)) continue
        if (next === previous) next = { ...previous }
        delete next[field]
      }
      return next
    })
  }

  /** @param {Record<string, any>} patch */
  function update(patch) {
    const keys = Object.keys(patch)
    if (keys.some((key) => key !== 'moreOpen')) {
      const errorFields = {
        eventsText: 'events',
        filter: 'filter',
        actions: 'actions',
        delayMs: 'delayMs',
        maxPerDay: 'maxPerDay',
        maxTotal: 'maxTotal',
        name: 'name',
        available: 'available',
      }
      clearErrors(keys.map((key) => errorFields[key]).filter((field) => field !== undefined))
    }
    setForm((previous) => ({ ...previous, ...patch }))
  }

  /** @param {string} key @param {any} value */
  function setTrigger(key, value) {
    const errorFields = key === 'eventsText'
      ? ['trigger.events']
      : key === 'randomKind'
        ? [
            'trigger.randomKind',
            'trigger.randomMinMs',
            'trigger.randomMaxMs',
            'trigger.randomMeanMs',
            'trigger.randomStddevMs',
          ]
        : [`trigger.${key}`]
    clearErrors(errorFields)
    setForm((previous) => ({
      ...previous,
      trigger: { ...previous.trigger, [key]: value },
    }))
  }

  /** @param {string} key @param {any} value */
  function setFormField(key, value) {
    if (key === 'triggerType') {
      setServerError(null)
      setErrors((previous) => {
        const next = { ...previous }
        for (const field of Object.keys(next)) {
          if (field === 'triggerType' || field.startsWith('trigger.')) delete next[field]
        }
        return next
      })
    }
    update({ [key]: value })
  }

  /** @param {string} key @returns {string | undefined} */
  function errorOf(key) {
    const value = errors[key]
    if (typeof value !== 'string' || value === '') return undefined
    return value.startsWith('validation.') || value.startsWith('form.') ? t(value) : value
  }

  function requestClose() {
    if (submitting || confirmation.pending !== null) return
    if (dirty) {
      setConfirmClose(true)
      return
    }
    onClose()
  }

  function cancelDialog() {
    if (confirmClose) {
      setConfirmClose(false)
      return
    }
    requestClose()
  }

  async function submit(event) {
    event?.preventDefault?.()
    if (submitting) return
    const checked = validateForm(form)
    if (editing && typeof initial?.name === 'string' && initial.name !== ''
      && String(form.name ?? '').trim() === '') {
      checked.ok = false
      checked.errors.name = 'validation.nameRequired'
    }
    if (!checked.ok) {
      setErrors(checked.errors)
      setServerError(null)
      if (['name', 'events', 'filter', 'actions', 'delayMs', 'maxPerDay', 'maxTotal']
        .some((field) => Object.prototype.hasOwnProperty.call(checked.errors, field))) {
        setForm((previous) => ({ ...previous, moreOpen: true }))
      }
      return
    }
    setErrors({})
    setServerError(null)
    setSubmitting(true)

    const confirmParams = {
      name: taskLabel({ name: form.name, taskId: taskId ?? undefined }),
      target: confirmTarget(targetScope, targetSessionId, t),
    }

    const outcome = editing
      ? await runTaskWrite({
          remote,
          store,
          confirm: confirmation.confirm,
          method: 'updateTask',
          request: {
            ...(targetScope === 'global' ? { scope: 'global' } : { scope: 'session', sessionId: targetSessionId }),
            taskId,
            patch: buildPatch(form),
          },
          confirmParams,
        })
      : await runTaskCreate({
          remote,
          store,
          request: {
            ...(targetScope === 'global' ? { scope: 'global' } : { scope: 'session', sessionId: targetSessionId }),
            spec: buildSpec(form),
          },
        })

    setSubmitting(false)

    if (outcome.ok === true) {
      const saved = outcome.value?.task ?? outcome.value
      onSaved?.(saved)
      onClose()
      return
    }
    if (outcome.cancelled === true) return

    const normalized = outcome.error
    setServerError(normalized)
    const field = fieldForServerMessage(normalized.message)
    if (field !== null) {
      setErrors((previous) => ({
        ...previous,
        [field]: normalized.message !== '' ? normalized.message : t('form.submitError'),
      }))
    }
  }

  const dialogTitle = editing ? t('form.editTitle') : t('form.createTitle')
  const submitLabel = editing ? t('form.submitSave') : t('form.submitCreate')

  return (
    <>
      <Dialog
        open
        className="dsh-trigger-dialog-form"
        initialFocusSelector="[data-autofocus]"
        title={dialogTitle}
        onClose={requestClose}
        closeLabel={t('common.close')}
        footer={(
          <>
            <Button onClick={cancelDialog} disabled={submitting}>{t('common.cancel')}</Button>
            <Button type="submit" form={`${uid}-form`} variant="primary" disabled={submitting}>
              {submitting ? t('form.submitting') : submitLabel}
            </Button>
          </>
        )}
      >
        <form id={`${uid}-form`} className="dsh-trigger-form" onSubmit={submit} noValidate>
          {serverError === null ? null : (
            <ErrorBar
              error={serverError}
              label={errorLabel(t, serverError.code)}
            />
          )}
          {Object.keys(errors).length === 0 ? null : (
            <p className="dsh-trigger-form-invalid" role="alert">{t('form.invalidTitle')}</p>
          )}

          <Fieldset legend={t('form.requiredSection')}>
            <TriggerFields
              form={form}
              errors={errors}
              t={t}
              setTrigger={setTrigger}
              setFormField={setFormField}
            />
          </Fieldset>

          <div className="dsh-trigger-form-more">
            <Button
              variant="quiet"
              aria-expanded={form.moreOpen === true}
              onClick={() => update({ moreOpen: !form.moreOpen })}
            >
              {form.moreOpen === true ? t('form.less') : t('form.more')}
            </Button>
          </div>

          {form.moreOpen === true ? (
            <div className="dsh-trigger-form-optional">
              <Field label={t('form.name')} htmlFor={`${uid}-name`} hint={t('form.nameHint')}>
                <Input
                  id={`${uid}-name`}
                  value={form.name ?? ''}
                  placeholder={t('form.namePlaceholder')}
                  onChange={(event) => update({ name: event.target.value })}
                />
              </Field>

              <div className="dsh-trigger-field">
                <Checkbox
                  label={t('form.available')}
                  checked={form.available !== false}
                  onChange={(checked) => update({ available: checked })}
                />
              </div>

              {form.triggerType === 'event' || form.triggerType === 'variable' ? null : (
                <Field label={t('form.events')} htmlFor={`${uid}-events`} hint={t('form.eventsHint')} error={errorOf('events')}>
                  <Textarea
                    id={`${uid}-events`}
                    rows={3}
                    placeholder={t('form.eventsPlaceholder')}
                    value={form.eventsText ?? ''}
                    onChange={(event) => update({ eventsText: event.target.value })}
                  />
                </Field>
              )}

              <Field label={t('form.filter')} htmlFor={`${uid}-filter`} hint={t('form.filterHint')} error={errorOf('filter')}>
                <Textarea
                  id={`${uid}-filter`}
                  className="dsh-trigger-code-input"
                  rows={2}
                  spellCheck={false}
                  value={form.filter ?? ''}
                  onChange={(event) => update({ filter: event.target.value })}
                />
              </Field>

              <ActionFields
                actions={form.actions}
                errors={errors}
                t={t}
                onChange={(actions) => update({ actions })}
              />

              <div className="dsh-trigger-form-row">
                <Field
                  label={t('form.delayMs')}
                  htmlFor={`${uid}-delay`}
                  hint={t('field.rangeHint')}
                  error={errorOf('delayMs')}
                >
                  <NumberInput
                    id={`${uid}-delay`}
                    min={1000}
                    value={form.delayMs ?? ''}
                    onChange={(event) => update({ delayMs: event.target.value })}
                  />
                </Field>
                <Field label={t('form.maxPerDay')} htmlFor={`${uid}-max-per-day`} error={errorOf('maxPerDay')}>
                  <NumberInput
                    id={`${uid}-max-per-day`}
                    min={1}
                    value={form.maxPerDay ?? ''}
                    onChange={(event) => update({ maxPerDay: event.target.value })}
                  />
                </Field>
                <Field label={t('form.maxTotal')} htmlFor={`${uid}-max-total`} error={errorOf('maxTotal')}>
                  <NumberInput
                    id={`${uid}-max-total`}
                    min={1}
                    value={form.maxTotal ?? ''}
                    onChange={(event) => update({ maxTotal: event.target.value })}
                  />
                </Field>
              </div>
            </div>
          ) : null}
        </form>
      </Dialog>

      <ConfirmDialog
        open={confirmation.pending !== null}
        title={t('confirm.title')}
        message={t(confirmKeyForAction(confirmation.pending?.action), confirmation.pending?.params ?? {})}
        confirmLabel={t('confirm.confirm')}
        cancelLabel={t('confirm.cancel')}
        closeLabel={t('common.close')}
        onConfirm={() => confirmation.resolve(true)}
        onCancel={() => confirmation.resolve(false)}
        tone="danger"
      />

      <ConfirmDialog
        open={confirmClose}
        title={t('form.discardTitle')}
        message={t('form.discardDescription')}
        confirmLabel={t('form.discardConfirm')}
        cancelLabel={t('form.discardCancel')}
        closeLabel={t('common.close')}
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
