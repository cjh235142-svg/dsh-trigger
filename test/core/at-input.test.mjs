/**
 * B00 at 输入解析：绝对时间/时区后缀/unix 秒/相对时间单位。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  AtInputError,
  canonicalLocalAt,
  parseAtInput,
  parseRelativeInput,
} from '../../src/core/at-input.js'

const TZ = 'UTC'
const NOW = Date.UTC(2026, 11, 11, 14, 0, 0)

/** @param {string} text */
function utc(text) {
  return Date.parse(`${text}Z`)
}

test('at-input: 绝对日期时间/空格/省略字段', () => {
  assert.equal(parseAtInput('2026-12-12T18:00:00', { now: NOW, timeZone: TZ }), utc('2026-12-12T18:00:00'))
  assert.equal(parseAtInput('2026-12-12 18:00:00', { now: NOW, timeZone: TZ }), utc('2026-12-12T18:00:00'))
  assert.equal(parseAtInput('2026-12-12T18', { now: NOW, timeZone: TZ }), utc('2026-12-12T18:00:00'))
  assert.equal(parseAtInput('2026-12-12 18:30', { now: NOW, timeZone: TZ }), utc('2026-12-12T18:30:00'))
  assert.equal(parseAtInput('2026-12-12', { now: NOW, timeZone: TZ }), utc('2026-12-12T00:00:00'))
})

test('at-input: 时区后缀 Z / ±HH:MM / ±HHMM / ±HH', () => {
  assert.equal(parseAtInput('2026-12-12T18:00:00Z', { now: NOW, timeZone: TZ }), utc('2026-12-12T18:00:00'))
  assert.equal(
    parseAtInput('2026-12-12T18:00:00+08:00', { now: NOW, timeZone: TZ }),
    utc('2026-12-12T10:00:00'),
  )
  assert.equal(
    parseAtInput('2026-12-12 18:00:00+0800', { now: NOW, timeZone: TZ }),
    utc('2026-12-12T10:00:00'),
  )
  assert.equal(
    parseAtInput('2026-12-11T20:00:00-05', { now: NOW, timeZone: TZ }),
    utc('2026-12-12T01:00:00'),
  )
})

test('at-input: 只写时间 → 下一个可行时间点', () => {
  // now 14:00 → 18:00 今天
  assert.equal(parseAtInput('18:00', { now: NOW, timeZone: TZ }), utc('2026-12-11T18:00:00'))
  // now 19:00 → 18:00 明天
  assert.equal(
    parseAtInput('18:00', { now: utc('2026-12-11T19:00:00'), timeZone: TZ }),
    utc('2026-12-12T18:00:00'),
  )
  // 带 offset 时按 offset 的墙上时间算
  assert.equal(
    parseAtInput('18:00+08:00', { now: NOW, timeZone: TZ }),
    utc('2026-12-12T10:00:00'),
  )
})

test('at-input: unix 秒（数字/纯数字字符串）', () => {
  const seconds = 1_797_000_000
  assert.equal(parseAtInput(seconds, { now: NOW, timeZone: TZ }), seconds * 1_000)
  assert.equal(parseAtInput(String(seconds), { now: NOW, timeZone: TZ }), seconds * 1_000)
})

test('at-input: relative 数字默认秒、单位与组合', () => {
  assert.equal(parseRelativeInput(30), 30_000)
  assert.equal(parseRelativeInput('30'), 30_000)
  assert.equal(parseRelativeInput('500ms'), 500)
  assert.equal(parseRelativeInput('30s'), 30_000)
  assert.equal(parseRelativeInput('10m'), 600_000)
  assert.equal(parseRelativeInput('2h'), 7_200_000)
  assert.equal(parseRelativeInput('1d'), 86_400_000)
  assert.equal(parseRelativeInput('1w'), 604_800_000)
  assert.equal(parseRelativeInput('1h30m'), 5_400_000)
  assert.equal(parseRelativeInput('2h 15m'), 8_100_000)
})

test('at-input: 非法输入 → AtInputError', () => {
  for (const value of ['', 'abc', '2026-13-01T00:00:00', '2026-12-12T25:00:00', '2026-12-12T18:00:60']) {
    assert.throws(
      () => parseAtInput(value, { now: NOW, timeZone: TZ }),
      (error) => error instanceof AtInputError,
      String(value),
    )
  }
  for (const value of [0, -1, 1.5, 'x', '1x', '0s', '']) {
    assert.throws(
      () => parseRelativeInput(value),
      (error) => error instanceof AtInputError,
      String(value),
    )
  }
})

test('at-input: canonicalLocalAt 返回本地 canonical 且晚于 now', () => {
  const at = canonicalLocalAt(utc('2026-12-12T18:00:00'), { now: NOW, timeZone: TZ })
  assert.equal(at, '2026-12-12T18:00:00')
})
