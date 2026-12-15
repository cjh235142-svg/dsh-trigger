/**
 * B16 《生命周期设计》§4 / §14-2/3/4/5/8：TaskSpec → TaskConfig 语法糖翻译。
 *
 * 纯函数覆盖：不打开 scope、不建 lifecycle。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { localToEpoch } from '../../src/core/time.js'
import { translateTaskSpec } from '../../src/lifecycle/translate.js'
import { assertStoreError, localAt, makeClock, makeSpec, T0 } from './helpers.mjs'

/**
 * @param {Record<string, unknown>} spec
 * @param {Record<string, unknown>} [overrides]
 */
function translate(spec, overrides = {}) {
  return translateTaskSpec(spec, {
    sessionId: 'sess-1',
    taskId: 'task-1',
    clock: makeClock(T0),
    timeZone: 'UTC',
    ...overrides,
  })
}

test('B16 §14-1: 最小 spec 翻译成 canonical TaskConfig（默认值齐全）', () => {
  const config = translate(makeSpec())

  assert.deepEqual(config, {
    taskId: 'task-1',
    name: '测试任务',
    available: true,
    triggerType: 'at',
    triggerConfig: { kind: 'at', at: localAt(60_000) },
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
  })
})

test('B16: 动作糖接受 type 作为 kind 别名（kind 优先）', () => {
  const viaType = translate(
    makeSpec({ actions: [{ type: 'sendPrompt', prompt: 'al' }] }),
  )
  assert.equal(viaType.actionConfig, 'sendPrompt("al")')

  const both = translate(
    makeSpec({ actions: [{ kind: 'sendEvent', type: 'sendPrompt', event: 'e1' }] }),
  )
  assert.equal(both.actionConfig, 'sendEvent("e1")')
})

test('B16: sendPrompt 正文用 prompt；旧名 template 继续兼容', () => {
  const viaPrompt = translate(makeSpec({ actions: [{ kind: 'sendPrompt', prompt: 'hi' }] }))
  assert.equal(viaPrompt.actionConfig, 'sendPrompt("hi")')

  const viaLegacy = translate(makeSpec({ actions: [{ kind: 'sendPrompt', template: 'old' }] }))
  assert.equal(viaLegacy.actionConfig, 'sendPrompt("old")')

  // prompt 优先于 template
  const both = translate(
    makeSpec({ actions: [{ kind: 'sendPrompt', prompt: 'new', template: 'old' }] }),
  )
  assert.equal(both.actionConfig, 'sendPrompt("new")')
})

test('B16 §14-2: 动作糖渲染成一个 action 源码（JSON 转义 + "; " 连接）', () => {
  const config = translate(
    makeSpec({
      actions: [
        { kind: 'sendPrompt', prompt: '说 "hi"\n第二行' },
        { kind: 'sendEvent', event: 'sess-1/e1' },
        { kind: 'sentEventPool', pool: 'prompts', count: 2 },
        { kind: 'sentEventPool', pool: 'prompts' },
        { kind: 'setVar', name: 'y', expression: 'x + 1' },
        { kind: 'expression', source: 'z = 2; w = 3' },
      ],
    }),
  )

  assert.equal(
    config.actionConfig,
    'sendPrompt("说 \\"hi\\"\\n第二行"); sendEvent("sess-1/e1"); '
      + 'sentEventPool("prompts", 2); sentEventPool("prompts"); '
      + 'y = x + 1; z = 2; w = 3',
  )
})

test('B16 §4.3: setVar 糖按作用域渲染（裸名直接写、带前缀包 ${...}）', () => {
  const config = translate(
    makeSpec({
      actions: [
        { kind: 'setVar', name: 'basic', expression: '1' },
        { kind: 'setVar', name: 'sess-1/x', expression: 'x + 1' },
        { kind: 'setVar', name: 'global/y', expression: '2' },
        { kind: 'setVar', name: 'sess-2/z', expression: '3' },
      ],
    }),
  )

  assert.equal(
    config.actionConfig,
    'basic = 1; ${sess-1/x} = x + 1; ${global/y} = 2; ${sess-2/z} = 3',
  )
})

test('B16 §4.3: setVar 糖非法赋值目标 → invalid-input', async () => {
  for (const name of ['x; y', 'bad name', 'a/b/c', 'var:x', 'global/', 'sys/x; y']) {
    await assertStoreError(
      async () =>
        translate(
          makeSpec({ actions: [{ kind: 'setVar', name, expression: '1' }] }),
        ),
      'invalid-input',
    )
  }
})

test('B16 §14-2: 空 actions → null；无副作用仍可执行', () => {
  assert.equal(translate(makeSpec({ actions: [] })).actionConfig, null)
  assert.equal(translate(makeSpec({ actions: undefined })).actionConfig, null)
})

test('B16 §14-3 / §4.4: 创建期不给事件名补前缀（裸名原样保存）', () => {
  const config = translate(
    makeSpec({
      events: ['e1', 'global/e2', 'var:x', 'sess-2/e3'],
    }),
  )
  assert.deepEqual(config.triggerEvents, ['e1', 'global/e2', 'var:x', 'sess-2/e3'])
})

test('B16 §14-3 / §4.2: event 类型从 trigger.events 派生 triggerEvents（原样）', () => {
  const config = translate(
    makeSpec({
      trigger: { type: 'event', events: ['e1', 'sess-2/e2'] },
      events: ['ignored'],
    }),
  )
  assert.equal(config.triggerType, 'event')
  assert.deepEqual(config.triggerConfig, { kind: 'event', events: ['e1', 'sess-2/e2'] })
  assert.deepEqual(config.triggerEvents, ['e1', 'sess-2/e2'])
})

test('B16 §14-3 / §4.2: variable 类型派生裸 var:<name>（不补作用域）', () => {
  const config = translate(makeSpec({ trigger: { type: 'variable', name: 'mood' } }))
  assert.equal(config.triggerType, 'variable')
  assert.deepEqual(config.triggerConfig, { kind: 'variable', name: 'mood' })
  assert.deepEqual(config.triggerEvents, ['var:mood'])
})

test('B16 §14-4: keyword 类型归一化并拒绝全局任务', async () => {
  const config = translate(makeSpec({
    trigger: {
      type: 'keyword',
      keywords: [' 部署完成 ', 'DEPLOY_OK'],
      source: 'assistant',
      caseSensitive: true,
      cooldownTurns: 2,
    },
  }))
  assert.equal(config.triggerType, 'keyword')
  assert.deepEqual(config.triggerConfig, {
    kind: 'keyword',
    keywords: ['部署完成', 'DEPLOY_OK'],
    source: 'assistant',
    caseSensitive: true,
    cooldownTurns: 2,
  })
  assert.deepEqual(config.triggerEvents, [])

  await assertStoreError(
    async () => translate(makeSpec({
      trigger: { type: 'keyword', keywords: ['x'] },
    }), { sessionId: null }),
    'invalid-input',
  )
})

test('B16 §14-4: 9 种 trigger 翻译成对应 triggerConfig', () => {
  const at = localAt(120_000)
  const cases = [
    [{ type: 'at', at }, 'at', { kind: 'at', at }],
    [{ type: 'after', delayMs: 5_000 }, 'after', { kind: 'after', delayMs: 5_000 }],
    [
      { type: 'periodic', intervalMs: 60_000, jitterMs: 1_000 },
      'periodic',
      { kind: 'periodic', intervalMs: 60_000, jitterMs: 1_000 },
    ],
    [
      {
        type: 'periodic',
        intervalMs: 60_000,
        random: { kind: 'uniform', minMs: 1_000, maxMs: 2_000 },
      },
      'periodic',
      {
        kind: 'periodic',
        intervalMs: 60_000,
        random: { kind: 'uniform', minMs: 1_000, maxMs: 2_000 },
      },
    ],
    [{ type: 'cron', expression: '0 9 * * *' }, 'cron', { kind: 'cron', expression: '0 9 * * *' }],
    [
      { type: 'keyword', keywords: ['部署完成'], source: 'both', caseSensitive: false },
      'keyword',
      {
        kind: 'keyword',
        keywords: ['部署完成'],
        source: 'both',
        caseSensitive: false,
        cooldownTurns: null,
      },
    ],
    [
      {
        type: 'shell',
        command: 'uptime',
        cwd: '/tmp',
        intervalMs: 30_000,
        timeoutMs: 5_000,
        condition: 'exitCode == 0',
        once: true,
        burst: { intervalMs: 5_000, windowMs: 60_000 },
      },
      'shell',
      {
        kind: 'shell',
        command: 'uptime',
        cwd: '/tmp',
        intervalMs: 30_000,
        timeoutMs: 5_000,
        condition: 'exitCode == 0',
        once: true,
        burst: { intervalMs: 5_000, windowMs: 60_000 },
      },
    ],
    [
      {
        type: 'web',
        url: 'https://example.com/health',
        intervalMs: 60_000,
        timeoutMs: 3_000,
        maxBytes: 4096,
        once: false,
      },
      'web',
      {
        kind: 'web',
        url: 'https://example.com/health',
        intervalMs: 60_000,
        timeoutMs: 3_000,
        maxBytes: 4096,
        once: false,
      },
    ],
  ]

  for (const [trigger, type, expected] of cases) {
    const config = translate(makeSpec({ trigger }))
    assert.equal(config.triggerType, type)
    assert.deepEqual(config.triggerConfig, expected, `triggerType=${type}`)
  }
})

test('B16 §4.2: trigger 未知字段严格拒绝（不静默丢弃）→ invalid-config', async () => {
  await assertStoreError(
    async () =>
      translate(makeSpec({ trigger: { type: 'cron', expression: '* * * * *', bogus: 1 } })),
    'invalid-config',
  )
  await assertStoreError(
    async () =>
      translate(makeSpec({ trigger: { type: 'at', at: localAt(60_000), intervalMs: 1 } })),
    'invalid-config',
  )
  await assertStoreError(
    async () =>
      translate(makeSpec({ trigger: { type: 'event', events: ['e1'], name: 'x' } })),
    'invalid-config',
  )
})

test('B16 §14-4: 未知 trigger.type → invalid-config（零副作用）', async () => {
  await assertStoreError(
    async () => translate(makeSpec({ trigger: { type: 'bogus' } })),
    'invalid-config',
  )
})

test('B16 §14-5: relativeMs 用 clock + timeZone 换算成本地 wall-clock', () => {
  const utc = translate(makeSpec({ trigger: { type: 'at', relativeMs: 90_000 } }))
  assert.deepEqual(utc.triggerConfig, { kind: 'at', at: '2026-01-01T00:01:30' })

  const shanghai = translate(makeSpec({ trigger: { type: 'at', relativeMs: 3_600_000 } }), {
    timeZone: 'Asia/Shanghai',
  })
  // 2026-01-01T00:00:00Z = 上海 08:00；+1h = 09:00。
  assert.deepEqual(shanghai.triggerConfig, { kind: 'at', at: '2026-01-01T09:00:00' })
})

test('B16 §4.6: relativeMs 从 now 起算并向上取整到整秒（now 带毫秒尾数）', () => {
  const now = T0 + 250
  const config = translate(makeSpec({ trigger: { type: 'at', relativeMs: 200 } }), {
    clock: makeClock(now),
  })
  const at = config.triggerConfig.at
  assert.equal(at, '2026-01-01T00:00:01')
  assert.ok(localToEpoch(at, 'UTC') > now, 'at 必须严格晚于 now')
})

test('B16 §4.6: 非法时区在 translate 里统一包 invalid-input', async () => {
  await assertStoreError(
    async () =>
      translate(makeSpec({ trigger: { type: 'at', relativeMs: 1_000 } }), {
        timeZone: 'Not/AZone',
      }),
    'invalid-input',
  )
  await assertStoreError(
    async () =>
      translate(makeSpec({ trigger: { type: 'at', at: localAt(60_000) } }), {
        timeZone: 'Not/AZone',
      }),
    'invalid-input',
  )
})

test('B16 §14-5: 显式 at 已过去 / DST 不存在 → invalid-input', async () => {
  const past = await assertStoreError(
    async () => translate(makeSpec({ trigger: { type: 'at', at: '2025-12-31T23:59:59' } })),
    'invalid-input',
  )
  // 报错带当前本地时间，模型/用户可以直接重算；并提示 relativeMs 这个相对时间写法。
  assert.match(past.message, /当前本地时间 \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
  assert.match(past.message, /relative/)
  await assertStoreError(
    async () =>
      translate(makeSpec({ trigger: { type: 'at', at: '2026-03-08T02:30:00' } }), {
        timeZone: 'America/New_York',
      }),
    'invalid-input',
  )
  await assertStoreError(
    async () => translate(makeSpec({ trigger: { type: 'at', at: 'not-a-time' } })),
    'invalid-input',
  )
})

test('B16: at 支持时区后缀/空格/省略字段/unix 秒，统一存 canonical 本地时间', () => {
  const NOW_TS = localToEpoch('2026-12-11T14:00:00', 'UTC')
  const base = { clock: makeClock(NOW_TS), timeZone: 'UTC' }
  const cases = [
    ['2026-12-12T18:00:00', '2026-12-12T18:00:00'],
    ['2026-12-12 18:00', '2026-12-12T18:00:00'],
    ['2026-12-12', '2026-12-12T00:00:00'],
    ['2026-12-12T18:00:00+08:00', '2026-12-12T10:00:00'],
    ['2026-12-12T18:00:00Z', '2026-12-12T18:00:00'],
  ]
  for (const [input, expected] of cases) {
    const config = translate(makeSpec({ trigger: { type: 'at', at: input } }), base)
    assert.equal(config.triggerConfig.at, expected, input)
  }
  // unix 秒
  const config = translate(makeSpec({ trigger: { type: 'at', at: 1_797_000_000 } }), base)
  assert.equal(config.triggerConfig.at, '2026-12-11T14:40:00')
})

test('B16: relative 数字默认秒、字符串支持单位；旧 relativeMs 兼容', () => {
  const NOW_TS = localToEpoch('2026-12-11T14:00:00', 'UTC')
  const base = { clock: makeClock(NOW_TS), timeZone: 'UTC' }
  assert.equal(
    translate(makeSpec({ trigger: { type: 'at', relative: 1800 } }), base).triggerConfig.at,
    '2026-12-11T14:30:00',
  )
  assert.equal(
    translate(makeSpec({ trigger: { type: 'at', relative: '30m' } }), base).triggerConfig.at,
    '2026-12-11T14:30:00',
  )
  assert.equal(
    translate(makeSpec({ trigger: { type: 'at', relative: '1h30m' } }), base).triggerConfig.at,
    '2026-12-11T15:30:00',
  )
  assert.equal(
    translate(makeSpec({ trigger: { type: 'at', relativeMs: 1_500 } }), base).triggerConfig.at,
    '2026-12-11T14:00:02',
  )
})

test('B16 §14-5: relativeMs/at 二选一且 relativeMs 必须正整数', async () => {
  await assertStoreError(
    async () => translate(makeSpec({ trigger: { type: 'at' } })),
    'invalid-input',
  )
  await assertStoreError(
    async () =>
      translate(
        makeSpec({ trigger: { type: 'at', at: localAt(60_000), relativeMs: 60_000 } }),
      ),
    'invalid-input',
  )
  for (const relativeMs of [0, -1, 1.5, '60000']) {
    await assertStoreError(
      async () => translate(makeSpec({ trigger: { type: 'at', relativeMs } })),
      'invalid-input',
    )
  }
})

test('B16 §14-6/§4.5: delayMs / maxPerDay / maxTotal 走 B15 规范化（含 clamp）', () => {
  const delayed = translate(makeSpec({ delayMs: 500 }))
  assert.deepEqual(delayed.delayConfig, { delayMs: 1_000 })

  const clamped = translate(makeSpec({ delayMs: 999_999_999 }))
  assert.deepEqual(clamped.delayConfig, { delayMs: 86_400_000 })

  const limited = translate(makeSpec({ maxPerDay: 3 }))
  assert.deepEqual(limited.limitConfig, { maxPerDay: 3 })

  const both = translate(makeSpec({ maxPerDay: 2, maxTotal: 5 }))
  assert.deepEqual(both.limitConfig, { maxPerDay: 2, maxTotal: 5 })

  assert.equal(translate(makeSpec()).delayConfig, null)
  assert.equal(translate(makeSpec()).limitConfig, null)
})

test('B16 §10: 非法 delay/limit → invalid-config', async () => {
  await assertStoreError(async () => translate(makeSpec({ delayMs: 0 })), 'invalid-config')
  await assertStoreError(async () => translate(makeSpec({ delayMs: 'soon' })), 'invalid-config')
  await assertStoreError(async () => translate(makeSpec({ maxPerDay: 0 })), 'invalid-config')
  await assertStoreError(async () => translate(makeSpec({ maxTotal: 1.5 })), 'invalid-config')
})

test('B16 §14-8: 全局任务含 sendPrompt 糖 → 创建期 invalid-input', async () => {
  const error = await assertStoreError(
    async () =>
      translate(
        makeSpec({ actions: [{ kind: 'sendPrompt', prompt: 'hi' }] }),
        { sessionId: null },
      ),
    'invalid-input',
  )
  assert.match(error.message, /sendPrompt/)
})

test('B16 §4: 非法 TaskSpec 形状/未知字段/未知动作糖 → invalid-input', async () => {
  await assertStoreError(async () => translate(null), 'invalid-input')
  await assertStoreError(async () => translate(makeSpec({ bogus: 1 })), 'invalid-input')
  await assertStoreError(async () => translate(makeSpec({ trigger: null })), 'invalid-input')
  await assertStoreError(
    async () => translate(makeSpec({ actions: [{ kind: 'teleport' }] })),
    'invalid-input',
  )
  await assertStoreError(
    async () => translate(makeSpec({ actions: [{ kind: 'sendPrompt' }] })),
    'invalid-input',
  )
  await assertStoreError(
    async () => translate(makeSpec({ actions: [{ kind: 'sentEventPool', pool: 'p', count: 1.5 }] })),
    'invalid-input',
  )
  await assertStoreError(async () => translate(makeSpec({ events: ['bad/name/extra'] })), 'invalid-input')
  await assertStoreError(
    async () => translate(makeSpec({ trigger: { type: 'variable', name: 'bad name' } })),
    'invalid-input',
  )
  await assertStoreError(
    async () => translate(makeSpec({ trigger: { type: 'event', events: ['bad name'] } })),
    'invalid-input',
  )
})

test('B16 事件名报错带字符集/作用域示例（模型可直接改对）', async () => {
  const error = await assertStoreError(
    async () => translate(makeSpec({ trigger: { type: 'event', events: ['deploy-done'] } })),
    'invalid-input',
  )
  assert.match(error.message, /deploy-done/)
  assert.match(error.message, /不能含 "-"/)
  assert.match(error.message, /deploy_done/)
  assert.match(error.message, /global\//)
})

test('B16 §4.1: deliveryHint 原样翻译；非法类型/缺省语义', () => {
  assert.equal(translate(makeSpec({ deliveryHint: false })).deliveryHint, false)
  assert.equal(translate(makeSpec({ deliveryHint: true })).deliveryHint, true)
  assert.equal('deliveryHint' in translate(makeSpec()), false)
  assert.throws(
    () => translate(makeSpec({ deliveryHint: 'no' })),
    (error) => error.name === 'StoreError' && error.code === 'invalid-input',
  )
})

test('B16 §4.1: filter 原样保存；name/available 缺省语义', () => {
  const config = translate(
    makeSpec({ name: undefined, available: false, filter: 'x > 1' }),
  )
  assert.equal(config.filterConfig, 'x > 1')
  assert.equal(config.available, false)
  assert.equal(Object.hasOwn(config, 'name'), false)
})
