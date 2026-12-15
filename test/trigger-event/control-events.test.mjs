/**
 * B12 入站控制事件：dsh-trigger.in 信封、引用计数、payload → event.*。
 *
 * 先于实现编写。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTROL_EVENTS,
  controlEventFullName,
  createHostEventHub,
  taskListensToControlEvent,
} from '../../src/trigger-event/index.js';
import { makeClock, makeContext, makeLogger, makeTask } from './helpers.mjs';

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

function makeEventTask(overrides = {}) {
  const triggerEvents = overrides.triggerEvents ?? [];
  return makeTask({
    taskId: 'task-1',
    sessionId: 'sess-1',
    ...overrides,
    triggerEvents,
    triggerConfig: { kind: 'event', events: triggerEvents },
  });
}

function makeSend() {
  const messages = [];
  const send = (message) => messages.push(message);
  send.messages = messages;
  return send;
}

test('control: CONTROL_EVENTS 固定 dsh-trigger.in / dsh-trigger.in/', () => {
  assert.equal(Object.isFrozen(CONTROL_EVENTS), true);
  assert.deepEqual(CONTROL_EVENTS, [{ host: 'dsh-trigger.in', prefix: 'dsh-trigger.in/' }]);
  const entry = CONTROL_EVENTS[0];
  assert.equal(taskListensToControlEvent(makeEventTask({ triggerEvents: ['dsh-trigger.in/deploy.done'] }), entry), true);
  assert.equal(taskListensToControlEvent(makeEventTask({ triggerEvents: ['dsh-trigger.in/deploy'] }), entry), true);
  assert.equal(taskListensToControlEvent(makeEventTask({ triggerEvents: ['sess-1/deploy'] }), entry), false);
  assert.equal(controlEventFullName(entry, 'deploy.done'), 'dsh-trigger.in/deploy.done');
});

test('control: 任务监听入站事件时只订阅一次 dsh-trigger.in', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  const ctx = makeContext({ clock: makeClock(1000), sendTrigger: makeSend() });
  const task = makeEventTask({ triggerEvents: ['dsh-trigger.in/deploy.done'] });

  hub.addTask(ctx, task);
  assert.deepEqual(hostEvents.calls, ['dsh-trigger.in']);
  assert.deepEqual(hub.getRefCounts(), { 'dsh-trigger.in': 1 });
});

test('control: 同一任务监听多个入站事件仍只计一次；多任务共享订阅', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  const ctx = makeContext({ sendTrigger: makeSend() });
  const t1 = makeEventTask({ taskId: 't1', triggerEvents: ['dsh-trigger.in/a', 'dsh-trigger.in/b'] });
  const t2 = makeEventTask({ taskId: 't2', triggerEvents: ['dsh-trigger.in/c'] });

  hub.addTask(ctx, t1);
  hub.addTask(ctx, t2);
  assert.deepEqual(hostEvents.calls, ['dsh-trigger.in']);
  assert.deepEqual(hub.getRefCounts(), { 'dsh-trigger.in': 2 });

  hub.removeTask(t1);
  assert.deepEqual(hub.getRefCounts(), { 'dsh-trigger.in': 1 });
  assert.equal(hostEvents.active.has('dsh-trigger.in'), true);
  hub.removeTask(t2);
  assert.deepEqual(hub.getRefCounts(), {});
  assert.deepEqual(hostEvents.unsubscribed, ['dsh-trigger.in']);
});

test('control: 没有任务监听时不订阅，外部 emit 是 no-op', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  hostEvents.emit('dsh-trigger.in', { name: 'x' });
  assert.deepEqual(hostEvents.calls, []);
  assert.deepEqual(hub.getRefCounts(), {});
});

test('control: payload {name,data} → dsh-trigger.in/<name> + event.*', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  const send = makeSend();
  const ctx = makeContext({ clock: makeClock(2000), sendTrigger: send });

  hub.addTask(ctx, makeEventTask({ triggerEvents: ['dsh-trigger.in/deploy.done'] }));
  hostEvents.emit('dsh-trigger.in', { name: 'deploy.done', data: { ok: true, id: 'x' } });

  assert.equal(send.messages.length, 1);
  const [message] = send.messages;
  assert.equal(message.opt, 'trigger');
  assert.equal(message.eventName, 'dsh-trigger.in/deploy.done');
  assert.equal(message.sessionId, null);
  assert.equal(message.triggerUtcTime, 2000);
  assert.equal(message.vars instanceof Map, true);
  assert.equal(message.vars.get('event.ok'), true);
  assert.equal(message.vars.get('event.id'), 'x');
  assert.equal(message.vars.get('event.json'), '{"ok":true,"id":"x"}');
});

test('control: name 点分前缀由 B09 处理（hub 只管完整名）', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  const send = makeSend();
  const ctx = makeContext({ sendTrigger: send });

  hub.addTask(ctx, makeEventTask({ triggerEvents: ['dsh-trigger.in/deploy'] }));
  hostEvents.emit('dsh-trigger.in', { name: 'deploy.done' });
  assert.equal(send.messages[0].eventName, 'dsh-trigger.in/deploy.done');
  assert.equal(send.messages[0].vars, undefined);
});

test('control: 缺 name/非法 name/非法 payload → 丢弃并 warn', () => {
  const hostEvents = makeHostEvents();
  const log = makeLogger();
  const hub = createHostEventHub({ hostEvents, logger: log.logger });
  const send = makeSend();
  const ctx = makeContext({ sendTrigger: send });

  hub.addTask(ctx, makeEventTask({ triggerEvents: ['dsh-trigger.in/deploy.done'] }));
  for (const payload of [undefined, null, {}, { name: '' }, { name: 'bad-name' }, { name: 'x', data: 1n }]) {
    hostEvents.emit('dsh-trigger.in', payload);
  }
  assert.equal(send.messages.length, 0);
  assert.equal(log.warnings().length >= 4, true);
});

test('control: 静态映射与入站控制事件共存，引用计数互不影响', () => {
  const hostEvents = makeHostEvents();
  const hub = createHostEventHub({ hostEvents });
  const send = makeSend();
  const ctx = makeContext({ sendTrigger: send });

  const staticTask = makeEventTask({ taskId: 'static', triggerEvents: ['sess-1/session.stopped'] });
  const controlTask = makeEventTask({ taskId: 'control', triggerEvents: ['dsh-trigger.in/x'] });
  hub.addTask(ctx, staticTask);
  hub.addTask(ctx, controlTask);
  assert.deepEqual(hub.getRefCounts(), {
    'session/disposed': 1,
    'dsh-trigger.in': 1,
  });

  hostEvents.emit('session/disposed', { sessionId: 'sess-1' });
  hostEvents.emit('dsh-trigger.in', { name: 'x' });
  assert.deepEqual(send.messages.map((message) => message.eventName), [
    'sess-1/session.stopped',
    'dsh-trigger.in/x',
  ]);
});
