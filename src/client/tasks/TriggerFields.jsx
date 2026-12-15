/**
 * Trigger-kind-specific form fields (nine branches, contract §3.6).
 *
 * The component is controlled: `form.triggerType` selects the branch and every
 * value lives in `form.trigger` so `buildSpec`/`validateForm` remain the only
 * place that knows about the wire shape.
 */

import { useId } from 'react'

import {
  TRIGGER_TYPES,
} from './model.js'
import { DurationInput } from './DurationInput.jsx'
import {
  Button,
  Checkbox,
  DateTimeInput,
  Field,
  Input,
  NumberInput,
  Select,
  Textarea,
} from '../shared/ui.jsx'

/** @type {ReadonlyArray<{ value: string, labelKey: string }>} */
const RANDOM_KINDS = Object.freeze([
  Object.freeze({ value: '', labelKey: 'common.none' }),
  Object.freeze({ value: 'uniform', labelKey: 'summary.randomKind.uniform' }),
  Object.freeze({ value: 'normal', labelKey: 'summary.randomKind.normal' }),
  Object.freeze({ value: 'exponential', labelKey: 'summary.randomKind.exponential' }),
])

/** @type {ReadonlyArray<{ value: string, labelKey: string }>} */
const KEYWORD_SOURCES = Object.freeze([
  Object.freeze({ value: 'both', labelKey: 'keywordSource.both' }),
  Object.freeze({ value: 'user', labelKey: 'keywordSource.user' }),
  Object.freeze({ value: 'assistant', labelKey: 'keywordSource.assistant' }),
])

/**
 * @param {{
 *   form: Record<string, any>,
 *   errors: Record<string, string>,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   setTrigger: (key: string, value: any) => void,
 *   setFormField: (key: string, value: any) => void,
 *   showTypeSelect?: boolean,
 *   eventRows?: string[] | undefined,
 *   onEventRowsChange?: ((rows: string[]) => void) | undefined,
 * }} props
 */
export function TriggerFields({
  form,
  errors,
  t,
  setTrigger,
  setFormField,
  showTypeSelect = true,
  eventRows = undefined,
  onEventRowsChange = undefined,
}) {
  const uid = useId()
  const trigger = form.trigger ?? {}
  const type = form.triggerType

  /** @param {string} key @returns {string | undefined} */
  function errorOf(key) {
    const value = errors[key]
    return typeof value === 'string' && value !== '' ? t(value) : undefined
  }

  const triggerOptions = TRIGGER_TYPES.map((option) => ({
    value: option,
    label: t(`triggerType.${option}`),
  }))
  const randomOptions = RANDOM_KINDS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }))
  const keywordSourceOptions = KEYWORD_SOURCES.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }))

  return (
    <div className="dsh-trigger-trigger-fields">
      {showTypeSelect ? (
        <Field label={t('field.triggerType')} htmlFor={`${uid}-type`} required error={errorOf('triggerType')}>
          <Select
            id={`${uid}-type`}
            data-autofocus="true"
            value={type}
            options={triggerOptions}
            onChange={(event) => setFormField('triggerType', event.target.value)}
          />
        </Field>
      ) : null}

      {type === 'at' ? (
        <>
          <div className="dsh-trigger-field">
            <span className="dsh-trigger-field-label">{t('field.atMode')}</span>
            <div className="dsh-trigger-seg" role="group" aria-label={t('field.atMode')}>
              <button
                type="button"
                className="dsh-trigger-seg-btn"
                aria-pressed={form.atMode !== 'relative'}
                onClick={() => setFormField('atMode', 'absolute')}
              >
                {t('field.atAbsolute')}
              </button>
              <button
                type="button"
                className="dsh-trigger-seg-btn"
                aria-pressed={form.atMode === 'relative'}
                onClick={() => setFormField('atMode', 'relative')}
              >
                {t('field.atRelative')}
              </button>
            </div>
          </div>
          {form.atMode === 'relative' ? (
            <Field
              label={t('field.relativeMs')}
              htmlFor={`${uid}-relative`}
              hint={t('field.rangeHint')}
              required
              error={errorOf('trigger.relativeMs')}
            >
              <DurationInput
                id={`${uid}-relative`}
                min={1}
                t={t}
                value={trigger.relativeMs ?? ''}
                onChange={(value) => setTrigger('relativeMs', value)}
              />
            </Field>
          ) : (
            <Field label={t('field.at')} htmlFor={`${uid}-at`} required error={errorOf('trigger.at')}>
              <DateTimeInput
                id={`${uid}-at`}
                value={trigger.at ?? ''}
                onChange={(event) => setTrigger('at', event.target.value)}
              />
            </Field>
          )}
          <p className="dsh-trigger-field-hint">{t('form.atOnceHint')}</p>
        </>
      ) : null}

      {type === 'after' ? (
        <Field
          label={t('field.afterDelayMs')}
          htmlFor={`${uid}-after-delay`}
          hint={t('field.rangeHint')}
          required
          error={errorOf('trigger.delayMs')}
        >
          <DurationInput
                id={`${uid}-after-delay`}
                min={1000}
                t={t}
                value={trigger.delayMs ?? ''}
                onChange={(value) => setTrigger('delayMs', value)}
              />
        </Field>
      ) : null}

      {type === 'periodic' ? (
        <>
          <Field
            label={t('field.intervalMs')}
            htmlFor={`${uid}-interval`}
            hint={t('field.rangeHint')}
            required
            error={errorOf('trigger.intervalMs')}
          >
            <DurationInput
                id={`${uid}-interval`}
                min={1000}
                t={t}
                value={trigger.intervalMs ?? ''}
                onChange={(value) => setTrigger('intervalMs', value)}
              />
          </Field>
          <Field label={t('field.jitterMs')} htmlFor={`${uid}-jitter`} error={errorOf('trigger.jitterMs')}>
            <DurationInput
                id={`${uid}-jitter`}
                min={0}
                t={t}
                value={trigger.jitterMs ?? ''}
                onChange={(value) => setTrigger('jitterMs', value)}
              />
          </Field>
        </>
      ) : null}

      {type === 'periodic' ? (
        <>
          <Field
            label={t('field.randomKind')}
            htmlFor={`${uid}-random-kind`}
            hint={t('field.randomHintPeriodic')}
            error={errorOf('trigger.randomKind')}
          >
            <Select
              id={`${uid}-random-kind`}
              value={trigger.randomKind ?? ''}
              options={randomOptions}
              onChange={(event) => setTrigger('randomKind', event.target.value)}
            />
          </Field>
          {trigger.randomKind === 'uniform' ? (
            <div className="dsh-trigger-form-row">
              <Field label={t('field.randomMinMs')} htmlFor={`${uid}-random-min`} required error={errorOf('trigger.randomMinMs')}>
                <DurationInput
                id={`${uid}-random-min`}
                min={1}
                t={t}
                value={trigger.randomMinMs ?? ''}
                onChange={(value) => setTrigger('randomMinMs', value)}
              />
              </Field>
              <Field label={t('field.randomMaxMs')} htmlFor={`${uid}-random-max`} required error={errorOf('trigger.randomMaxMs')}>
                <DurationInput
                id={`${uid}-random-max`}
                min={1}
                t={t}
                value={trigger.randomMaxMs ?? ''}
                onChange={(value) => setTrigger('randomMaxMs', value)}
              />
              </Field>
            </div>
          ) : null}
          {trigger.randomKind === 'normal' || trigger.randomKind === 'exponential' ? (
            <div className="dsh-trigger-form-row">
              <Field label={t('field.randomMeanMs')} htmlFor={`${uid}-random-mean`} required error={errorOf('trigger.randomMeanMs')}>
                <DurationInput
                id={`${uid}-random-mean`}
                min={1}
                t={t}
                value={trigger.randomMeanMs ?? ''}
                onChange={(value) => setTrigger('randomMeanMs', value)}
              />
              </Field>
              {trigger.randomKind === 'normal' ? (
                <Field label={t('field.randomStddevMs')} htmlFor={`${uid}-random-stddev`} required error={errorOf('trigger.randomStddevMs')}>
                  <DurationInput
                id={`${uid}-random-stddev`}
                min={0}
                t={t}
                value={trigger.randomStddevMs ?? ''}
                onChange={(value) => setTrigger('randomStddevMs', value)}
              />
                </Field>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {type === 'cron' ? (
        <Field label={t('field.expression')} htmlFor={`${uid}-cron`} required error={errorOf('trigger.expression')}>
          <Input
            id={`${uid}-cron`}
            className="dsh-trigger-code-input"
            spellCheck={false}
            placeholder="0 9 * * *"
            value={trigger.expression ?? ''}
            onChange={(event) => setTrigger('expression', event.target.value)}
          />
        </Field>
      ) : null}

      {type === 'event' ? (
        Array.isArray(eventRows) && typeof onEventRowsChange === 'function' ? (
          <div className="dsh-trigger-field">
            <span className="dsh-trigger-field-label">
              {t('config.events')}
              <span className="dsh-trigger-field-required" aria-hidden="true">*</span>
            </span>
            {errorOf('trigger.events') === undefined ? null : (
              <p className="dsh-trigger-field-error" role="alert">{errorOf('trigger.events')}</p>
            )}
            <div className="dsh-trigger-event-rows">
              {eventRows.map((row, index) => (
                <div className="dsh-trigger-event-row" key={index}>
                  <Input
                    aria-label={`${t('config.events')} #${index + 1}`}
                    placeholder={t('config.eventsPlaceholder')}
                    value={row}
                    onChange={(event) => {
                      const next = eventRows.map((item, position) => (position === index ? event.target.value : item))
                      onEventRowsChange(next)
                    }}
                  />
                  <Button
                    variant="quiet"
                    aria-label={`${t('form.removeAction')} #${index + 1}`}
                    onClick={() => {
                      const next = eventRows.filter((_, position) => position !== index)
                      onEventRowsChange(next.length === 0 ? [''] : next)
                    }}
                  >
                    ×
                  </Button>
                </div>
              ))}
            </div>
            <div>
              <Button variant="quiet" onClick={() => onEventRowsChange([...eventRows, ''])}>
                + {t('config.addEvent')}
              </Button>
            </div>
          </div>
        ) : (
          <Field label={t('field.events')} htmlFor={`${uid}-events`} required error={errorOf('trigger.events')}>
            <Textarea
              id={`${uid}-events`}
              rows={3}
              value={trigger.eventsText ?? ''}
              onChange={(event) => setTrigger('eventsText', event.target.value)}
            />
          </Field>
        )
      ) : null}

      {type === 'variable' ? (
        <Field label={t('field.variableName')} htmlFor={`${uid}-var`} required error={errorOf('trigger.name')}>
          <Input
            id={`${uid}-var`}
            value={trigger.name ?? ''}
            onChange={(event) => setTrigger('name', event.target.value)}
          />
        </Field>
      ) : null}

      {type === 'keyword' ? (
        <>
          <Field
            label={t('field.keywords')}
            htmlFor={`${uid}-keywords`}
            hint={t('field.keywordsHint')}
            required
            error={errorOf('trigger.keywords')}
          >
            <Textarea
              id={`${uid}-keywords`}
              rows={4}
              placeholder={t('field.keywordsPlaceholder')}
              value={trigger.keywordsText ?? ''}
              onChange={(event) => setTrigger('keywordsText', event.target.value)}
            />
          </Field>
          <Field
            label={t('field.keywordSource')}
            htmlFor={`${uid}-keyword-source`}
            error={errorOf('trigger.keywordSource')}
          >
            <Select
              id={`${uid}-keyword-source`}
              value={trigger.keywordSource ?? 'both'}
              options={keywordSourceOptions}
              onChange={(event) => setTrigger('keywordSource', event.target.value)}
            />
          </Field>
          <div className="dsh-trigger-field">
            <Checkbox
              label={t('field.caseSensitive')}
              checked={trigger.caseSensitive === true}
              onChange={(checked) => setTrigger('caseSensitive', checked)}
            />
          </div>
          <Field
            label={t('field.cooldownTurns')}
            htmlFor={`${uid}-cooldown-turns`}
            hint={t('field.cooldownTurnsHint')}
            error={errorOf('trigger.cooldownTurns')}
          >
            <NumberInput
              id={`${uid}-cooldown-turns`}
              min={0}
              max={1000}
              value={trigger.cooldownTurns ?? ''}
              onChange={(event) => setTrigger('cooldownTurns', event.target.value)}
            />
          </Field>
          <p className="dsh-trigger-field-hint">{t('form.keywordHint')}</p>
        </>
      ) : null}

      {type === 'shell' || type === 'web' ? (
        <>
          {type === 'shell' ? (
            <>
              <Field label={t('field.command')} htmlFor={`${uid}-command`} required error={errorOf('trigger.command')}>
                <Textarea
                  id={`${uid}-command`}
                  rows={2}
                  className="dsh-trigger-code-input"
                  spellCheck={false}
                  value={trigger.command ?? ''}
                  onChange={(event) => setTrigger('command', event.target.value)}
                />
              </Field>
              <Field label={t('field.cwd')} htmlFor={`${uid}-cwd`}>
                <Input
                  id={`${uid}-cwd`}
                  value={trigger.cwd ?? ''}
                  onChange={(event) => setTrigger('cwd', event.target.value)}
                />
              </Field>
            </>
          ) : (
            <Field label={t('field.url')} htmlFor={`${uid}-url`} required error={errorOf('trigger.url')}>
              <Input
                id={`${uid}-url`}
                type="url"
                placeholder="https://example.com/health"
                value={trigger.url ?? ''}
                onChange={(event) => setTrigger('url', event.target.value)}
              />
            </Field>
          )}
          <div className="dsh-trigger-form-row">
            <Field
              label={t('field.intervalMs')}
              htmlFor={`${uid}-probe-interval`}
              hint={t('field.rangeHint')}
              required
              error={errorOf('trigger.intervalMs')}
            >
              <DurationInput
                id={`${uid}-probe-interval`}
                min={1000}
                t={t}
                value={trigger.intervalMs ?? ''}
                onChange={(value) => setTrigger('intervalMs', value)}
              />
            </Field>
            <Field label={t('field.timeoutMs')} htmlFor={`${uid}-timeout`} error={errorOf('trigger.timeoutMs')}>
              <DurationInput
                id={`${uid}-timeout`}
                min={1}
                t={t}
                value={trigger.timeoutMs ?? ''}
                onChange={(value) => setTrigger('timeoutMs', value)}
              />
            </Field>
            {type === 'web' ? (
              <Field label={t('field.maxBytes')} htmlFor={`${uid}-max-bytes`} error={errorOf('trigger.maxBytes')}>
                <NumberInput
                  id={`${uid}-max-bytes`}
                  min={1}
                  value={trigger.maxBytes ?? ''}
                  onChange={(event) => setTrigger('maxBytes', event.target.value)}
                />
              </Field>
            ) : null}
          </div>
          <Field label={t('field.condition')} htmlFor={`${uid}-condition`}>
            <Textarea
              id={`${uid}-condition`}
              rows={2}
              className="dsh-trigger-code-input"
              spellCheck={false}
              value={trigger.condition ?? ''}
              onChange={(event) => setTrigger('condition', event.target.value)}
            />
          </Field>
          <div className="dsh-trigger-field">
            <Checkbox
              label={t('field.once')}
              checked={trigger.once === true}
              onChange={(checked) => setTrigger('once', checked)}
            />
            {trigger.once === true ? (
              <p className="dsh-trigger-field-hint">{t('form.probeOnceHint')}</p>
            ) : null}
          </div>
          <div className="dsh-trigger-field">
            <Checkbox
              label={t('field.burst')}
              checked={trigger.burstEnabled === true}
              onChange={(checked) => setTrigger('burstEnabled', checked)}
            />
            {trigger.burstEnabled === true ? (
              <p className="dsh-trigger-field-hint">{t('form.burstHint')}</p>
            ) : null}
          </div>
          {trigger.burstEnabled === true ? (
            <div className="dsh-trigger-form-row">
              <Field label={t('field.burstIntervalMs')} htmlFor={`${uid}-burst-interval`} error={errorOf('trigger.burstIntervalMs')}>
                <DurationInput
                id={`${uid}-burst-interval`}
                min={1}
                t={t}
                value={trigger.burstIntervalMs ?? ''}
                onChange={(value) => setTrigger('burstIntervalMs', value)}
              />
              </Field>
              <Field label={t('field.burstWindowMs')} htmlFor={`${uid}-burst-window`} error={errorOf('trigger.burstWindowMs')}>
                <DurationInput
                id={`${uid}-burst-window`}
                min={1}
                t={t}
                value={trigger.burstWindowMs ?? ''}
                onChange={(value) => setTrigger('burstWindowMs', value)}
              />
              </Field>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
