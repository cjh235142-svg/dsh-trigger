/**
 * P4 frontend ↔ Host TaskSpec contract test.
 *
 * The frontend form model is only useful if the Host's own translator accepts
 * exactly what it builds. This file imports the backend *pure* functions
 * (`src/lifecycle/translate.js`, `src/tools/task-spec.js`) and feeds them the
 * `buildSpec` output for all nine trigger types, then checks the
 * `buildPatch → applyPatch → specFromTask` loop. Backend code is not modified.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { translateTaskSpec } from '../../src/lifecycle/translate.js'
import { applyPatch, assertPatch, specFromTask } from '../../src/tools/task-spec.js'
import { buildPatch, buildSpec, emptyForm } from '../../src/client/tasks/model.js'

const SESSION_ID = 'sess-p4-contract'
const TASK_ID = 'task-p4-contract'
const NOW = Date.parse('2026-01-01T00:00:00.000Z')
const OPTIONS = Object.freeze({
  sessionId: SESSION_ID,
  taskId: TASK_ID,
  clock: { now: () => NOW },
  timeZone: 'UTC',
})

/**
 * A full form state (same shape `TaskForm` keeps) for one trigger type.
 *
 * @param {string} triggerType
 * @param {Record<string, any>} [trigger]
 * @param {Record<string, any>} [overrides]
 * @returns {Record<string, any>}
 */
function makeForm(triggerType, trigger = {}, overrides = {}) {
  const form = emptyForm({ scope: 'session', sessionId: SESSION_ID })
  return {
    ...form,
    triggerType,
    trigger: { ...form.trigger, ...trigger },
    ...overrides,
  }
}

/** @type {Array<{ name: string, form: Record<string, any>, check: (config: Record<string, any>) => void }>} */
const CASES = [
  {
    name: 'at (absolute local wall-clock)',
    form: makeForm('at', { at: '2099-12-01T09:30:00' }, { atMode: 'absolute' }),
    check(config) {
      assert.equal(config.triggerType, 'at')
      assert.deepEqual(config.triggerConfig, { kind: 'at', at: '2099-12-01T09:30:00' })
    },
  },
  {
    name: 'at (relative milliseconds)',
    form: makeForm('at', { relativeMs: '1500' }, { atMode: 'relative' }),
    check(config) {
      assert.equal(config.triggerType, 'at')
      // B16 rounds now+relativeMs up to the next whole second.
      assert.deepEqual(config.triggerConfig, { kind: 'at', at: '2026-01-01T00:00:02' })
    },
  },
  {
    name: 'after',
    form: makeForm('after', { delayMs: '5000' }),
    check(config) {
      assert.equal(config.triggerType, 'after')
      assert.deepEqual(config.triggerConfig, { kind: 'after', delayMs: 5000 })
      // No task-level delay was set on this form.
      assert.equal(config.delayConfig, null)
    },
  },
  {
    name: 'periodic (with optional random)',
    form: makeForm('periodic', {
      intervalMs: '60000',
      jitterMs: '5000',
      randomKind: 'uniform',
      randomMinMs: '1000',
      randomMaxMs: '2000',
    }),
    check(config) {
      assert.equal(config.triggerType, 'periodic')
      assert.deepEqual(config.triggerConfig, {
        kind: 'periodic',
        intervalMs: 60000,
        jitterMs: 5000,
        random: { kind: 'uniform', minMs: 1000, maxMs: 2000 },
      })
    },
  },
  {
    name: 'random',
    form: makeForm('random', {
      intervalMs: '90000',
      randomKind: 'normal',
      randomMeanMs: '60000',
      randomStddevMs: '5000',
    }),
    check(config) {
      assert.equal(config.triggerType, 'random')
      assert.deepEqual(config.triggerConfig, {
        kind: 'random',
        intervalMs: 90000,
        random: { kind: 'normal', meanMs: 60000, stddevMs: 5000 },
      })
    },
  },
  {
    name: 'cron',
    form: makeForm('cron', { expression: '0 9 * * *' }),
    check(config) {
      assert.equal(config.triggerType, 'cron')
      assert.deepEqual(config.triggerConfig, { kind: 'cron', expression: '0 9 * * *' })
    },
  },
  {
    name: 'event',
    form: makeForm('event', { eventsText: 'evt.one\nevt.two' }),
    check(config) {
      assert.equal(config.triggerType, 'event')
      assert.deepEqual(config.triggerConfig, { kind: 'event', events: ['evt.one', 'evt.two'] })
      assert.deepEqual(config.triggerEvents, ['evt.one', 'evt.two'])
    },
  },
  {
    name: 'variable',
    form: makeForm('variable', { name: 'flag' }),
    check(config) {
      assert.equal(config.triggerType, 'variable')
      assert.deepEqual(config.triggerConfig, { kind: 'variable', name: 'flag' })
      // A bare variable name is scoped at index time, not at creation.
      assert.deepEqual(config.triggerEvents, ['var:flag'])
    },
  },
  {
    name: 'shell probe',
    form: makeForm('shell', {
      command: 'echo "hi there"',
      cwd: '/tmp',
      intervalMs: '60000',
      timeoutMs: '5000',
      condition: 'probe.ok',
      once: true,
      burstEnabled: true,
      burstIntervalMs: '1000',
      burstWindowMs: '5000',
    }),
    check(config) {
      assert.equal(config.triggerType, 'shell')
      assert.deepEqual(config.triggerConfig, {
        kind: 'shell',
        command: 'echo "hi there"',
        cwd: '/tmp',
        intervalMs: 60000,
        timeoutMs: 5000,
        condition: 'probe.ok',
        once: true,
        burst: { intervalMs: 1000, windowMs: 5000 },
      })
    },
  },
  {
    name: 'web probe',
    form: makeForm('web', {
      url: 'https://example.com/health',
      intervalMs: '120000',
      timeoutMs: '3000',
      maxBytes: '4096',
      condition: 'status == 200',
      once: true,
      burstEnabled: true,
      burstIntervalMs: '2000',
      burstWindowMs: '8000',
    }),
    check(config) {
      assert.equal(config.triggerType, 'web')
      assert.deepEqual(config.triggerConfig, {
        kind: 'web',
        url: 'https://example.com/health',
        intervalMs: 120000,
        timeoutMs: 3000,
        maxBytes: 4096,
        condition: 'status == 200',
        once: true,
        burst: { intervalMs: 2000, windowMs: 8000 },
      })
    },
  },
]

test('frontend buildSpec is accepted by the Host translator for all nine trigger types', () => {
  // 10 cases: `at` is covered in both absolute and relative form.
  assert.equal(new Set(CASES.map((entry) => entry.form.triggerType)).size, 9)
  for (const entry of CASES) {
    const spec = buildSpec(entry.form)
    let config
    try {
      config = translateTaskSpec(spec, OPTIONS)
    } catch (error) {
      assert.fail(`${entry.name}: Host translator rejected buildSpec: ${error.message}`)
    }
    entry.check(config)
  }
})

test('buildPatch → applyPatch → specFromTask round-trips through the Host translator', () => {
  for (const entry of CASES) {
    const config = translateTaskSpec(buildSpec(entry.form), OPTIONS)
    const base = specFromTask({ config })
    // The Host's update path validates the patch field allowlist first.
    const patch = assertPatch(buildPatch(entry.form))
    const replayed = translateTaskSpec(applyPatch(base, patch), OPTIONS)
    assert.deepEqual(replayed, config, `${entry.name} must round-trip unchanged`)
  }
})

test('action sugar translates to one Host expression and reads back as source', () => {
  const form = makeForm('after', { delayMs: '5000' }, {
    actions: [
      { kind: 'sendPrompt', template: 'hi "there"' },
      { kind: 'sendEvent', event: 'evt.done' },
      { kind: 'sentEventPool', pool: 'pool-a', count: '2' },
      { kind: 'setVar', name: 'flag', expression: '1 + 1' },
      { kind: 'expression', source: 'sendEvent("raw")' },
    ],
  })
  const config = translateTaskSpec(buildSpec(form), OPTIONS)
  assert.equal(
    config.actionConfig,
    'sendPrompt("hi \\"there\\""); sendEvent("evt.done"); sentEventPool("pool-a", 2); flag = 1 + 1; sendEvent("raw")',
  )

  // The contract is read-no-sugar-reversal: the read side is one expression.
  const base = specFromTask({ config })
  assert.deepEqual(base.actions, [{ kind: 'expression', source: config.actionConfig }])
  const replayed = translateTaskSpec(applyPatch(base, buildPatch(form)), OPTIONS)
  assert.equal(replayed.actionConfig, config.actionConfig)
})

test('patch nulls clear delay/filter/limits in the translated config', () => {
  const form = makeForm('after', { delayMs: '1000' }, {
    filter: '',
    delayMs: '',
    maxPerDay: '',
    maxTotal: '',
  })
  assert.equal(buildPatch(form).delayMs, null)

  const base = {
    trigger: { type: 'after', delayMs: 5000 },
    events: [],
    filter: 'true',
    actions: [],
    delayMs: 10000,
    maxPerDay: 2,
    maxTotal: 5,
    available: true,
  }
  const merged = applyPatch(base, buildPatch(form))
  const config = translateTaskSpec(merged, OPTIONS)
  assert.equal(config.delayConfig, null)
  assert.equal(config.limitConfig, null)
  assert.equal(config.filterConfig, null)
})

test('verbatim name and shell command survive the Host translator unchanged', () => {
  const named = makeForm('after', { delayMs: '1000' }, { name: '  Morning report  ' })
  assert.equal(translateTaskSpec(buildSpec(named), OPTIONS).name, '  Morning report  ')

  const shell = makeForm('shell', {
    command: '  printf "a b"  ',
    intervalMs: '60000',
  })
  assert.equal(translateTaskSpec(buildSpec(shell), OPTIONS).triggerConfig.command, '  printf "a b"  ')
})
