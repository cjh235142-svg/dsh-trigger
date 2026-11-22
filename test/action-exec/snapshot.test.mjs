import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveTimeSnapshot } from '../../src/action-exec/snapshot.js';
import { makeLogger, shanghai } from './helpers.mjs';

const TZ = 'Asia/Shanghai';

test('snapshot: time.* 字段完整（Asia/Shanghai / 2026 春节）', () => {
  const triggerUtcTime = shanghai(2026, 2, 15, 9, 15, 30);
  const snapshot = resolveTimeSnapshot(triggerUtcTime, TZ);

  assert.deepEqual(snapshot, {
    year: 2026,
    month: 2,
    day: 15,
    hour: 9,
    minute: 15,
    second: 30,
    weekday: 7,
    weekdayName: 'sun',
    date: '2026-02-15',
    timestamp: triggerUtcTime,
    slot: 'work_morning',
    isWorkTime: true,
    isWorkday: false,
    isHoliday: true,
    holiday: '春节',
    holidayKnown: true,
  });
  assert.ok(Object.isFrozen(snapshot));
});

test('snapshot: 时区固定 —— 同一瞬间 UTC 与 Asia/Shanghai 的本地字段不同', () => {
  const instant = Date.UTC(2026, 0, 1, 0, 30, 0);
  const utc = resolveTimeSnapshot(instant, 'UTC');
  const cn = resolveTimeSnapshot(instant, TZ);

  assert.equal(utc.date, '2026-01-01');
  assert.equal(utc.hour, 0);
  assert.equal(utc.minute, 30);
  assert.equal(utc.slot, 'sleep');

  assert.equal(cn.date, '2026-01-01');
  assert.equal(cn.hour, 8);
  assert.equal(cn.minute, 30);
  assert.equal(cn.slot, 'work_morning');
  assert.equal(cn.timestamp, instant);
});

test('snapshot: 周末调休上班、春节放假、普通周六', () => {
  const makeup = resolveTimeSnapshot(shanghai(2026, 2, 14, 10, 0, 0), TZ);
  assert.equal(makeup.weekday, 6);
  assert.equal(makeup.weekdayName, 'sat');
  assert.equal(makeup.isWorkday, true);
  assert.equal(makeup.isHoliday, false);
  assert.equal(makeup.holiday, null);
  assert.equal(makeup.holidayKnown, true);

  const spring = resolveTimeSnapshot(shanghai(2026, 2, 15, 10, 0, 0), TZ);
  assert.equal(spring.isHoliday, true);
  assert.equal(spring.holiday, '春节');
  assert.equal(spring.isWorkday, false);

  const plainSaturday = resolveTimeSnapshot(shanghai(2026, 11, 21, 10, 0, 0), TZ);
  assert.equal(plainSaturday.weekday, 6);
  assert.equal(plainSaturday.isWorkday, false);
  assert.equal(plainSaturday.isHoliday, false);
  assert.equal(plainSaturday.holiday, null);
  assert.equal(plainSaturday.holidayKnown, true);
});

test('snapshot: 未收录年份 holidayKnown=false，只按周末判断工作日', () => {
  const wednesday = resolveTimeSnapshot(shanghai(2030, 6, 5, 10, 0, 0), TZ);
  assert.equal(wednesday.holidayKnown, false);
  assert.equal(wednesday.isHoliday, false);
  assert.equal(wednesday.holiday, null);
  assert.equal(wednesday.isWorkday, true);

  const saturday = resolveTimeSnapshot(shanghai(2030, 6, 8, 10, 0, 0), TZ);
  assert.equal(saturday.holidayKnown, false);
  assert.equal(saturday.isWorkday, false);
});

test('snapshot: 一天 8 个时间段与 4 个主分割点（左闭右开）', () => {
  const cases = [
    [0, 0, 'sleep', false],
    [7, 29, 'sleep', false],
    [7, 30, 'dawn', false],
    [8, 29, 'dawn', false],
    [8, 30, 'work_morning', true],
    [11, 59, 'work_morning', true],
    [12, 0, 'lunch', false],
    [13, 29, 'lunch', false],
    [13, 30, 'work_afternoon', true],
    [17, 29, 'work_afternoon', true],
    [17, 30, 'evening', false],
    [18, 59, 'evening', false],
    [19, 0, 'dinner', false],
    [19, 59, 'dinner', false],
    [20, 0, 'night', false],
    [22, 59, 'night', false],
    [23, 0, 'sleep', false],
    [23, 59, 'sleep', false],
  ];

  for (const [hour, minute, slot, isWorkTime] of cases) {
    const snapshot = resolveTimeSnapshot(shanghai(2026, 11, 18, hour, minute, 0), TZ);
    assert.equal(snapshot.slot, slot, `${hour}:${String(minute).padStart(2, '0')}`);
    assert.equal(snapshot.isWorkTime, isWorkTime, `${hour}:${String(minute).padStart(2, '0')}`);
  }
});

test('snapshot: time.slot 只按时间切分，不区分工作日/节假日', () => {
  const holidayMorning = resolveTimeSnapshot(shanghai(2026, 2, 15, 9, 0, 0), TZ);
  assert.equal(holidayMorning.slot, 'work_morning');
  assert.equal(holidayMorning.isWorkTime, true);
  assert.equal(holidayMorning.isWorkday, false);
});

test('snapshot: holidayYears 覆盖内置年份（整体替换）并可补充新年度', () => {
  const extra = { 2030: { holidays: { '2030-06-05': '测试节' }, workdays: [] } };
  const added = resolveTimeSnapshot(shanghai(2030, 6, 5, 10, 0, 0), TZ, { holidayYears: extra });
  assert.equal(added.holidayKnown, true);
  assert.equal(added.isHoliday, true);
  assert.equal(added.holiday, '测试节');
  assert.equal(added.isWorkday, false);

  // 只补充新年度时，内置年份保持不变
  const builtin = resolveTimeSnapshot(shanghai(2026, 2, 15, 10, 0, 0), TZ, {
    holidayYears: extra,
  });
  assert.equal(builtin.holidayKnown, true);
  assert.equal(builtin.holiday, '春节');

  const replacement = { 2026: { holidays: {}, workdays: [] } };
  const replaced = resolveTimeSnapshot(shanghai(2026, 2, 15, 10, 0, 0), TZ, {
    holidayYears: replacement,
  });
  assert.equal(replaced.holidayKnown, true);
  assert.equal(replaced.isHoliday, false);
  assert.equal(replaced.holiday, null);
  assert.equal(replaced.isWorkday, false); // 周日且不再放假
});

test('snapshot: 未收录年份每天只 warn 一次；不传 logger 不抛错', () => {
  const { logger, warnings } = makeLogger();
  const warnState = new Set();

  resolveTimeSnapshot(shanghai(2030, 6, 5, 10, 0, 0), TZ, { logger, warnState });
  resolveTimeSnapshot(shanghai(2030, 6, 5, 18, 0, 0), TZ, { logger, warnState });
  assert.equal(warnings().length, 1);

  resolveTimeSnapshot(shanghai(2030, 6, 6, 10, 0, 0), TZ, { logger, warnState });
  assert.equal(warnings().length, 2);

  assert.doesNotThrow(() => resolveTimeSnapshot(shanghai(2030, 6, 7, 10, 0, 0), TZ));
});

test('snapshot: 非法时间戳抛 TypeError', () => {
  assert.throws(() => resolveTimeSnapshot(Number.NaN, TZ), TypeError);
  assert.throws(() => resolveTimeSnapshot('2026-01-01', TZ), TypeError);
});

test('B14 snapshot: executor 注入 calendar 时优先用运行时数据；createTimeSnapshot 可复用', async () => {
  const { makeExecutor, shanghai } = await import('./helpers.mjs');
  const calendarYears = Object.freeze({
    2026: Object.freeze({
      holidays: Object.freeze({ '2026-06-01': '运行时节日' }),
      workdays: Object.freeze([]),
    }),
  });
  const calendar = { getYears: () => calendarYears };
  const { executor } = makeExecutor({ calendar });

  const snapshot = executor.createTimeSnapshot(shanghai(2026, 6, 1, 10, 0, 0));
  assert.equal(snapshot.holiday, '运行时节日');
  assert.equal(snapshot.isHoliday, true);
  assert.equal(snapshot.isWorkday, false);

  // 未注入 timeSnapshot 时 createContext 使用 clock.now() 生成快照
  const { context } = executor.createContext({ task: { taskId: 't', sessionId: 's' } });
  assert.equal(typeof context.getVar, 'function');
});

test('B14 snapshot: calendar 缺少 getYears → invalid-input', async () => {
  const { createActionExecutor } = await import('../../src/action-exec/index.js');
  const { makeEngine, makeClock, makeLogger, makePoolStore, makeTaskStorage } = await import(
    './helpers.mjs'
  );
  const poolStore = makePoolStore();
  assert.throws(
    () =>
      createActionExecutor({
        taskStorage: makeTaskStorage(),
        poolStore,
        expressionEngine: makeEngine({ poolStore }),
        clock: makeClock(shanghai(2026, 2, 15, 9, 0, 0)),
        logger: makeLogger().logger,
        calendar: {},
      }),
    (error) => error?.name === 'StoreError' && error.code === 'invalid-input',
  );
});

test('B14 snapshot: calendar 提供的数据作为权威集合（不复活内置年份）', async () => {
  const { makeExecutor, shanghai } = await import('./helpers.mjs');
  // 2026 存在但 holidays 为空：内置 2026 春节不应被合并回来。
  const calendar = {
    getYears: () => Object.freeze({
      2026: Object.freeze({ holidays: Object.freeze({}), workdays: Object.freeze([]) }),
    }),
  };
  const { executor } = makeExecutor({ calendar });
  const snapshot = executor.createTimeSnapshot(shanghai(2026, 2, 15, 9, 0, 0));
  assert.equal(snapshot.holidayKnown, true);
  assert.equal(snapshot.isHoliday, false);
  assert.equal(snapshot.holiday, null);
});

test('B14 snapshot: calendar.getYears() 返回 undefined/null → 回退 holidayYears', async () => {
  const { makeExecutor, shanghai } = await import('./helpers.mjs');
  const extra = { 2030: { holidays: { '2030-06-05': '测试节' }, workdays: [] } };

  for (const empty of [undefined, null]) {
    const { executor } = makeExecutor({
      calendar: { getYears: () => empty },
      holidayYears: extra,
    });
    const snapshot = executor.createTimeSnapshot(shanghai(2030, 6, 5, 10, 0, 0));
    assert.equal(snapshot.holidayKnown, true, String(empty));
    assert.equal(snapshot.isHoliday, true, String(empty));
    assert.equal(snapshot.holiday, '测试节', String(empty));
    assert.equal(snapshot.isWorkday, false, String(empty));
  }
});
