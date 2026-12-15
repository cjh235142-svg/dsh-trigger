/**
 * B12 入站 payload → event.* 变量：扁平标量 + event.json 兜底。
 *
 * 先于实现编写。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EVENT_DATA_MAX_KEYS,
  EVENT_JSON_MAX_BYTES,
  eventVarsOf,
} from '../../src/trigger-event/event-vars.js';

test('event-vars: plain object 的顶层标量展平，并写 event.json', () => {
  const vars = eventVarsOf({ ok: true, id: 'x', count: 3, none: null });
  assert.deepEqual(Object.fromEntries(vars), {
    'event.ok': true,
    'event.id': 'x',
    'event.count': 3,
    'event.none': null,
    'event.json': '{"ok":true,"id":"x","count":3,"none":null}',
  });
});

test('event-vars: 数组/嵌套值只进 event.json，不展平', () => {
  const vars = eventVarsOf({ list: [1, 2], nested: { a: 1 }, ok: true });
  assert.equal(vars.get('event.list'), undefined);
  assert.equal(vars.get('event.nested'), undefined);
  assert.equal(vars.get('event.ok'), true);
  assert.deepEqual(JSON.parse(vars.get('event.json')), {
    list: [1, 2],
    nested: { a: 1 },
    ok: true,
  });
});

test('event-vars: 标量 payload → event.value + event.json', () => {
  const vars = eventVarsOf('hello');
  assert.equal(vars.get('event.value'), 'hello');
  assert.equal(vars.get('event.json'), '"hello"');
});

test('event-vars: 数组 payload → 只写 event.json', () => {
  const vars = eventVarsOf([1, 2]);
  assert.equal(vars.get('event.value'), undefined);
  assert.equal(vars.get('event.json'), '[1,2]');
});

test('event-vars: undefined → null；非法 key 跳过展平但保留 JSON', () => {
  assert.equal(eventVarsOf(undefined), null);
  const vars = eventVarsOf({ 'bad-key': 1, good: 2 });
  assert.equal(vars.get('event.bad-key'), undefined);
  assert.equal(vars.get('event.good'), 2);
  assert.match(vars.get('event.json'), /bad-key/);
});

test('event-vars: data.json 不覆盖保留的 event.json', () => {
  const vars = eventVarsOf({ json: 'evil', ok: true });
  assert.equal(vars.get('event.json'), '{"json":"evil","ok":true}');
  assert.equal(vars.get('event.evil'), undefined);
});

test('event-vars: 超过 32 个可展平 key → 抛错', () => {
  const data = {};
  for (let index = 0; index < EVENT_DATA_MAX_KEYS + 1; index += 1) {
    data[`k${index}`] = index;
  }
  assert.throws(() => eventVarsOf(data), /32|key/i);
});

test('event-vars: JSON 超过 8 KB → 抛错', () => {
  assert.throws(
    () => eventVarsOf({ payload: 'x'.repeat(EVENT_JSON_MAX_BYTES) }),
    /8|size|bytes|大/i,
  );
});

test('event-vars: 循环引用/无法序列化 → 抛错', () => {
  const data = {};
  data.self = data;
  assert.throws(() => eventVarsOf(data));
  assert.throws(() => eventVarsOf({ big: 1n }));
});
