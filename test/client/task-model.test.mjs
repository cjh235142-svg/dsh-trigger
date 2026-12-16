/**
 * P4 tasks/model.js — pure form <-> TaskSpec/patch, validation, filtering,
 * sorting and detail summaries (no React, no DOM).
 *
 * The tests build form state through `formFromDetail` (the same path the UI
 * uses) so every trigger/action shape is exercised without a browser.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ACTION_KINDS,
  TRIGGER_TYPES,
  actionSummary,
  addAction,
  buildPatch,
  buildSpec,
  confirmKeyForAction,
  confirmTarget,
  defaultAction,
  emptyForm,
  filterSortTasks,
  formFromDetail,
  isFormDirty,
  moveAction,
  openFailureKey,
  removeAction,
  serializeActions,
  stateCounts,
  triggerSummary,
  updateAction,
  validateForm,
} from '../../src/client/tasks/model.js'
import { nextRunLabel, taskLabel } from '../../src/client/shared/format.js'
import { zh } from '../../src/client/i18n/zh.js'
import { fill, makeT } from './helpers.mjs'

/* --------------------------------------------------------------- helpers */

function detail(overrides = {}) {
  return {
    taskId: 'task-1',
    sessionId: 'sess-1',
    name: 'Task one',
    available: true,
    version: 1,
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: 5000 },
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
    state: { executedToday: 1, executedTotal: 2, lastActionTime: 1700000000000 },
    nextAt: 1700000100000,
    nextApproximate: false,
    ...overrides,
  }
}

const BASE = formFromDetail(detail())

/** Full FormState with the given trigger type and trigger field overrides. */
function makeForm(triggerType, trigger = {}, overrides = {}) {
  return {
    ...BASE,
    triggerType,
    trigger: { ...BASE.trigger, ...trigger },
    ...overrides,
  }
}

/**
 * `validateForm` requires at least one serializable action; this helper keeps
 * the trigger/field-focused assertions below unaffected by that UI rule while
 * still letting a test override `actions` explicitly.
 */
function makeValidForm(triggerType, trigger = {}, overrides = {}) {
  return makeForm(triggerType, trigger, {
    actions: [{ kind: 'expression', source: 'sendEvent("ok")' }],
    ...overrides,
  })
}

function spyT() {
  const calls = []
  const t = (key, params) => {
    calls.push({ key, params })
    const template = zh[key]
    return typeof template === 'string' ? fill(template, params) : key
  }
  t.calls = calls
  return t
}

/* ------------------------------------------------------- formFromDetail */

test('formFromDetail derives scope/session from the detail view', () => {
  const form = formFromDetail(detail())
  assert.equal(form.scope, 'session')
  assert.equal(form.sessionId, 'sess-1')
  assert.equal(form.taskId, 'task-1')
  assert.equal(form.name, 'Task one')
  assert.equal(form.available, true)
  assert.equal(form.moreOpen, false)

  const global = formFromDetail(detail({ sessionId: null }))
  assert.equal(global.scope, 'global')
  assert.equal(global.sessionId, null)
})

test('formFromDetail tolerates a missing detail and missing optional fields', () => {
  const form = formFromDetail(null)
  assert.equal(form.scope, 'global')
  assert.equal(form.triggerType, 'after')
  assert.deepEqual(form.actions, [])
  assert.equal(form.eventsText, '')
  assert.equal(form.filter, '')
  assert.equal(form.delayMs, '')
  assert.equal(form.maxPerDay, '')
  assert.equal(form.maxTotal, '')

  const sparse = formFromDetail({
    taskId: 't',
    sessionId: 's',
    triggerType: 'at',
    triggerConfig: {},
  })
  assert.equal(sparse.trigger.at, '')
  assert.equal(sparse.name, '')
  assert.equal(sparse.available, true)
})

test('formFromDetail reverses all nine trigger types', () => {
  const at = formFromDetail(detail({ triggerType: 'at', triggerConfig: { kind: 'at', at: '2026-12-01T09:30:00' } }))
  assert.equal(at.triggerType, 'at')
  assert.equal(at.atMode, 'absolute')
  assert.equal(at.trigger.at, '2026-12-01T09:30:00')

  const after = formFromDetail(detail({ triggerType: 'after', triggerConfig: { kind: 'after', delayMs: 5000 } }))
  assert.equal(after.trigger.delayMs, '5000')

  const periodic = formFromDetail(detail({
    triggerType: 'periodic',
    triggerConfig: { kind: 'periodic', intervalMs: 60000, jitterMs: 5000 },
  }))
  assert.equal(periodic.trigger.intervalMs, '60000')
  assert.equal(periodic.trigger.jitterMs, '5000')

  const random = formFromDetail(detail({
    triggerType: 'periodic',
    triggerConfig: {
      kind: 'periodic',
      intervalMs: 90000,
      jitterMs: 0,
      random: { kind: 'uniform', minMs: 1000, maxMs: 2000 },
    },
  }))
  assert.equal(random.trigger.intervalMs, '90000')
  assert.equal(random.trigger.randomKind, 'uniform')
  assert.equal(random.trigger.randomMinMs, '1000')
  assert.equal(random.trigger.randomMaxMs, '2000')
  // Canonical jitterMs 0 must survive as "0", not as an empty input.
  assert.equal(random.trigger.jitterMs, '0')

  const cron = formFromDetail(detail({ triggerType: 'cron', triggerConfig: { kind: 'cron', expression: '0 9 * * *' } }))
  assert.equal(cron.trigger.expression, '0 9 * * *')

  const event = formFromDetail(detail({
    triggerType: 'event',
    triggerConfig: { kind: 'event', events: ['evt.one', 'global/evt.two'] },
    triggerEvents: ['evt.one', 'global/evt.two'],
  }))
  assert.equal(event.trigger.eventsText, 'evt.one\nglobal/evt.two')
  assert.equal(event.eventsText, 'evt.one\nglobal/evt.two')

  const variable = formFromDetail(detail({
    triggerType: 'variable',
    triggerConfig: { kind: 'variable', name: 'flag' },
  }))
  assert.equal(variable.trigger.name, 'flag')

  const keyword = formFromDetail(detail({
    triggerType: 'keyword',
    triggerConfig: {
      kind: 'keyword',
      keywords: ['部署完成', 'DEPLOY_OK'],
      source: 'assistant',
      caseSensitive: true,
      cooldownTurns: 2,
    },
  }))
  assert.equal(keyword.trigger.keywordsText, '部署完成\nDEPLOY_OK')
  assert.equal(keyword.trigger.keywordSource, 'assistant')
  assert.equal(keyword.trigger.caseSensitive, true)
  assert.equal(keyword.trigger.cooldownTurns, '2')

  const shell = formFromDetail(detail({
    triggerType: 'shell',
    triggerConfig: {
      kind: 'shell',
      command: 'echo hi',
      cwd: '/tmp',
      intervalMs: 60000,
      timeoutMs: 5000,
      condition: 'probe.ok',
      once: true,
      burst: { intervalMs: 1000, windowMs: 5000 },
    },
  }))
  assert.equal(shell.trigger.command, 'echo hi')
  assert.equal(shell.trigger.cwd, '/tmp')
  assert.equal(shell.trigger.intervalMs, '60000')
  assert.equal(shell.trigger.timeoutMs, '5000')
  assert.equal(shell.trigger.condition, 'probe.ok')
  assert.equal(shell.trigger.once, true)
  assert.equal(shell.trigger.burstEnabled, true)
  assert.equal(shell.trigger.burstIntervalMs, '1000')
  assert.equal(shell.trigger.burstWindowMs, '5000')

  const web = formFromDetail(detail({
    triggerType: 'web',
    triggerConfig: {
      kind: 'web',
      url: 'https://example.com/health',
      intervalMs: 120000,
      maxBytes: 4096,
      once: false,
    },
  }))
  assert.equal(web.trigger.url, 'https://example.com/health')
  assert.equal(web.trigger.intervalMs, '120000')
  assert.equal(web.trigger.maxBytes, '4096')
  assert.equal(web.trigger.once, false)
  assert.equal(web.trigger.burstEnabled, false)
  assert.equal(web.trigger.burstIntervalMs, '')
})

test('formFromDetail carries events/filter/limits/actions without sugar reversal', () => {
  const form = formFromDetail(detail({
    triggerConfig: { kind: 'after', delayMs: 1000 },
    triggerEvents: ['evt.a', 'evt.b'],
    filterConfig: 'true',
    actionConfig: 'sendPrompt("hi")',
    delayConfig: { delayMs: 5000 },
    limitConfig: { maxPerDay: 3, maxTotal: 10 },
  }))
  assert.equal(form.eventsText, 'evt.a\nevt.b')
  assert.equal(form.filter, 'true')
  assert.deepEqual(form.actions, [{ kind: 'expression', source: 'sendPrompt("hi")' }])
  assert.equal(form.delayMs, '5000')
  assert.equal(form.maxPerDay, '3')
  assert.equal(form.maxTotal, '10')
})

test('emptyForm exposes a usable default and explicit scope', () => {
  const form = emptyForm({ scope: 'global', sessionId: null })
  assert.equal(form.scope, 'global')
  assert.equal(form.sessionId, null)
  assert.equal(form.triggerType, 'after')
  assert.equal(form.available, true)
  assert.equal(form.trigger.delayMs, '60000')
  assert.deepEqual(form.actions, [])
  assert.equal(form.moreOpen, false)

  const session = emptyForm({ scope: 'session', sessionId: 'sess-9' })
  assert.equal(session.sessionId, 'sess-9')
})

/* ------------------------------------------------------------- buildSpec */

test('buildSpec builds a valid TriggerSpec for all nine trigger types', () => {
  assert.deepEqual(
    buildSpec(makeForm('at', { at: '2026-12-01T09:30' }, { atMode: 'absolute' })).trigger,
    { type: 'at', at: '2026-12-01T09:30:00' },
  )
  assert.deepEqual(
    buildSpec(makeForm('at', { relativeMs: '1500' }, { atMode: 'relative' })).trigger,
    { type: 'at', relativeMs: 1500 },
  )
  assert.deepEqual(
    buildSpec(makeForm('after', { delayMs: '5000' })).trigger,
    { type: 'after', delayMs: 5000 },
  )
  assert.deepEqual(
    buildSpec(makeForm('periodic', { intervalMs: '60000', jitterMs: '5000' })).trigger,
    { type: 'periodic', intervalMs: 60000, jitterMs: 5000 },
  )
  assert.deepEqual(
    buildSpec(makeForm('periodic', {
      intervalMs: '90000',
      jitterMs: '',
      randomKind: 'normal',
      randomMeanMs: '60000',
      randomStddevMs: '5000',
    })).trigger,
    {
      type: 'periodic',
      intervalMs: 90000,
      random: { kind: 'normal', meanMs: 60000, stddevMs: 5000 },
    },
  )
  assert.deepEqual(
    buildSpec(makeForm('cron', { expression: ' 0 9 * * * ' })).trigger,
    { type: 'cron', expression: '0 9 * * *' },
  )
  assert.deepEqual(
    buildSpec(makeForm('event', { eventsText: ' evt.one \n\n evt.two ' })).trigger,
    { type: 'event', events: ['evt.one', 'evt.two'] },
  )
  assert.deepEqual(
    buildSpec(makeForm('variable', { name: ' flag ' })).trigger,
    { type: 'variable', name: 'flag' },
  )
  assert.deepEqual(
    buildSpec(makeForm('keyword', {
      keywordsText: ' 部署完成 \n\n DEPLOY_OK ',
      keywordSource: 'assistant',
      caseSensitive: true,
      cooldownTurns: '2',
    })).trigger,
    {
      type: 'keyword',
      keywords: ['部署完成', 'DEPLOY_OK'],
      source: 'assistant',
      caseSensitive: true,
      cooldownTurns: 2,
    },
  )
  assert.deepEqual(
    buildSpec(makeForm('keyword', {
      keywordsText: 'x',
      cooldownTurns: '0',
    })).trigger,
    {
      type: 'keyword',
      keywords: ['x'],
      source: 'both',
      caseSensitive: false,
      cooldownTurns: 0,
    },
  )
  assert.deepEqual(
    buildSpec(makeForm('shell', {
      command: ' echo hi ',
      cwd: ' /tmp ',
      intervalMs: '60000',
      timeoutMs: '5000',
      condition: ' probe.ok ',
      once: true,
      burstEnabled: true,
      burstIntervalMs: '1000',
      burstWindowMs: '5000',
    })).trigger,
    {
      type: 'shell',
      // The command is executed verbatim by the Host, so it is not trimmed.
      command: ' echo hi ',
      cwd: '/tmp',
      intervalMs: 60000,
      timeoutMs: 5000,
      condition: 'probe.ok',
      once: true,
      burst: { intervalMs: 1000, windowMs: 5000 },
    },
  )
  assert.deepEqual(
    buildSpec(makeForm('web', {
      url: ' https://example.com/health ',
      intervalMs: '120000',
      timeoutMs: '',
      maxBytes: '4096',
      condition: '',
      once: false,
      burstEnabled: false,
    })).trigger,
    {
      type: 'web',
      url: 'https://example.com/health',
      intervalMs: 120000,
      maxBytes: 4096,
    },
  )
})

test('buildSpec omits empty numeric inputs and empty burst', () => {
  const spec = buildSpec(makeForm('periodic', {
    intervalMs: '60000',
    jitterMs: '',
  }, { delayMs: '', maxPerDay: '', maxTotal: '' }))
  assert.equal('jitterMs' in spec.trigger, false)
  assert.equal('delayMs' in spec, false)
  assert.equal('maxPerDay' in spec, false)
  assert.equal('maxTotal' in spec, false)
  assert.deepEqual(spec.actions, [])

  const burst = buildSpec(makeForm('shell', {
    command: 'ls',
    intervalMs: '60000',
    burstEnabled: true,
    burstIntervalMs: '',
    burstWindowMs: '',
  }))
  assert.equal('burst' in burst.trigger, false)
  assert.equal('cwd' in burst.trigger, false)
  assert.equal('timeoutMs' in burst.trigger, false)
})

test('buildSpec serializes actions, dropping empty entries', () => {
  const spec = buildSpec(makeForm('after', { delayMs: '1000' }, {
    actions: [
      { kind: 'sendPrompt', prompt: '' },
      { kind: 'sendPrompt', prompt: 'say hi' },
      { kind: 'sendEvent', event: ' evt ' },
      { kind: 'sentEventPool', pool: ' p ', count: '3' },
      { kind: 'sentEventPool', pool: 'q', count: '' },
      { kind: 'setVar', name: ' flag ', expression: '1 + 1' },
      { kind: 'expression', source: '   ' },
      { kind: 'nope' },
    ],
  }))
  assert.deepEqual(spec.actions, [
    { kind: 'sendPrompt', prompt: 'say hi' },
    { kind: 'sendEvent', event: 'evt' },
    { kind: 'sentEventPool', pool: 'p', count: 3 },
    { kind: 'sentEventPool', pool: 'q' },
    { kind: 'setVar', name: 'flag', expression: '1 + 1' },
  ])
})

test('buildSpec maps form-level fields and never leaks UI-only fields', () => {
  const form = makeForm('cron', { expression: '0 9 * * *' }, {
    name: ' Morning ',
    available: false,
    eventsText: 'evt.a\n\nevt.b',
    filter: ' score > 1 ',
    delayMs: '5000',
    maxPerDay: '2',
    maxTotal: '10',
    atMode: 'relative',
    moreOpen: true,
  })
  const spec = buildSpec(form)
  assert.deepEqual(spec, {
    // A non-blank name is submitted verbatim; only blank names are omitted.
    name: ' Morning ',
    available: false,
    trigger: { type: 'cron', expression: '0 9 * * *' },
    events: ['evt.a', 'evt.b'],
    filter: 'score > 1',
    actions: [],
    delayMs: 5000,
    maxPerDay: 2,
    maxTotal: 10,
    deliveryHint: true,
  })
  for (const key of ['scope', 'sessionId', 'taskId', 'triggerType', 'moreOpen', 'atMode', 'trigger']) {
    if (key === 'trigger') continue
    assert.equal(key in spec, false, `${key} must not be sent`)
  }
  assert.equal('trigger' in spec, true)
})

test('buildSpec sends explicit null/empty filter and actions when empty', () => {
  const spec = buildSpec(makeForm('after', { delayMs: '1000' }, {
    filter: '',
    actions: [],
    name: '',
  }))
  assert.equal(spec.filter, null)
  assert.deepEqual(spec.actions, [])
  assert.equal('name' in spec, false)
})

/* ------------------------------------------------------------ buildPatch */

const PATCH_FIELDS = ['name', 'available', 'trigger', 'events', 'filter', 'actions', 'delayMs', 'maxPerDay', 'maxTotal', 'deliveryHint']

test('buildPatch sends a full replacement patch within the contract fields', () => {
  const form = makeForm('cron', { expression: '0 9 * * *' }, {
    name: 'Renamed',
    available: false,
    eventsText: 'evt.a',
    filter: 'true',
    delayMs: '5000',
    maxPerDay: '2',
    maxTotal: '',
  })
  const patch = buildPatch(form, detail())
  assert.deepEqual(Object.keys(patch).sort(), [...PATCH_FIELDS].sort())
  assert.equal(patch.name, 'Renamed')
  assert.equal(patch.available, false)
  assert.deepEqual(patch.trigger, { type: 'cron', expression: '0 9 * * *' })
  assert.deepEqual(patch.events, ['evt.a'])
  assert.equal(patch.filter, 'true')
  assert.deepEqual(patch.actions, [])
  assert.equal(patch.delayMs, 5000)
  assert.equal(patch.maxPerDay, 2)
  assert.equal(patch.maxTotal, null)
  // 缺省 = 开（回读不解析：只是选项，不解析围栏正文）。
  assert.equal(patch.deliveryHint, true)
})

test('deliveryHint round-trips form, spec and patch (default on, opt-out kept)', () => {
  const optedOut = formFromDetail(detail({ deliveryHint: false }))
  assert.equal(optedOut.deliveryHint, false)
  assert.equal(buildSpec(optedOut).deliveryHint, false)
  assert.equal(buildPatch(optedOut, detail()).deliveryHint, false)

  // detail 里没有该字段（旧任务）→ 表单默认开启，提交时显式写 true。
  assert.equal(BASE.deliveryHint, true)
  assert.equal(buildSpec(BASE).deliveryHint, true)

  // 关闭开关算脏字段，会触发"未保存"提示。
  assert.equal(isFormDirty({ ...BASE, deliveryHint: false }, BASE), true)
})

test('buildPatch can express clearing filter/actions/events/limits', () => {
  const patch = buildPatch(makeForm('after', { delayMs: '1000' }, {
    name: '',
    eventsText: '',
    filter: '',
    actions: [],
    delayMs: '',
    maxPerDay: '',
    maxTotal: '',
  }), detail({ name: 'old', filterConfig: 'true' }))
  assert.equal('name' in patch, false)
  assert.deepEqual(patch.events, [])
  assert.equal(patch.filter, null)
  assert.deepEqual(patch.actions, [])
  assert.equal(patch.delayMs, null)
  assert.equal(patch.maxPerDay, null)
  assert.equal(patch.maxTotal, null)
  assert.equal('trigger' in patch, true)
})

test('the patch/trigger field set stays inside the frozen contract', () => {
  const patch = buildPatch(makeForm('web', {
    url: 'https://example.com',
    intervalMs: '60000',
  }), detail())
  for (const key of Object.keys(patch)) assert.ok(PATCH_FIELDS.includes(key), `${key} is not a patch field`)
  assert.equal(patch.trigger.type, 'web')
  for (const key of Object.keys(patch.trigger)) {
    assert.ok(['type', 'url', 'intervalMs', 'timeoutMs', 'maxBytes', 'condition', 'once', 'burst'].includes(key))
  }
})

/* --------------------------------------------------------- validateForm */

test('validateForm accepts a valid form of every trigger type', () => {
  const forms = [
    makeValidForm('at', { at: '2026-12-01T09:30:00' }, { atMode: 'absolute' }),
    makeValidForm('at', { relativeMs: '1500' }, { atMode: 'relative' }),
    makeValidForm('after', { delayMs: '1000' }),
    makeValidForm('periodic', { intervalMs: '60000', jitterMs: '1000' }),
    makeValidForm('periodic', {
      intervalMs: '60000',
      randomKind: 'uniform',
      randomMinMs: '1000',
      randomMaxMs: '2000',
    }),
    makeValidForm('cron', { expression: '0 9 * * *' }),
    makeValidForm('event', { eventsText: 'evt.one' }),
    makeValidForm('variable', { name: 'flag' }),
    makeValidForm('keyword', { keywordsText: '部署完成\nDEPLOY_OK' }),
    makeValidForm('shell', { command: 'ls', intervalMs: '60000' }),
    makeValidForm('web', { url: 'https://example.com', intervalMs: '60000' }),
  ]
  for (const form of forms) {
    const result = validateForm(form)
    assert.deepEqual(result.errors, {}, `${form.triggerType} should be valid`)
    assert.equal(result.ok, true)
  }
})

test('validateForm reports trigger type/at errors', () => {
  assert.deepEqual(validateForm(makeValidForm('nope')).errors, { triggerType: 'validation.triggerType' })
  assert.deepEqual(
    validateForm(makeValidForm('at', { at: '' }, { atMode: 'absolute' })).errors,
    { 'trigger.at': 'validation.required' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('at', { at: 'tomorrow' }, { atMode: 'absolute' })).errors,
    { 'trigger.at': 'validation.at' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('at', { relativeMs: '0' }, { atMode: 'relative' })).errors,
    { 'trigger.relativeMs': 'validation.relativeRange' },
  )
  // Contract §3.6: any positive integer millisecond is accepted; B16/B11 round
  // up to the next whole second. The client must not demand >= 1000ms.
  for (const relativeMs of ['1', '999', '1000']) {
    assert.deepEqual(
      validateForm(makeValidForm('at', { relativeMs }, { atMode: 'relative' })).errors,
      {},
      `relativeMs ${relativeMs} must be accepted`,
    )
  }
})

test('validateForm reports interval/jitter/random/cron/event/variable/keyword errors', () => {
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '0' })).errors,
    { 'trigger.delayMs': 'validation.range' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('periodic', { intervalMs: '999' })).errors,
    { 'trigger.intervalMs': 'validation.range' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('periodic', { intervalMs: '60000', jitterMs: '70000' })).errors,
    { 'trigger.jitterMs': 'validation.jitter' },
  )
  // 合并后 periodic 的随机分布是可选的：不选分布是合法固定周期。
  assert.deepEqual(
    validateForm(makeValidForm('periodic', { intervalMs: '60000' })).errors,
    {},
  )
  assert.deepEqual(
    validateForm(makeValidForm('periodic', {
      intervalMs: '60000',
      randomKind: 'uniform',
      randomMinMs: '5000',
      randomMaxMs: '1000',
    })).errors,
    { 'trigger.randomMinMs': 'validation.randomRange' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('cron', { expression: '0 9 * *' })).errors,
    { 'trigger.expression': 'validation.cron' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('periodic', {
      intervalMs: '60000',
      randomKind: 'uniform',
      randomMinMs: '5000',
      randomMaxMs: '1000',
    })).errors,
    { 'trigger.randomMinMs': 'validation.randomRange' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('event', { eventsText: '\n  \n' })).errors,
    { 'trigger.events': 'validation.events' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('variable', { name: '1bad' })).errors,
    { 'trigger.name': 'validation.varName' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('keyword', { keywordsText: '\n  \n' })).errors,
    { 'trigger.keywords': 'validation.keywords' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('keyword', {
      keywordsText: Array.from({ length: 33 }, (_, index) => `k${index}`).join('\n'),
    })).errors,
    { 'trigger.keywords': 'validation.keywordsCount' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('keyword', { keywordsText: 'x'.repeat(129) })).errors,
    { 'trigger.keywords': 'validation.keywordLength' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('keyword', {
      keywordsText: 'ok',
      keywordSource: 'nobody',
    })).errors,
    { 'trigger.keywordSource': 'validation.keywordSource' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('keyword', {
      keywordsText: 'ok',
      cooldownTurns: '1001',
    })).errors,
    { 'trigger.cooldownTurns': 'validation.range' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('keyword', { keywordsText: 'ok' }, { scope: 'global' })).errors,
    { triggerType: 'validation.keywordGlobal' },
  )
})

test('validateForm reports probe and numeric field errors', () => {
  assert.deepEqual(
    validateForm(makeValidForm('shell', { command: '  ', intervalMs: '60000' })).errors,
    { 'trigger.command': 'validation.command' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('shell', { command: 'ls', intervalMs: '' })).errors,
    { 'trigger.intervalMs': 'validation.required' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('web', { url: 'ftp://example.com', intervalMs: '60000' })).errors,
    { 'trigger.url': 'validation.url' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('shell', {
      command: 'ls',
      intervalMs: '60000',
      burstEnabled: true,
      burstIntervalMs: '0',
      burstWindowMs: '1000',
    })).errors,
    { 'trigger.burstIntervalMs': 'validation.burst' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('web', { url: 'https://example.com', intervalMs: '60000' }, { delayMs: 'abc' })).errors,
    { delayMs: 'validation.number' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('web', { url: 'https://example.com', intervalMs: '60000' }, { maxPerDay: '1.5' })).errors,
    { maxPerDay: 'validation.integer' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('web', { url: 'https://example.com', intervalMs: '60000' }, { maxTotal: '0' })).errors,
    { maxTotal: 'validation.range' },
  )
})

test('validateForm rejects sendPrompt on a global task', () => {
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '1000' }, {
      scope: 'global',
      sessionId: null,
      actions: [{ kind: 'sendPrompt', prompt: 'hi' }],
    })).errors,
    { actions: 'validation.globalSendPrompt' },
  )
})

test('validateForm reports invalid actions', () => {
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '1000' }, {
      actions: [{ kind: 'sendPrompt', prompt: '  ' }],
    })).errors,
    { actions: 'validation.actions' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '1000' }, {
      actions: [
        { kind: 'setVar', name: 'bad name', expression: '1' },
        { kind: 'unknown' },
      ],
    })).errors,
    { actions: 'validation.actions' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '1000' }, {
      actions: [{ kind: 'sentEventPool', pool: 'p', count: 'x' }],
    })).errors,
    { actions: 'validation.actions' },
  )
})

test('validateForm requires at least one serializable action', () => {
  // Empty list → the form-level "actions required" error (UI constraint only).
  assert.deepEqual(
    validateForm(makeForm('after', { delayMs: '1000' }, { actions: [] })).errors,
    { actions: 'validation.actionsRequired' },
  )
  // An empty draft serializes to nothing, so it does not satisfy the rule.
  assert.deepEqual(
    validateForm(makeForm('after', { delayMs: '1000' }, {
      actions: [{ kind: 'sendPrompt', prompt: '   ' }],
    })).errors,
    { actions: 'validation.actions' },
  )
  // One valid action is enough, and `buildSpec` still accepts an empty list
  // because the Host contract allows it (only the form blocks submission).
  const valid = makeForm('after', { delayMs: '1000' }, {
    actions: [{ kind: 'expression', source: 'sendEvent("ok")' }],
  })
  assert.deepEqual(validateForm(valid).errors, {})
  assert.deepEqual(buildSpec(valid).actions, [{ kind: 'expression', source: 'sendEvent("ok")' }])
  assert.deepEqual(buildSpec(makeForm('after', { delayMs: '1000' })).actions, [])
})

test('validateForm reports invalid filter only when it cannot be a string', () => {
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '1000' }, { filter: 42 })).errors,
    { filter: 'validation.filter' },
  )
})

/* ------------------------------------------------------- filterSortTasks */

const TASKS = [
  { taskId: 't1', name: 'Bravo', triggerType: 'cron', available: true, nextAt: 300 },
  { taskId: 't2', name: 'alpha', triggerType: 'periodic', available: false, nextAt: null },
  { taskId: 't3', name: null, triggerType: 'cron', available: true, nextAt: 100 },
  { taskId: 't4', name: 'alpha', triggerType: 'after', available: true, nextAt: 100 },
]

test('filterSortTasks defaults to nextAt ascending with null last and stable ties', () => {
  const result = filterSortTasks(TASKS, {})
  assert.deepEqual(result.map((task) => task.taskId), ['t3', 't4', 't1', 't2'])
})

test('filterSortTasks filters by type, status and query', () => {
  assert.deepEqual(
    filterSortTasks(TASKS, { types: ['cron'] }).map((task) => task.taskId).sort(),
    ['t1', 't3'],
  )
  assert.deepEqual(
    filterSortTasks(TASKS, { status: 'available' }).map((task) => task.taskId),
    ['t3', 't4', 't1'],
  )
  assert.deepEqual(
    filterSortTasks(TASKS, { status: 'paused' }).map((task) => task.taskId),
    ['t2'],
  )
  assert.deepEqual(
    filterSortTasks(TASKS, { query: '  ALP ' }).map((task) => task.taskId).sort(),
    ['t2', 't4'],
  )
  assert.deepEqual(
    filterSortTasks(TASKS, { query: 't3' }).map((task) => task.taskId),
    ['t3'],
  )
  assert.deepEqual(filterSortTasks(TASKS, { query: 'nope' }), [])
})

test('filterSortTasks sorts by name and type without mutating input', () => {
  const before = TASKS.map((task) => task.taskId)
  assert.deepEqual(
    filterSortTasks(TASKS, { sort: 'name' }).map((task) => task.taskId),
    ['t2', 't4', 't1', 't3'],
  )
  assert.deepEqual(
    filterSortTasks(TASKS, { sort: 'type' }).map((task) => task.triggerType),
    ['after', 'cron', 'cron', 'periodic'],
  )
  assert.deepEqual(TASKS.map((task) => task.taskId), before)
  assert.notEqual(filterSortTasks(TASKS, {}), TASKS)
})

test('filterSortTasks tolerates a non-array input', () => {
  assert.deepEqual(filterSortTasks(null, {}), [])
  assert.deepEqual(filterSortTasks(undefined, { types: ['cron'] }), [])
})

/* ------------------------------------------------------------- summaries */

test('triggerSummary returns an i18n key per trigger type (nine types)', () => {
  const cases = [
    ['at', { kind: 'at', at: '2026-12-01T09:30:00' }, 'summary.at'],
    ['after', { kind: 'after', delayMs: 5000 }, 'summary.after'],
    ['periodic', { kind: 'periodic', intervalMs: 60000 }, 'summary.periodic'],
    ['periodic', {
      kind: 'periodic',
      intervalMs: 60000,
      random: { kind: 'uniform', minMs: 1000, maxMs: 2000 },
    }, 'summary.random'],
    ['cron', { kind: 'cron', expression: '0 9 * * *' }, 'summary.cron'],
    ['event', { kind: 'event', events: ['evt.a', 'evt.b'] }, 'summary.event'],
    ['variable', { kind: 'variable', name: 'flag' }, 'summary.variable'],
    ['keyword', { kind: 'keyword', keywords: ['部署完成'], source: 'both' }, 'summary.keyword'],
    ['keyword', {
      kind: 'keyword',
      keywords: ['部署完成'],
      source: 'both',
      cooldownTurns: 0,
    }, 'summary.keywordNoCooldown'],
    ['keyword', {
      kind: 'keyword',
      keywords: ['部署完成'],
      source: 'both',
      cooldownTurns: 2,
    }, 'summary.keywordCooldown'],
    ['shell', { kind: 'shell', command: 'echo hi', intervalMs: 60000 }, 'summary.shell'],
    ['web', { kind: 'web', url: 'https://example.com', intervalMs: 60000 }, 'summary.web'],
  ]
  for (const [triggerType, triggerConfig, key] of cases) {
    const t = spyT()
    const text = triggerSummary(detail({ triggerType, triggerConfig }), t)
    assert.equal(t.calls.at(-1)?.key, key, `${triggerType} summary key`)
    assert.equal(typeof text, 'string')
    assert.notEqual(text, key, `${key} must exist in the dictionary`)
  }
})

test('triggerSummary includes readable parameters', () => {
  const t = spyT()
  const text = triggerSummary(detail({
    triggerType: 'periodic',
    triggerConfig: { kind: 'periodic', intervalMs: 60000, jitterMs: 5000 },
  }), t)
  assert.equal(t.calls[0].key, 'summary.periodicJitter')
  assert.equal(t.calls[0].params.interval, '1m')
  assert.equal(t.calls[0].params.jitter, '5s')
  assert.match(text, /1m/)
})

test('triggerSummary truncates long shell/web probes and tolerates missing config', () => {
  const shellT = spyT()
  const long = 'x'.repeat(200)
  const shell = triggerSummary(detail({ triggerType: 'shell', triggerConfig: { kind: 'shell', command: long } }), shellT)
  assert.ok(shell.length <= 160)
  assert.equal(shellT.calls.at(-1).key, 'summary.shell')
  const unknownT = spyT()
  const unknown = triggerSummary(detail({ triggerType: 'nope', triggerConfig: {} }), unknownT)
  assert.equal(unknownT.calls.at(-1).key, 'summary.unknown')
  assert.ok(typeof unknown === 'string')
})

test('actionSummary truncates source and collapses newlines', () => {
  assert.equal(actionSummary(null), '')
  assert.equal(actionSummary(''), '')
  assert.equal(actionSummary('sendPrompt("x")'), 'sendPrompt("x")')
  const long = actionSummary(`line one\nline two ${'y'.repeat(200)}`)
  assert.ok(long.length <= 120)
  assert.equal(long.includes('\n'), false)
})

test('stateCounts defaults missing state fields', () => {
  assert.deepEqual(stateCounts(null), { executedToday: 0, executedTotal: 0, lastActionTime: null })
  assert.deepEqual(
    stateCounts({ executedToday: 2, executedTotal: 5, lastActionTime: 123 }),
    { executedToday: 2, executedTotal: 5, lastActionTime: 123 },
  )
})

/* -------------------------------------------------------------- confirm */

test('confirmKeyForAction maps every contract action and falls back', () => {
  assert.equal(confirmKeyForAction('task.delete'), 'confirm.taskDelete')
  assert.equal(confirmKeyForAction('task.update'), 'confirm.taskUpdate')
  assert.equal(confirmKeyForAction('task.toggle'), 'confirm.taskToggle')
  assert.equal(confirmKeyForAction('variable.write'), 'confirm.variableWrite')
  assert.equal(confirmKeyForAction('pool.write'), 'confirm.poolWrite')
  assert.equal(confirmKeyForAction('security.write'), 'confirm.securityWrite')
  assert.equal(confirmKeyForAction('unknown.write'), 'confirm.generic')
  assert.equal(confirmKeyForAction(undefined), 'confirm.generic')
})

test('confirmTarget localizes global and session targets', () => {
  const t = spyT()
  assert.equal(confirmTarget('global', null, t), fill(zh['confirm.targetGlobal']))
  assert.equal(confirmTarget('session', 'sess-abcdef', t), fill(zh['confirm.targetSession'], { id: 'sess-abc' }))
  // Real ids start with "session-"; slicing the raw id used to render
  // "session-" in the delete confirmation (bug #8).
  assert.equal(
    confirmTarget('session', 'session-0e6a4aa3-286a', t),
    fill(zh['confirm.targetSession'], { id: '0e6a4aa3' }),
  )
  // A readable title wins over any id abbreviation.
  assert.equal(
    confirmTarget('session', 'session-0e6a4aa3-286a', t, '触发器代码问题审查'),
    fill(zh['confirm.targetSessionLabel'], { label: '触发器代码问题审查' }),
  )
})

/* --------------------------------------------------------- action edits */

test('the trigger/action kind tables match the contract', () => {
  assert.deepEqual([...TRIGGER_TYPES], ['at', 'after', 'periodic', 'cron', 'event', 'variable', 'keyword', 'shell', 'web'])
  assert.deepEqual(
    [...ACTION_KINDS],
    ['sendPrompt', 'sendEvent', 'sentEventPool', 'setVar', 'storeKey', 'expression'],
  )
})

test('defaultAction produces editable drafts for all five action kinds', () => {
  assert.deepEqual(defaultAction('sendPrompt'), { kind: 'sendPrompt', prompt: '' })
  assert.deepEqual(defaultAction('sendEvent'), { kind: 'sendEvent', event: '' })
  assert.deepEqual(defaultAction('sentEventPool'), { kind: 'sentEventPool', pool: '', count: '' })
  assert.deepEqual(defaultAction('setVar'), { kind: 'setVar', name: '', expression: '' })
  assert.deepEqual(defaultAction('storeKey'), { kind: 'storeKey', key: '', expression: '' })
  assert.deepEqual(defaultAction('expression'), { kind: 'expression', source: '' })
  assert.deepEqual(defaultAction('nope'), { kind: 'sendPrompt', prompt: '' })
})

test('action list helpers add/remove/move/update without mutating', () => {
  const original = [{ kind: 'sendPrompt', prompt: 'a' }]
  const added = addAction(original, 'sendEvent')
  assert.equal(original.length, 1)
  assert.equal(added.length, 2)
  assert.deepEqual(added[1], { kind: 'sendEvent', event: '' })

  const removed = removeAction(added, 0)
  assert.equal(added.length, 2)
  assert.deepEqual(removed, [{ kind: 'sendEvent', event: '' }])
  assert.deepEqual(removeAction(added, 9), added)
  assert.notEqual(removeAction(added, 9), added)

  const moved = moveAction(added, 0, 1)
  assert.equal(added[0].kind, 'sendPrompt')
  assert.equal(moved[0].kind, 'sendEvent')
  assert.equal(moved[1].kind, 'sendPrompt')
  assert.deepEqual(moveAction(added, 0, -1), added)

  const updated = updateAction(added, 1, { event: 'evt' })
  assert.equal(added[1].event, '')
  assert.equal(updated[1].event, 'evt')
  assert.deepEqual(updateAction(added, 9, { event: 'x' }), added)
})

test('serializeActions trims and validates every action shape', () => {
  assert.deepEqual(serializeActions(null), [])
  assert.deepEqual(serializeActions('nope'), [])
  assert.deepEqual(serializeActions([
    { kind: 'sendPrompt', prompt: ' hi ' },
    { kind: 'sendEvent', event: ' evt ' },
    { kind: 'sentEventPool', pool: ' pool ', count: '2' },
    { kind: 'sentEventPool', pool: ' pool2 ', count: '' },
    { kind: 'setVar', name: ' flag ', expression: '1 + 1' },
    { kind: 'storeKey', key: 'weather.last', expression: '23.5' },
    { kind: 'storeKey', key: 'weather-last', expression: '1' },
    { kind: 'expression', source: ' sendPrompt("x") ' },
    { kind: 'setVar', name: '', expression: '1' },
    null,
  ]), [
    { kind: 'sendPrompt', prompt: ' hi ' },
    { kind: 'sendEvent', event: 'evt' },
    { kind: 'sentEventPool', pool: 'pool', count: 2 },
    { kind: 'sentEventPool', pool: 'pool2' },
    { kind: 'setVar', name: 'flag', expression: '1 + 1' },
    { kind: 'expression', source: 'storeKey("weather.last", 23.5)' },
    { kind: 'expression', source: ' sendPrompt("x") ' },
  ])
})

test('detail display helpers cover empty state, name fallback and the ~ marker', () => {
  assert.deepEqual(stateCounts(undefined), { executedToday: 0, executedTotal: 0, lastActionTime: null })
  assert.equal(taskLabel({ taskId: 'task-1234567890' }), 'task-123')
  const now = 1_700_000_000_000
  const label = nextRunLabel({ nextAt: now + 60_000, nextApproximate: true }, now, makeT())
  assert.ok(label.startsWith('~'), label)
})

/* ------------------------------------------------ P4 audit regressions */

test('validateForm only validates web-only maxBytes in the web branch', () => {
  // Regression (P1): an invalid web `maxBytes` used to keep failing after the
  // user switched to shell, where the field is not rendered — an invisible
  // error blocked submit forever.
  const shell = makeValidForm('shell', { command: 'ls', intervalMs: '60000', maxBytes: 'not-a-number' })
  assert.deepEqual(validateForm(shell).errors, {})

  const web = makeValidForm('web', {
    url: 'https://example.com',
    intervalMs: '60000',
    maxBytes: '0',
  })
  assert.deepEqual(validateForm(web).errors, { 'trigger.maxBytes': 'validation.range' })

  const webValid = makeValidForm('web', {
    url: 'https://example.com',
    intervalMs: '60000',
    maxBytes: '4096',
  })
  assert.deepEqual(validateForm(webValid).errors, {})
})

test('task-level delayMs uses the 1s contract minimum', () => {
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '1000' }, { delayMs: '999' })).errors,
    { delayMs: 'validation.range' },
  )
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '1000' }, { delayMs: '1000' })).errors,
    {},
  )
  // The boundary is still within the 24h contract maximum.
  assert.deepEqual(
    validateForm(makeValidForm('after', { delayMs: '1000' }, { delayMs: '86400001' })).errors,
    { delayMs: 'validation.range' },
  )
})

test('name and shell command are validated with trim but submitted verbatim', () => {
  const named = buildSpec(makeForm('after', { delayMs: '1000' }, { name: '  Morning report  ' }))
  assert.equal(named.name, '  Morning report  ')

  const blank = buildSpec(makeForm('after', { delayMs: '1000' }, { name: '   ' }))
  assert.equal('name' in blank, false)

  const command = buildSpec(makeForm('shell', {
    command: '  printf "a b"  ',
    intervalMs: '60000',
  }))
  assert.equal(command.trigger.command, '  printf "a b"  ')

  // Patch keeps the same verbatim value instead of silently rewriting it.
  const patch = buildPatch(makeForm('after', { delayMs: '1000' }, { name: '  Name  ' }))
  assert.equal(patch.name, '  Name  ')
})

test('isFormDirty ignores moreOpen and clears after reverting an edit', () => {
  const initial = emptyForm({ scope: 'global' })
  assert.equal(isFormDirty(initial, initial), false)

  const expanded = { ...initial, moreOpen: true }
  assert.equal(isFormDirty(expanded, initial), false)

  const renamed = { ...initial, name: 'Morning' }
  assert.equal(isFormDirty(renamed, initial), true)
  assert.equal(isFormDirty({ ...renamed, name: initial.name }, initial), false)

  const retyped = {
    ...initial,
    trigger: { ...initial.trigger, delayMs: '15000' },
  }
  assert.equal(isFormDirty(retyped, initial), true)
  assert.equal(isFormDirty({ ...retyped, trigger: { ...initial.trigger } }, initial), false)

  const withAction = { ...initial, actions: [{ kind: 'sendPrompt', prompt: 'hi' }] }
  assert.equal(isFormDirty(withAction, initial), true)
  assert.equal(isFormDirty({ ...withAction, actions: [] }, initial), false)

  // Editing a detail-based form back to its initial value is also clean.
  const fromDetail = formFromDetail(detail())
  assert.equal(isFormDirty(fromDetail, formFromDetail(detail())), false)
  assert.equal(isFormDirty({ ...fromDetail, available: false }, fromDetail), true)
})

test('openFailureKey reports the shared open-failed notice', () => {
  assert.equal(openFailureKey(false), 'tasks.openFailed')
  assert.equal(openFailureKey(true), null)
  assert.equal(openFailureKey(undefined), null)
})
