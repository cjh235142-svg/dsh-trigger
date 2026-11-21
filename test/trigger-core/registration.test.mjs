import test from 'node:test';
import assert from 'node:assert/strict';

import { createTriggerManager } from '../../src/trigger-core/index.js';
import { TriggerCoreError } from '../../src/trigger-core/errors.js';
import {
  isTriggerCoreError,
  makeClock,
  makeManager,
  makeSendTrigger,
  makeTaskStorage,
  makeTimer,
  makeTrigger,
} from './helpers.mjs';

const ALL_TYPES = ['at', 'after', 'periodic', 'random', 'cron', 'event', 'variable', 'shell', 'web'];

/**
 * @param {object} [overrides]
 */
function makeOptions(overrides = {}) {
  return {
    timer: makeTimer(),
    taskStorage: makeTaskStorage(),
    clock: makeClock(),
    sendTrigger: makeSendTrigger(),
    random: () => 0.5,
    timeZone: 'Asia/Shanghai',
    ...overrides,
  };
}

test('B10 §10-10: 8+1 种内置类型均可注册，并按 triggerType 查回；未注册返回 undefined', () => {
  const { manager } = makeManager();
  const byType = new Map(ALL_TYPES.map((type) => [type, makeTrigger({ types: [type] })]));

  for (const [type, trigger] of byType) {
    manager.register(trigger);
    assert.equal(trigger.calls.getSupportTriggerType.length, 1);
  }

  for (const [type, trigger] of byType) {
    assert.equal(manager.getTriggerType(type), trigger, `${type} 应查回注册的 trigger`);
  }
  assert.equal(manager.getTriggerType('unknown'), undefined);
  assert.equal(manager.getTriggerType(''), undefined);
  assert.equal(manager.getTriggerType(undefined), undefined);
});

test('B10 §10-1: 一个 trigger 可声明多种类型；重复类型跨 trigger 抛 invalid-input 且不覆盖旧映射', () => {
  const { manager } = makeManager();
  const first = makeTrigger({ types: ['at', 'after'] });
  const second = makeTrigger({ types: ['after', 'periodic'] });

  manager.register(first);
  assert.throws(
    () => manager.register(second),
    (error) => isTriggerCoreError(error, 'invalid-input'),
  );

  assert.equal(manager.getTriggerType('at'), first);
  assert.equal(manager.getTriggerType('after'), first, '冲突时不能覆盖已注册类型');
  assert.equal(manager.getTriggerType('periodic'), undefined);
  assert.equal(second.calls.getSupportTriggerType.length, 1);
});

test('B10 §10-1: trigger 自己返回重复类型 → invalid-input，且不部分注册', () => {
  const { manager } = makeManager();
  const trigger = makeTrigger({ types: ['at', 'at'] });

  assert.throws(
    () => manager.register(trigger),
    (error) => isTriggerCoreError(error, 'invalid-input'),
  );
  assert.equal(manager.getTriggerType('at'), undefined);
});

test('B10 §10-1: 注册原子性——新 trigger 与已注册类型冲突时，其它新类型也不能落地', () => {
  const { manager } = makeManager();
  manager.register(makeTrigger({ types: ['at'] }));
  const conflicting = makeTrigger({ types: ['cron', 'at'] });

  assert.throws(
    () => manager.register(conflicting),
    (error) => isTriggerCoreError(error, 'invalid-input'),
  );
  assert.equal(manager.getTriggerType('cron'), undefined, '冲突时不能部分注册');
});

test('B10 §10-1: getSupportTriggerType 返回值非法 → invalid-input', () => {
  const { manager } = makeManager();
  const badReturns = [
    ['undefined', undefined],
    ['null', null],
    ['字符串', 'at'],
    ['空数组', []],
    ['空字符串元素', ['']],
    ['null 元素', [null]],
    ['数字元素', [42]],
    ['混合非法元素', ['at', 42]],
    ['类数组对象', { 0: 'at', length: 1 }],
    ['嵌套数组', [['at']]],
  ];

  for (const [label, value] of badReturns) {
    const trigger = {
      getSupportTriggerType: () => value,
      validateConfig() {},
      listen() {},
      remove() {},
    };
    assert.throws(
      () => manager.register(trigger),
      (error) => isTriggerCoreError(error, 'invalid-input'),
      label,
    );
  }
  assert.equal(manager.getTriggerType('at'), undefined);
});

test('B10 §10-1: getSupportTriggerType 自身抛错 → invalid-input（装配期直接失败）', () => {
  const { manager } = makeManager();
  const trigger = {
    getSupportTriggerType() {
      throw new Error('types boom');
    },
    validateConfig() {},
    listen() {},
    remove() {},
  };

  assert.throws(
    () => manager.register(trigger),
    (error) => isTriggerCoreError(error, 'invalid-input'),
  );
});

test('B10 §10-1: register 参数非法 → invalid-input', () => {
  const { manager } = makeManager();
  const badTriggers = [
    ['undefined', undefined],
    ['null', null],
    ['数字', 42],
    ['字符串', 'at'],
    ['数组', []],
    ['空对象', {}],
    ['getSupportTriggerType 非函数', { getSupportTriggerType: 'at' }],
  ];

  for (const [label, trigger] of badTriggers) {
    assert.throws(
      () => manager.register(trigger),
      (error) => isTriggerCoreError(error, 'invalid-input'),
      label,
    );
  }
  assert.equal(manager.getTriggerType('at'), undefined);
});

test('B10 §10-1: close 后 register 抛 invalid-input，registry 保持清空；重复 close 安全', () => {
  const { manager } = makeManager();
  manager.register(makeTrigger({ types: ['at'] }));
  manager.close();

  assert.equal(manager.getTriggerType('at'), undefined);
  assert.throws(
    () => manager.register(makeTrigger({ types: ['at'] })),
    (error) => isTriggerCoreError(error, 'invalid-input'),
  );
  assert.doesNotThrow(() => manager.close());
  assert.equal(manager.getTriggerType('at'), undefined);
});

test('B10 §10-10: createTriggerManager 依赖非法 → TriggerCoreError invalid-input', () => {
  const cases = [
    ['无参数', undefined],
    ['null', null],
    ['数字', 42],
    ['数组', []],
    ['空对象', {}],
    ['timer 缺 insert', makeOptions({ timer: { delete() {}, hasTask() {} } })],
    ['timer 缺 delete', makeOptions({ timer: { insert() {}, hasTask() {} } })],
    ['timer 缺 hasTask', makeOptions({ timer: { insert() {}, delete() {} } })],
    [
      'taskStorage 缺 getTaskById',
      makeOptions({ taskStorage: { getTaskIterator() {}, listSessions: () => [] } }),
    ],
    [
      'taskStorage 缺 getTaskIterator',
      makeOptions({ taskStorage: { getTaskById() {}, listSessions: () => [] } }),
    ],
    [
      'taskStorage 缺 listSessions',
      makeOptions({ taskStorage: { getTaskById() {}, getTaskIterator() {} } }),
    ],
    ['clock 缺 now', makeOptions({ clock: { setTimeout() {}, clearTimeout() {} } })],
    ['sendTrigger 非函数', makeOptions({ sendTrigger: 'send' })],
    ['random 非函数', makeOptions({ random: 0.5 })],
    ['logger 非对象', makeOptions({ logger: 'log' })],
  ];

  for (const [label, options] of cases) {
    assert.throws(
      () => createTriggerManager(options),
      (error) => error instanceof TriggerCoreError && error.code === 'invalid-input',
      label,
    );
  }
});
