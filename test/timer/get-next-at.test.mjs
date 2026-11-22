/**
 * P1 §3：B02 `Timer.getNextAt` —— 只读真实槽排期，不消费、不 rearm、不 arm。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { ERROR_CODE, SLOT } from '../../src/contracts/index.js';
import { createTimer } from '../../src/timer/index.js';
import { TimerError } from '../../src/timer/errors.js';
import { FakeClock } from './fake-clock.mjs';

const { TRIGGER, DELAY } = SLOT;

/** 断言抛出 TimerError 且 code 匹配。 */
function assertTimerError(fn, code) {
  assert.throws(
    fn,
    (error) =>
      error instanceof TimerError
      && error.name === 'TimerError'
      && error.code === code,
  );
}

/** 创建带假时钟的定时器。 */
function createHarness(start = 1000) {
  const clock = new FakeClock(start);
  const timer = createTimer({ clock });
  return { clock, timer };
}

test('getNextAt: 无条目 / 未知槽中的任务 → null', () => {
  const { timer } = createHarness();
  assert.equal(timer.getNextAt('missing', TRIGGER), null);
  assert.equal(timer.getNextAt('missing', DELAY), null);

  timer.insert('task-a', TRIGGER, 2000, () => {});
  assert.equal(timer.getNextAt('task-b', TRIGGER), null);
  assert.equal(timer.getNextAt('task-a', DELAY), null);
  timer.close();
});

test('getNextAt: insert 返回同一 at，update 返回新 at，delete 后 null', () => {
  const { timer } = createHarness();
  timer.insert('task-a', TRIGGER, 2000, () => {});
  assert.equal(timer.getNextAt('task-a', TRIGGER), 2000);

  timer.update('task-a', TRIGGER, 5000, () => {});
  assert.equal(timer.getNextAt('task-a', TRIGGER), 5000);

  timer.delete('task-a', TRIGGER);
  assert.equal(timer.getNextAt('task-a', TRIGGER), null);
  timer.close();
});

test('getNextAt: trigger 与 delay 两个槽互不影响', () => {
  const { timer } = createHarness();
  timer.insert('task-a', TRIGGER, 2000, () => {});
  timer.insert('task-a', DELAY, 9000, () => {});
  assert.equal(timer.getNextAt('task-a', TRIGGER), 2000);
  assert.equal(timer.getNextAt('task-a', DELAY), 9000);

  timer.delete('task-a', DELAY);
  assert.equal(timer.getNextAt('task-a', TRIGGER), 2000);
  assert.equal(timer.getNextAt('task-a', DELAY), null);
  timer.close();
});

test('getNextAt: 到期回调执行后 → null（条目先移除再回调）', () => {
  const { clock, timer } = createHarness();
  /** @type {number | null} */
  let during = null;
  timer.insert('task-a', TRIGGER, 2000, () => {
    during = timer.getNextAt('task-a', TRIGGER);
  });

  clock.advance(1000);
  assert.equal(during, null, '回调内应已看不到条目');
  assert.equal(timer.getNextAt('task-a', TRIGGER), null);
  timer.close();
});

test('getNextAt: close 后返回 null；参数非法抛 invalid-input', () => {
  const { timer } = createHarness();
  assertTimerError(() => timer.getNextAt('task-a', 'unknown'), ERROR_CODE.INVALID_INPUT);
  assertTimerError(() => timer.getNextAt('', TRIGGER), ERROR_CODE.INVALID_INPUT);
  assertTimerError(() => timer.getNextAt(42, TRIGGER), ERROR_CODE.INVALID_INPUT);

  timer.close();
  assert.equal(timer.getNextAt('task-a', TRIGGER), null);
  assert.equal(timer.getNextAt('missing', TRIGGER), null);
});

test('getNextAt: 连续调用不触发回调，也不改变排期', () => {
  const { clock, timer } = createHarness();
  const calls = [];
  timer.insert('task-a', TRIGGER, 2000, () => calls.push('fired'));

  for (let i = 0; i < 5; i += 1) {
    assert.equal(timer.getNextAt('task-a', TRIGGER), 2000);
  }
  assert.deepEqual(calls, []);
  assert.equal(timer.hasTask('task-a', TRIGGER), true);
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 2000);

  clock.advance(1000);
  assert.deepEqual(calls, ['fired']);
  timer.close();
});
