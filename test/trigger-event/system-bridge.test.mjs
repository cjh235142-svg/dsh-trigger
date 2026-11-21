import test from 'node:test';
import assert from 'node:assert/strict';

import { createSystemEventBridge } from '../../src/trigger-event/system-bridge.js';
import {
  isTriggerError,
  makeClock,
  makeLogger,
  makeSendTrigger,
} from './helpers.mjs';

const START = 1_700_000_000_000;

/**
 * @param {{
 *   map?: unknown,
 *   clock?: object,
 *   logger?: object,
 *   sendTrigger?: Function,
 * }} [deps]
 */
function makeBridge(deps = {}) {
  const log = deps.logger === undefined ? makeLogger() : { logger: deps.logger };
  const clock = deps.clock ?? makeClock(START);
  const sendTrigger = deps.sendTrigger ?? makeSendTrigger();
  const bridge = createSystemEventBridge({
    clock,
    logger: log.logger,
    sendTrigger,
    ...(deps.map === undefined ? {} : { map: deps.map }),
  });
  return { bridge, clock, sendTrigger, log };
}

/**
 * 默认映射下的期望消息（sys/ 事件、无 taskId、非单发）。
 *
 * @param {string} eventName
 * @param {number} [triggerUtcTime]
 */
function expectedMessage(eventName, triggerUtcTime = START) {
  return {
    opt: 'trigger',
    eventName,
    sessionId: null,
    taskVersion: null,
    triggerUtcTime,
    isSingleTask: false,
    isDelayWake: false,
  };
}

test('B12 §10-16/17: 默认映射恒等 + 小写化，并直接投递完整消息', () => {
  const { bridge, sendTrigger } = makeBridge();

  assert.deepEqual(bridge.notify('session.created'), expectedMessage('sys/session.created'));
  assert.equal(sendTrigger.messages.length, 1);
  assert.deepEqual(sendTrigger.messages[0], expectedMessage('sys/session.created'));
});

test('B12 §10-16: 事件名大小写规范化——宿主名与映射结果都转小写', () => {
  const { bridge, sendTrigger } = makeBridge();

  bridge.notify('Session.Created');
  bridge.notify('TASK.Spawned');

  assert.deepEqual(
    sendTrigger.messages.map((message) => message.eventName),
    ['sys/session.created', 'sys/task.spawned'],
  );
});

test('B12 §10-16: 对象 map 改写事件名；未命中键时回退默认恒等 + 小写化', () => {
  const { bridge, sendTrigger } = makeBridge({
    map: { 'session.created': 'session.started', 'task.created': 'Task.Spawned' },
  });

  bridge.notify('session.created');
  bridge.notify('task.created');
  bridge.notify('Other.Event');

  assert.deepEqual(
    sendTrigger.messages.map((message) => message.eventName),
    ['sys/session.started', 'sys/task.spawned', 'sys/other.event'],
  );
});

test('B12 §10-16: 函数 map 收到宿主事件名与 payload，返回映射名', () => {
  const seen = [];
  const { bridge, sendTrigger } = makeBridge({
    map: (hostName, payload) => {
      seen.push([hostName, payload]);
      return `host.${hostName}`;
    },
  });

  const payload = { id: 's1' };
  bridge.notify('message.received', payload);

  assert.deepEqual(seen, [['message.received', payload]]);
  assert.equal(sendTrigger.messages.length, 1);
  assert.equal(sendTrigger.messages[0].eventName, 'sys/host.message.received');
  assert.equal('payload' in sendTrigger.messages[0], false, 'payload 不进触发消息');
});

test('B12 §6.3: map 返回已带 sys/ 前缀时原样使用，不重复加前缀', () => {
  const { bridge, sendTrigger } = makeBridge({
    map: {
      a: 'sys/already.prefixed',
      b: 'sys/Already.Prefixed',
    },
  });

  bridge.notify('a');
  bridge.notify('b');

  assert.deepEqual(
    sendTrigger.messages.map((message) => message.eventName),
    ['sys/already.prefixed', 'sys/already.prefixed'],
  );
});

test('B12 §10-16: 直接投递——无监听者（无任何 taskStorage 依赖）也调用 sendTrigger', () => {
  const { bridge, sendTrigger } = makeBridge();
  // 桥的构造接口里根本没有 taskStorage/findTaskByEvent，说明不查监听者。
  assert.equal(Object.keys(bridge).length, 1);
  assert.deepEqual(Object.keys(bridge), ['notify']);

  bridge.notify('nobody.listens');
  assert.equal(sendTrigger.messages.length, 1);
});

test('B12 §10-16: 非法宿主事件名 → warn 后丢弃，不抛也不投递', () => {
  for (const name of [null, undefined, '', '   ', 42, {}, ['x']]) {
    const { bridge, sendTrigger, log } = makeBridge();
    assert.doesNotThrow(() => bridge.notify(name));
    assert.equal(sendTrigger.messages.length, 0);
    assert.ok(log.warnings().length >= 1, `${String(name)} 应记录 warn`);
  }
});

test('B12 §10-16: 非法映射结果 → warn 后丢弃（斜杠/大写非法字符/空段/数字开头/连字符/空格）', () => {
  const invalid = [
    'Bad/Name',
    'global/x',
    'a..b',
    'a.',
    '.a',
    '1abc',
    'a-b',
    'a b',
    'sys/',
    'sys/1abc',
    'sys/a..b',
    'sys/a-b',
  ];

  for (const mapped of invalid) {
    const { bridge, sendTrigger, log } = makeBridge({ map: () => mapped });
    assert.doesNotThrow(() => bridge.notify('host.event'));
    assert.equal(sendTrigger.messages.length, 0, `${mapped} 不应投递`);
    assert.ok(log.warnings().length >= 1, `${mapped} 应记录 warn`);
  }
});

test('B12 §10-16: sendTrigger 抛错被隔离并 log error，notify 不向外抛', () => {
  const boom = new Error('inbox full');
  const sendTrigger = makeSendTrigger({ error: boom });
  const { bridge, log } = makeBridge({ sendTrigger });

  assert.doesNotThrow(() => bridge.notify('session.created'));
  assert.equal(log.errors().length, 1);
  assert.match(log.text('error'), /sendTrigger/);
});

test('B12 §10-16: map 抛错被隔离并 log warn，notify 不向外抛、不投递', () => {
  const boom = new Error('map boom');
  const { bridge, sendTrigger, log } = makeBridge({
    map: () => {
      throw boom;
    },
  });

  assert.doesNotThrow(() => bridge.notify('session.created'));
  assert.equal(sendTrigger.messages.length, 0);
  assert.equal(log.warnings().length, 1);
  assert.match(log.text('warn'), /map/);
});

test('B12 defensive: map 返回非字符串（null/数字/对象）按非法丢弃 + warn', () => {
  for (const mapped of [null, undefined, 42, {}, ['x']]) {
    const { bridge, sendTrigger, log } = makeBridge({ map: () => mapped });
    assert.doesNotThrow(() => bridge.notify('host.event'));
    assert.equal(sendTrigger.messages.length, 0);
    assert.ok(log.warnings().length >= 1);
  }
});

test('B12 defensive: clock.now 抛错也被隔离，notify 不向外抛', () => {
  const clock = {
    now: () => {
      throw new Error('clock boom');
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  const { bridge, sendTrigger, log } = makeBridge({ clock });

  assert.doesNotThrow(() => bridge.notify('session.created'));
  assert.equal(sendTrigger.messages.length, 0);
  assert.ok(log.errors().length >= 1);
});

test('B12 defensive: logger 自身抛错也不会让 notify 抛出', () => {
  const fail = () => {
    throw new Error('logger boom');
  };
  const { bridge, sendTrigger } = makeBridge({
    logger: { debug: fail, info: fail, warn: fail, error: fail },
    map: () => 'Bad/Name',
  });
  const failingSend = makeSendTrigger({ error: new Error('send boom') });
  const second = makeBridge({
    logger: { debug: fail, info: fail, warn: fail, error: fail },
    sendTrigger: failingSend,
  });

  assert.doesNotThrow(() => bridge.notify('session.created'));
  assert.doesNotThrow(() => second.bridge.notify('session.created'));
  assert.equal(sendTrigger.messages.length, 0);
});

test('B12 defensive: 对象 map 只查自有键，不读取原型链', () => {
  const map = Object.create({ inherited: 'sys/from.prototype' });
  map.own = 'sys/own.value';
  const { bridge, sendTrigger } = makeBridge({ map });

  bridge.notify('inherited');
  bridge.notify('own');

  assert.deepEqual(
    sendTrigger.messages.map((message) => message.eventName),
    ['sys/inherited', 'sys/own.value'],
  );
});

test('B12 §10-16: notify 返回投递的消息；丢弃时返回 null', () => {
  const { bridge } = makeBridge({ map: (hostName) => (hostName === 'ok' ? 'fine' : '') });

  const message = bridge.notify('ok');
  assert.equal(message.eventName, 'sys/fine');
  assert.equal(bridge.notify('drop'), null);
});

test('B12 §6.3: allow digits/underscore in segments but require letter/underscore start', () => {
  const { bridge, sendTrigger } = makeBridge();
  bridge.notify('agent_1.step_2');
  bridge.notify('a.b_c.d0');

  assert.deepEqual(
    sendTrigger.messages.map((message) => message.eventName),
    ['sys/agent_1.step_2', 'sys/a.b_c.d0'],
  );
});

test('B12 §6.3: 对象 map 先按规范化宿主名查，再回退原始大小写键', () => {
  const { bridge, sendTrigger } = makeBridge({
    map: { 'Session.Created': 'session.mapped' },
  });

  bridge.notify('Session.Created');
  assert.equal(sendTrigger.messages[0].eventName, 'sys/session.mapped');
});

test('B12 §6.3: 构造参数校验——缺 clock/sendTrigger、非法 map、非法 logger → invalid-input', () => {
  const sendTrigger = makeSendTrigger();
  const clock = makeClock(START);

  for (const options of [
    {},
    null,
    [],
    'options',
    { sendTrigger },
    { clock },
    { clock, sendTrigger: 'nope' },
    { clock: {}, sendTrigger },
    { clock, sendTrigger, map: 'nope' },
    { clock, sendTrigger, map: 42 },
    { clock, sendTrigger, map: [] },
    { clock, sendTrigger, logger: 'nope' },
    { clock, sendTrigger, logger: 42 },
  ]) {
    assert.throws(
      () => createSystemEventBridge(options),
      (error) => isTriggerError(error, 'invalid-input'),
      JSON.stringify(options),
    );
  }
});

test('B12 §6.3: map 缺省/null/undefined 等价于默认恒等映射，logger 缺省可用', () => {
  const clock = makeClock(START);
  for (const map of [undefined, null]) {
    const sendTrigger = makeSendTrigger();
    const bridge = createSystemEventBridge({ clock, sendTrigger, map });
    assert.equal(bridge.notify('Some.Event').eventName, 'sys/some.event');
  }

  const sendTrigger = makeSendTrigger();
  const bridge = createSystemEventBridge({ clock, sendTrigger });
  assert.equal(bridge.notify('some.event').eventName, 'sys/some.event');

  // 缺级别的 logger 对象：缺失方法按 noop 处理，不影响投递。
  const partial = makeSendTrigger();
  const partialBridge = createSystemEventBridge({ clock, sendTrigger: partial, logger: {} });
  assert.equal(partialBridge.notify('x.y').eventName, 'sys/x.y');
});
