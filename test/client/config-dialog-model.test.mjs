/**
 * P9-B3 config dialog model — pure logic behind `TriggerConfigDialog`.
 *
 * Covers the create/view/edit state machine, delay value/unit conversion (the
 * UI edits a unit but the wire always carries milliseconds), the event row
 * list, the empty create form defaults (at = now, relative = 0, after = 60s)
 * and the create/update request builders.
 *
 * No DOM, no Host packages.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import {
  DELAY_UNITS,
  buildCreateRequest,
  buildUpdateRequest,
  createEmptyForm,
  delayPartsFromMs,
  delayPartsToMs,
  dialogChrome,
  displayName,
  eventRowsFromText,
  eventRowsToEvents,
  initialDialogState,
  parseActionsText,
  reduceDialogState,
  validateDialogForm,
} from '../../src/client/tasks/config-dialog-model.js'

const NOW = new Date(2026, 10, 23, 9, 7, 45).getTime() // local 2026-11-23 09:07:45

/** A valid create form with one action. */
function validForm(overrides = {}) {
  return {
    ...createEmptyForm({ scope: 'global', sessionId: null, now: NOW }),
    name: 'nightly',
    actions: [{ kind: 'sendEvent', event: 'weather.rain' }],
    ...overrides,
  }
}

/* -------------------------------------------------------------- constants */

test('delay units cover ms/s/minute/hour/day with i18n labels', () => {
  assert.deepEqual(
    DELAY_UNITS.map((unit) => unit.value),
    ['ms', 's', 'minute', 'hour', 'day'],
  )
  assert.deepEqual(
    DELAY_UNITS.map((unit) => unit.ms),
    [1, 1000, 60_000, 3_600_000, 86_400_000],
  )
  for (const unit of DELAY_UNITS) {
    assert.equal(typeof zh[unit.labelKey], 'string', `missing zh ${unit.labelKey}`)
    assert.equal(typeof en[unit.labelKey], 'string', `missing en ${unit.labelKey}`)
  }
})

/* -------------------------------------------------------------- delay units */

test('delayPartsFromMs picks the largest exact unit', () => {
  assert.deepEqual(delayPartsFromMs(60_000), { value: '60', unit: 's' })
  assert.deepEqual(delayPartsFromMs(90_000), { value: '90', unit: 's' })
  assert.deepEqual(delayPartsFromMs(3_600_000), { value: '1', unit: 'hour' })
  assert.deepEqual(delayPartsFromMs(7_200_000), { value: '2', unit: 'hour' })
  assert.deepEqual(delayPartsFromMs(86_400_000), { value: '1', unit: 'day' })
  assert.deepEqual(delayPartsFromMs(1_500), { value: '1500', unit: 'ms' })
  assert.deepEqual(delayPartsFromMs(0), { value: '0', unit: 'ms' })
  assert.deepEqual(delayPartsFromMs(undefined), { value: '', unit: 'ms' })
  assert.deepEqual(delayPartsFromMs('nope'), { value: '', unit: 'ms' })
})

test('delayPartsToMs converts back and rejects bad input', () => {
  assert.equal(delayPartsToMs('60', 's'), 60_000)
  assert.equal(delayPartsToMs('1', 'minute'), 60_000)
  assert.equal(delayPartsToMs('2', 'hour'), 7_200_000)
  assert.equal(delayPartsToMs('1', 'day'), 86_400_000)
  assert.equal(delayPartsToMs('1500', 'ms'), 1_500)
  assert.equal(delayPartsToMs('', 's'), null)
  assert.equal(delayPartsToMs('abc', 's'), null)
  assert.equal(delayPartsToMs('-1', 's'), null)
  assert.equal(delayPartsToMs('1.5', 's'), null)
  assert.equal(delayPartsToMs('10', 'fortnight'), null)
})

test('delay conversion round-trips through the unit form', () => {
  for (const ms of [1_500, 60_000, 90_000, 3_600_000, 86_400_000]) {
    const parts = delayPartsFromMs(ms)
    assert.equal(delayPartsToMs(parts.value, parts.unit), ms)
  }
})

/* ------------------------------------------------------------- empty form */

test('createEmptyForm carries the scope and the documented defaults', () => {
  const globalForm = createEmptyForm({ scope: 'global', now: NOW })
  assert.equal(globalForm.scope, 'global')
  assert.equal(globalForm.sessionId, null)
  assert.equal(globalForm.available, true)
  assert.deepEqual(globalForm.actions, [])
  // at absolute: current local time, seconds zeroed.
  assert.equal(globalForm.trigger.at, '2026-11-23T09:07:00')
  // at relative: 0; after: 60s (the guided defaults from P9 §5).
  assert.equal(globalForm.trigger.relativeMs, '0')
  assert.equal(globalForm.trigger.delayMs, '60000')

  const sessionForm = createEmptyForm({ scope: 'session', sessionId: 's1', now: NOW })
  assert.equal(sessionForm.scope, 'session')
  assert.equal(sessionForm.sessionId, 's1')
})

test('createEmptyForm never puts a session id on a global form', () => {
  assert.equal(createEmptyForm({ scope: 'global', sessionId: 's1', now: NOW }).sessionId, null)
  assert.equal(createEmptyForm({ scope: 'session', sessionId: '', now: NOW }).scope, 'global')
})

/* ------------------------------------------------------------- event rows */

test('event rows convert between storage text and editable rows', () => {
  assert.deepEqual(eventRowsFromText('a\n b \n\n'), ['a', 'b'])
  assert.deepEqual(eventRowsFromText(''), [''])
  assert.deepEqual(eventRowsFromText(undefined), [''])

  assert.deepEqual(eventRowsToEvents([' a ', 'b', '']), { events: ['a', 'b'], duplicate: false })
  assert.deepEqual(eventRowsToEvents([]), { events: [], duplicate: false })
  assert.deepEqual(eventRowsToEvents(['a', 'b', 'a']), { events: ['a', 'b'], duplicate: true })
})

/* --------------------------------------------------------- state machine */

test('the dialog starts editable for create and read-only for view', () => {
  assert.deepEqual(initialDialogState('create'), { mode: 'create', editing: true })
  assert.deepEqual(initialDialogState('view'), { mode: 'view', editing: false })
  // Unknown modes fall back to a view dialog.
  assert.deepEqual(initialDialogState(undefined), { mode: 'view', editing: false })
})

test('the state machine only moves through edit/save', () => {
  const view = initialDialogState('view')
  const editing = reduceDialogState(view, 'edit')
  assert.deepEqual(editing, { mode: 'view', editing: true })
  assert.deepEqual(reduceDialogState(editing, 'save'), { mode: 'view', editing: false })
  assert.deepEqual(reduceDialogState(view, 'save'), { mode: 'view', editing: false })
  // Creating has no read-only state: save closes the dialog.
  assert.deepEqual(reduceDialogState(initialDialogState('create'), 'save'), { mode: 'closed', editing: false })
  // An unknown transition keeps the state as-is.
  assert.deepEqual(reduceDialogState(view, 'nope'), view)
})

test('dialogChrome exposes the visible buttons per state', () => {
  assert.deepEqual(dialogChrome({ mode: 'create', editing: true }), {
    titleKey: 'config.createTitle',
    readonly: false,
    canEdit: false,
    canSave: true,
    canDelete: false,
  })
  assert.deepEqual(dialogChrome({ mode: 'view', editing: false }), {
    titleKey: 'config.viewTitle',
    readonly: true,
    canEdit: true,
    canSave: false,
    canDelete: true,
  })
  assert.deepEqual(dialogChrome({ mode: 'view', editing: true }), {
    titleKey: 'config.viewTitle',
    readonly: false,
    canEdit: false,
    canSave: true,
    canDelete: true,
  })
})

/* ----------------------------------------------------------------- naming */

test('displayName falls back to the first 8 task-id characters', () => {
  assert.equal(displayName({ name: 'nightly' }, 'abcdef1234567890'), 'nightly')
  assert.equal(displayName({ name: '   ' }, 'abcdef1234567890'), 'abcdef12')
  assert.equal(displayName({}, 'abcdef1234567890'), 'abcdef12')
  assert.equal(displayName({ name: '  ' }, null), '—')
})

/* -------------------------------------------------------------- validation */

test('validation reuses the model rules and adds the editing-name rule', () => {
  assert.equal(validateDialogForm(validForm(), { editing: false }).ok, true)

  const noActions = validateDialogForm(validForm({ actions: [] }), { editing: false })
  assert.equal(noActions.ok, false)
  assert.equal(noActions.errors.actions, 'validation.actionsRequired')

  // Editing a named task must not let the user blank the name.
  const blankName = validateDialogForm(validForm({ name: '  ' }), { editing: true, initialName: 'nightly' })
  assert.equal(blankName.ok, false)
  assert.equal(blankName.errors.name, 'validation.nameRequired')

  // A create form may leave the name empty (display fallback covers it).
  assert.equal(validateDialogForm(validForm({ name: '' }), { editing: false }).ok, true)
})

/* ------------------------------------------------------------- requests */

test('buildCreateRequest targets the form scope with the model buildSpec', () => {
  const global = buildCreateRequest({ form: validForm(), scope: 'global', sessionId: null })
  assert.equal(global.method, 'createTask')
  assert.deepEqual(global.request.scope, 'global')
  assert.equal(global.request.spec.trigger.type, 'after')
  assert.equal(global.request.spec.trigger.delayMs, 60_000)
  assert.equal(global.request.spec.name, 'nightly')
  assert.deepEqual(global.request.spec.actions, [{ kind: 'sendEvent', event: 'weather.rain' }])

  const session = buildCreateRequest({ form: validForm(), scope: 'session', sessionId: 's1' })
  assert.deepEqual(session.request, { scope: 'session', sessionId: 's1', spec: session.request.spec })
})

test('buildUpdateRequest sends the full-replacement patch', () => {
  const update = buildUpdateRequest({ form: validForm(), scope: 'session', sessionId: 's1', taskId: 't1' })
  assert.equal(update.method, 'updateTask')
  assert.equal(update.request.taskId, 't1')
  assert.deepEqual(update.request, { scope: 'session', sessionId: 's1', taskId: 't1', patch: update.request.patch })
  assert.equal(update.request.patch.trigger.type, 'after')
  assert.deepEqual(update.request.patch.actions, [{ kind: 'sendEvent', event: 'weather.rain' }])
})

/* ------------------------------------------------------ action expression */

test('the action box shows Host-style statements; JSON arrays are still accepted on input', async () => {
  const { actionsText, actionsFromText, parseActionsText } = await import('../../src/client/tasks/config-dialog-model.js')

  // 展示：动作糖 → Host 会生成的表达式语句（不是 JSON）。
  assert.equal(
    actionsText([
      { kind: 'sendEvent', event: 'weather.rain' },
      { kind: 'setVar', name: 'flag', expression: '1 + 1' },
    ]),
    'sendEvent("weather.rain"); flag = 1 + 1',
  )
  assert.equal(actionsText([{ kind: 'sentEventPool', pool: 'p', count: 2 }]), 'sentEventPool("p", 2)')
  assert.equal(actionsText([{ kind: 'sentEventPool', pool: 'p' }]), 'sentEventPool("p")')
  assert.equal(actionsText([{ kind: 'sendPrompt', template: 'hi "there"' }]), 'sendPrompt("hi \\"there\\"")')
  // 跨作用域目标按 Host 语法渲染。
  assert.equal(actionsText([{ kind: 'setVar', name: 'global/x', expression: '1' }]), '${global/x} = 1')
  // 单条 expression 动作原样展示；空列表为空串。
  assert.equal(actionsText([{ kind: 'expression', source: 'sendPrompt("hi")' }]), 'sendPrompt("hi")')
  assert.equal(actionsText([]), '')
  // 不完整字段用占位符展示（保存校验仍以结构化 actions 为准）。
  assert.equal(actionsText([{ kind: 'sendEvent', event: '' }]), 'sendEvent("")')

  // 输入：JSON 数组保留结构化糖；非 JSON 文本按表达式解析。
  const sugar = [{ kind: 'sendEvent', event: 'weather.rain' }]
  assert.deepEqual(parseActionsText(JSON.stringify(sugar)), { ok: true, actions: sugar })
  assert.deepEqual(actionsFromText('sendPrompt("hi")'), [{ kind: 'expression', source: 'sendPrompt("hi")' }])
  assert.deepEqual(actionsFromText(''), [])
  assert.deepEqual(actionsFromText('   '), [])
})


/* ------------------------------------------------ strict action box input */

test('parseActionsText accepts action arrays and real expressions only', () => {
  // Structured sugar: an action-array JSON.
  const sugar = [{ kind: 'sendPrompt', template: 'hi' }]
  assert.deepEqual(parseActionsText(JSON.stringify(sugar)), { ok: true, actions: sugar })
  // raw expression source (advanced): calls and assignments are real effects.
  assert.deepEqual(parseActionsText('sendPrompt("hi")'), {
    ok: true,
    actions: [{ kind: 'expression', source: 'sendPrompt("hi")' }],
  })
  assert.equal(parseActionsText('x = 1').ok, true)

  // Typos / free text / JSON-looking garbage no longer save silently (#7).
  assert.deepEqual(parseActionsText(''), { ok: false, errorKey: 'validation.actionsRequired' })
  assert.deepEqual(parseActionsText('   '), { ok: false, errorKey: 'validation.actionsRequired' })
  assert.deepEqual(parseActionsText('[{"kind": "sendPrompt"'), { ok: false, errorKey: 'validation.actionsJson' })
  assert.deepEqual(parseActionsText('[]'), { ok: false, errorKey: 'validation.actionsRequired' })
  assert.deepEqual(parseActionsText('[{"kind":"nope"}]'), { ok: false, errorKey: 'validation.actions' })
  // A bare name/literal compiles but does nothing.
  assert.deepEqual(parseActionsText('a'), { ok: false, errorKey: 'validation.actionsTrivial' })
  assert.deepEqual(parseActionsText('测试'), { ok: false, errorKey: 'validation.actionsTrivial' })
  assert.deepEqual(parseActionsText('42'), { ok: false, errorKey: 'validation.actionsTrivial' })
  // Invalid JS syntax.
  assert.deepEqual(parseActionsText('sendPrompt('), { ok: false, errorKey: 'validation.actionsExpr' })
})

test('validateDialogForm surfaces the action-box error over the generic one', () => {
  const form = createEmptyForm({ scope: 'session', sessionId: 'session-1', now: 0 })
  form.actions = []
  const result = validateDialogForm(form, { actionText: '[{"kind":"sendPrompt"' })
  assert.equal(result.ok, false)
  assert.equal(result.errors.actions, 'validation.actionsJson')
})
