import test from 'node:test';
import assert from 'node:assert/strict';

import { MinHeap, compareEntries, createHeap } from '../../src/timer/heap.js';

/**
 * 构造一个堆条目；at/seq 是堆排序键，heapIndex 由堆维护。
 *
 * @param {number} at
 * @param {number} seq
 * @param {string} [taskId]
 */
function makeEntry(at, seq, taskId = `t-${seq}`) {
  return {
    at,
    taskId,
    slot: 'trigger',
    callback: () => {},
    seq,
    heapIndex: -1,
  };
}

/** 断言堆内每个条目的 heapIndex 都在合法区间且互不重复。 */
function assertIndexesValid(heap, entries) {
  const used = new Set();
  for (const entry of entries) {
    assert.ok(Number.isInteger(entry.heapIndex), `heapIndex 不是整数: ${entry.heapIndex}`);
    assert.ok(entry.heapIndex >= 0 && entry.heapIndex < heap.size, `heapIndex 越界: ${entry.heapIndex}`);
    assert.ok(!used.has(entry.heapIndex), `heapIndex 重复: ${entry.heapIndex}`);
    used.add(entry.heapIndex);
  }
  assert.equal(used.size, heap.size);
}

/** 按 (at, seq) 升序的期望顺序。 */
function expectedOrder(entries) {
  return [...entries].sort((a, b) => compareEntries(a, b));
}

test('heap: push/peek/pop 按 (at, seq) 升序', () => {
  const heap = new MinHeap();
  const entries = [
    makeEntry(20, 1),
    makeEntry(10, 5),
    makeEntry(20, 0),
    makeEntry(5, 9),
    makeEntry(10, 2),
  ];

  assert.equal(heap.size, 0);
  assert.equal(heap.peek(), undefined);
  assert.equal(heap.pop(), undefined);

  for (const entry of entries) {
    heap.push(entry);
  }
  assert.equal(heap.size, 5);
  assert.equal(heap.peek(), entries[3]);

  const popped = [];
  while (heap.size > 0) {
    popped.push(heap.pop());
  }
  assert.deepEqual(
    popped.map((entry) => [entry.at, entry.seq]),
    [
      [5, 9],
      [10, 2],
      [10, 5],
      [20, 0],
      [20, 1],
    ],
  );
  assert.equal(heap.size, 0);
});

test('heap: 同 at 按 seq FIFO，与 push 顺序无关', () => {
  const heap = new MinHeap();
  heap.push(makeEntry(10, 5));
  heap.push(makeEntry(10, 1));
  heap.push(makeEntry(10, 3));

  assert.equal(heap.pop().seq, 1);
  assert.equal(heap.pop().seq, 3);
  assert.equal(heap.pop().seq, 5);
});

test('heap: push 维护 heapIndex，removeAt 使用 heapIndex 真删除', () => {
  const heap = new MinHeap();
  const entries = [makeEntry(40, 0), makeEntry(10, 1), makeEntry(30, 2), makeEntry(20, 3)];
  for (const entry of entries) {
    heap.push(entry);
  }
  assertIndexesValid(heap, entries);

  const removed = entries[0]; // at=40，不在堆顶
  const index = removed.heapIndex;
  assert.equal(heap.removeAt(index), removed);
  assert.equal(removed.heapIndex, -1);
  assert.equal(heap.size, 3);

  const remaining = entries.filter((entry) => entry !== removed);
  assertIndexesValid(heap, remaining);

  const order = [];
  while (heap.size > 0) {
    order.push(heap.pop());
  }
  assert.deepEqual(order, expectedOrder(remaining));
});

test('heap: update(entry) 就地改 at 后向上/向下 sift', () => {
  const heap = new MinHeap();
  const first = makeEntry(100, 0);
  const second = makeEntry(200, 1);
  const third = makeEntry(300, 2);
  heap.push(first);
  heap.push(second);
  heap.push(third);
  assert.equal(heap.peek(), first);

  // 变早：向上浮到堆顶
  third.at = 50;
  heap.update(third);
  assert.equal(heap.peek(), third);
  assertIndexesValid(heap, [first, second, third]);

  // 变晚：向下沉，最小项回到 first
  third.at = 500;
  heap.update(third);
  assert.equal(heap.peek(), first);
  assertIndexesValid(heap, [first, second, third]);

  // 改到中间位置
  first.at = 250;
  heap.update(first);
  assertIndexesValid(heap, [first, second, third]);

  assert.equal(heap.pop(), second); // 200
  assert.equal(heap.pop(), first); // 250
  assert.equal(heap.pop(), third); // 500
});

test('heap: update 保持 seq 排序键，同 at 时顺序稳定', () => {
  const heap = new MinHeap();
  const first = makeEntry(10, 0);
  const second = makeEntry(20, 1);
  heap.push(first);
  heap.push(second);

  second.at = 10;
  heap.update(second);

  assert.equal(heap.pop(), first);
  assert.equal(heap.pop(), second);
});

test('heap: clear 清空并重置 heapIndex', () => {
  const heap = new MinHeap();
  const entries = [makeEntry(1, 0), makeEntry(2, 1)];
  entries.forEach((entry) => heap.push(entry));

  heap.clear();
  assert.equal(heap.size, 0);
  assert.equal(heap.peek(), undefined);
  for (const entry of entries) {
    assert.equal(entry.heapIndex, -1);
  }

  // 清空后可复用
  const again = makeEntry(7, 2);
  heap.push(again);
  assert.equal(heap.peek(), again);
});

test('heap: removeAt 拒绝非法下标', () => {
  const heap = new MinHeap();
  heap.push(makeEntry(1, 0));

  assert.throws(() => heap.removeAt(-1), RangeError);
  assert.throws(() => heap.removeAt(1), RangeError);
  assert.throws(() => heap.removeAt(0.5), RangeError);
});

test('heap: update 拒绝不在堆内或 heapIndex 不一致的条目', () => {
  const heap = new MinHeap();
  const entry = makeEntry(10, 0);
  heap.push(entry);

  assert.throws(() => heap.update(makeEntry(20, 1)), RangeError);
  assert.throws(() => heap.update({ ...entry, at: 20, heapIndex: 0 }), RangeError);
});

test('heap: createHeap 返回 MinHeap 实例', () => {
  const heap = createHeap();
  assert.ok(heap instanceof MinHeap);
  assert.equal(heap.size, 0);
});

test('heap: 随机增删 200 条后仍按 (at, seq) 有序（压力）', () => {
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  const heap = new MinHeap();
  const entries = [];
  for (let i = 0; i < 200; i += 1) {
    const entry = makeEntry(Math.floor(random() * 1000), i);
    entries.push(entry);
    heap.push(entry);
  }
  assertIndexesValid(heap, entries);

  // 用 heapIndex 真删除所有偶数项
  for (let i = 0; i < entries.length; i += 2) {
    const entry = entries[i];
    assert.equal(heap.removeAt(entry.heapIndex), entry);
    assert.equal(entry.heapIndex, -1);
  }
  const remaining = entries.filter((_, index) => index % 2 === 1);
  assert.equal(heap.size, remaining.length);
  assertIndexesValid(heap, remaining);

  const popped = [];
  while (heap.size > 0) {
    popped.push(heap.pop());
  }
  assert.deepEqual(popped, expectedOrder(remaining));
});
