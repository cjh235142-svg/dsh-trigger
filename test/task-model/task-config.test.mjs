import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeTaskConfig,
  validateTaskConfig,
} from '../../src/task-model/config.js';
import { StoreError } from '../../src/core/errors.js';
import { makeConfig } from './helpers.mjs';

/**
 * @param {unknown} error
 * @param {string} code
 */
function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

test('B09 config: normalizeTaskConfig 填默认值 available=true、四个可选项 null/[]', () => {
  const config = normalizeTaskConfig(makeConfig({ taskId: 't-default' }));
  assert.equal(config.taskId, 't-default');
  assert.equal(config.triggerType, 'manual');
  assert.deepEqual(config.triggerConfig, {});
  assert.deepEqual(config.triggerEvents, []);
  assert.equal(config.available, true);
  assert.equal(config.filterConfig, null);
  assert.equal(config.actionConfig, null);
  assert.equal(config.delayConfig, null);
  assert.equal(config.limitConfig, null);
  assert.equal('name' in config, false, '缺省 name 不补字段');
});

test('B09 config: normalizeTaskConfig 保留显式值并 deepFreeze', () => {
  const triggerConfig = { every: 60, nested: { list: [1, 2] } };
  const delayConfig = { seconds: 5 };
  const limitConfig = { perDay: 3 };
  const config = normalizeTaskConfig(
    makeConfig({
      taskId: 't-full',
      name: '完整任务',
      available: false,
      triggerType: 'interval',
      triggerConfig,
      triggerEvents: ['global/weather.rain', 'sys/heartbeat'],
      filterConfig: 'x > 1',
      actionConfig: 'setVar("global/y", 2)',
      delayConfig,
      limitConfig,
    }),
  );

  assert.equal(config.name, '完整任务');
  assert.equal(config.available, false);
  // JSON 往返归一化：内容相等但是新对象（不共享调用方的引用）。
  assert.deepEqual(config.triggerConfig, triggerConfig);
  assert.notEqual(config.triggerConfig, triggerConfig);
  assert.deepEqual(config.triggerEvents, ['global/weather.rain', 'sys/heartbeat']);
  assert.equal(config.filterConfig, 'x > 1');
  assert.equal(config.actionConfig, 'setVar("global/y", 2)');
  assert.deepEqual(config.delayConfig, delayConfig);
  assert.notEqual(config.delayConfig, delayConfig);
  assert.deepEqual(config.limitConfig, limitConfig);
  assert.notEqual(config.limitConfig, limitConfig);

  assert.equal(Object.isFrozen(config), true);
  assert.equal(Object.isFrozen(config.triggerConfig), true);
  assert.equal(Object.isFrozen(config.triggerConfig.nested), true);
  assert.equal(Object.isFrozen(config.triggerConfig.nested.list), true);
  assert.equal(Object.isFrozen(config.delayConfig), true);
  assert.equal(Object.isFrozen(config.limitConfig), true);
  assert.equal(Object.isFrozen(config.triggerEvents), true);
  assert.equal(Object.isFrozen(triggerConfig), false, '调用方原对象不被冻结');
  assert.throws(() => {
    config.triggerEvents.push('global/x');
  }, TypeError);
  assert.throws(() => {
    config.triggerConfig.every = 1;
  }, TypeError);
});

test('B09 config: triggerEvents 被拷贝，源数组后续修改不影响规范结构', () => {
  const events = ['global/a'];
  const config = normalizeTaskConfig(makeConfig({ taskId: 't-copy', triggerEvents: events }));
  assert.notEqual(config.triggerEvents, events);
  events.push('global/b');
  assert.deepEqual(config.triggerEvents, ['global/a']);
});

test('B09 config: 非 plain object / 未知顶层字段 → invalid-input', () => {
  const invalid = [
    null,
    undefined,
    'config',
    42,
    [],
    new (class Dirty {
      taskId = 'dirty';
    })(),
    { ...makeConfig(), unknown: true },
    { ...makeConfig(), triggerEvent: 'global/a' },
  ];
  for (const config of invalid) {
    assert.throws(() => normalizeTaskConfig(config), (error) =>
      isStoreError(error, 'invalid-input'),
    );
    assert.throws(() => validateTaskConfig(config), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 config: taskId 必填、非空字符串', () => {
  for (const taskId of [undefined, '', 42, null]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ taskId })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 config: name 可选，但存在时必须是非空字符串', () => {
  assert.equal(normalizeTaskConfig(makeConfig()).name, undefined);
  for (const name of ['', 42, null, {}, []]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ name })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 config: triggerType 必填、非空字符串', () => {
  for (const triggerType of [undefined, '', 42, null]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ triggerType })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 config: triggerConfig 必填且必须是 plain object', () => {
  for (const triggerConfig of [undefined, null, [], 'x', 1, new Date()]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ triggerConfig })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 config: triggerEvents 必填 string[]，每项可以是裸名或完整事件名', () => {
  for (const triggerEvents of [
    undefined,
    null,
    'global/a',
    {},
    ['/x'],
    ['global/a:b'],
    ['bad!'],
    ['1abc'],
    ['global/var:'],
  ]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ triggerEvents })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  // 空数组允许。
  assert.deepEqual(
    normalizeTaskConfig(makeConfig({ triggerEvents: [] })).triggerEvents,
    [],
  );
  // 裸名与带合法前缀的完整名都允许；B09 不改写名字。
  assert.deepEqual(
    normalizeTaskConfig(
      makeConfig({
        triggerEvents: ['global/a', 'sys/b', 'session-x/c', 'weather.rain', 'var:mood'],
      }),
    ).triggerEvents,
    ['global/a', 'sys/b', 'session-x/c', 'weather.rain', 'var:mood'],
  );
});

test('B09 config: B09 不补事件前缀，裸名原样保存', () => {
  const config = normalizeTaskConfig(
    makeConfig({ triggerEvents: ['weather.rain', 'var:mood'] }),
  );
  assert.deepEqual(config.triggerEvents, ['weather.rain', 'var:mood']);
});

test('B09 config: deliveryHint 只允许 boolean，且缺省不补字段', () => {
  for (const deliveryHint of [null, 0, 1, 'true', {}]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ deliveryHint })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  const config = normalizeTaskConfig(makeConfig({ deliveryHint: false }));
  assert.equal(config.deliveryHint, false);
  assert.equal('deliveryHint' in normalizeTaskConfig(makeConfig({})), false);
});

test('B09 config: available 只允许 boolean（缺省 true）', () => {
  for (const available of [null, 0, 1, 'true', {}]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ available })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  assert.equal(normalizeTaskConfig(makeConfig({ available: false })).available, false);
});

test('B09 config: filterConfig/actionConfig 只允许 string|null', () => {
  for (const value of [42, true, {}, []]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ filterConfig: value })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
    assert.throws(() => normalizeTaskConfig(makeConfig({ actionConfig: value })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  assert.equal(normalizeTaskConfig(makeConfig({ filterConfig: null })).filterConfig, null);
  assert.equal(normalizeTaskConfig(makeConfig({ actionConfig: '' })).actionConfig, '');
});

test('B09 config: delayConfig/limitConfig 只允许 plain object|null', () => {
  for (const value of [42, true, 'x', []]) {
    assert.throws(() => normalizeTaskConfig(makeConfig({ delayConfig: value })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
    assert.throws(() => normalizeTaskConfig(makeConfig({ limitConfig: value })), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  assert.equal(normalizeTaskConfig(makeConfig({ delayConfig: null })).delayConfig, null);
  assert.deepEqual(
    normalizeTaskConfig(makeConfig({ delayConfig: { s: 1 } })).delayConfig,
    { s: 1 },
  );
});

test('B09 config: validateTaskConfig 是纯校验，不填默认值、不改字段', () => {
  const config = makeConfig({ taskId: 't-validate' });
  assert.equal(validateTaskConfig(config), undefined);
  assert.equal('available' in config, false);
  assert.equal('filterConfig' in config, false);
});

test('B09 config: normalizeTaskConfig 做 JSON 往返归一化', () => {
  const config = normalizeTaskConfig(
    makeConfig({
      taskId: 't-json',
      triggerConfig: {
        at: new Date(Date.UTC(2026, 10, 21, 12)),
        dropped: undefined,
        nested: { n: 1 },
      },
      delayConfig: { at: new Date(Date.UTC(2026, 10, 21, 12)) },
    }),
  );

  assert.equal(config.triggerConfig.at, '2026-11-21T12:00:00.000Z', 'Date 按 JSON 语义转字符串');
  assert.equal('dropped' in config.triggerConfig, false, 'undefined 字段被丢弃');
  assert.equal(config.delayConfig.at, '2026-11-21T12:00:00.000Z');

  const withBigInt = makeConfig({ taskId: 't-bigint' });
  withBigInt.triggerConfig = { n: 1n };
  assert.throws(
    () => normalizeTaskConfig(withBigInt),
    (error) => error?.name === 'StoreError' && error.code === 'invalid-input',
  );
});

test('B09 config: triggerEvents 允许 <global|sid>/var:<name>，拒绝 sys/var 与坏变量名', () => {
  const ok = normalizeTaskConfig(
    makeConfig({
      taskId: 't-var-event',
      triggerEvents: ['global/var:mood', 's1/var:count', 'global/var:a.b', 'var:plain'],
    }),
  );
  assert.deepEqual(ok.triggerEvents, [
    'global/var:mood',
    's1/var:count',
    'global/var:a.b',
    'var:plain',
  ]);

  for (const bad of [
    'sys/var:x',
    'global/var:',
    'var:',
    'var:1bad',
    'global/var:1bad',
    'global/var:a..b',
    'global/var:a-b',
  ]) {
    assert.throws(
      () => normalizeTaskConfig(makeConfig({ taskId: 't-bad', triggerEvents: [bad] })),
      (error) => error?.name === 'StoreError' && error.code === 'invalid-input',
      `应拒绝 ${bad}`,
    );
  }
});

test('B09 config: 旧 random 触发类型读取时静默迁移为 periodic（破坏性变更）', () => {
  const legacy = normalizeTaskConfig(makeConfig({
    taskId: 't-legacy-random',
    triggerType: 'random',
    triggerConfig: {
      kind: 'random',
      intervalMs: 60_000,
      random: { kind: 'uniform', minMs: 1_000, maxMs: 2_000 },
    },
  }));
  assert.equal(legacy.triggerType, 'periodic');
  assert.deepEqual(legacy.triggerConfig, {
    kind: 'random',
    intervalMs: 60_000,
    random: { kind: 'uniform', minMs: 1_000, maxMs: 2_000 },
  });

  // 其他类型不受迁移影响。
  const periodic = normalizeTaskConfig(makeConfig({ taskId: 't-periodic', triggerType: 'periodic' }));
  assert.equal(periodic.triggerType, 'periodic');
});
