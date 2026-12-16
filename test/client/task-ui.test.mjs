/**
 * P4 tasks UI model — confirmation copy, server-error field mapping, action
 * editor serialization and the locale keys those features depend on.
 *
 * This file only asserts pure model/helper behaviour; there is no committed SSR
 * or component-render smoke script (P4 used a one-off local check, and real
 * rendering acceptance is deferred to P8 with jsdom/browser). The keyboard
 * props for table rows and the `useAsync` request sequence are tested through
 * their React-free helpers in `table-row.test.mjs` / `sequence.test.mjs`.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { createFakeRemote } from '../../src/client/shared/fake-remote.js'
import { SESSION_A } from '../../src/client/shared/fixtures.js'
import { runTaskCreate, runTaskWrite, hasRemoteMethod } from '../../src/client/tasks/actions.js'
import {
  ACTION_KINDS,
  TRIGGER_TYPES,
  addAction,
  confirmKeyForAction,
  confirmTarget,
  defaultAction,
  fieldForServerMessage,
  moveAction,
  removeAction,
  serializeActions,
  updateAction,
} from '../../src/client/tasks/model.js'
import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import { fill, makeT } from './helpers.mjs'

const t = makeT(zh)

/* --------------------------------------------------------------- i18n */

const CONFIRM_KEYS = [
  'confirm.title',
  'confirm.taskDelete',
  'confirm.taskUpdate',
  'confirm.taskToggle',
  'confirm.variableWrite',
  'confirm.poolWrite',
  'confirm.securityWrite',
  'confirm.generic',
  'confirm.targetGlobal',
  'confirm.targetSession',
  'confirm.confirm',
  'confirm.cancel',
]

const SUMMARY_KEYS = [
  'summary.at',
  'summary.after',
  'summary.periodic',
  'summary.periodicJitter',
  'summary.random',
  'summary.randomInterval',
  'summary.cron',
  'summary.event',
  'summary.variable',
  'summary.keyword',
  'summary.keywordNoCooldown',
  'summary.keywordCooldown',
  'summary.shell',
  'summary.web',
  'summary.unknown',
  'summary.randomKind.uniform',
  'summary.randomKind.normal',
  'summary.randomKind.exponential',
]

const VALIDATION_KEYS = [
  'validation.triggerType',
  'validation.required',
  'validation.at',
  'validation.relativeRange',
  'validation.nameRequired',
  'validation.number',
  'validation.integer',
  'validation.range',
  'validation.cron',
  'validation.events',
  'validation.varName',
  'validation.keywords',
  'validation.keywordsCount',
  'validation.keywordLength',
  'validation.keywordSource',
  'validation.cooldownTurns',
  'validation.keywordGlobal',
  'validation.url',
  'validation.command',
  'validation.randomKind',
  'validation.randomRange',
  'validation.jitter',
  'validation.burst',
  'validation.actions',
  'validation.actionsRequired',
  'validation.globalSendPrompt',
  'validation.filter',
]

const UI_KEYS = [
  'tasks.new',
  'tasks.searchPlaceholder',
  'tasks.sort.nextAt',
  'tasks.sort.name',
  'tasks.sort.type',
  'tasks.status.all',
  'tasks.status.available',
  'tasks.status.paused',
  'tasks.emptyTitle',
  'tasks.emptyFilteredTitle',
  'tasks.emptyAction',
  'tasks.action.edit',
  'tasks.action.enable',
  'tasks.action.pause',
  'tasks.action.run',
  'tasks.action.delete',
  'tasks.loading',
  'tasks.deleted',
  'tasks.runQueued',
  'tasks.unavailableTitle',
  'tasks.unavailableDescription',
  'form.createTitle',
  'form.editTitle',
  'form.more',
  'form.less',
  'form.available',
  'form.deliveryHint',
  'form.deliveryHintHint',
  'form.keywordHint',
  'form.filter',
  'form.actions',
  'form.submitCreate',
  'form.submitSave',
  'form.discardTitle',
  'form.discardDescription',
  'form.discardConfirm',
  'form.discardCancel',
  'form.submitError',
  'detail.title',
  'detail.trigger',
  'detail.filter',
  'detail.actions',
  'detail.delay',
  'detail.limits',
  'detail.state',
  'detail.emptyTitle',
  'detail.loading',
  'detail.deleted',
  'detail.deletedTitle',
  'field.triggerType',
  'field.atMode',
  'field.atAbsolute',
  'field.atRelative',
  'field.at',
  'field.relativeMs',
  'field.rangeHint',
  'field.afterDelayMs',
  'field.intervalMs',
  'field.jitterMs',
  'field.randomKind',
  'field.randomKindHint',
  'field.randomMinMs',
  'field.randomMaxMs',
  'field.randomMeanMs',
  'field.randomStddevMs',
  'field.expression',
  'field.events',
  'field.variableName',
  'field.keywords',
  'field.keywordsHint',
  'field.keywordsPlaceholder',
  'field.keywordSource',
  'field.caseSensitive',
  'field.cooldownTurns',
  'field.cooldownTurnsHint',
  'keywordSource.both',
  'keywordSource.user',
  'keywordSource.assistant',
  'field.command',
  'field.cwd',
  'field.timeoutMs',
  'field.maxBytes',
  'field.condition',
  'field.once',
  'field.burst',
  'field.burstIntervalMs',
  'field.burstWindowMs',
  'field.actionKind',
  'field.actionPrompt',
  'field.actionEvent',
  'field.actionPool',
  'field.actionCount',
  'field.actionVarName',
  'field.actionExpression',
  'field.actionSource',
]

const ACTION_KIND_KEYS = ACTION_KINDS.map((kind) => `actionKind.${kind}`)

test('all P4 locale keys exist in zh and en', () => {
  for (const key of [
    ...CONFIRM_KEYS,
    ...SUMMARY_KEYS,
    ...VALIDATION_KEYS,
    ...UI_KEYS,
    ...ACTION_KIND_KEYS,
    ...TRIGGER_TYPES.map((type) => `triggerType.${type}`),
  ]) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
})

test('zh and en stay key-for-key identical after P4 additions', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
})

test('the misleading task-level events form field has no locale keys', () => {
  // Only the event trigger owns an events field (`field.events`); the task-level
  // "listening events" field was removed from the form (UI constraint).
  for (const key of ['form.events', 'form.eventsHint', 'form.eventsPlaceholder']) {
    assert.equal(key in zh, false, `stale zh ${key}`)
    assert.equal(key in en, false, `stale en ${key}`)
  }
  assert.equal(typeof zh['field.events'], 'string')
  assert.equal(typeof en['field.events'], 'string')
})

/* ------------------------------------------------------------ confirm */

test('confirmation keys follow the Host action names', () => {
  const table = {
    'task.delete': 'confirm.taskDelete',
    'task.update': 'confirm.taskUpdate',
    'task.toggle': 'confirm.taskToggle',
    'variable.write': 'confirm.variableWrite',
    'pool.write': 'confirm.poolWrite',
    'security.write': 'confirm.securityWrite',
  }
  for (const [action, key] of Object.entries(table)) {
    assert.equal(confirmKeyForAction(action), key)
    assert.equal(typeof zh[key], 'string')
  }
  assert.equal(confirmKeyForAction('unexpected.action'), 'confirm.generic')
  assert.equal(confirmKeyForAction(undefined), 'confirm.generic')
  assert.equal(confirmKeyForAction(null), 'confirm.generic')
})

test('confirmation copy fills task name and target', () => {
  const text = t('confirm.taskDelete', { name: 'Morning', target: t('confirm.targetGlobal') })
  assert.equal(text, fill(zh['confirm.taskDelete'], { name: 'Morning', target: zh['confirm.targetGlobal'] }))
  assert.match(text, /Morning/)
})

test('confirmTarget abbreviates a session id and names global', () => {
  assert.equal(confirmTarget('global', null, t), zh['confirm.targetGlobal'])
  assert.equal(confirmTarget('session', 'sess-123456789', t), fill(zh['confirm.targetSession'], { id: 'sess-123' }))
})

/* -------------------------------------------------------- error mapping */

test('server messages map to form fields when recognizable', () => {
  const table = [
    ['trigger.intervalMs 必须是正整数', 'trigger.intervalMs'],
    ['periodic.jitterMs 不能大于 intervalMs', 'trigger.jitterMs'],
    ['trigger.at 目标时间已过去: 2026-01-01T00:00:00', 'trigger.at'],
    ['trigger.cron.expression 必须是 5 段', 'trigger.expression'],
    ['trigger.relativeMs 必须是正整数毫秒', 'trigger.relativeMs'],
    ['random.minMs 不能大于 random.maxMs', 'trigger.randomMinMs'],
    ['random.maxMs 必须是正整数', 'trigger.randomMaxMs'],
    ['random.meanMs 必须大于 0', 'trigger.randomMeanMs'],
    ['random.stddevMs 不能为负', 'trigger.randomStddevMs'],
    ['random.kind 未知：weird', 'trigger.randomKind'],
    ['trigger.name 不是合法变量名: 1bad', 'trigger.name'],
    ['trigger.events[0] 不是合法触发事件名', 'trigger.events'],
    ['spec.events[0] 不是合法触发事件名', 'events'],
    ['trigger.command 必须是非空字符串', 'trigger.command'],
    ['trigger.url 必须是非空字符串', 'trigger.url'],
    ['spec.filter 必须是字符串或 null', 'filter'],
    ['actions[0].prompt 必须是非空字符串', 'actions'],
    ['burst.intervalMs 非法', 'trigger.burstIntervalMs'],
    ['spec.name 必须是非空字符串', 'name'],
    ['spec.delayMs 必须是正整数', 'delayMs'],
    ['spec.maxPerDay 必须是正整数', 'maxPerDay'],
    ['spec.maxTotal 必须是正整数', 'maxTotal'],
  ]
  for (const [message, field] of table) {
    assert.equal(fieldForServerMessage(message), field, message)
  }
})

test('unrecognized server messages stay at the top-level error bar', () => {
  assert.equal(fieldForServerMessage('task config 含未知字段: nope'), null)
  assert.equal(fieldForServerMessage(''), null)
  assert.equal(fieldForServerMessage(undefined), null)
})

/* ----------------------------------------------------- action editing */

test('action drafts round-trip through serializeActions', () => {
  for (const kind of ACTION_KINDS) {
    const draft = defaultAction(kind)
    const serialized = serializeActions([draft])
    assert.equal(serialized.length, 0, `${kind} empty draft must serialize to nothing`)

    const filled = {
      sendPrompt: { ...draft, prompt: 'hi' },
      sendEvent: { ...draft, event: 'evt' },
      sentEventPool: { ...draft, pool: 'p' },
      setVar: { ...draft, name: 'flag', expression: '1' },
      storeKey: { ...draft, key: 'weather.last', expression: '1' },
      expression: { ...draft, source: 'true' },
    }[kind]
    assert.equal(serializeActions([filled]).length, 1, `${kind} filled draft must serialize`)
  }
})

test('adding, reordering and removing actions keeps the list immutable', () => {
  const start = []
  const one = addAction(start, 'sendPrompt')
  assert.equal(start.length, 0)
  assert.deepEqual(one[0], { kind: 'sendPrompt', prompt: '' })
  const two = addAction(one, 'expression')
  const three = updateAction(two, 1, { source: 'true' })
  assert.notEqual(two, three)
  assert.equal(three[1].source, 'true')
  const moved = moveAction(three, 1, -1)
  assert.deepEqual(moved.map((action) => action.kind), ['expression', 'sendPrompt'])
  const removed = removeAction(moved, 0)
  assert.deepEqual(removed.map((action) => action.kind), ['sendPrompt'])
  assert.deepEqual(moved.map((action) => action.kind), ['expression', 'sendPrompt'])
})

test('serialization keeps numeric counts and trims identifiers only', () => {
  assert.deepEqual(serializeActions([
    { kind: 'sentEventPool', pool: ' p ', count: 5 },
    { kind: 'setVar', name: 'flag', expression: ' "a" ' },
    { kind: 'setVar', name: 'global/counter', expression: '1' },
    { kind: 'expression', source: ' sendPrompt("keep") ' },
  ]), [
    { kind: 'sentEventPool', pool: 'p', count: 5 },
    { kind: 'setVar', name: 'flag', expression: ' "a" ' },
    { kind: 'setVar', name: 'global/counter', expression: '1' },
    { kind: 'expression', source: ' sendPrompt("keep") ' },
  ])
})

/* -------------------------------------------------------------- filters */

test('triggerType option keys exist for the filter and the form select', () => {
  for (const type of TRIGGER_TYPES) {
    assert.equal(typeof zh[`triggerType.${type}`], 'string')
    assert.equal(typeof en[`triggerType.${type}`], 'string')
  }
})

/* --------------------------------------------------------- write actions */

test('runTaskWrite confirms once, cancels cleanly and maps errors', async () => {
  const remote = createFakeRemote()
  let refreshed = 0
  const store = { refreshNow: () => { refreshed += 1 } }

  const ok = await runTaskWrite({
    remote,
    store,
    confirm: async () => true,
    method: 'setTaskAvailable',
    request: { scope: 'session', sessionId: SESSION_A, taskId: 'task-aaaaaaaa-1111', available: false },
  })
  assert.equal(ok.ok, true)
  assert.equal(refreshed, 1)
  assert.equal(remote.lastRequest('setTaskAvailable').available, false)

  remote.failNext('trigger/confirm-required', { details: { action: 'task.delete' } })
  let askedAction = null
  const confirmed = await runTaskWrite({
    remote,
    store,
    confirm: async (action) => {
      askedAction = action
      return true
    },
    method: 'deleteTask',
    request: { scope: 'global', sessionId: null, taskId: 'task-aaaaaaaa-1111' },
  })
  assert.equal(confirmed.ok, true)
  assert.equal(askedAction, 'task.delete')
  assert.equal(remote.lastRequest('deleteTask').confirmed, true)

  remote.failNext('trigger/confirm-required', { details: { action: 'task.delete' } })
  const before = remote.calls.filter((call) => call.method === 'deleteTask').length
  const cancelled = await runTaskWrite({
    remote,
    store,
    confirm: async () => false,
    method: 'deleteTask',
    request: { scope: 'global', sessionId: null, taskId: 'task-aaaaaaaa-1111' },
  })
  assert.equal(cancelled.cancelled, true)
  assert.equal(remote.calls.filter((call) => call.method === 'deleteTask').length, before + 1)

  remote.failNext('trigger/storage-error')
  const failed = await runTaskWrite({
    remote,
    store,
    confirm: async () => true,
    method: 'deleteTask',
    request: { scope: 'global', sessionId: null, taskId: 'task-aaaaaaaa-1111' },
  })
  assert.equal(failed.ok, false)
  assert.equal(failed.cancelled, false)
  assert.equal(failed.error.code, 'trigger/storage-error')
})

test('runTaskCreate sends the built spec and refreshes the store', async () => {
  const remote = createFakeRemote()
  let refreshed = 0
  const spec = { trigger: { type: 'after', delayMs: 1000 }, actions: [] }
  const result = await runTaskCreate({
    remote,
    store: { refreshNow: () => { refreshed += 1 } },
    request: { scope: 'global', spec },
  })
  assert.equal(result.ok, true)
  assert.equal(refreshed, 1)
  assert.deepEqual(remote.lastRequest('createTask').spec, spec)
  assert.equal(result.value.task.triggerType, 'after')
})

/* ------------------------------------------------- remote availability */

test('hasRemoteMethod guards optional Remote tables (preview mode)', () => {
  const remote = createFakeRemote()
  assert.equal(hasRemoteMethod(remote, 'catalog'), true)
  assert.equal(hasRemoteMethod(remote, 'task'), true)
  assert.equal(hasRemoteMethod(remote, 'missing'), false)

  // The manager page treats `remote` as optional; TasksTab must not throw on it.
  for (const missing of [undefined, null, {}, { catalog: 'nope' }]) {
    assert.equal(hasRemoteMethod(missing, 'catalog'), false)
  }
})
