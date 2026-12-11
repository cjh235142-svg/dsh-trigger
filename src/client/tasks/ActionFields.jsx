/**
 * Action-sugar list editor (contract §3.6, five kinds).
 *
 * Each card edits one draft `ActionSpec`-shaped object; `serializeActions` in
 * `model.js` is the single place that turns drafts into wire shapes, dropping
 * empty entries and empty numeric inputs.
 */

import { useId } from 'react'

import {
  ACTION_KINDS,
  addAction,
  defaultAction,
  moveAction,
  removeAction,
  updateAction,
} from './model.js'
import {
  Button,
  CodeInput,
  Field,
  Input,
  NumberInput,
  Select,
  Textarea,
} from '../shared/ui.jsx'

/**
 * @param {{
 *   actions: Array<Record<string, any>>,
 *   errors: Record<string, string>,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   onChange: (actions: Array<Record<string, any>>) => void,
 * }} props
 */
export function ActionFields({ actions, errors, t, onChange }) {
  const uid = useId()
  const list = Array.isArray(actions) ? actions : []
  const kindOptions = ACTION_KINDS.map((kind) => ({
    value: kind,
    label: t(`actionKind.${kind}`),
  }))
  const error = errors.actions === undefined ? undefined : t(errors.actions)

  /** @param {number} index @param {string} kind */
  function changeKind(index, kind) {
    onChange(list.map((action, position) => (
      position === index ? defaultAction(kind) : action
    )))
  }

  return (
    <div className="dsh-trigger-actions-editor">
      <div className="dsh-trigger-actions-editor-head">
        <span className="dsh-trigger-field-label">{t('form.actions')}</span>
        <Button variant="quiet" onClick={() => onChange(addAction(list, 'sendPrompt'))}>
          {t('form.addAction')}
        </Button>
      </div>

      {error === undefined ? null : <p className="dsh-trigger-field-error" role="alert">{error}</p>}

      {list.length === 0 ? (
        <p className="dsh-trigger-field-hint">{t('form.actionsEmpty')}</p>
      ) : null}

      <ol className="dsh-trigger-action-list">
        {list.map((action, index) => {
          const prefix = `${uid}-action-${index}`
          return (
            <li key={index} className="dsh-trigger-action-card">
              <div className="dsh-trigger-action-head">
                <span className="dsh-trigger-action-index" aria-hidden="true">{`#${index + 1}`}</span>
                <Select
                  aria-label={t('form.actionKind')}
                  value={action.kind}
                  options={kindOptions}
                  onChange={(event) => changeKind(index, event.target.value)}
                />
                <span className="dsh-trigger-action-buttons">
                  <Button
                    variant="quiet"
                    disabled={index === 0}
                    aria-label={`${t('form.moveUp')} #${index + 1}`}
                    onClick={() => onChange(moveAction(list, index, -1))}
                  >
                    ↑
                  </Button>
                  <Button
                    variant="quiet"
                    disabled={index === list.length - 1}
                    aria-label={`${t('form.moveDown')} #${index + 1}`}
                    onClick={() => onChange(moveAction(list, index, 1))}
                  >
                    ↓
                  </Button>
                  <Button
                    variant="quiet"
                    aria-label={`${t('form.removeAction')} #${index + 1}`}
                    onClick={() => onChange(removeAction(list, index))}
                  >
                    ×
                  </Button>
                </span>
              </div>

              {action.kind === 'sendPrompt' ? (
                <Field label={t('field.actionPrompt')} htmlFor={`${prefix}-prompt`}>
                  <Textarea
                    id={`${prefix}-prompt`}
                    rows={3}
                    value={action.prompt ?? action.template ?? ''}
                    onChange={(event) => onChange(updateAction(list, index, { prompt: event.target.value }))}
                  />
                </Field>
              ) : null}

              {action.kind === 'sendEvent' ? (
                <Field label={t('field.actionEvent')} htmlFor={`${prefix}-event`}>
                  <Input
                    id={`${prefix}-event`}
                    value={action.event ?? ''}
                    onChange={(event) => onChange(updateAction(list, index, { event: event.target.value }))}
                  />
                </Field>
              ) : null}

              {action.kind === 'sentEventPool' ? (
                <div className="dsh-trigger-form-row">
                  <Field label={t('field.actionPool')} htmlFor={`${prefix}-pool`}>
                    <Input
                      id={`${prefix}-pool`}
                      value={action.pool ?? ''}
                      onChange={(event) => onChange(updateAction(list, index, { pool: event.target.value }))}
                    />
                  </Field>
                  <Field label={t('field.actionCount')} htmlFor={`${prefix}-count`}>
                    <NumberInput
                      id={`${prefix}-count`}
                      min={1}
                      value={action.count ?? ''}
                      onChange={(event) => onChange(updateAction(list, index, { count: event.target.value }))}
                    />
                  </Field>
                </div>
              ) : null}

              {action.kind === 'setVar' ? (
                <>
                  <div className="dsh-trigger-form-row">
                    <Field label={t('field.actionVarName')} htmlFor={`${prefix}-var`}>
                      <Input
                        id={`${prefix}-var`}
                        value={action.name ?? ''}
                        onChange={(event) => onChange(updateAction(list, index, { name: event.target.value }))}
                      />
                    </Field>
                    <Field label={t('field.actionExpression')} htmlFor={`${prefix}-expression`}>
                      <CodeInput
                        id={`${prefix}-expression`}
                        rows={2}
                        value={action.expression ?? ''}
                        onChange={(event) => onChange(updateAction(list, index, { expression: event.target.value }))}
                      />
                    </Field>
                  </div>
                </>
              ) : null}

              {action.kind === 'expression' ? (
                <Field label={t('field.actionSource')} htmlFor={`${prefix}-source`}>
                  <CodeInput
                    id={`${prefix}-source`}
                    rows={3}
                    value={action.source ?? ''}
                    onChange={(event) => onChange(updateAction(list, index, { source: event.target.value }))}
                  />
                </Field>
              ) : null}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
