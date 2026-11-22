/**
 * P3 shared/calendar.js — month/week grids, local day buckets, ranges.
 *
 * The DST assertions need a zone with a real transition; set it before any
 * Date construction in this file (Node applies TZ per process).
 */

import assert from 'node:assert/strict'
import test from 'node:test'

process.env.TZ = 'America/New_York'

import {
  addDays,
  addMonths,
  dayKey,
  isSameDay,
  monthGrid,
  monthRange,
  occurrencesToCells,
  startOfDay,
  weekGrid,
  weekRange,
} from '../../src/client/shared/calendar.js'

test('monthGrid is a Monday-first 6x7 grid covering a leap February', () => {
  const cells = monthGrid(2024, 1)
  assert.equal(cells.length, 42)
  assert.equal(cells[0].getDay(), 1)
  assert.equal(dayKey(cells[0]), '2024-01-29')
  assert.equal(dayKey(cells[41]), '2024-03-10')
  assert.ok(cells.some((date) => dayKey(date) === '2024-02-29'))
  for (let index = 1; index < cells.length; index += 1) {
    assert.equal(cells[index].getTime() - cells[index - 1].getTime(), 24 * 3_600_000)
  }
})

test('monthGrid pads across both month boundaries for a non-leap February', () => {
  const cells = monthGrid(2023, 1)
  assert.equal(cells.length, 42)
  assert.equal(dayKey(cells[0]), '2023-01-30')
  assert.equal(dayKey(cells[41]), '2023-03-12')
  assert.equal(cells.some((date) => dayKey(date) === '2023-02-29'), false)
  assert.ok(cells.some((date) => date.getMonth() === 0))
  assert.ok(cells.some((date) => date.getMonth() === 2))
})

test('monthGrid honours weekStartsOn=0', () => {
  const cells = monthGrid(2024, 1, 0)
  assert.equal(cells[0].getDay(), 0)
  assert.equal(dayKey(cells[0]), '2024-01-28')
})

test('weekGrid returns 7 local days from the week start', () => {
  const cells = weekGrid(new Date(2024, 2, 13, 15, 30))
  assert.equal(cells.length, 7)
  assert.equal(dayKey(cells[0]), '2024-03-11')
  assert.equal(dayKey(cells[6]), '2024-03-17')
  assert.equal(cells[0].getHours(), 0)

  const sundayFirst = weekGrid(new Date(2024, 2, 13), 0)
  assert.equal(dayKey(sundayFirst[0]), '2024-03-10')
})

test('addDays keeps local wall-clock time across DST boundaries', () => {
  // 2024-03-10 02:30 does not exist in New York; start from noon instead.
  const before = new Date(2024, 2, 9, 12, 0, 0)
  const after = addDays(before, 1)
  assert.equal(dayKey(after), '2024-03-10')
  assert.equal(after.getHours(), 12)

  const afterFall = addDays(new Date(2024, 10, 2, 12), 1)
  assert.equal(dayKey(afterFall), '2024-11-03')
  assert.equal(afterFall.getHours(), 12)
})

test('startOfDay and isSameDay use local midnight', () => {
  const noon = new Date(2024, 2, 10, 12, 34, 56)
  assert.equal(startOfDay(noon).getHours(), 0)
  assert.equal(startOfDay(noon).getMinutes(), 0)
  assert.equal(isSameDay(noon, startOfDay(noon)), true)
  assert.equal(isSameDay(noon, addDays(noon, 1)), false)
  assert.equal(isSameDay(null, noon), false)
})

test('addMonths lands on the first day of the shifted month', () => {
  const next = addMonths(new Date(2026, 10, 22, 10), 1)
  assert.equal(next.getFullYear(), 2026)
  assert.equal(next.getMonth(), 11)
  assert.equal(next.getDate(), 1)
  const back = addMonths(new Date(2026, 0, 15), -1)
  assert.equal(back.getFullYear(), 2025)
  assert.equal(back.getMonth(), 11)
})

test('occurrencesToCells buckets by local day, sorts and caps each cell', () => {
  const at = (day, hour) => new Date(2026, 10, day, hour, 0, 0).getTime()
  const buckets = occurrencesToCells([
    { taskId: 'b', at: at(22, 12), approximate: false },
    { taskId: 'a', at: at(22, 8), approximate: true },
    { taskId: 'c', at: at(22, 18), approximate: false },
    { taskId: 'd', at: at(22, 20), approximate: false },
    { taskId: 'e', at: at(23, 9), approximate: false },
  ])
  const first = buckets.get('2026-11-22')
  assert.equal(first.total, 4)
  assert.equal(first.items.length, 3)
  assert.equal(first.overflow, 1)
  assert.deepEqual(first.items.map((item) => item.taskId), ['a', 'b', 'c'])
  assert.equal(first.items[0].approximate, true)

  const second = buckets.get('2026-11-23')
  assert.equal(second.total, 1)
  assert.equal(second.overflow, 0)
  assert.equal(buckets.size, 2)
})

test('occurrencesToCells accepts maxPerCell and an explicit UTC offset', () => {
  const lateUtc = Date.UTC(2026, 0, 1, 23, 30)
  const zero = occurrencesToCells([{ at: lateUtc }], 0)
  assert.deepEqual([...zero.keys()], ['2026-01-01'])
  const plusTwoHours = occurrencesToCells([{ at: lateUtc }], 2 * 60, { maxPerCell: 1 })
  assert.deepEqual([...plusTwoHours.keys()], ['2026-01-02'])
})

test('occurrencesToCells ignores malformed entries', () => {
  const buckets = occurrencesToCells([
    null,
    { at: 'nope' },
    { at: Number.NaN },
    { at: new Date(2026, 10, 22, 10).getTime(), taskId: 'ok' },
  ])
  assert.equal(buckets.size, 1)
  assert.equal(buckets.get('2026-11-22').total, 1)
})

test('monthRange and weekRange cover every visible grid day', () => {
  const month = monthRange(2024, 1)
  assert.equal(month.from, new Date(2024, 0, 29, 0, 0, 0, 0).getTime())
  assert.equal(month.to, new Date(2024, 2, 10, 23, 59, 59, 999).getTime())

  const june = monthRange(2024, 5)
  assert.equal(june.to - june.from, 42 * 24 * 3_600_000 - 1)

  const week = weekRange(new Date(2024, 2, 13, 15, 30))
  assert.equal(week.from, new Date(2024, 2, 11, 0, 0, 0, 0).getTime())
  assert.equal(week.to, new Date(2024, 2, 17, 23, 59, 59, 999).getTime())
})

test('monthRange stays within the Host 62-day span limit', () => {
  for (let month = 0; month < 12; month += 1) {
    const range = monthRange(2024, month)
    assert.ok(range.to - range.from <= 62 * 24 * 3_600_000)
  }
})
