/**
 * P3 shared/format.js — pure date/time/cron/number formatting.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  errorLabel,
  formatCount,
  formatCron,
  formatDateTime,
  formatDuration,
  formatMonthTitle,
  formatRelative,
  formatTime,
  nextRunLabel,
  nextRunView,
  sessionLabel,
  taskLabel,
} from '../../src/client/shared/format.js'
import { makeT } from './helpers.mjs'

const t = makeT()

test('formatDateTime renders local date-time for zh and en', () => {
  const at = new Date(2026, 10, 22, 9, 5, 0).getTime()
  assert.equal(formatDateTime(at, 'zh'), '2026-11-22 09:05')
  assert.equal(formatDateTime(at, 'en'), 'Nov 22, 2026 09:05')
  assert.equal(formatDateTime(null, 'zh'), '—')
  assert.equal(formatDateTime(Number.NaN, 'en'), '—')
})

test('formatMonthTitle is localized', () => {
  assert.equal(formatMonthTitle(2026, 10, 'zh'), '2026 年 11 月')
  assert.equal(formatMonthTitle(2026, 10, 'en'), 'November 2026')
})

test('formatRelative covers just-now, future and past minutes', () => {
  const now = new Date(2026, 10, 22, 10, 0, 0).getTime()
  assert.equal(formatRelative(now + 30_000, now, t), '刚刚')
  assert.equal(formatRelative(now - 30_000, now, t), '刚刚')
  assert.equal(formatRelative(now + 3 * 60_000, now, t), '3 分钟后')
  assert.equal(formatRelative(now - 5 * 60_000, now, t), '5 分钟前')
})

test('formatRelative covers hours and days', () => {
  const now = new Date(2026, 10, 22, 10, 0, 0).getTime()
  assert.equal(formatRelative(now + 2 * 3_600_000, now, t), '2 小时后')
  assert.equal(formatRelative(now - 90 * 60_000, now, t), '2 小时前')
  assert.equal(formatRelative(now + 3 * 86_400_000, now, t), '3 天后')
  assert.equal(formatRelative(now - 4 * 86_400_000, now, t), '4 天前')
})

test('formatRelative uses tomorrow/yesterday for adjacent calendar days', () => {
  const now = new Date(2026, 10, 22, 22, 0, 0).getTime()
  const tomorrow = new Date(2026, 10, 23, 9, 0, 0).getTime()
  const yesterday = new Date(2026, 10, 21, 9, 0, 0).getTime()
  assert.equal(formatRelative(tomorrow, now, t), '明天')
  assert.equal(formatRelative(yesterday, now, t), '昨天')
})

test('formatRelative works in English too', () => {
  const en = makeT(makeEn())
  const now = new Date(2026, 10, 22, 10, 0, 0).getTime()
  assert.equal(formatRelative(now + 3 * 60_000, now, en), 'in 3m')
  assert.equal(formatRelative(now - 2 * 3_600_000, now, en), '2h ago')
  assert.equal(formatRelative(now + 30_000, now, en), 'just now')
})

test('formatDuration renders compact duration pairs', () => {
  assert.equal(formatDuration(0), '0s')
  assert.equal(formatDuration(1_000), '1s')
  assert.equal(formatDuration(90_000), '1m 30s')
  assert.equal(formatDuration(3_600_000), '1h')
  assert.equal(formatDuration(3_600_000 * 25 + 61_000), '1d 1h')
  assert.equal(formatDuration(-5000), '0s')
})

test('formatCount groups thousands', () => {
  assert.equal(formatCount(0), '0')
  assert.equal(formatCount(1234), '1,234')
  assert.equal(formatCount(1_234_567), '1,234,567')
  assert.equal(formatCount(null), '0')
})

test('formatCron simplifies common expressions', () => {
  assert.equal(formatCron('*/15 * * * *', 'zh'), '每 15 分钟')
  assert.equal(formatCron('*/15 * * * *', 'en'), 'every 15 min')
  assert.equal(formatCron('0 * * * *', 'zh'), '每小时整点')
  assert.equal(formatCron('0 9 * * *', 'zh'), '每天 09:00')
  assert.equal(formatCron('0 9 * * *', 'en'), 'daily 09:00')
  assert.equal(formatCron('30 8 * * 1-5', 'zh'), '工作日 08:30')
  assert.equal(formatCron('30 8 * * 1-5', 'en'), 'weekdays 08:30')
  assert.equal(formatCron('5 4 1 * *', 'zh'), '5 4 1 * *')
  assert.equal(formatCron('', 'zh'), '')
})

test('nextRunLabel prefixes approximate runs with ~', () => {
  const now = new Date(2026, 10, 22, 10, 0, 0).getTime()
  assert.equal(
    nextRunLabel({ nextAt: now + 60_000, nextApproximate: true }, now, t),
    '~1 分钟后',
  )
  assert.equal(
    nextRunLabel({ nextAt: now + 60_000, nextApproximate: false }, now, t),
    '1 分钟后',
  )
  assert.equal(nextRunLabel({ nextAt: null, nextApproximate: false }, now, t), '—')
})

test('errorLabel localizes known codes and falls back to error.unknown', () => {
  assert.equal(errorLabel(t, 'trigger/not-found'), '对象已不存在')
  assert.equal(errorLabel(t, 'trigger/whatever'), '未知错误')
  assert.equal(errorLabel(t, null), '未知错误')
})

test('taskLabel and sessionLabel fall back to the first 8 characters', () => {
  assert.equal(taskLabel({ name: 'Clean up', taskId: 'task-1234567890' }), 'Clean up')
  assert.equal(taskLabel({ name: '', taskId: 'task-1234567890' }), 'task-123')
  assert.equal(taskLabel({ taskId: 'abc' }), 'abc')
  assert.equal(taskLabel(null), '')
  assert.equal(sessionLabel('sess-1234567890'), 'sess-123')
  assert.equal(sessionLabel(null), '')
})

/** Minimal English dictionary slice used by the format tests. */
function makeEn() {
  return {
    'time.justNow': 'just now',
    'time.tomorrow': 'tomorrow',
    'time.yesterday': 'yesterday',
    'time.inMinutes': 'in {count}m',
    'time.minutesAgo': '{count}m ago',
    'time.inHours': 'in {count}h',
    'time.hoursAgo': '{count}h ago',
    'time.inDays': 'in {count}d',
    'time.daysAgo': '{count}d ago',
  }
}

test('nextRunView marks an expired one-shot at task instead of a dash', () => {
  const now = new Date(2026, 10, 22, 10, 0, 0).getTime()
  assert.deepEqual(
    nextRunView({ nextAt: null, triggerType: 'at', available: true }, now, t),
    { label: '已过期', expired: true, title: '一次性定时任务的时间已过，Host 不会补发；请编辑为未来时间或删除。' },
  )
  assert.deepEqual(
    nextRunView({ nextAt: null, triggerType: 'event', available: true }, now, t),
    { label: '—', expired: false },
  )
  assert.equal(nextRunView({ nextAt: now + 60_000, triggerType: 'at', available: true }, now, t).expired, false)
  assert.equal(nextRunView({ nextAt: null, triggerType: 'at', available: false }, now, t).label, '—')
})


test('formatTime renders the local HH:mm used by calendar chips', () => {
  const at = new Date(2026, 10, 22, 9, 5, 0).getTime()
  assert.equal(formatTime(at), '09:05')
  assert.equal(formatTime(new Date(2026, 10, 22, 23, 59, 0).getTime()), '23:59')
  assert.equal(formatTime(null), '—')
  assert.equal(formatTime(Number.NaN), '—')
})
