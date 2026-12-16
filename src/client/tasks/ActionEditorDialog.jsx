/**
 * P10c visual action editor dialog.
 *
 * 设计见《P9-全局与会话分离重构详细设计》§18：
 * - 顶部小字：触发器名 + 会话（可读名）；
 * - 已配置动作列表（固定列宽对齐）：`发送事件: xxx  (X)`；
 * - 「选择一个动作」下拉 + 该动作类型的字段 + 添加（点击列表项进入修改）；
 * - 底部退出/保存：保存回写主配置弹窗的 `form.actions`。
 *
 * 纯逻辑（draft ↔ ActionSpec、校验、摘要）在 `action-editor-model.js`。
 *
 * @module dsh-trigger/client/tasks/ActionEditorDialog
 */

import { useEffect, useId, useState } from 'react'

import {
  ACTION_EDITOR_KINDS,
  actionFromDraft,
  draftFromAction,
  emptyActionDraft,
  summarizeAction,
} from './action-editor-model.js'
import {
  Button,
  CodeInput,
  Dialog,
  Field,
  Input,
  NumberInput,
  Select,
  Textarea,
} from '../shared/ui.jsx'

/**
 * @param {{
 *   actions: Array<Record<string, any>>,
 *   scope: 'global' | 'session',
 *   taskLabel: string,
 *   sessionLabel: string | null,
 *   remote?: Record<string, (request?: any) => Promise<any>>,
 *   sessionId?: string | null,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   onClose: () => void,
 *   onSave: (actions: Array<Record<string, any>>) => void,
 * }} props
 */
export function ActionEditorDialog({
  actions,
  scope,
  taskLabel,
  sessionLabel = null,
  remote = undefined,
  sessionId = null,
  t,
  onClose,
  onSave,
}) {
  const [items, setItems] = useState(() => (Array.isArray(actions) ? actions.map((action) => ({ ...action })) : []))
  const [draft, setDraft] = useState(() => emptyActionDraft('sendEvent'))
  const [editingIndex, setEditingIndex] = useState(null)
  const [errorKey, setErrorKey] = useState(null)
  const [kvKeys, setKvKeys] = useState([])
  const kvListId = `${useId()}-kv-keys`

  // 已有 KV key 只作输入建议：当前作用域可写的 key（会话页=本会话，全局页=global）。
  useEffect(() => {
    if (remote === undefined || remote === null || typeof remote.kv !== 'function') return undefined
    const request = scope === 'session' && typeof sessionId === 'string' && sessionId !== ''
      ? { scope: 'session', sessionId }
      : { scope: 'global' }
    let cancelled = false
    remote.kv(request).then(
      (result) => {
        if (cancelled) return
        const items = Array.isArray(result?.items) ? result.items : []
        setKvKeys(items.filter((item) => item.scope === scope).map((item) => item.key))
      },
      () => {
        // 建议列表加载失败不影响手输 key。
      },
    )
    return () => {
      cancelled = true
    }
  }, [remote, scope, sessionId])

  const context = t('config.contextLine', {
    name: taskLabel,
    scope: sessionLabel !== null && sessionLabel !== ''
      ? sessionLabel
      : t('scope.globalFixed'),
  })
  const kindOptions = ACTION_EDITOR_KINDS.map((kind) => ({
    value: kind,
    label: t(`actionKind.${kind}`),
    disabled: kind === 'sendPrompt' && scope === 'global',
  }))

  /** @param {Record<string, any>} patch */
  function updateDraft(patch) {
    setDraft((previous) => ({ ...previous, ...patch }))
    setErrorKey(null)
  }

  /** @param {string} kind */
  function changeKind(kind) {
    setDraft(emptyActionDraft(kind))
    setEditingIndex(null)
    setErrorKey(null)
  }

  /** @param {number} index */
  function editItem(index) {
    const action = items[index]
    if (action === undefined) return
    setDraft(draftFromAction(action))
    setEditingIndex(index)
    setErrorKey(null)
  }

  function resetForm() {
    setDraft(emptyActionDraft(draft.kind))
    setEditingIndex(null)
    setErrorKey(null)
  }

  function commitDraft() {
    const built = actionFromDraft(draft)
    if (built.ok !== true) {
      setErrorKey(built.errorKey)
      return false
    }
    setItems((previous) => {
      if (editingIndex === null) return [...previous, built.action]
      const next = [...previous]
      next[editingIndex] = built.action
      return next
    })
    resetForm()
    return true
  }

  /** @param {number} index */
  function removeItem(index) {
    setItems((previous) => previous.filter((_, position) => position !== index))
    if (editingIndex === index) resetForm()
    else if (editingIndex !== null && editingIndex > index) setEditingIndex(editingIndex - 1)
    setErrorKey(null)
  }

  function save() {
    // A filled-but-not-added draft would be lost silently; commit it first.
    if (editingIndex !== null || hasDraftInput(draft)) {
      if (!commitDraft()) return
    }
    onSave(items)
  }

  /** @param {Record<string, any>} value */
  function hasDraftInput(value) {
    return ['event', 'prompt', 'pool', 'name', 'key', 'expression', 'source']
      .some((key) => typeof value[key] === 'string' && value[key].trim() !== '')
      || (typeof value.count === 'string' && value.count.trim() !== '')
  }

  return (
    <Dialog
      open
      className="dsh-trigger-dialog-action-editor"
      title={t('actionEditor.title')}
      subtitle={context}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={(
        <>
          <Button onClick={onClose}>{t('config.exit')}</Button>
          <Button variant="primary" onClick={save}>{t('config.save')}</Button>
        </>
      )}
    >
      <div className="dsh-trigger-editor">
        <div className="dsh-trigger-editor-list" role="list" aria-label={t('actionEditor.title')}>
          {items.length === 0 ? (
            <p className="dsh-trigger-field-hint">{t('actionEditor.empty')}</p>
          ) : (
            items.map((action, index) => {
              const summary = summarizeAction(action, t)
              return (
                <div
                  key={`${action.kind}:${index}`}
                  className={`dsh-trigger-editor-row${editingIndex === index ? ' is-editing' : ''}`}
                  role="listitem"
                >
                  <button
                    type="button"
                    className="dsh-trigger-editor-row-main"
                    title={t('actionEditor.rowHint')}
                    onClick={() => editItem(index)}
                  >
                    <span className="dsh-trigger-editor-kind">{summary.label}</span>
                    <span className="dsh-trigger-editor-value">{summary.value}</span>
                  </button>
                  <Button
                    variant="quiet"
                    aria-label={`${t('form.removeAction')} #${index + 1}`}
                    onClick={() => removeItem(index)}
                  >
                    ×
                  </Button>
                </div>
              )
            })
          )}
        </div>

        <div className="dsh-trigger-editor-add">
          <Field label={t('actionEditor.pick')} htmlFor="dsh-trigger-action-kind">
            <Select
              id="dsh-trigger-action-kind"
              value={draft.kind}
              options={kindOptions}
              onChange={(event) => changeKind(event.target.value)}
            />
          </Field>

          {draft.kind === 'sendEvent' ? (
            <Field label={t('field.actionEvent')} htmlFor="dsh-trigger-action-event">
              <Input
                id="dsh-trigger-action-event"
                value={draft.event}
                onChange={(event) => updateDraft({ event: event.target.value })}
              />
            </Field>
          ) : null}

          {draft.kind === 'sendPrompt' ? (
            <Field
              label={t('field.actionPrompt')}
              htmlFor="dsh-trigger-action-prompt"
              hint={scope === 'global' ? t('actionEditor.globalSendPrompt') : undefined}
            >
              <Textarea
                id="dsh-trigger-action-prompt"
                rows={3}
                value={draft.prompt}
                onChange={(event) => updateDraft({ prompt: event.target.value })}
              />
            </Field>
          ) : null}

          {draft.kind === 'sentEventPool' ? (
            <div className="dsh-trigger-form-row">
              <Field label={t('field.actionPool')} htmlFor="dsh-trigger-action-pool">
                <Input
                  id="dsh-trigger-action-pool"
                  value={draft.pool}
                  onChange={(event) => updateDraft({ pool: event.target.value })}
                />
              </Field>
              <Field label={t('field.actionCount')} htmlFor="dsh-trigger-action-count">
                <NumberInput
                  id="dsh-trigger-action-count"
                  min={1}
                  value={draft.count}
                  onChange={(event) => updateDraft({ count: event.target.value })}
                />
              </Field>
            </div>
          ) : null}

          {draft.kind === 'setVar' ? (
            <div className="dsh-trigger-form-row">
              <Field label={t('field.actionVarName')} htmlFor="dsh-trigger-action-var">
                <Input
                  id="dsh-trigger-action-var"
                  value={draft.name}
                  onChange={(event) => updateDraft({ name: event.target.value })}
                />
              </Field>
              <Field label={t('field.actionExpression')} htmlFor="dsh-trigger-action-expression">
                <CodeInput
                  id="dsh-trigger-action-expression"
                  rows={2}
                  value={draft.expression}
                  onChange={(event) => updateDraft({ expression: event.target.value })}
                />
              </Field>
            </div>
          ) : null}

          {draft.kind === 'storeKey' ? (
            <div className="dsh-trigger-form-row">
              <Field
                label={t('field.actionKvKey')}
                htmlFor="dsh-trigger-action-kv-key"
                hint={t('actionEditor.kvKeyHint')}
              >
                <Input
                  id="dsh-trigger-action-kv-key"
                  list={kvListId}
                  value={draft.key ?? ''}
                  placeholder={t('actionEditor.kvKeyPlaceholder')}
                  onChange={(event) => updateDraft({ key: event.target.value })}
                />
                <datalist id={kvListId}>
                  {kvKeys.map((key) => <option key={key} value={key} />)}
                </datalist>
              </Field>
              <Field
                label={t('field.actionExpression')}
                htmlFor="dsh-trigger-action-kv-expression"
                hint={t('actionEditor.kvExpressionHint')}
              >
                <CodeInput
                  id="dsh-trigger-action-kv-expression"
                  rows={2}
                  value={draft.expression ?? ''}
                  onChange={(event) => updateDraft({ expression: event.target.value })}
                />
              </Field>
            </div>
          ) : null}

          {draft.kind === 'expression' ? (
            <Field
              label={t('field.actionSource')}
              htmlFor="dsh-trigger-action-source"
              hint={t('actionEditor.expressionNote')}
            >
              <CodeInput
                id="dsh-trigger-action-source"
                rows={3}
                value={draft.source}
                onChange={(event) => updateDraft({ source: event.target.value })}
              />
            </Field>
          ) : null}

          {errorKey === null ? null : (
            <p className="dsh-trigger-field-error" role="alert">{t(errorKey)}</p>
          )}

          <div className="dsh-trigger-editor-add-actions">
            {editingIndex === null ? null : (
              <Button variant="quiet" onClick={resetForm}>{t('actionEditor.cancelEdit')}</Button>
            )}
            <Button variant="primary" onClick={() => { commitDraft() }}>
              {editingIndex === null ? t('actionEditor.add') : t('actionEditor.update')}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
