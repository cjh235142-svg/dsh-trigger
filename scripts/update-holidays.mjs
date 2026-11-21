#!/usr/bin/env node
/**
 * 开发期脚本：从社区维护的 NateScarlet/holiday-cn（MIT）抓取中国法定节假日数据，
 * 生成 `src/core/calendar-data.js` 供运行时离线使用。
 *
 * 用法：
 *   node scripts/update-holidays.mjs            # 默认抓取 2024..当前年+1
 *   node scripts/update-holidays.mjs 2025 2026  # 指定年份
 *
 * 说明：
 * - 上游文件 `{year}.json` 的 `days[]` 同时包含放假日（isOffDay:true）与调休上班日（isOffDay:false）；
 *   年份按国务院文件标题归档，12 月日期可能落在下一年文件里，因此这里 **按 date 的实际年份归档**。
 * - 指针默认 `master`；发版前可用 `HOLIDAY_CN_REF=<commit>` 固定到具体 commit。
 * - 运行时不在线抓取；本脚本只在开发/维护时运行。
 */

import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const REPO = 'NateScarlet/holiday-cn';
const LICENSE = 'MIT';
const REF = process.env.HOLIDAY_CN_REF ?? 'master';
const SOURCE = (year) =>
  `https://cdn.jsdelivr.net/gh/${REPO}@${REF}/${year}.json`;

const args = process.argv.slice(2).map(Number).filter((year) => Number.isInteger(year));
const currentYear = new Date().getFullYear();
const years = args.length > 0 ? args : [];
if (years.length === 0) {
  for (let year = 2024; year <= currentYear + 1; year += 1) {
    years.push(year);
  }
}

/**
 * @param {number} year
 * @returns {Promise<{ year: number, papers: string[], days: Array<{ name: string, date: string, isOffDay: boolean }> }>}
 */
async function fetchYear(year) {
  const response = await fetch(SOURCE(year));
  if (!response.ok) {
    throw new Error(`抓取 ${year} 失败: HTTP ${response.status} ${SOURCE(year)}`);
  }
  const data = await response.json();
  if (!data || !Array.isArray(data.days)) {
    throw new Error(`抓取 ${year} 的数据形状非法`);
  }
  return data;
}

/**
 * @param {Array<{ name: string, date: string, isOffDay: boolean }>} days
 * @returns {Map<number, { holidays: Record<string, string>, workdays: Set<string> }>}
 */
function groupByActualYear(days) {
  /** @type {Map<number, { holidays: Record<string, string>, workdays: Set<string> }>} */
  const grouped = new Map();
  for (const day of days) {
    if (typeof day?.date !== 'string' || typeof day?.name !== 'string') {
      continue;
    }
    const year = Number(day.date.slice(0, 4));
    if (!Number.isInteger(year)) {
      continue;
    }
    let bucket = grouped.get(year);
    if (!bucket) {
      bucket = { holidays: {}, workdays: new Set() };
      grouped.set(year, bucket);
    }
    if (day.isOffDay) {
      bucket.holidays[day.date] = day.name;
    } else {
      bucket.workdays.add(day.date);
    }
  }
  return grouped;
}

/**
 * @param {Record<string, string>} record
 * @returns {string}
 */
function formatRecord(record) {
  const entries = Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (entries.length === 0) {
    return '{}';
  }
  const lines = entries.map(([date, name]) => `    '${date}': '${name.replaceAll("'", "\\'")}',`);
  return `{\n${lines.join('\n')}\n  }`;
}

/** @type {Array<{ year: number, data: { year: number, papers: string[], days: object[] } }>} */
const fetched = [];
for (const year of years) {
  fetched.push({ year, data: await fetchYear(year) });
  process.stderr.write(`fetched ${year}\n`);
}

const grouped = new Map();
/** @type {Set<string>} */
const papers = new Set();
for (const { data } of fetched) {
  for (const paper of data.papers ?? []) {
    papers.add(paper);
  }
  for (const [year, bucket] of groupByActualYear(data.days)) {
    const existing = grouped.get(year) ?? { holidays: {}, workdays: new Set() };
    Object.assign(existing.holidays, bucket.holidays);
    for (const date of bucket.workdays) {
      existing.workdays.add(date);
    }
    grouped.set(year, existing);
  }
}

const sortedYears = [...grouped.keys()].sort((a, b) => a - b);
const yearBlocks = sortedYears.map((year) => {
  const bucket = grouped.get(year);
  const workdays = [...bucket.workdays].sort();
  const workdayLines =
    workdays.length === 0
      ? '    []'
      : `[\n${workdays.map((date) => `      '${date}',`).join('\n')}\n    ]`;
  return `  ${year}: {
    holidays: ${formatRecord(bucket.holidays)},
    workdays: ${workdayLines},
  },`;
});

const output = `/**
 * 中国法定节假日数据（自动生成，请勿手工编辑）。
 *
 * 来源：https://github.com/${REPO}（${LICENSE} License）
 * 抓取：${new Date().toISOString()}（ref=${REF}）
 * 生成：scripts/update-holidays.mjs
 *
 * 结构：年份 → { holidays: date -> 节日名（放假/调休日）, workdays: 调休上班日[] }
 * 注意：年份按 date 的实际年份归档；"与周末连休"的普通周末不在此表，由星期规则兜底。
 */

export const CALENDAR_SOURCE = Object.freeze({
  repo: '${REPO}',
  ref: '${REF}',
  license: '${LICENSE}',
  fetchedAt: '${new Date().toISOString()}',
  papers: Object.freeze(${JSON.stringify([...papers], null, 2).replaceAll('\n', '\n  ')}),
});

export const CHINA_HOLIDAY_YEARS = Object.freeze({
${yearBlocks.join('\n')}
});
`;

const target = path.resolve(import.meta.dirname, '..', 'src', 'core', 'calendar-data.js');
await writeFile(target, output, 'utf8');
process.stderr.write(`wrote ${target}\n`);
