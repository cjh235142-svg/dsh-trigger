import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CALENDAR_SOURCE,
  CHINA_HOLIDAY_YEARS,
  TIME_SLOTS,
  WORK_TIME_SLOTS,
  holidayInfo,
  mergeHolidayYears,
  timeSlotOf,
} from '../../src/core/calendar.js';

test('calendar: 内置数据来源元信息（MIT / 上游仓库）', () => {
  assert.equal(CALENDAR_SOURCE.repo, 'NateScarlet/holiday-cn');
  assert.equal(CALENDAR_SOURCE.license, 'MIT');
  assert.ok(Object.isFrozen(CALENDAR_SOURCE));
  assert.ok(Object.isFrozen(CHINA_HOLIDAY_YEARS));
  assert.ok(CHINA_HOLIDAY_YEARS[2026]);
});

test('calendar: 一天时间段的边界（左闭右开）', () => {
  assert.equal(TIME_SLOTS.length, 9);
  assert.deepEqual([...WORK_TIME_SLOTS], ['work_morning', 'work_afternoon']);

  const cases = [
    [0, 0, 'sleep'],
    [7, 29, 'sleep'],
    [7, 30, 'dawn'],
    [8, 29, 'dawn'],
    [8, 30, 'work_morning'],
    [11, 59, 'work_morning'],
    [12, 0, 'lunch'],
    [13, 29, 'lunch'],
    [13, 30, 'work_afternoon'],
    [17, 29, 'work_afternoon'],
    [17, 30, 'evening'],
    [18, 59, 'evening'],
    [19, 0, 'dinner'],
    [19, 59, 'dinner'],
    [20, 0, 'night'],
    [22, 59, 'night'],
    [23, 0, 'sleep'],
    [23, 59, 'sleep'],
  ];
  for (const [hour, minute, slot] of cases) {
    assert.equal(timeSlotOf(hour, minute), slot, `${hour}:${minute}`);
  }
  assert.throws(() => timeSlotOf(24, 0), TypeError);
  assert.throws(() => timeSlotOf(1.5, 0), TypeError);
  assert.throws(() => timeSlotOf(0, 60), TypeError);
});

test('calendar: 节假日与调休上班日（2026 春节）', () => {
  const eve = holidayInfo('2026-02-14'); // 周六调休上班
  assert.deepEqual(eve, { known: true, isHoliday: false, isWorkday: true, holiday: null });

  const first = holidayInfo('2026-02-15'); // 春节放假
  assert.deepEqual(first, { known: true, isHoliday: true, isWorkday: false, holiday: '春节' });

  const last = holidayInfo('2026-02-23'); // 春节最后一天
  assert.equal(last.isHoliday, true);
  assert.equal(last.isWorkday, false);

  const after = holidayInfo('2026-02-24'); // 周二正常上班
  assert.deepEqual(after, { known: true, isHoliday: false, isWorkday: true, holiday: null });
});

test('calendar: 普通周末、国庆、调休周末', () => {
  assert.deepEqual(holidayInfo('2026-11-21'), {
    known: true,
    isHoliday: false,
    isWorkday: false,
    holiday: null,
  });
  assert.equal(holidayInfo('2026-11-20').isWorkday, true);
  const nationalDay = holidayInfo('2026-10-01');
  assert.equal(nationalDay.isHoliday, true);
  assert.equal(nationalDay.holiday, '国庆节');
  assert.equal(holidayInfo('2025-01-26').isWorkday, true, '调休周日上班');
  assert.equal(holidayInfo('2025-01-28').holiday, '春节');
});

test('calendar: 未收录年份回退周末规则，known=false', () => {
  const weekday = holidayInfo('2035-03-05'); // 周一
  assert.deepEqual(weekday, {
    known: false,
    isHoliday: false,
    isWorkday: true,
    holiday: null,
  });
  const weekend = holidayInfo('2035-03-03'); // 周六
  assert.equal(weekend.known, false);
  assert.equal(weekend.isWorkday, false);
});

test('calendar: 覆盖数据按年整体替换，非法数据拒绝', () => {
  const merged = mergeHolidayYears(CHINA_HOLIDAY_YEARS, {
    2030: {
      holidays: { '2030-01-01': '元旦' },
      workdays: ['2030-01-05'],
    },
  });
  assert.equal(holidayInfo('2030-01-01', merged).holiday, '元旦');
  assert.equal(holidayInfo('2030-01-05', merged).isWorkday, true);
  assert.equal(holidayInfo('2030-01-02', merged).isWorkday, true);

  // 覆盖 2026 后，原先内置的春节不再生效（整体替换）
  const replaced = mergeHolidayYears(CHINA_HOLIDAY_YEARS, {
    2026: { holidays: {}, workdays: [] },
  });
  assert.equal(holidayInfo('2026-02-15', replaced).known, true);
  assert.equal(holidayInfo('2026-02-15', replaced).isHoliday, false);

  assert.throws(() => mergeHolidayYears(CHINA_HOLIDAY_YEARS, { 2030: { holidays: { bad: 'x' } } }), TypeError);
  assert.throws(() => mergeHolidayYears(CHINA_HOLIDAY_YEARS, { 2030: { workdays: ['2030-13-01'] } }), TypeError);
  assert.throws(() => holidayInfo('2026-02-30'), TypeError);
});
