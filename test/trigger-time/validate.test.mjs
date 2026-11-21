import test from 'node:test';
import assert from 'node:assert/strict';

import { AtTrigger, AfterTrigger } from '../../src/trigger-time/at.js';
import { PeriodicTrigger, RandomTrigger } from '../../src/trigger-time/periodic.js';
import { CronTrigger } from '../../src/trigger-time/cron.js';
import { isInvalidConfigTriggerError } from './helpers.mjs';

const at = new AtTrigger();
const after = new AfterTrigger();
const periodic = new PeriodicTrigger();
const random = new RandomTrigger();
const cron = new CronTrigger();

/**
 * @param {import('../../src/contracts/index.js').Trigger} trigger
 * @param {unknown} config
 * @param {string} label
 */
function assertInvalid(trigger, config, label) {
  assert.throws(
    () => trigger.validateConfig(config),
    (error) => isInvalidConfigTriggerError(error),
    label,
  );
}

test('B11 §5.6: at 合法配置通过校验', () => {
  assert.doesNotThrow(() => at.validateConfig({ kind: 'at', at: '2026-01-02T03:04:05' }));
});

test('B11 §5.6: at 非法配置 → TriggerCoreError invalid-config', () => {
  const cases = [
    ['undefined', undefined],
    ['null', null],
    ['数组', []],
    ['字符串', 'at'],
    ['缺 kind', { at: '2026-01-02T03:04:05' }],
    ['kind 错', { kind: 'after', at: '2026-01-02T03:04:05' }],
    ['缺 at', { kind: 'at' }],
    ['at 非字符串', { kind: 'at', at: 123 }],
    ['at 格式错', { kind: 'at', at: '2026-01-02 03:04:05' }],
    ['at 日期不存在', { kind: 'at', at: '2026-02-30T00:00:00' }],
    ['at 带时区后缀', { kind: 'at', at: '2026-01-02T03:04:05Z' }],
    ['未知字段', { kind: 'at', at: '2026-01-02T03:04:05', delayMs: 1000 }],
  ];
  for (const [label, config] of cases) {
    assertInvalid(at, config, label);
  }
});

test('B11 §5.6: after 合法配置（delayMs 正整数）通过校验', () => {
  assert.doesNotThrow(() => after.validateConfig({ kind: 'after', delayMs: 1 }));
  assert.doesNotThrow(() => after.validateConfig({ kind: 'after', delayMs: 5000 }));
});

test('B11 §5.6: after 非法配置 → TriggerCoreError invalid-config', () => {
  const cases = [
    ['undefined', undefined],
    ['缺 kind', { delayMs: 1000 }],
    ['kind 错', { kind: 'at', delayMs: 1000 }],
    ['缺 delayMs', { kind: 'after' }],
    ['0', { kind: 'after', delayMs: 0 }],
    ['负数', { kind: 'after', delayMs: -1 }],
    ['小数', { kind: 'after', delayMs: 1.5 }],
    ['字符串', { kind: 'after', delayMs: '1000' }],
    ['NaN', { kind: 'after', delayMs: Number.NaN }],
    ['Infinity', { kind: 'after', delayMs: Number.POSITIVE_INFINITY }],
    ['未知字段', { kind: 'after', delayMs: 1000, at: '2026-01-01T00:00:00' }],
  ];
  for (const [label, config] of cases) {
    assertInvalid(after, config, label);
  }
});

test('B11 §5.6: periodic 合法配置通过校验', () => {
  assert.doesNotThrow(() => periodic.validateConfig({ kind: 'periodic', intervalMs: 1000 }));
  assert.doesNotThrow(() =>
    periodic.validateConfig({ kind: 'periodic', intervalMs: 60_000, jitterMs: 5000 }),
  );
  assert.doesNotThrow(() =>
    periodic.validateConfig({
      kind: 'periodic',
      intervalMs: 60_000,
      random: { kind: 'uniform', minMs: 1000, maxMs: 2000 },
    }),
  );
  assert.doesNotThrow(() =>
    periodic.validateConfig({
      kind: 'periodic',
      intervalMs: 60_000,
      random: { kind: 'normal', meanMs: 5000, stddevMs: 1000 },
    }),
  );
  assert.doesNotThrow(() =>
    periodic.validateConfig({
      kind: 'periodic',
      intervalMs: 60_000,
      random: { kind: 'exponential', meanMs: 5000 },
    }),
  );
});

test('B11 §5.6: periodic 非法配置 → TriggerCoreError invalid-config', () => {
  const cases = [
    ['undefined', undefined],
    ['缺 kind', { intervalMs: 1000 }],
    ['kind 错', { kind: 'at', intervalMs: 1000 }],
    ['缺 intervalMs', { kind: 'periodic' }],
    ['intervalMs 0', { kind: 'periodic', intervalMs: 0 }],
    ['intervalMs 负', { kind: 'periodic', intervalMs: -1000 }],
    ['intervalMs 小数', { kind: 'periodic', intervalMs: 1000.5 }],
    ['intervalMs 字符串', { kind: 'periodic', intervalMs: '1000' }],
    ['jitter 负', { kind: 'periodic', intervalMs: 1000, jitterMs: -1 }],
    ['jitter 小数', { kind: 'periodic', intervalMs: 1000, jitterMs: 1.5 }],
    ['jitter 超过 interval', { kind: 'periodic', intervalMs: 1000, jitterMs: 1001 }],
    ['random 非对象', { kind: 'periodic', intervalMs: 1000, random: 'uniform' }],
    ['random 缺 kind', { kind: 'periodic', intervalMs: 1000, random: { minMs: 1, maxMs: 2 } }],
    ['random kind 未知', { kind: 'periodic', intervalMs: 1000, random: { kind: 'poisson' } }],
    [
      'uniform 缺 max',
      { kind: 'periodic', intervalMs: 1000, random: { kind: 'uniform', minMs: 1 } },
    ],
    [
      'uniform min>max',
      {
        kind: 'periodic',
        intervalMs: 1000,
        random: { kind: 'uniform', minMs: 10, maxMs: 5 },
      },
    ],
    [
      'uniform min<=0',
      {
        kind: 'periodic',
        intervalMs: 1000,
        random: { kind: 'uniform', minMs: 0, maxMs: 5 },
      },
    ],
    [
      'uniform 未知字段',
      {
        kind: 'periodic',
        intervalMs: 1000,
        random: { kind: 'uniform', minMs: 1, maxMs: 5, stddevMs: 1 },
      },
    ],
    [
      'normal 缺 stddev',
      { kind: 'periodic', intervalMs: 1000, random: { kind: 'normal', meanMs: 5 } },
    ],
    [
      'normal mean<=0',
      {
        kind: 'periodic',
        intervalMs: 1000,
        random: { kind: 'normal', meanMs: 0, stddevMs: 1 },
      },
    ],
    [
      'normal stddev<0',
      {
        kind: 'periodic',
        intervalMs: 1000,
        random: { kind: 'normal', meanMs: 5, stddevMs: -1 },
      },
    ],
    [
      'exponential 缺 mean',
      { kind: 'periodic', intervalMs: 1000, random: { kind: 'exponential' } },
    ],
    [
      'exponential mean<=0',
      { kind: 'periodic', intervalMs: 1000, random: { kind: 'exponential', meanMs: 0 } },
    ],
    ['未知字段', { kind: 'periodic', intervalMs: 1000, delayMs: 1 }],
  ];
  for (const [label, config] of cases) {
    assertInvalid(periodic, config, label);
  }
});

test('B11 §5.6: random 触发类型要求 intervalMs + RandomSpec', () => {
  assert.doesNotThrow(() =>
    random.validateConfig({
      kind: 'random',
      intervalMs: 60_000,
      random: { kind: 'uniform', minMs: 1000, maxMs: 2000 },
    }),
  );

  const cases = [
    ['缺 random', { kind: 'random', intervalMs: 60_000 }],
    ['缺 intervalMs', { kind: 'random', random: { kind: 'uniform', minMs: 1, maxMs: 2 } }],
    ['kind 错', { kind: 'periodic', intervalMs: 1000, random: { kind: 'uniform', minMs: 1, maxMs: 2 } }],
    [
      'random 非法',
      { kind: 'random', intervalMs: 1000, random: { kind: 'uniform', minMs: 2, maxMs: 1 } },
    ],
    [
      '未知字段',
      { kind: 'random', intervalMs: 1000, random: { kind: 'uniform', minMs: 1, maxMs: 2 }, at: 'x' },
    ],
  ];
  for (const [label, config] of cases) {
    assertInvalid(random, config, label);
  }
});

test('B11 §5.6 / §5.4: cron 合法表达式通过校验', () => {
  const valid = [
    '* * * * *',
    '0 9 * * *',
    '*/15 9-17 1,15 * 1-5',
    '0 0 29 2 *',
    '5-10/1 * * * *',
    '0 0 * * 7',
  ];
  for (const expression of valid) {
    assert.doesNotThrow(() => cron.validateConfig({ kind: 'cron', expression }), expression);
  }
});

test('B11 §5.6 / §5.4: cron 非法配置 → TriggerCoreError invalid-config', () => {
  const expressions = [
    '',
    '   ',
    '* * * *',
    '* * * * * *',
    '@reboot',
    '? * * * *',
    '* * ? * *',
    '* * * * ?',
    '0 0 L * *',
    '0 0 * * 1#2',
    '0 0 * * 1W',
    '60 * * * *',
    '* 24 * * *',
    '* * 0 * *',
    '* * 32 * *',
    '* * * 13 *',
    '* * * * 8',
    '10-5 * * * *',
    '*/0 * * * *',
    '*/60 * * * *',
    '1-2-3 * * * *',
    '1,,2 * * * *',
    '1, * * * *',
    '5/2 * * * *',
    '*,5 * * * *',
    'a * * * *',
    '1.5 * * * *',
    '+1 * * * *',
    '-1 * * * *',
  ];
  for (const expression of expressions) {
    assertInvalid(cron, { kind: 'cron', expression }, expression);
  }

  assertInvalid(cron, undefined, 'undefined');
  assertInvalid(cron, {}, '缺 kind');
  assertInvalid(cron, { kind: 'periodic', expression: '* * * * *' }, 'kind 错');
  assertInvalid(cron, { kind: 'cron' }, '缺 expression');
  assertInvalid(cron, { kind: 'cron', expression: 42 }, 'expression 非字符串');
  assertInvalid(
    cron,
    { kind: 'cron', expression: '* * * * *', timeZone: 'UTC' },
    '未知字段',
  );
});
