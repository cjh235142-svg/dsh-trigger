/**
 * P10c simplified visual filter editor dialog.
 *
 * 设计见《P9-全局与会话分离重构详细设计》§18：
 * - 顶部小字：触发器名 + 会话；
 * - 组合方式 `与/或`（只支持连续 AND / 连续 OR，无括号）；
 * - 条件列表（对齐）：`左值 op 右值  (X)`，点击行可修改；
 * - 添加行：左值 + 比较符 + 右值 + 添加；
 * - 原有过滤器无法可视化时保留“原始表达式”输入框，避免静默丢失；
 * - 底部退出/保存，保存回写主配置弹窗的 `form.filter`。
 *
 * 纯逻辑（解析/生成/摘要）在 `filter-editor-model.js`。
 *
 * @module dsh-trigger/client/tasks/FilterEditorDialog
 */

import { useState } from 'react'

import {
  FILTER_OPERATORS,
  buildFilterExpression,
  parseFilterExpression,
  splitComparison,
} from './filter-editor-model.js'
import { Button, CodeInput, Dialog, Field, Input, Select, Textarea } from '../shared/ui.jsx'

/** One blank comparison draft. */
function emptyCondition() {
  return { left: '', op: '==', right: '' }
}

/**
 * @param {{
 *   filter: string,
 *   scope: 'global' | 'session',
 *   taskLabel: string,
 *   sessionLabel: string | null,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   onClose: () => void,
 *   onSave: (filter: string) => void,
 * }} props
 */
export function FilterEditorDialog({
  filter,
  scope,
  taskLabel,
  sessionLabel = null,
  t,
  onClose,
  onSave,
}) {
  const parsed = parseFilterExpression(filter)
  const [mode, setMode] = useState(parsed.ok === true ? parsed.mode : 'and')
  const [conditions, setConditions] = useState(() => (parsed.ok === true ? parsed.conditions : []))
  // Unparseable filters stay editable verbatim; adding visual conditions
  // replaces them on save.
  const [raw, setRaw] = useState(parsed.ok === true ? '' : String(filter ?? ''))
  const [draft, setDraft] = useState(emptyCondition)
  const [editingIndex, setEditingIndex] = useState(null)
  const [errorKey, setErrorKey] = useState(null)

  const context = t('config.contextLine', {
    name: taskLabel,
    scope: sessionLabel !== null && sessionLabel !== ''
      ? sessionLabel
      : t('scope.globalFixed'),
  })
  const modeOptions = [
    { value: 'and', label: t('filterEditor.and') },
    { value: 'or', label: t('filterEditor.or') },
  ]
  const operatorOptions = FILTER_OPERATORS.map((op) => ({ value: op, label: op }))

  /** @param {Record<string, any>} patch */
  function updateDraft(patch) {
    setDraft((previous) => ({ ...previous, ...patch }))
    setErrorKey(null)
  }

  /** @param {number} index */
  function editCondition(index) {
    const condition = conditions[index]
    if (condition === undefined) return
    setDraft({ left: condition.left, op: condition.op, right: condition.right })
    setEditingIndex(index)
    setErrorKey(null)
  }

  function resetForm() {
    setDraft(emptyCondition())
    setEditingIndex(null)
    setErrorKey(null)
  }

  function commitCondition() {
    const left = draft.left.trim()
    const right = draft.right.trim()
    const op = FILTER_OPERATORS.includes(draft.op) ? draft.op : null
    if (left === '' || right === '' || op === null) {
      setErrorKey('filterEditor.invalid')
      return false
    }
    setConditions((previous) => {
      if (editingIndex === null) return [...previous, { left, op, right }]
      const next = [...previous]
      next[editingIndex] = { left, op, right }
      return next
    })
    resetForm()
    return true
  }

  /** @param {number} index */
  function removeCondition(index) {
    setConditions((previous) => previous.filter((_, position) => position !== index))
    if (editingIndex === index) resetForm()
    else if (editingIndex !== null && editingIndex > index) setEditingIndex(editingIndex - 1)
    setErrorKey(null)
  }

  function save() {
    if (editingIndex !== null || draft.left.trim() !== '' || draft.right.trim() !== '') {
      if (!commitCondition()) return
    }
    if (conditions.length > 0) {
      onSave(buildFilterExpression(mode, conditions))
      return
    }
    // Empty visual list keeps an unparseable original verbatim (or clears).
    onSave(raw.trim())
  }

  // A pasted comparison in the first field is split into left/op/right so the
  // user does not have to retype it (small but common convenience).
  function splitPasted(value) {
    const parsedPiece = splitComparison(value)
    if (parsedPiece !== null && parsedPiece.op !== '') {
      updateDraft({ left: parsedPiece.left, op: parsedPiece.op, right: parsedPiece.right })
      return
    }
    updateDraft({ left: value })
  }

  return (
    <Dialog
      open
      className="dsh-trigger-dialog-filter-editor"
      title={t('filterEditor.title')}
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
        <Field label={t('filterEditor.mode')} htmlFor="dsh-trigger-filter-mode">
          <Select
            id="dsh-trigger-filter-mode"
            value={mode}
            options={modeOptions}
            onChange={(event) => setMode(event.target.value)}
          />
        </Field>

        <div className="dsh-trigger-editor-list" role="list" aria-label={t('filterEditor.title')}>
          {conditions.length === 0 ? (
            <p className="dsh-trigger-field-hint">{t('filterEditor.empty')}</p>
          ) : (
            conditions.map((condition, index) => (
              <div
                key={`${condition.left}:${condition.op}:${condition.right}:${index}`}
                className={`dsh-trigger-editor-row dsh-trigger-filter-row${editingIndex === index ? ' is-editing' : ''}`}
                role="listitem"
              >
                <button
                  type="button"
                  className="dsh-trigger-editor-row-main dsh-trigger-filter-row-main"
                  title={t('filterEditor.rowHint')}
                  onClick={() => editCondition(index)}
                >
                  <span className="dsh-trigger-editor-value">{condition.left}</span>
                  <span className="dsh-trigger-filter-op">{condition.op}</span>
                  <span className="dsh-trigger-editor-value">{condition.right}</span>
                </button>
                <Button
                  variant="quiet"
                  aria-label={`${t('filterEditor.remove')} #${index + 1}`}
                  onClick={() => removeCondition(index)}
                >
                  ×
                </Button>
              </div>
            ))
          )}
        </div>

        <div className="dsh-trigger-editor-add">
          <span className="dsh-trigger-field-label">{t('filterEditor.addTitle')}</span>
          <div className="dsh-trigger-filter-inputs">
            <Input
              aria-label={t('filterEditor.left')}
              placeholder={t('filterEditor.left')}
              value={draft.left}
              onChange={(event) => splitPasted(event.target.value)}
            />
            <Select
              aria-label={t('filterEditor.op')}
              value={draft.op}
              options={operatorOptions}
              onChange={(event) => updateDraft({ op: event.target.value })}
            />
            <Input
              aria-label={t('filterEditor.right')}
              placeholder={t('filterEditor.right')}
              value={draft.right}
              onChange={(event) => updateDraft({ right: event.target.value })}
            />
            <Button variant="primary" onClick={() => { commitCondition() }}>
              {editingIndex === null ? t('filterEditor.add') : t('filterEditor.update')}
            </Button>
            {editingIndex === null ? null : (
              <Button variant="quiet" onClick={resetForm}>{t('filterEditor.cancelEdit')}</Button>
            )}
          </div>
          <p className="dsh-trigger-field-hint">{t('filterEditor.hint')}</p>
          {errorKey === null ? null : (
            <p className="dsh-trigger-field-error" role="alert">{t(errorKey)}</p>
          )}
        </div>

        {conditions.length === 0 && raw.trim() !== '' ? (
          <div className="dsh-trigger-editor-raw">
            <Field
              label={t('filterEditor.rawTitle')}
              htmlFor="dsh-trigger-filter-raw"
              hint={t('filterEditor.rawHint')}
            >
              <Textarea
                id="dsh-trigger-filter-raw"
                className="dsh-trigger-code-input"
                rows={3}
                value={raw}
                onChange={(event) => setRaw(event.target.value)}
              />
            </Field>
          </div>
        ) : null}
      </div>
    </Dialog>
  )
}
