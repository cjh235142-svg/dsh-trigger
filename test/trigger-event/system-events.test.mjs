/**
 * B12 系统事件：内部支持表、按需订阅引用计数、会话级/系统级事件名映射。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createEventTrigger,
  createEventTriggers,
  createHostEventHub,
  SYSTEM_EVENTS,
  sessionIdOfPayload,
  systemEventFullName,
  taskListensToSystemEvent,
} from '../../src/trigger-event/index.js';
import {
  makeClock,
  makeContext,
  makeLogger,
  makeTask,
} from './helpers.mjs';

/**
 * 假宿主事件源：记录 subscribe/unsubscribe，并提供 emit。
 *
 * @returns {{ subscribe: Function, emit: Function, calls: object[], active: Set<string>, unsubscribed: string[] }}
 */
function makeHostEvents() {
  const calls = [];
  const handlers = new Map();
  const active = new Set();
  const unsubscribed = [];
  return {
    calls,
    active,
    unsubscribed,
    subscribe(hostName, handler) {
      calls.push(hostName);
      handlers.set(hostName, handler);
      active.add(hostName);
      return () => {
        active.delete(hostName);
        unsubscribed.push(hostName);
        handlers.delete(hostName);
      };
    },
    emit(hostName, payload) {
      handlers.get(hostName)?.(payload);
    },
  };
}

/** @param {object} [overrides] */
function makeTaskWithEvents(overrides = {}) {
  return makeTask({
    taskId: 'task-1',
    sessionId: 'sess-1',
    ...overrides,
    triggerEvents: overrides.triggerEvents ?? [],
    triggerConfig: overrides.triggerConfig ?? { kind: 'event', events: overrides.triggerEvents ?? [] },
  });
}

test('B12 系统事件：支持表只含内部配置，且不含 session/created', () => {
  assert.equal(Object.isFrozen(SYSTEM_EVENTS), true);
  assert.equal(SYSTEM_EVENTS.some((entry) => entry.host === 'session/created'), false);
  const disposed = SYSTEM_EVENTS.find((entry) => entry.host === 'session/disposed');
  assert.deepEqual(disposed, { host: 'session/disposed', scope: 'session', name: 'session.stopped' });
  for (const entry of SYSTEM_EVENTS) {
    assert.equal(entry.scope === 'session' || entry.scope === 'sys', true);
  }
});

test('B12 系统事件：sessionIdOfPayload / systemEventFullName 映射', () => {
  const entry = { scope: 'session', name: 'session.stopped' };
  assert.equal(sessionIdOfPayload({ sessionId: 'sess-1' }), 'sess-1');
  assert.equal(sessionIdOfPayload({}), null);
  assert.equal(sessionIdOfPayload(null), null);
  assert.equal(systemEventFullName(entry, 'sess-1'), 'sess-1/session.stopped');
  assert.equal(systemEventFullName(entry, null), null);
  assert.equal(systemEventFullName({ scope: 'sys', name: 'x.y' }, null), 'sys/x.y');
});

test('B12 系统事件：taskListensToSystemEvent 支持本会话精确名与点分前缀', () => {
  const entry = { scope: 'session', name: 'session.stopped' };
  assert.equal(
    taskListensToSystemEvent(makeTaskWithEvents({ sessionId: 'sess-1', triggerEvents: ['sess-1/session.stopped'] }), entry),
    true,
  );
  assert.equal(
    taskListensToSystemEvent(makeTaskWithEvents({ sessionId: 'sess-1', triggerEvents: ['sess-1/session'] }), entry),
    true,
    '点分前缀也可命中',
  );
  assert.equal(
    taskListensToSystemEvent(makeTaskWithEvents({ sessionId: 'sess-1', triggerEvents: ['sess-2/session.stopped'] }), entry),
    true,
    '显式监听其他会话也可命中',
  );
  assert.equal(
    taskListensToSystemEvent(makeTaskWithEvents({ sessionId: 'sess-1', triggerEvents: ['sess-1/agent.error'] }), entry),
    false,
  );
});

test('B12 系统事件：会话任务裸监听名按任务 scope 展开后订阅并投递', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  const sendTrigger = makeHostEventsSend();
  const ctx = makeContext({ clock: makeClock(4000), sendTrigger });
  const task = makeTaskWithEvents({
    taskId: 'bare-1',
    sessionId: 'sess-1',
    triggerEvents: ['session.stopped'],
  });

  assert.equal(taskListensToSystemEvent(task, { scope: 'session', name: 'session.stopped' }), true);

  hub.addTask(ctx, task);
  assert.deepEqual(hostEvents.calls, ['session/disposed'], '裸名展开后命中本会话事件应订阅');
  assert.deepEqual(hub.getRefCounts(), { 'session/disposed': 1 });

  hostEvents.emit('session/disposed', { sessionId: 'sess-1' });
  assert.deepEqual(
    sendTrigger.messages.map((message) => message.eventName),
    ['sess-1/session.stopped'],
  );
  assert.equal(sendTrigger.messages[0].opt, 'trigger');

  hub.removeTask(task);
  assert.deepEqual(hub.getRefCounts(), {});
  assert.deepEqual(hostEvents.unsubscribed, ['session/disposed'], '最后一个引用移除后退订');
  assert.equal(hostEvents.active.size, 0);
});

test('B12 系统事件：引用计数——首个监听者订阅、最后一个移除才退订、close 全退', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  const ctx = makeContext({ clock: makeClock(1000) });

  const t1 = makeTaskWithEvents({ taskId: 't1', triggerEvents: ['sess-1/session.stopped'] });
  const t2 = makeTaskWithEvents({ taskId: 't2', triggerEvents: ['sess-1/session.stopped'] });

  hub.addTask(ctx, t1);
  assert.deepEqual(hub.getRefCounts(), { 'session/disposed': 1 });
  assert.deepEqual([...hostEvents.active], ['session/disposed']);

  hub.addTask(ctx, t2);
  assert.deepEqual(hub.getRefCounts(), { 'session/disposed': 2 }, '共享订阅只订阅一次');
  assert.deepEqual(hostEvents.calls, ['session/disposed']);

  hub.removeTask(t1);
  assert.deepEqual(hub.getRefCounts(), { 'session/disposed': 1 });
  assert.equal(hostEvents.active.has('session/disposed'), true, '还有引用时不退订');

  hub.removeTask(t2);
  assert.deepEqual(hub.getRefCounts(), {});
  assert.deepEqual(hostEvents.unsubscribed, ['session/disposed']);

  // close 兜底
  const t3 = makeTaskWithEvents({ taskId: 't3', triggerEvents: ['sess-1/session.stopped'] });
  hub.addTask(ctx, t3);
  hub.close();
  assert.deepEqual(hub.getRefCounts(), {});
  assert.equal(hostEvents.active.size, 0);
});

test('B12 系统事件：会话级事件投递 <sid>/<name>，无额外字段', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  const sendTrigger = makeHostEventsSend();
  const ctx = makeContext({ clock: makeClock(2000), sendTrigger });

  hub.addTask(ctx, makeTaskWithEvents({ triggerEvents: ['sess-1/session.stopped'] }));
  hostEvents.emit('session/disposed', { sessionId: 'sess-1' });

  assert.deepEqual(sendTrigger.messages, [
    {
      opt: 'trigger',
      eventName: 'sess-1/session.stopped',
      sessionId: null,
      taskVersion: null,
      triggerUtcTime: 2000,
      isSingleTask: false,
      isDelayWake: false,
    },
  ]);
});

test('B12 系统事件：缺少 payload.sessionId 丢弃并 warn；sendTrigger 抛错隔离', () => {
  const hostEvents = makeHostEvents();
  const log = makeLogger();
  const hub = createHostEventHub({ hostEvents, logger: log.logger });
  let calls = 0;
  const sendTrigger = () => {
    calls += 1;
    throw new Error('queue full');
  };
  const ctx = makeContext({ clock: makeClock(2000), sendTrigger, logger: log.logger });

  hub.addTask(ctx, makeTaskWithEvents({ triggerEvents: ['sess-1/session.stopped'] }));
  hostEvents.emit('session/disposed', {});
  assert.equal(calls, 0, '缺 sessionId 不投递');
  assert.equal(log.warnings().length >= 1, true);

  hostEvents.emit('session/disposed', { sessionId: 'sess-1' });
  assert.equal(calls, 1);
  assert.equal(log.errors().length >= 1, true, 'sendTrigger 抛错只 log');
});

test('B12 系统事件：sys 作用域映射（测试注入 entries）', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({
    hostEvents,
    entries: [{ host: 'host/ping', scope: 'sys', name: 'ping.pong' }],
  });
  const sendTrigger = makeHostEventsSend();
  const ctx = makeContext({ clock: makeClock(3000), sendTrigger });

  hub.addTask(ctx, makeTaskWithEvents({ sessionId: 'sess-1', triggerEvents: ['sys/ping'] }));
  assert.deepEqual([...hostEvents.active], ['host/ping']);
  hostEvents.emit('host/ping', {});
  assert.equal(sendTrigger.messages[0].eventName, 'sys/ping.pong');
});

test('B12 系统事件：不使用 hostEvents 时 event 触发器 listen/remove 仍安全', () => {
  const triggers = createEventTriggers();
  const eventTrigger = triggers[0];
  const ctx = makeContext();
  const task = makeTaskWithEvents({ triggerEvents: ['sess-1/session.stopped'] });
  assert.doesNotThrow(() => eventTrigger.listen(ctx, task));
  assert.doesNotThrow(() => eventTrigger.remove(ctx, task));
});

/** @returns {((message: object) => void) & { messages: object[] }} */
function makeHostEventsSend() {
  const messages = [];
  const send = (message) => messages.push(message);
  send.messages = messages;
  return send;
}
