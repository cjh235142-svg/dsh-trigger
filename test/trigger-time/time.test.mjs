import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DAY_MS,
  epochToLocal,
  formatLocalDateTime,
  localToEpoch,
  parseLocalDateTime,
} from '../../src/trigger-time/time.js';

const NEW_YORK = 'America/New_York';
const SHANGHAI = 'Asia/Shanghai';
const UTC = 'UTC';

test('B11 §10-13: parseLocalDateTime 解析合法 wall-clock，非法返回 null', () => {
  assert.deepEqual(parseLocalDateTime('2026-01-02T03:04:05'), {
    year: 2026,
    month: 1,
    day: 2,
    hour: 3,
    minute: 4,
    second: 5,
  });
  assert.deepEqual(parseLocalDateTime('2024-02-29T23:59:59'), {
    year: 2024,
    month: 2,
    day: 29,
    hour: 23,
    minute: 59,
    second: 59,
  });

  const invalid = [
    null,
    undefined,
    42,
    '',
    '2026-01-02',
    '2026-01-02 03:04:05',
    '2026-1-2T03:04:05',
    '2026-01-02T03:04',
    '2026-01-02T24:00:00',
    '2026-01-02T03:60:00',
    '2026-01-02T03:04:60',
    '2026-02-30T00:00:00',
    '2023-02-29T00:00:00',
    '2026-13-01T00:00:00',
    '2026-00-01T00:00:00',
    '2026-01-00T00:00:00',
    '2026-01-02T03:04:05Z',
    '2026-01-02T03:04:05.000',
    ' 2026-01-02T03:04:05',
  ];
  for (const value of invalid) {
    assert.equal(parseLocalDateTime(value), null, `应拒绝 ${String(value)}`);
  }
});

test('B11 §10-13: formatLocalDateTime 与 parseLocalDateTime 互逆', () => {
  const text = '2026-07-01T12:34:56';
  assert.equal(formatLocalDateTime(parseLocalDateTime(text)), text);
});

test('B11 §10-13: localToEpoch 按 IANA 时区解释 wall-clock，不依赖宿主时区', () => {
  assert.equal(localToEpoch('2026-07-01T12:00:00', UTC), Date.UTC(2026, 6, 1, 12, 0, 0));
  // 纽约夏令时 UTC-4
  assert.equal(
    localToEpoch('2026-07-01T12:00:00', NEW_YORK),
    Date.UTC(2026, 6, 1, 16, 0, 0),
  );
  // 纽约冬令时 UTC-5
  assert.equal(
    localToEpoch('2026-01-15T12:00:00', NEW_YORK),
    Date.UTC(2026, 0, 15, 17, 0, 0),
  );
  // 上海全年 UTC+8
  assert.equal(
    localToEpoch('2026-01-01T00:00:00', SHANGHAI),
    Date.UTC(2025, 11, 31, 16, 0, 0),
  );
});

test('B11 §10-13: epochToLocal 按 IANA 时区格式化，含跨日边界', () => {
  assert.equal(epochToLocal(Date.UTC(2026, 0, 1, 16, 0, 0), SHANGHAI), '2026-01-02T00:00:00');
  assert.equal(epochToLocal(Date.UTC(2026, 0, 1, 5, 0, 0), NEW_YORK), '2026-01-01T00:00:00');
  assert.equal(epochToLocal(Date.UTC(2026, 6, 1, 16, 0, 0), NEW_YORK), '2026-07-01T12:00:00');
  assert.equal(epochToLocal(Date.UTC(2026, 0, 1, 0, 0, 0), UTC), '2026-01-01T00:00:00');
});

test('B11 §10-13: epochToLocal(localToEpoch(x)) 还原 wall-clock（普通日期）', () => {
  const cases = [
    ['2026-01-01T00:00:00', SHANGHAI],
    ['2026-12-31T23:59:59', SHANGHAI],
    ['2026-07-01T12:34:56', NEW_YORK],
    ['2026-01-15T00:00:00', NEW_YORK],
    ['2024-02-29T23:59:59', UTC],
  ];
  for (const [text, tz] of cases) {
    const epoch = localToEpoch(text, tz);
    assert.equal(typeof epoch, 'number');
    assert.equal(epochToLocal(epoch, tz), text);
  }
});

test('B11 DST: 2026-03-08 02:30 在 America/New_York 不存在（spring forward gap）', () => {
  // 02:00 EST 直接跳到 03:00 EDT，02:30 没有对应瞬间。
  assert.equal(localToEpoch('2026-03-08T02:30:00', NEW_YORK), null);
  assert.equal(localToEpoch('2026-03-08T02:00:00', NEW_YORK), null);
  assert.equal(localToEpoch('2026-03-08T02:59:59', NEW_YORK), null);
  // gap 两侧仍然可以解析。
  assert.equal(
    localToEpoch('2026-03-08T01:59:59', NEW_YORK),
    Date.UTC(2026, 2, 8, 6, 59, 59),
  );
  assert.equal(
    localToEpoch('2026-03-08T03:00:00', NEW_YORK),
    Date.UTC(2026, 2, 8, 7, 0, 0),
  );
});

test('B11 DST: 2026-11-01 01:30 在 America/New_York 重复，取较早瞬间 05:30Z', () => {
  const early = Date.UTC(2026, 10, 1, 5, 30, 0); // 01:30 EDT (UTC-4)
  const late = Date.UTC(2026, 10, 1, 6, 30, 0); // 01:30 EST (UTC-5)
  assert.equal(localToEpoch('2026-11-01T01:30:00', NEW_YORK), early);
  assert.notEqual(localToEpoch('2026-11-01T01:30:00', NEW_YORK), late);
  // 两个瞬间格式化后都是 01:30；localToEpoch 仍取较早。
  assert.equal(epochToLocal(early, NEW_YORK), '2026-11-01T01:30:00');
  assert.equal(epochToLocal(late, NEW_YORK), '2026-11-01T01:30:00');
  assert.equal(localToEpoch(epochToLocal(late, NEW_YORK), NEW_YORK), early);
});

test('B11 §10-13: 省略 timeZone 时按宿主时区解释', () => {
  const hostZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const text = '2026-06-15T12:00:00';
  const epoch = localToEpoch(text, undefined);
  assert.equal(epoch, localToEpoch(text, hostZone));
  assert.equal(epochToLocal(epoch, undefined), text);
});

test('B11 time: 非法输入抛 TypeError，不静默返回错误时间', () => {
  assert.throws(() => localToEpoch('2026-02-30T00:00:00', UTC), TypeError);
  assert.throws(() => localToEpoch('not-a-time', UTC), TypeError);
  assert.throws(() => localToEpoch(null, UTC), TypeError);
  assert.throws(() => epochToLocal(Number.NaN, UTC), TypeError);
  assert.throws(() => epochToLocal(Infinity, UTC), TypeError);
});

test('B11 time: DAY_MS 常量与毫秒语义一致', () => {
  assert.equal(DAY_MS, 86_400_000);
});
