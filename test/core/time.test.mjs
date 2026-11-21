import test from 'node:test';
import assert from 'node:assert/strict';

import { localTimeParts, weekdayOfDate } from '../../src/core/time.js';

test('time: localTimeParts 按指定时区输出字段', () => {
  // 2026-11-21T02:30:00Z == 上海 10:30、UTC 02:30
  const ms = Date.UTC(2026, 10, 21, 2, 30, 0);
  const shanghai = localTimeParts(ms, 'Asia/Shanghai');
  assert.deepEqual(shanghai, {
    year: 2026,
    month: 11,
    day: 21,
    hour: 10,
    minute: 30,
    second: 0,
    weekday: 6,
    weekdayName: 'sat',
    date: '2026-11-21',
    timestamp: ms,
  });

  const utc = localTimeParts(ms, 'UTC');
  assert.equal(utc.hour, 2);
  assert.equal(utc.minute, 30);
  assert.equal(utc.date, '2026-11-21');
});

test('time: 跨日与 weekday 映射（周一=1，周日=7）', () => {
  const monday = localTimeParts(Date.UTC(2026, 10, 23, 12), 'UTC');
  assert.equal(monday.weekday, 1);
  assert.equal(monday.weekdayName, 'mon');

  const sunday = localTimeParts(Date.UTC(2026, 10, 22, 12), 'UTC');
  assert.equal(sunday.weekday, 7);
  assert.equal(sunday.weekdayName, 'sun');

  // 上海时间已跨日
  const crossing = localTimeParts(Date.UTC(2026, 10, 21, 17, 0), 'Asia/Shanghai');
  assert.equal(crossing.date, '2026-11-22');
  assert.equal(crossing.hour, 1);
});

test('time: 非法输入抛 TypeError', () => {
  assert.throws(() => localTimeParts(Number.NaN, 'UTC'), TypeError);
  assert.throws(() => localTimeParts('x', 'UTC'), TypeError);
  assert.throws(() => weekdayOfDate('2026-11-31'));
  assert.throws(() => weekdayOfDate(20261121));
});

test('time: weekdayOfDate 与 localTimeParts 一致', () => {
  assert.equal(weekdayOfDate('2026-11-21'), 6);
  assert.equal(weekdayOfDate('2026-11-23'), 1);
  assert.equal(weekdayOfDate('2026-11-22'), 7);
});
