import test from 'node:test';
import assert from 'node:assert/strict';

import { ERROR_CODE, SLOT } from '../../src/contracts/index.js';
import { createTimer } from '../../src/timer/index.js';
import { TimerError } from '../../src/timer/errors.js';
import { FakeClock } from './fake-clock.mjs';

const { TRIGGER, DELAY } = SLOT;
const TIMER_ERROR = ERROR_CODE.TIMER;
const INVALID_INPUT = ERROR_CODE.INVALID_INPUT;
const MAX_ARM_DELAY = 2 ** 31 - 1;

/** 捕获同步异常；没有异常则失败。 */
function capture(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail('expected an error');
}

/** 断言抛出 TimerError 且 code 匹配，返回该错误。 */
function assertTimerError(fn, code) {
  const error = capture(fn);
  assert.ok(error instanceof TimerError, `应为 TimerError，实际是 ${error?.constructor?.name}`);
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'TimerError');
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  assert.ok(error.message.length > 0);
  return error;
}

/** 创建带假时钟和 onError 收集器的定时器。 */
function createHarness(start = 1000) {
  const clock = new FakeClock(start);
  const errors = [];
  const timer = createTimer({
    clock,
    onError: (error, info) => errors.push({ error, info }),
  });
  return { clock, timer, errors };
}

// §9-1 基本：insert 后 hasTask 为真；到点调用一次；参数正确；调用后移除。
test('timer §9-1: insert 到期调用回调一次，参数为 (taskId, slot, at)，回调后移除', () => {
  const { clock, timer } = createHarness();
  const calls = [];

  timer.insert('task-a', TRIGGER, 2000, (...args) => calls.push(args));
  assert.equal(timer.hasTask('task-a', TRIGGER), true);
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].delayMs, 1000);

  clock.advance(999);
  assert.deepEqual(calls, []);
  assert.equal(timer.hasTask('task-a', TRIGGER), true);

  clock.advance(1);
  assert.deepEqual(calls, [['task-a', TRIGGER, 2000]]);
  assert.equal(timer.hasTask('task-a', TRIGGER), false);

  clock.advance(5000);
  assert.equal(calls.length, 1, '同一到期点只回调一次');
  timer.close();
});

test('timer: update 就地改期并替换回调，旧回调不再执行', () => {
  const { clock, timer } = createHarness();
  const calls = [];

  timer.insert('a', TRIGGER, 3000, () => calls.push(['old', 3000]));
  timer.update('a', TRIGGER, 2000, (...args) => calls.push(['new', ...args]));

  assert.equal(timer.hasTask('a', TRIGGER), true);
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 2000);

  clock.advance(1000);
  assert.deepEqual(calls, [['new', 'a', TRIGGER, 2000]]);
  assert.equal(timer.hasTask('a', TRIGGER), false);
  timer.close();
});

// §9-2 单定时器：多个条目只有一个待执行 timeout；插入更早项清旧句柄；删除堆顶目标前移。
test('timer §9-2: 始终只有一个系统 timeout，插入更早项换目标，删除堆顶后目标前移', () => {
  const { clock, timer } = createHarness(1000);

  timer.insert('a', TRIGGER, 3000, () => {});
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 3000);
  assert.equal(clock.pending()[0].delayMs, 2000);

  const handleForA = clock.pending()[0].id;
  timer.insert('b', TRIGGER, 5000, () => {});
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 3000);
  assert.ok(clock.clearedHandles().includes(handleForA), '插入 b 应清掉旧句柄');

  const handleForTop = clock.pending()[0].id;
  timer.insert('c', TRIGGER, 2500, () => {});
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 2500);
  assert.ok(clock.clearedHandles().includes(handleForTop), '早于堆顶的插入应换目标');

  timer.delete('c', TRIGGER);
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 3000, '删除堆顶后目标应前移到下一个条目');
  timer.close();
});

// §9-3 重复/缺失：严格模式暴露调用方 bug。
test('timer §9-3: 重复 insert、update/delete 不存在、delete 后再 update 均抛 timer-error', () => {
  const { timer } = createHarness();

  timer.insert('a', TRIGGER, 2000, () => {});

  assertTimerError(() => timer.insert('a', TRIGGER, 3000, () => {}), TIMER_ERROR);
  assertTimerError(() => timer.insert('a', TRIGGER, 2000, () => {}), TIMER_ERROR);
  assertTimerError(() => timer.update('missing', TRIGGER, 2000, () => {}), TIMER_ERROR);
  assertTimerError(() => timer.delete('missing', TRIGGER), TIMER_ERROR);

  timer.delete('a', TRIGGER);
  assertTimerError(() => timer.update('a', TRIGGER, 3000, () => {}), TIMER_ERROR);
  timer.close();
});

// §9-4 两个槽互不覆盖。
test('timer §9-4: trigger/delay 两槽独立，各自到期、各自删除，互不影响', () => {
  const { clock, timer } = createHarness();
  const calls = [];

  timer.insert('a', TRIGGER, 2000, (...args) => calls.push(['trigger', ...args]));
  timer.insert('a', DELAY, 2500, (...args) => calls.push(['delay', ...args]));
  assert.equal(timer.hasTask('a', TRIGGER), true);
  assert.equal(timer.hasTask('a', DELAY), true);
  assert.equal(clock.pendingCount(), 1);

  clock.advance(1000); // now 2000
  assert.deepEqual(calls, [['trigger', 'a', TRIGGER, 2000]]);
  assert.equal(timer.hasTask('a', TRIGGER), false);
  assert.equal(timer.hasTask('a', DELAY), true);

  clock.advance(500); // now 2500
  assert.deepEqual(calls, [
    ['trigger', 'a', TRIGGER, 2000],
    ['delay', 'a', DELAY, 2500],
  ]);

  // 删除一个槽不影响另一个槽
  timer.insert('b', TRIGGER, 4000, (...args) => calls.push(['trigger-b', ...args]));
  timer.insert('b', DELAY, 4000, (...args) => calls.push(['delay-b', ...args]));
  timer.delete('b', TRIGGER);
  assert.equal(timer.hasTask('b', TRIGGER), false);
  assert.equal(timer.hasTask('b', DELAY), true);

  clock.advance(1500); // now 4000
  assert.deepEqual(calls.slice(2), [['delay-b', 'b', DELAY, 4000]]);
  timer.close();
});

// §9-5 同刻顺序与时间序。
test('timer §9-5: 不同 at 按时间序，同一 at 按插入顺序（FIFO）', () => {
  const { clock, timer } = createHarness(1000);
  const order = [];

  timer.insert('late', TRIGGER, 3000, () => order.push('late'));
  timer.insert('b', TRIGGER, 2000, () => order.push('b'));
  timer.insert('a', TRIGGER, 2000, () => order.push('a'));
  timer.insert('early', TRIGGER, 1500, () => order.push('early'));

  clock.advance(2000);
  assert.deepEqual(order, ['early', 'b', 'a', 'late']);
  timer.close();
});

// §9-6 过期与现在。
test('timer §9-6: at < now 拒绝；at == now 允许并以 0ms 立即到期', () => {
  const { clock, timer } = createHarness(1000);
  const calls = [];

  assertTimerError(() => timer.insert('past', TRIGGER, 999, () => {}), TIMER_ERROR);
  assert.equal(timer.hasTask('past', TRIGGER), false);
  assert.equal(clock.pendingCount(), 0);

  timer.insert('now', TRIGGER, 1000, (...args) => calls.push(args));
  assert.equal(timer.hasTask('now', TRIGGER), true);
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].delayMs, 0);

  clock.advance(0);
  assert.deepEqual(calls, [['now', TRIGGER, 1000]]);
  assert.equal(timer.hasTask('now', TRIGGER), false);
  timer.close();
});

test('timer §9-6: update 到过去被拒绝且不破坏原条目', () => {
  const { clock, timer } = createHarness(1000);
  const calls = [];

  timer.insert('a', TRIGGER, 2000, (...args) => calls.push(['original', ...args]));
  assertTimerError(() => timer.update('a', TRIGGER, 999, () => calls.push(['bad'])), TIMER_ERROR);

  assert.equal(timer.hasTask('a', TRIGGER), true);
  assert.equal(clock.pending()[0].dueAt, 2000, '失败的 update 不能改动排期');

  clock.advance(1000);
  assert.deepEqual(calls, [['original', 'a', TRIGGER, 2000]]);
  timer.close();
});

// §9-7 回调内重入。
test('timer §9-7: 回调内 hasTask 为 false，可 insert/update/delete/arm，且不会重复或漏排', () => {
  const { clock, timer } = createHarness(1000);
  const events = [];
  const inside = {};

  timer.insert('a', TRIGGER, 2000, () => {
    events.push('a');
    inside.hasSelf = timer.hasTask('a', TRIGGER);
    inside.updateSelf = capture(() => timer.update('a', TRIGGER, 2500, () => {}));
    // 设计 §11：到期后同一 (taskId, slot) 已移除，重新排期必须用 insert。
    timer.insert('a', TRIGGER, 4500, () => events.push('a-rearmed'));
    timer.insert('x', TRIGGER, 2000, () => events.push('x'));
    timer.update('c', TRIGGER, 3500, () => events.push('c2'));
    timer.delete('d', TRIGGER);
    try {
      timer.arm();
      inside.armOk = true;
    } catch (error) {
      inside.armError = error;
    }
  });
  timer.insert('z', TRIGGER, 2000, () => events.push('z'));
  timer.insert('c', TRIGGER, 3000, () => events.push('c1'));
  timer.insert('d', TRIGGER, 4000, () => events.push('d'));

  clock.advance(1000); // 处理 a、z；x 必须留到下一轮
  assert.deepEqual(events, ['a', 'z', 'x']);
  assert.equal(inside.hasSelf, false);
  assert.equal(inside.armOk, true, `回调内 arm 不应抛错: ${inside.armError}`);
  assert.ok(inside.updateSelf instanceof TimerError);
  assert.equal(inside.updateSelf.code, TIMER_ERROR, '到期后 rearm 必须用 insert，update 应报不存在');

  assert.equal(timer.hasTask('c', TRIGGER), true);
  assert.equal(timer.hasTask('d', TRIGGER), false);
  assert.equal(timer.hasTask('a', TRIGGER), true, '到期项已移除，回调内 insert 应成功重排');
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 3500);

  clock.advance(1500);
  assert.deepEqual(events, ['a', 'z', 'x', 'c2']);
  clock.advance(10000);
  assert.deepEqual(events, ['a', 'z', 'x', 'c2', 'a-rearmed'], '长推进后不能重复执行');
  timer.close();
});

// §9-8 异常隔离。
test('timer §9-8: 单个回调抛错不影响同批与后续调度，onError 收到信息', () => {
  const { clock, timer, errors } = createHarness(1000);
  const order = [];

  timer.insert('boom', TRIGGER, 2000, () => {
    order.push('boom');
    throw new Error('boom');
  });
  timer.insert('ok', TRIGGER, 2000, () => order.push('ok'));
  timer.insert('later', TRIGGER, 3000, () => order.push('later'));

  clock.advance(1000);
  assert.deepEqual(order, ['boom', 'ok']);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].error.message, 'boom');
  assert.deepEqual(errors[0].info, { taskId: 'boom', slot: TRIGGER, at: 2000 });

  clock.advance(1000);
  assert.deepEqual(order, ['boom', 'ok', 'later']);
  timer.close();
});

test('timer §9-8: onError 自身抛错被吞掉，不打断回调与定时链；缺省 onError 静默', () => {
  const clock = new FakeClock(1000);
  const timer = createTimer({
    clock,
    onError: () => {
      throw new Error('onError boom');
    },
  });
  const seen = [];
  timer.insert('a', TRIGGER, 2000, () => {
    seen.push('a');
    throw new Error('callback boom');
  });
  timer.insert('b', TRIGGER, 2000, () => seen.push('b'));
  timer.insert('c', TRIGGER, 3000, () => seen.push('c'));

  assert.doesNotThrow(() => clock.advance(1000));
  assert.deepEqual(seen, ['a', 'b']);
  assert.doesNotThrow(() => clock.advance(1000));
  assert.deepEqual(seen, ['a', 'b', 'c']);
  timer.close();

  const silentClock = new FakeClock(1000);
  const silentTimer = createTimer({ clock: silentClock });
  const silentSeen = [];
  silentTimer.insert('a', TRIGGER, 2000, () => {
    throw new Error('ignored');
  });
  silentTimer.insert('b', TRIGGER, 2000, () => silentSeen.push('b'));
  assert.doesNotThrow(() => silentClock.advance(1000));
  assert.deepEqual(silentSeen, ['b']);
  silentTimer.close();
});

// §9-9 长延时截断。
test('timer §9-9: 超过 MAX_ARM_DELAY 先截断，到点重新 arm，最终仍按原 at 触发', () => {
  const { clock, timer } = createHarness(1000);
  const calls = [];
  const target = 1000 + MAX_ARM_DELAY + 5000;

  timer.insert('long', TRIGGER, target, (...args) => calls.push(args));

  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].delayMs, MAX_ARM_DELAY);
  assert.equal(clock.pending()[0].dueAt, 1000 + MAX_ARM_DELAY);

  clock.advance(MAX_ARM_DELAY);
  assert.deepEqual(calls, [], '截断点不是原 at，不能提前触发');
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].delayMs, 5000);
  assert.equal(clock.pending()[0].dueAt, target);

  clock.advance(4999);
  assert.deepEqual(calls, []);
  clock.advance(1);
  assert.deepEqual(calls, [['long', TRIGGER, target]]);
  assert.equal(timer.hasTask('long', TRIGGER), false);
  timer.close();
});

// §9-10 时钟跳变。
test('timer §9-10: 时钟向前跳一次处理完所有到期项，顺序正确且不重复', () => {
  const { clock, timer } = createHarness(1000);
  const order = [];

  timer.insert('a', TRIGGER, 1500, () => order.push('a'));
  timer.insert('b', TRIGGER, 2000, () => order.push('b'));
  timer.insert('c', TRIGGER, 2500, () => order.push('c'));

  clock.jumpTo(3000);
  clock.advance(0);

  assert.deepEqual(order, ['a', 'b', 'c']);
  assert.equal(timer.hasTask('a', TRIGGER), false);
  assert.equal(timer.hasTask('b', TRIGGER), false);
  assert.equal(timer.hasTask('c', TRIGGER), false);
  assert.equal(clock.pendingCount(), 0);

  clock.advance(10000);
  assert.deepEqual(order, ['a', 'b', 'c'], '同一批到期项不能重复执行');
  timer.close();
});

test('timer §9-10: 时钟向后跳不丢项、不重复，仍按原 at 触发一次', () => {
  const { clock, timer } = createHarness(1000);
  const calls = [];

  timer.insert('a', TRIGGER, 2000, (...args) => calls.push(args));
  clock.jumpTo(500);
  clock.advance(0);
  assert.deepEqual(calls, [], '时间回退后不能提前触发');

  clock.advance(1499); // now 1999
  assert.deepEqual(calls, []);
  clock.advance(1); // now 2000
  assert.deepEqual(calls, [['a', TRIGGER, 2000]]);

  clock.advance(5000);
  assert.deepEqual(calls, [['a', TRIGGER, 2000]]);
  timer.close();
});

// §9-11 arm 幂等。
test('timer §9-11: 连续 arm 只保留一个系统 timeout；无条目时 arm 是空操作', () => {
  const { clock, timer } = createHarness(1000);

  timer.arm();
  timer.arm();
  assert.equal(clock.pendingCount(), 0);

  timer.insert('a', TRIGGER, 2000, () => {});
  const firstHandle = clock.pending()[0].id;
  timer.arm();
  timer.arm();
  timer.arm();

  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 2000);
  assert.ok(clock.clearedHandles().includes(firstHandle));

  timer.insert('b', TRIGGER, 1500, () => {});
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 1500);

  timer.delete('b', TRIGGER);
  timer.arm();
  assert.equal(clock.pendingCount(), 1);
  assert.equal(clock.pending()[0].dueAt, 2000);

  timer.delete('a', TRIGGER);
  timer.arm();
  timer.arm();
  assert.equal(clock.pendingCount(), 0);
  timer.close();
});

// §9-12 close。
test('timer §9-12: close 清句柄与条目，之后写操作抛错、hasTask false、重复 close 安全', () => {
  const { clock, timer } = createHarness(1000);
  const calls = [];
  timer.insert('a', TRIGGER, 2000, () => calls.push('a'));
  const staleHandle = clock.pending()[0].id;

  timer.close();
  assert.equal(clock.pendingCount(), 0);
  assert.equal(timer.hasTask('a', TRIGGER), false);

  assertTimerError(() => timer.insert('b', TRIGGER, 2000, () => {}), TIMER_ERROR);
  assertTimerError(() => timer.update('a', TRIGGER, 3000, () => {}), TIMER_ERROR);
  assertTimerError(() => timer.delete('a', TRIGGER), TIMER_ERROR);

  assert.doesNotThrow(() => timer.arm());
  assert.equal(clock.pendingCount(), 0);

  clock.fire(staleHandle);
  assert.deepEqual(calls, [], '关闭后陈旧回调不能执行');

  assert.doesNotThrow(() => timer.close());
  assert.doesNotThrow(() => timer.close());

  const empty = createTimer({ clock: new FakeClock(0) });
  assert.doesNotThrow(() => empty.close());
  assert.doesNotThrow(() => empty.close());
});

// §5: close 在回调批次内立即生效。
test('timer §5: 回调内 close 后同批剩余回调不执行，且不再排期', () => {
  const { clock, timer } = createHarness(1000);
  const calls = [];
  timer.insert('a', TRIGGER, 2000, () => {
    calls.push('a');
    timer.close();
  });
  timer.insert('b', TRIGGER, 2000, () => calls.push('b'));

  clock.advance(1000);

  assert.deepEqual(calls, ['a'], 'close 后同批剩余回调不应执行');
  assert.equal(clock.pendingCount(), 0, 'close 后不应再排期');
  assert.equal(timer.hasTask('b', TRIGGER), false);
  assert.doesNotThrow(() => timer.close());
});

// §9-13 陈旧回调。
test('timer §9-13: clear 后仍被执行的旧回调由 epoch 丢弃，不误触发', () => {
  const { clock, timer } = createHarness(1000);
  const calls = [];

  timer.insert('a', TRIGGER, 2000, () => calls.push('a'));
  const handleA = clock.pending()[0].id;

  timer.insert('b', TRIGGER, 1500, () => calls.push('b'));
  assert.ok(clock.clearedHandles().includes(handleA));
  clock.fire(handleA);
  assert.deepEqual(calls, [], '被更早条目替换掉的旧回调必须丢弃');

  clock.advance(500);
  assert.deepEqual(calls, ['b']);
  timer.delete('a', TRIGGER); // 清掉最初那条，避免干扰后续断言

  timer.insert('c', TRIGGER, 2500, () => calls.push('c'));
  const handleC = clock.pending()[0].id;
  timer.delete('c', TRIGGER);
  clock.fire(handleC);
  assert.deepEqual(calls, ['b'], 'delete 后陈旧回调必须丢弃');

  timer.insert('d', TRIGGER, 3000, () => calls.push('d'));
  const handleD = clock.pending()[0].id;
  timer.update('d', TRIGGER, 3500, () => calls.push('d-updated'));
  clock.fire(handleD);
  assert.deepEqual(calls, ['b'], 'update 后旧排期的回调必须丢弃');

  clock.advance(2000); // now 3500
  assert.deepEqual(calls, ['b', 'd-updated']);
  timer.close();
});

// §9-14 参数校验。
test('timer §9-14: 非法 slot、taskId、at、callback 抛 invalid-input', () => {
  const { clock, timer } = createHarness(1000);
  const cb = () => {};

  const badInserts = [
    ['非法 slot', 'a', 'cron', 2000, cb],
    ['undefined slot', 'a', undefined, 2000, cb],
    ['null slot', 'a', null, 2000, cb],
    ['空 taskId', '', TRIGGER, 2000, cb],
    ['null taskId', null, TRIGGER, 2000, cb],
    ['undefined taskId', undefined, TRIGGER, 2000, cb],
    ['数字 taskId', 42, TRIGGER, 2000, cb],
    ['NaN at', 'a', TRIGGER, Number.NaN, cb],
    ['Infinity at', 'a', TRIGGER, Number.POSITIVE_INFINITY, cb],
    ['-Infinity at', 'a', TRIGGER, Number.NEGATIVE_INFINITY, cb],
    ['字符串 at', 'a', TRIGGER, '2000', cb],
    ['null at', 'a', TRIGGER, null, cb],
    ['callback undefined', 'a', TRIGGER, 2000, undefined],
    ['callback null', 'a', TRIGGER, 2000, null],
    ['callback 对象', 'a', TRIGGER, 2000, {}],
  ];

  for (const [label, taskId, slot, at, callback] of badInserts) {
    assertTimerError(
      () => timer.insert(taskId, slot, at, callback),
      INVALID_INPUT,
    );
    assert.equal(clock.pendingCount(), 0, `${label}: 失败参数不能产生定时器`);
  }

  timer.insert('ok', TRIGGER, 2000, cb);
  assertTimerError(() => timer.update('ok', 'cron', 2000, cb), INVALID_INPUT);
  assertTimerError(() => timer.update('ok', TRIGGER, Number.NaN, cb), INVALID_INPUT);
  assertTimerError(() => timer.update('ok', TRIGGER, 2000, null), INVALID_INPUT);
  assertTimerError(() => timer.delete('', TRIGGER), INVALID_INPUT);
  assertTimerError(() => timer.delete('ok', 'cron'), INVALID_INPUT);
  assertTimerError(() => timer.hasTask('ok', 'cron'), INVALID_INPUT);
  assertTimerError(() => timer.hasTask('', TRIGGER), INVALID_INPUT);

  assert.equal(timer.hasTask('ok', TRIGGER), true, '失败的 update/delete 不能破坏原条目');
  assert.equal(clock.pendingCount(), 1);
  timer.close();
});

test('timer §9-14: 构造参数校验（clock 必传、onError 必须是函数）', () => {
  assertTimerError(() => createTimer(), INVALID_INPUT);
  assertTimerError(() => createTimer(null), INVALID_INPUT);
  assertTimerError(() => createTimer({}), INVALID_INPUT);
  assertTimerError(() => createTimer({ clock: {} }), INVALID_INPUT);
  assertTimerError(
    () => createTimer({ clock: { now: () => 0 } }),
    INVALID_INPUT,
  );
  assertTimerError(() => createTimer({ clock: new FakeClock(0), onError: 'log' }), INVALID_INPUT);
});

// ---- 覆盖率审计后的补测（P1/P2） ----

// P1: 回调 at 是排期时间，不是实际触发时间。
test('timer §3.3: 回调收到排期 at，而不是实际触发时钟', () => {
  const { clock, timer } = createHarness(1000);
  const seen = [];
  timer.insert('a', TRIGGER, 1500, (taskId, slot, at) => {
    seen.push({ taskId, slot, at, now: clock.now() });
  });
  const handle = clock.pending()[0].id;

  clock.jumpTo(9000); // 模拟休眠/时间跳变，系统定时器迟到才执行
  clock.fire(handle);

  assert.deepEqual(seen, [{ taskId: 'a', slot: TRIGGER, at: 1500, now: 9000 }]);
  timer.close();
});

// P1: update 保留原 seq，同 at 仍按首次插入 FIFO。
test('timer §3.2: update 保留原 seq，同刻顺序按首次插入', () => {
  const { clock, timer } = createHarness(1000);
  const order = [];
  timer.insert('a', TRIGGER, 3000, () => order.push('a'));
  timer.insert('b', TRIGGER, 2000, () => order.push('b'));
  timer.update('a', TRIGGER, 2000, () => order.push('a-updated'));

  clock.advance(1000); // now = 2000，两条同刻到期
  assert.deepEqual(order, ['a-updated', 'b'], 'update 不能改变首次插入顺序');
  timer.close();
});

// P1: 同批到期项已从索引移除，回调内不能取消，剩余条目仍执行。
test('timer §4.3: 同批到期项在回调内不可取消，剩余回调仍执行', () => {
  const { clock, timer } = createHarness(1000);
  const events = [];
  let deleteError = null;
  timer.insert('a', TRIGGER, 2000, () => {
    events.push('a');
    deleteError = capture(() => timer.delete('b', TRIGGER));
  });
  timer.insert('b', TRIGGER, 2000, () => events.push('b'));

  clock.advance(1000);

  assert.ok(deleteError instanceof TimerError);
  assert.equal(deleteError.code, TIMER_ERROR, '同批条目已从索引移除，delete 应报不存在');
  assert.deepEqual(events, ['a', 'b'], '已到期的同批条目不会被前面的回调取消');
  assert.equal(timer.hasTask('b', TRIGGER), false);
  timer.close();
});

// P2: update 到 at == now 合法，并按 0ms 立即到期。
test('timer §4.2: update 到 at == now 合法并立即到期', () => {
  const { clock, timer } = createHarness(1000);
  const calls = [];
  timer.insert('a', TRIGGER, 2000, () => calls.push('old'));
  timer.update('a', TRIGGER, 1000, () => calls.push('new'));

  assert.equal(clock.pending()[0].dueAt, 1000);
  clock.advance(0);
  assert.deepEqual(calls, ['new']);
  timer.close();
});

// P2: onError:null 与非对象 options 也属 invalid-input。
test('timer §3.1: onError null 与非对象 options 抛 invalid-input', () => {
  assertTimerError(() => createTimer(42), INVALID_INPUT);
  assertTimerError(() => createTimer({ clock: new FakeClock(0), onError: null }), INVALID_INPUT);
});

// P2: close 后 hasTask 优先返回 false，不做参数校验。
test('timer §3.2: close 后 hasTask 优先返回 false，不做参数校验', () => {
  const { timer } = createHarness(1000);
  timer.close();
  assert.equal(timer.hasTask('', 'cron'), false);
  assert.equal(timer.hasTask('a', TRIGGER), false);
});

// P2: Clock 自身抛错原样传播，不包装成 TimerError。
test('timer §7: clock.setTimeout 抛错原样传播', () => {
  const boom = new Error('clock boom');
  const clock = {
    now: () => 1000,
    setTimeout: () => {
      throw boom;
    },
    clearTimeout: () => {},
  };
  const timer = createTimer({ clock });

  assert.throws(
    () => timer.insert('a', TRIGGER, 2000, () => {}),
    (error) => error === boom,
  );
  assert.equal(timer.hasTask('a', TRIGGER), true, '条目已登记；环境故障不属于定时器状态错误');
  timer.close();
});
