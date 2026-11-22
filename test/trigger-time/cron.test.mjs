import test from 'node:test';
import assert from 'node:assert/strict';

import { SLOT } from '../../src/contracts/index.js';
import { CronTrigger, nextCron, parseCronExpression } from '../../src/trigger-time/cron.js';
import { isInvalidConfigTriggerError, makeHarness, makeTask } from './helpers.mjs';

const TRIGGER = SLOT.TRIGGER;
const NEW_YORK = 'America/New_York';
const UTC = 'UTC';

/**
 * @param {Set<number>} set
 * @returns {number[]}
 */
function sorted(set) {
  return [...set].sort((a, b) => a - b);
}

/**
 * @param {string} expression
 * @param {number} from
 * @param {string} [timeZone]
 */
function next(expression, from, timeZone = UTC) {
  return nextCron(expression, from, timeZone);
}

test('B11 §10-11: cron 字段解析 — * / 数字 / 范围 / 列表 / 步长', () => {
  const parsed = parseCronExpression('*/15 9-11 1,15 * 1-5');
  assert.deepEqual(sorted(parsed.minutes), [0, 15, 30, 45]);
  assert.deepEqual(sorted(parsed.hours), [9, 10, 11]);
  assert.deepEqual(sorted(parsed.days), [1, 15]);
  assert.deepEqual(sorted(parsed.months), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(sorted(parsed.weekdays), [1, 2, 3, 4, 5]);
});

test('B11 §10-11: cron 周日 0/7 都归一化为 0；范围/步长按字段边界展开', () => {
  assert.deepEqual(sorted(parseCronExpression('0 0 * * 7').weekdays), [0]);
  assert.deepEqual(sorted(parseCronExpression('0 0 * * 0,7').weekdays), [0]);
  assert.deepEqual(sorted(parseCronExpression('0 0 * * 0-7').weekdays), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(sorted(parseCronExpression('0 0 * * */2').weekdays), [0, 2, 4, 6]);
  assert.deepEqual(sorted(parseCronExpression('0 0 * 1-12/3 *').months), [1, 4, 7, 10]);
  assert.deepEqual(sorted(parseCronExpression('5-10/2 * * * *').minutes), [5, 7, 9]);
});

test('B11 §10-11: cron 记录日/周的 * 标志（Vixie OR 语义用）', () => {
  const bothStar = parseCronExpression('0 0 * * *');
  assert.equal(bothStar.dayOfMonthStar, true);
  assert.equal(bothStar.dayOfWeekStar, true);

  const domRestricted = parseCronExpression('0 0 1 * *');
  assert.equal(domRestricted.dayOfMonthStar, false);
  assert.equal(domRestricted.dayOfWeekStar, true);

  const dowRestricted = parseCronExpression('0 0 * * 1');
  assert.equal(dowRestricted.dayOfMonthStar, true);
  assert.equal(dowRestricted.dayOfWeekStar, false);

  // 只有字面量 * 才是未限定；*/n、a-b/n 都是限定字段。
  const domStep = parseCronExpression('0 0 */2 * *');
  assert.equal(domStep.dayOfMonthStar, false);
  assert.equal(domStep.dayOfWeekStar, true);
  assert.deepEqual(sorted(domStep.days), [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]);

  const dowStep = parseCronExpression('0 0 * * */2');
  assert.equal(dowStep.dayOfMonthStar, true);
  assert.equal(dowStep.dayOfWeekStar, false);
  assert.deepEqual(sorted(dowStep.weekdays), [0, 2, 4, 6]);

  assert.equal(parseCronExpression('0 0 1-31/2 * *').dayOfMonthStar, false);
});

test('B11 §10-11: parseCronExpression 直接拒绝非字符串', () => {
  for (const value of [undefined, null, 42, [], {}]) {
    assert.throws(
      () => parseCronExpression(value),
      (error) => isInvalidConfigTriggerError(error),
      String(value),
    );
  }
});

test('B11 §10-11: nextCron 严格大于 from，跨日/跨月', () => {
  // 同一天稍后
  assert.equal(
    next('0 9 * * *', Date.UTC(2026, 0, 1, 0, 0, 0)),
    Date.UTC(2026, 0, 1, 9, 0, 0),
  );
  // from 正好等于匹配点 → 下一个匹配点
  assert.equal(
    next('0 9 * * *', Date.UTC(2026, 0, 1, 9, 0, 0)),
    Date.UTC(2026, 0, 2, 9, 0, 0),
  );
  // 当天已过 → 次日
  assert.equal(
    next('0 9 * * *', Date.UTC(2026, 0, 1, 10, 0, 0)),
    Date.UTC(2026, 0, 2, 9, 0, 0),
  );
  // 跨月
  assert.equal(
    next('0 0 1 * *', Date.UTC(2026, 0, 15, 0, 0, 0)),
    Date.UTC(2026, 1, 1, 0, 0, 0),
  );
  // 跨年
  assert.equal(
    next('0 0 1 1 *', Date.UTC(2026, 5, 1, 0, 0, 0)),
    Date.UTC(2027, 0, 1, 0, 0, 0),
  );
});

test('B11 §10-11: nextCron 步长/列表/范围/星期', () => {
  assert.equal(
    next('*/15 * * * *', Date.UTC(2026, 0, 1, 12, 7, 0)),
    Date.UTC(2026, 0, 1, 12, 15, 0),
  );
  assert.equal(
    next('0,30 9-17 * * *', Date.UTC(2026, 0, 1, 9, 10, 0)),
    Date.UTC(2026, 0, 1, 9, 30, 0),
  );
  // 2026-01-01 是周四；下一个周一 12:00
  assert.equal(
    next('0 12 * * 1', Date.UTC(2026, 0, 1, 0, 0, 0)),
    Date.UTC(2026, 0, 5, 12, 0, 0),
  );
  // 日与周都限定 → OR：每月 1 号或每周一，从 1/2 起最近的是 1/5 周一
  assert.equal(
    next('0 0 1 * 1', Date.UTC(2026, 0, 2, 0, 0, 0)),
    Date.UTC(2026, 0, 5, 0, 0, 0),
  );
});

test('B11 §10-11: DOM/DOW 的 */n 是限定字段（star/OR 语义）', () => {
  const SH = 'Asia/Shanghai';
  // 2026-11-22 00:00 +08（周日）
  const from = Date.UTC(2026, 10, 21, 16, 0, 0);

  // DOM 的 */2 从字段下界 1 展开 → 奇数日；22 日不匹配，下一次是 23 日。
  assert.equal(
    nextCron('0 0 */2 * *', from, SH),
    Date.UTC(2026, 10, 22, 16, 0, 0),
    '*/2 不是未限定；22 日为偶数不匹配，下一次 23 日',
  );
  // DOW 的 */2 = {0,2,4,6}（周日/二/四/六）；从周日 00:00 起下一个是周二 24 日。
  assert.equal(
    nextCron('0 0 * * */2', from, SH),
    Date.UTC(2026, 10, 23, 16, 0, 0),
    'DOW */2 只匹配偶数星期',
  );
  // 两者都限定 → OR：周一或奇数日；23 日两者都命中。
  assert.equal(
    nextCron('0 0 */2 * 1', from, SH),
    Date.UTC(2026, 10, 22, 16, 0, 0),
    '两个字段都受限时取 OR',
  );
  // 若把 */2 误当成未限定，这里会退化成只看周日（下一次 11-29）；正确结果是 23 日（奇数日）。
  assert.equal(
    nextCron('0 0 */2 * 0', from, SH),
    Date.UTC(2026, 10, 22, 16, 0, 0),
    'DOM */2 已限定，与 DOW 取 OR',
  );
});

test('B11 §10-11: nextCron 闰年 2/29 与 4 年搜索上限', () => {
  assert.equal(
    next('0 0 29 2 *', Date.UTC(2025, 0, 1, 0, 0, 0)),
    Date.UTC(2028, 1, 29, 0, 0, 0),
  );
  // 2100 不是闰年，下一次 2/29 在 2104，超出 4 年 → null
  assert.equal(next('0 0 29 2 *', Date.UTC(2097, 2, 1, 0, 0, 0)), null);
  // 2 月 31 日永不匹配
  assert.equal(next('0 0 31 2 *', Date.UTC(2026, 0, 1, 0, 0, 0)), null);
});

test('B11 §10-11: nextCron 时区不同 → 同一 wall-clock 不同 epoch', () => {
  const from = Date.UTC(2026, 0, 1, 0, 0, 0);
  assert.equal(next('0 9 * * *', from, UTC), Date.UTC(2026, 0, 1, 9, 0, 0));
  // 纽约冬令时 09:00 = 14:00Z
  assert.equal(next('0 9 * * *', from, NEW_YORK), Date.UTC(2026, 0, 1, 14, 0, 0));
});

test('B11 §10-11 DST: spring forward 当天 02:30 不存在 → 跳过到次日', () => {
  // from = 2026-03-07T12:00Z（纽约 3/7 07:00 EST）
  const result = next('30 2 * * *', Date.UTC(2026, 2, 7, 12, 0, 0), NEW_YORK);
  // 3/8 02:30 gap 被跳过；3/9 02:30 EDT = 06:30Z
  assert.equal(result, Date.UTC(2026, 2, 9, 6, 30, 0));
});

test('B11 §10-11 DST: fall back 重复时间取较早，且只触发一次', () => {
  const early = Date.UTC(2026, 10, 1, 5, 30, 0); // 11/1 01:30 EDT
  const nextAfterEarly = next('30 1 * * *', early, NEW_YORK);
  // 同一天 01:30 EST（06:30Z）不重复触发；下一次是 11/2 01:30 EST
  assert.equal(nextAfterEarly, Date.UTC(2026, 10, 2, 6, 30, 0));

  // 从 fall-back 之前找 → 较早瞬间
  assert.equal(next('30 1 * * *', Date.UTC(2026, 9, 31, 12, 0, 0), NEW_YORK), early);
});

test('B11 §10-11: nextCron 参数校验（from 必须是有限数字）', () => {
  assert.throws(() => nextCron('* * * * *', Number.NaN, UTC), TypeError);
  assert.throws(() => nextCron('* * * * *', Infinity, UTC), TypeError);
  assert.throws(() => nextCron('* * * * *', '1000', UTC), TypeError);
});

// ---- CronTrigger 生命周期 ----

test('B11 §10-11: cron listen 用 nextCron(now) 插入 trigger 槽', () => {
  const harness = makeHarness({
    timeZone: UTC,
    now: Date.UTC(2026, 0, 1, 0, 0, 0),
  });
  const trigger = new CronTrigger();
  const task = makeTask({
    taskId: 'cron-1',
    triggerType: 'cron',
    triggerConfig: { kind: 'cron', expression: '0 9 * * *' },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.inserts().length, 1);
  assert.equal(harness.timer.get(task.taskId).at, Date.UTC(2026, 0, 1, 9, 0, 0));
  assert.equal(trigger.isSingleShot(task), false);
  assert.equal(trigger.nextAt(harness.ctx, task), Date.UTC(2026, 0, 1, 9, 0, 0));
});

test('B11 §10-11: cron 触发后先 rearm 再发消息，triggerUtcTime=now', () => {
  const harness = makeHarness({ timeZone: UTC });
  const trigger = new CronTrigger();
  const task = makeTask({
    taskId: 'cron-2',
    triggerType: 'cron',
    triggerConfig: { kind: 'cron', expression: '0 9 * * *' },
  });
  harness.taskStorage.putTask(task);
  trigger.listen(harness.ctx, task);

  const firstAt = harness.timer.get(task.taskId).at;
  harness.clock.set(firstAt);
  harness.timer.fire(task.taskId);

  assert.equal(harness.sendTrigger.messages.length, 1);
  assert.equal(harness.sendTrigger.messages[0].isSingleTask, false);
  assert.equal(harness.sendTrigger.messages[0].triggerUtcTime, firstAt);
  assert.equal(harness.timer.get(task.taskId).at, Date.UTC(2026, 0, 2, 9, 0, 0));
});

test('B11 §10-11 DST: cron trigger 在 spring forward 当天直接排到次日', () => {
  const harness = makeHarness({
    timeZone: NEW_YORK,
    now: Date.UTC(2026, 2, 7, 12, 0, 0),
  });
  const trigger = new CronTrigger();
  const task = makeTask({
    taskId: 'cron-dst',
    triggerType: 'cron',
    triggerConfig: { kind: 'cron', expression: '30 2 * * *' },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.get(task.taskId).at, Date.UTC(2026, 2, 9, 6, 30, 0));
});

test('B11: cron 无下一次（2/31）→ 不排期，log debug', () => {
  const harness = makeHarness({ timeZone: UTC });
  const trigger = new CronTrigger();
  const task = makeTask({
    taskId: 'cron-none',
    triggerType: 'cron',
    triggerConfig: { kind: 'cron', expression: '0 0 31 2 *' },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.size(), 0);
  assert.equal(trigger.nextAt(harness.ctx, task), null);
  assert.match(harness.log.text('debug'), /cron-none/);
});

test('B11: cron remove 删除已有槽，缺失时静默', () => {
  const harness = makeHarness({ timeZone: UTC });
  const trigger = new CronTrigger();
  const task = makeTask({ taskId: 'cron-remove' });

  assert.doesNotThrow(() => trigger.remove(harness.ctx, task));
  assert.equal(harness.timer.deletes().length, 0);

  harness.timer.insert(task.taskId, TRIGGER, harness.clock.now() + 1000, () => {});
  trigger.remove(harness.ctx, task);

  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.timer.deletes().length, 1);
});

test('B11 §5.4: DOM/DOW 同时受限取 OR；*/n 是限定字段', () => {
  // 2026-01-31 之后：2/1 周日，DOM=1 命中；只有 DOW-only 实现会跳过。
  assert.equal(next('0 0 1 * 1', Date.UTC(2026, 0, 31, 12), UTC), Date.UTC(2026, 1, 1, 0));
  // '0 0 */1 * 1' 的 DOM 集合是 1..31（限定但覆盖全部日期），与周一取 OR → 每天；
  // 只有把 */1 当成未限定（bug）时才会退化成一星期一次。
  assert.equal(next('0 0 */1 * 1', Date.UTC(2026, 0, 1, 12), UTC), Date.UTC(2026, 0, 2, 0));
});
