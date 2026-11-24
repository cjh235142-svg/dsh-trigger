/**
 * P10c visual action editor model — draft ↔ ActionSpec, validation, summaries.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { makeT } from './helpers.mjs'
import {
  ACTION_EDITOR_KINDS,
  actionFromDraft,
  draftFromAction,
  emptyActionDraft,
  summarizeAction,
} from '../../src/client/tasks/action-editor-model.js'

const t = makeT()

test('visual action editor kinds cover the four sugar kinds plus expression', () => {
  assert.deepEqual([...ACTION_EDITOR_KINDS], ['sendEvent', 'sendPrompt', 'sentEventPool', 'setVar', 'expression'])
})

test('draft round-trips every action kind', () => {
  const actions = [
    { kind: 'sendEvent', event: 'weather.rain' },
    { kind: 'sendPrompt', template: 'hello\nworld' },
    { kind: 'sentEventPool', pool: 'news', count: 2 },
    { kind: 'setVar', name: 'mood', expression: '"happy"' },
    { kind: 'expression', source: 'sendEvent("x")' },
  ]
  for (const action of actions) {
    assert.deepEqual(draftFromAction(action), {
      kind: action.kind,
      event: action.event ?? '',
      template: action.template ?? '',
      pool: action.pool ?? '',
      count: action.count === undefined ? '' : String(action.count),
      name: action.name ?? '',
      expression: action.expression ?? '',
      source: action.source ?? '',
    })
  }
  // Unknown stored kinds fall back to the expression editor instead of vanishing.
  assert.equal(draftFromAction({ kind: 'unknown' }).kind, 'expression')
})

test('actionFromDraft validates each kind', () => {
  assert.deepEqual(
    actionFromDraft({ ...emptyActionDraft('sendEvent'), event: ' a.b ' }),
    { ok: true, action: { kind: 'sendEvent', event: 'a.b' } },
  )
  assert.deepEqual(actionFromDraft(emptyActionDraft('sendEvent')), { ok: false, errorKey: 'actionEditor.eventRequired' })
  assert.deepEqual(
    actionFromDraft({ ...emptyActionDraft('sendPrompt'), template: 'hi' }),
    { ok: true, action: { kind: 'sendPrompt', template: 'hi' } },
  )
  assert.deepEqual(actionFromDraft(emptyActionDraft('sendPrompt')), { ok: false, errorKey: 'actionEditor.templateRequired' })
  assert.deepEqual(
    actionFromDraft({ ...emptyActionDraft('sentEventPool'), pool: 'p', count: '3' }),
    { ok: true, action: { kind: 'sentEventPool', pool: 'p', count: 3 } },
  )
  assert.deepEqual(
    actionFromDraft({ ...emptyActionDraft('sentEventPool'), pool: 'p' }),
    { ok: true, action: { kind: 'sentEventPool', pool: 'p' } },
  )
  assert.deepEqual(
    actionFromDraft({ ...emptyActionDraft('sentEventPool'), pool: 'p', count: '0' }),
    { ok: false, errorKey: 'actionEditor.countInvalid' },
  )
  assert.deepEqual(
    actionFromDraft({ ...emptyActionDraft('setVar'), name: 'mood', expression: '"x"' }),
    { ok: true, action: { kind: 'setVar', name: 'mood', expression: '"x"' } },
  )
  assert.deepEqual(actionFromDraft(emptyActionDraft('setVar')), { ok: false, errorKey: 'actionEditor.varRequired' })
  // Bare identifier expression would be a no-op: rejected like the raw box.
  assert.deepEqual(
    actionFromDraft({ ...emptyActionDraft('expression'), source: 'hello' }),
    { ok: false, errorKey: 'actionEditor.sourceInvalid' },
  )
  assert.deepEqual(
    actionFromDraft({ ...emptyActionDraft('expression'), source: 'sendEvent("x")' }),
    { ok: true, action: { kind: 'expression', source: 'sendEvent("x")' } },
  )
})

test('summarizeAction renders aligned label/value pairs', () => {
  assert.deepEqual(
    summarizeAction({ kind: 'sendEvent', event: 'a.b' }, t),
    { label: t('actionKind.sendEvent'), value: 'a.b' },
  )
  assert.equal(summarizeAction({ kind: 'sendPrompt', template: 'hello world' }, t).value, 'hello world')
  assert.equal(summarizeAction({ kind: 'sentEventPool', pool: 'p', count: 2 }, t).value, 'p × 2')
  assert.equal(summarizeAction({ kind: 'setVar', name: 'x', expression: '1' }, t).value, 'x = 1')
  assert.equal(summarizeAction({ kind: 'expression', source: 'sendEvent("x")' }, t).value, 'sendEvent("x")')
  // Long values are truncated with an ellipsis for the one-line list.
  assert.equal(summarizeAction({ kind: 'sendEvent', event: 'x'.repeat(100) }, t).value.length, 72)
})
