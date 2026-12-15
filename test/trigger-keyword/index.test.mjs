/**
 * keyword 触发器：session/event 正文提取、思考排除、来源过滤、每轮抑制与装配。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createTriggerManager } from '../../src/trigger-core/index.js';
import {
  createKeywordHub,
  createKeywordTrigger,
  isRealUserMessageEvent,
  keywordTextOf,
} from '../../src/trigger-keyword/index.js';
import {
  makeClock,
  makeContext,
  makeLogger,
  makeSendTrigger,
  makeTask,
  makeTaskStorage,
  makeTimer,
  isTriggerError,
} from '../trigger-event/helpers.mjs';

/**
 * 记录订阅/退订的 hostEvents。
 *
 * @returns {{ subscriptions: object[], offCalls: number[],
 *   subscribe: (name: string, handler: Function) => () => void }}
 */
function makeHostEvents() {
  const subscriptions = [];
  const offCalls = [];
  return {
    subscriptions,
    offCalls,
    subscribe(name, handler) {
      const entry = { name, handler, off: 0 };
      subscriptions.push(entry);
      return () => {
        entry.off += 1;
        offCalls.push(entry.off);
      };
    },
  };
}

/**
 * @param {string} text
 * @returns {object}
 */
function userEvent(text, source = { kind: 'user' }) {
  return {
    type: 'user/message',
    data: {
      role: 'user',
      content: [{ type: 'text', text }],
      source,
    },
  };
}

/**
 * @param {Array<object>} content
 * @returns {object}
 */
function assistantEvent(content, turn = 1) {
  return {
    type: 'assistant/message',
    data: {
      turn,
      step: 1,
      message: {
        role: 'assistant',
        content,
        source: { kind: 'model', provider: 'p', model: 'm' },
      },
    },
  };
}

/**
 * @param {number} turn
 * @returns {object}
 */
function turnStartEvent(turn) {
  return { type: 'turn/start', data: { turn } };
}

/**
 * @param {object} hostEvents
 * @param {object} event
 * @param {string} [sessionId]
 */
function emit(hostEvents, event, sessionId = 's1') {
  hostEvents.subscriptions.at(-1).handler({
    sessionId,
    session: { id: sessionId },
    event,
  });
}

/**
 * @param {object} [overrides]
 * @returns {object}
 */
function keywordTask(overrides = {}) {
  return makeTask({
    taskId: 'kw-1',
    sessionId: 's1',
    triggerType: 'keyword',
    triggerConfig: {
      kind: 'keyword',
      keywords: ['部署完成'],
      source: 'both',
      caseSensitive: false,
    },
    version: 3,
    ...overrides,
  });
}

test('keyword text: 用户消息只认 source.kind=user，并取 text 块', () => {
  assert.equal(isRealUserMessageEvent(userEvent('你好')), true);
  assert.equal(isRealUserMessageEvent(userEvent('你好', { kind: 'trigger' })), false);
  assert.equal(isRealUserMessageEvent(userEvent('你好', { kind: 'runtime-context' })), false);
  assert.deepEqual(keywordTextOf(userEvent('你好'), 'both'), {
    role: 'user',
    texts: ['你好'],
  });
  assert.equal(keywordTextOf(userEvent('你好'), 'assistant'), null);
  assert.equal(
    keywordTextOf(userEvent('你好', { kind: 'trigger' }), 'both'),
    null,
  );
});

test('keyword text: assistant 的 reasoning 块被忽略，只取 text', () => {
  const event = assistantEvent([
    { type: 'reasoning', text: '思考里出现部署完成' },
    { type: 'text', text: '正文没有关键词' },
    { type: 'tool-call', id: 'c1', name: 'x', arguments: '部署完成' },
  ]);
  assert.deepEqual(keywordTextOf(event, 'both'), {
    role: 'assistant',
    texts: ['正文没有关键词'],
  });
  assert.equal(keywordTextOf(event, 'user'), null);
});

test('keyword text: 其它事件与坏形状返回 null', () => {
  assert.equal(keywordTextOf({ type: 'tool/result' }, 'both'), null);
  assert.equal(keywordTextOf(null, 'both'), null);
  assert.equal(keywordTextOf({ type: 'assistant/message', data: {} }, 'both'), null);
});

test('keyword hub: 用户正文命中后投递 task 消息；思考不命中', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  hub.addTask(ctx, keywordTask());

  assert.equal(hostEvents.subscriptions.length, 1);
  assert.equal(hostEvents.subscriptions[0].name, 'session/event');

  emit(hostEvents, assistantEvent([
    { type: 'reasoning', text: '部署完成' },
    { type: 'text', text: '还没有' },
  ]));
  assert.equal(ctx.sendTrigger.messages.length, 0);

  emit(hostEvents, userEvent('收到，部署完成'));
  assert.equal(ctx.sendTrigger.messages.length, 1);
  const message = ctx.sendTrigger.messages[0];
  assert.equal(message.taskId, 'kw-1');
  assert.equal(message.sessionId, 's1');
  assert.equal(message.taskVersion, 3);
  assert.equal(message.triggerUtcTime, ctx.clock.now());
  assert.equal(message.opt, 'trigger');
});

test('keyword hub: 只匹配本会话；global/其它会话不命中', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  hub.addTask(ctx, keywordTask());
  hub.addTask(ctx, { ...keywordTask(), taskId: 'global-1', sessionId: null });

  emit(hostEvents, userEvent('部署完成'), 's2');
  assert.equal(ctx.sendTrigger.messages.length, 0);
  assert.equal(hub.size(), 1);
});

test('keyword hub: source=user/assistant 过滤来源', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  hub.addTask(ctx, keywordTask({
    taskId: 'kw-user',
    triggerConfig: { kind: 'keyword', keywords: ['部署完成'], source: 'user' },
  }));
  hub.addTask(ctx, keywordTask({
    taskId: 'kw-agent',
    triggerConfig: { kind: 'keyword', keywords: ['部署完成'], source: 'assistant' },
  }));

  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成' }]));
  assert.deepEqual(ctx.sendTrigger.messages.map((item) => item.taskId), ['kw-agent']);
  ctx.sendTrigger.messages.length = 0;

  emit(hostEvents, userEvent('部署完成'));
  assert.deepEqual(ctx.sendTrigger.messages.map((item) => item.taskId), ['kw-user']);
});

test('keyword hub: 触发后抑制 agent 正文，直到下一条真实用户消息', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  hub.addTask(ctx, keywordTask());

  emit(hostEvents, userEvent('部署完成'));
  assert.equal(ctx.sendTrigger.messages.length, 1);

  // 同轮 agent 复述关键词：不触发，避免自激。
  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成，继续' }]));
  assert.equal(ctx.sendTrigger.messages.length, 1);

  // trigger 投递的用户消息不算真实用户输入，不解除抑制。
  emit(hostEvents, userEvent('部署完成', { kind: 'trigger' }));
  assert.equal(ctx.sendTrigger.messages.length, 1);

  // 下一条真实用户消息解除抑制，并重新命中。
  emit(hostEvents, userEvent('再次部署完成'));
  assert.equal(ctx.sendTrigger.messages.length, 2);
});

test('keyword hub: cooldownTurns=0 不冷却，同轮 agent 正文可再次触发', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  hub.addTask(ctx, keywordTask({
    triggerConfig: {
      kind: 'keyword',
      keywords: ['部署完成'],
      source: 'both',
      cooldownTurns: 0,
    },
  }));

  emit(hostEvents, userEvent('部署完成'));
  assert.equal(ctx.sendTrigger.messages.length, 1);
  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成，继续' }], 1));
  assert.equal(ctx.sendTrigger.messages.length, 2);
});

test('keyword hub: cooldownTurns=1 跳过当前与下一个 turn，第三个 turn 恢复', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  hub.addTask(ctx, keywordTask({
    triggerConfig: {
      kind: 'keyword',
      keywords: ['部署完成'],
      source: 'both',
      cooldownTurns: 1,
    },
  }));

  emit(hostEvents, turnStartEvent(1));
  emit(hostEvents, userEvent('部署完成'));
  assert.equal(ctx.sendTrigger.messages.length, 1);

  // 当前 turn 剩余部分被抑制。
  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成' }], 1));
  assert.equal(ctx.sendTrigger.messages.length, 1);

  // 后续第 1 个 turn 仍被抑制。
  emit(hostEvents, turnStartEvent(2));
  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成' }], 2));
  assert.equal(ctx.sendTrigger.messages.length, 1);

  // 第 3 个 turn 恢复（没有真实用户输入也能继续）。
  emit(hostEvents, turnStartEvent(3));
  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成' }], 3));
  assert.equal(ctx.sendTrigger.messages.length, 2);
});

test('keyword hub: 真实用户消息会立即清零冷却', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  hub.addTask(ctx, keywordTask({
    triggerConfig: {
      kind: 'keyword',
      keywords: ['部署完成'],
      source: 'both',
      cooldownTurns: 5,
    },
  }));

  emit(hostEvents, turnStartEvent(1));
  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成' }], 1));
  assert.equal(ctx.sendTrigger.messages.length, 1);

  emit(hostEvents, turnStartEvent(2));
  emit(hostEvents, userEvent('普通消息'));
  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成' }], 2));
  assert.equal(ctx.sendTrigger.messages.length, 2);
});

test('keyword hub: 未触发时 agent 正文可以命中', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  hub.addTask(ctx, keywordTask());

  emit(hostEvents, userEvent('普通消息'));
  assert.equal(ctx.sendTrigger.messages.length, 0);
  emit(hostEvents, assistantEvent([{ type: 'text', text: '部署完成' }]));
  assert.equal(ctx.sendTrigger.messages.length, 1);
});

test('keyword hub: 多任务各自命中一次；remove/close 退订', () => {
  const hostEvents = makeHostEvents();
  const ctx = makeContext();
  const hub = createKeywordHub({ hostEvents, logger: ctx.logger });
  const a = keywordTask({ taskId: 'a' });
  const b = keywordTask({ taskId: 'b' });
  hub.addTask(ctx, a);
  hub.addTask(ctx, b);
  assert.equal(hostEvents.subscriptions.length, 1);

  emit(hostEvents, userEvent('部署完成'));
  assert.deepEqual(ctx.sendTrigger.messages.map((item) => item.taskId).sort(), ['a', 'b']);
  assert.equal(hostEvents.subscriptions[0].off, 0);

  hub.removeTask(a);
  assert.equal(hub.size(), 1);
  hub.removeTask(b);
  assert.equal(hub.size(), 0);
  assert.equal(hostEvents.subscriptions[0].off, 1);

  hub.close();
  hub.close();
  assert.equal(hostEvents.subscriptions[0].off, 1);
});

test('keyword trigger: 接口形状、simulateTrigger 命中和未命中', () => {
  const hostEvents = makeHostEvents();
  const trigger = createKeywordTrigger({ hostEvents });
  assert.deepEqual(trigger.getSupportTriggerType(), ['keyword']);
  assert.equal(trigger.isSingleShot(), false);
  assert.equal(trigger.nextAt(), null);
  assert.doesNotThrow(() => trigger.validateConfig({
    kind: 'keyword',
    keywords: ['x'],
  }));

  const task = keywordTask();
  assert.equal(
    trigger.simulateTrigger({ task, params: { text: '这里部署完成' } }).kind,
    'task',
  );
  const miss = trigger.simulateTrigger({ task, params: { text: '没有' } });
  assert.equal(miss.kind, 'none');
  assert.equal(miss.skippedReason, 'keyword');
  const noText = trigger.simulateTrigger({ task, params: {} });
  assert.equal(noText.kind, 'task');
  assert.equal(noText.warnings.length, 1);
  assert.throws(
    () => trigger.simulateTrigger({ task, params: { text: 1 } }),
    (error) => isTriggerError(error, 'invalid-input'),
  );
});

test('keyword trigger: 经 B10 manager listen/remove 后能投递', () => {
  const hostEvents = makeHostEvents();
  const log = makeLogger();
  const sendTrigger = makeSendTrigger();
  const manager = createTriggerManager({
    timer: makeTimer(),
    taskStorage: makeTaskStorage(),
    clock: makeClock(),
    random: () => 0.5,
    logger: log.logger,
    sendTrigger,
  });
  manager.register(createKeywordTrigger({ hostEvents, logger: log.logger }));

  const task = keywordTask();
  manager.listenTask(task);
  assert.equal(hostEvents.subscriptions.length, 1);
  emit(hostEvents, userEvent('部署完成'));
  assert.equal(sendTrigger.messages.length, 1);

  manager.removeTask(task);
  assert.equal(hostEvents.subscriptions[0].off, 1);
});
