/**
 * B00 日历同步：运行时从 NateScarlet/holiday-cn（MIT）抓取中国法定节假日数据并缓存。
 *
 * 为什么运行时抓取：放假/调休安排每年由国务院公布，上游每日自动抓取；插件不能靠发版
 * 才能拿到新一年数据。
 *
 * 数据优先级（高 → 低）：
 *   1. `<root>/calendar.json` 手工覆盖（可选，按年整体替换）
 *   2. `<root>/calendar/china-holidays-<year>.json` 本地缓存（上游抓取结果）
 *   3. 打包快照 `calendar-data.js`（发版时的最近一次数据，保证首次启动/离线可用）
 *
 * 网络失败不影响触发：保留缓存/打包数据，`holidayInfo` 对缺年份返回 `known:false`。
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { writeFileAtomic } from './atomic.js';
import { CHINA_HOLIDAY_YEARS } from './calendar-data.js';
import { localDateString } from './paths.js';

const REPO = 'NateScarlet/holiday-cn';
const LICENSE = 'MIT';
const FORMAT_VERSION = 1;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 10 * 1000;
const MAX_BODY_BYTES = 1024 * 1024;

const SOURCES = (year) => [
  `https://cdn.jsdelivr.net/gh/${REPO}@master/${year}.json`,
  `https://raw.githubusercontent.com/${REPO}/master/${year}.json`,
];

const NOOP = () => {};

const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/**
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function resolveLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw new TypeError('calendar-sync: logger 必须是对象或省略');
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? (...args) => logger[level](...args) : NOOP;
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  });
}

/**
 * 解析上游年度 JSON（`{year, papers, days:[{name,date,isOffDay}]}`）。
 *
 * @param {unknown} data
 * @returns {Array<{ name: string, date: string, isOffDay: boolean }>}
 */
function parseUpstream(data) {
  if (data === null || typeof data !== 'object') {
    throw new TypeError('calendar-sync: 上游数据不是对象');
  }
  const days = /** @type {{ days?: unknown }} */ (data).days;
  if (!Array.isArray(days)) {
    throw new TypeError('calendar-sync: 上游数据缺少 days 数组');
  }
  /** @type {Array<{ name: string, date: string, isOffDay: boolean }>} */
  const parsed = [];
  for (const day of days) {
    if (day === null || typeof day !== 'object') {
      continue;
    }
    const { name, date, isOffDay } = /** @type {Record<string, unknown>} */ (day);
    if (typeof name !== 'string' || name.length === 0) {
      continue;
    }
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      continue;
    }
    if (typeof isOffDay !== 'boolean') {
      continue;
    }
    parsed.push({ name, date, isOffDay });
  }
  return parsed;
}

/**
 * 把上游 days 按 date 的实际年份归类（上游按文件标题年份归档，12 月日期可能跨年）。
 *
 * @param {Array<{ name: string, date: string, isOffDay: boolean }>} days
 * @returns {Map<number, { holidays: Record<string, string>, workdays: Set<string> }>}
 */
function groupByActualYear(days) {
  /** @type {Map<number, { holidays: Record<string, string>, workdays: Set<string> }>} */
  const grouped = new Map();
  for (const day of days) {
    const year = Number(day.date.slice(0, 4));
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
 * 冻结一个年份桶：`{ holidays, workdays }`。
 *
 * @param {{ holidays: Record<string, string>, workdays: Set<string> | string[] }} bucket
 * @returns {Readonly<{ holidays: Readonly<Record<string, string>>, workdays: ReadonlyArray<string> }>}
 */
function freezeBucket(bucket) {
  const holidays = Object.freeze({ ...bucket.holidays });
  const workdays = Object.freeze(
    [...bucket.workdays].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return Object.freeze({ holidays, workdays });
}

/**
 * @param {Record<string, object>} base
 * @param {Record<string, { holidays: object, workdays: Iterable<string> }>} extra
 * @returns {Record<string, ReturnType<typeof freezeBucket>>}
 */
function mergeYears(base, extra) {
  /** @type {Record<string, ReturnType<typeof freezeBucket>>} */
  const merged = {};
  for (const [year, bucket] of Object.entries(base)) {
    merged[year] = freezeBucket(
      /** @type {{ holidays: Record<string, string>, workdays: Set<string> }} */ (bucket),
    );
  }
  for (const [year, bucket] of Object.entries(extra)) {
    merged[year] = freezeBucket(
      /** @type {{ holidays: Record<string, string>, workdays: Set<string> }} */ (bucket),
    );
  }
  return merged;
}

/**
 * 创建日历同步器。
 *
 * @param {{
 *   root: string,
 *   clock: import('../contracts/index.js').Clock,
 *   logger?: import('../contracts/index.js').Logger,
 *   fetchImpl?: (url: string, options: { signal: AbortSignal }) => Promise<unknown>,
 *   bundledYears?: Record<string, object>,
 *   refreshIntervalMs?: number,
 *   ttlMs?: number,
 *   timeoutMs?: number,
 *   fsImpl?: typeof import('node:fs/promises'),
 * }} options
 */
export function createCalendarStore(options) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('createCalendarStore: options 必须是对象');
  }
  const { root, clock } = options;
  if (typeof root !== 'string' || root.length === 0) {
    throw new TypeError('createCalendarStore: root 必须是非空字符串');
  }
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function') {
    throw new TypeError('createCalendarStore: clock 必须提供 now()');
  }
  const logger = resolveLogger(options.logger);
  const fetchImpl =
    options.fetchImpl ??
    ((url, init) => globalThis.fetch(url, init));
  const bundledYears = options.bundledYears ?? CHINA_HOLIDAY_YEARS;
  const refreshIntervalMs = options.refreshIntervalMs ?? 24 * 60 * 60 * 1000;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fsImpl = options.fsImpl ?? fs;

  const cacheDir = path.join(root, 'calendar');
  const overrideFile = path.join(root, 'calendar.json');

  /** @type {Record<string, ReturnType<typeof freezeBucket>>} */
  let years = mergeYears(bundledYears, {});
  /** @type {Map<string, number>} 年份 → 缓存抓取时间（ms），用于 TTL 判断 */
  const fetchedAtByYear = new Map();
  let opened = false;
  let closed = false;
  /** @type {Promise<void> | null} */
  let refreshing = null;
  /** @type {unknown} */
  let refreshTimer = null;

  /** @returns {number} */
  function currentYear() {
    return Number(localDateString(clock.now()).slice(0, 4));
  }

  /**
   * 读一份本地缓存文件（原始上游 days + fetchedAt）。
   *
   * @param {string} file
   * @returns {Promise<{ days: ReturnType<typeof parseUpstream>, fetchedAt: number } | null>}
   */
  async function readCacheFile(file) {
    let text;
    try {
      text = await fsImpl.readFile(file, 'utf8');
    } catch (error) {
      if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
        return null;
      }
      logger.warn('calendar-sync: 读取缓存失败，忽略', file, error);
      return null;
    }
    try {
      const data = JSON.parse(text);
      if (!data || data.formatVersion !== FORMAT_VERSION) {
        return null;
      }
      return {
        days: parseUpstream(data),
        fetchedAt: typeof data.fetchedAt === 'number' ? data.fetchedAt : 0,
      };
    } catch (error) {
      logger.warn('calendar-sync: 缓存损坏，忽略', file, error);
      return null;
    }
  }

  /** @returns {Promise<void>} */
  async function loadCache() {
    /** @type {Record<string, { holidays: Record<string, string>, workdays: Set<string> }>} */
    const fromCache = {};
    let names;
    try {
      names = await fsImpl.readdir(cacheDir);
    } catch (error) {
      if (!error || /** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') {
        logger.warn('calendar-sync: 读取缓存目录失败', error);
      }
      names = [];
    }
    for (const name of names) {
      const match = /^china-holidays-(\d{4})\.json$/.exec(name);
      if (!match) {
        continue;
      }
      const file = path.join(cacheDir, name);
      const cache = await readCacheFile(file);
      if (!cache) {
        continue;
      }
      const grouped = groupByActualYear(cache.days);
      for (const [year, bucket] of grouped) {
        fromCache[String(year)] = bucket;
      }
      fetchedAtByYear.set(match[1], cache.fetchedAt);
    }

    /** @type {Record<string, { holidays: Record<string, string>, workdays: Set<string> }>} */
    const fromOverride = {};
    try {
      const text = await fsImpl.readFile(overrideFile, 'utf8');
      const data = JSON.parse(text);
      if (data && data.formatVersion === FORMAT_VERSION && data.years) {
        for (const [year, bucket] of Object.entries(data.years)) {
          const typed = /** @type {{ holidays?: Record<string, string>, workdays?: string[] }} */ (
            bucket
          );
          fromOverride[year] = {
            holidays: { ...(typed.holidays ?? {}) },
            workdays: new Set(typed.workdays ?? []),
          };
        }
      } else {
        logger.warn('calendar-sync: calendar.json 格式非法，忽略');
      }
    } catch (error) {
      if (!error || /** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') {
        logger.warn('calendar-sync: 读取 calendar.json 失败，忽略', error);
      }
    }

    years = mergeYears(bundledYears, { ...fromCache, ...fromOverride });
  }

  /**
   * 抓取一个年份，成功写缓存并更新内存。
   *
   * @param {number} year
   * @returns {Promise<boolean>} 是否有更新
   */
  async function fetchYear(year) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      /** @type {Array<{ name: string, date: string, isOffDay: boolean }> | null} */
      let days = null;
      let usedUrl = '';
      for (const url of SOURCES(year)) {
        try {
          const response = /** @type {{ ok?: boolean, status?: number, text?: () => Promise<string> }} */ (
            await fetchImpl(url, { signal: controller.signal })
          );
          if (response && response.ok === false) {
            if (response.status === 404) {
              continue;
            }
            throw new Error(`HTTP ${String(response.status)}`);
          }
          const text = await response.text();
          if (typeof text !== 'string' || text.length > MAX_BODY_BYTES) {
            throw new Error('响应体非法或过大');
          }
          days = parseUpstream(JSON.parse(text));
          usedUrl = url;
          break;
        } catch (error) {
          if (controller.signal.aborted) {
            throw error;
          }
          logger.warn('calendar-sync: 抓取失败，尝试下一个源', url, error);
        }
      }
      if (days === null) {
        return false;
      }

      const fetchedAt = clock.now();
      // 先更新内存：抓取已经成功，缓存写失败不该让这次刷新白跑（N10）。
      const grouped = groupByActualYear(days);
      /** @type {Record<string, ReturnType<typeof freezeBucket>>} */
      const next = { ...years };
      for (const [actualYear, bucket] of grouped) {
        next[String(actualYear)] = freezeBucket(bucket);
      }
      years = Object.freeze(next);
      fetchedAtByYear.set(String(year), fetchedAt);

      const file = path.join(cacheDir, `china-holidays-${year}.json`);
      try {
        await fsImpl.mkdir(cacheDir, { recursive: true, mode: 0o700 });
        await writeFileAtomic(
          file,
          `${JSON.stringify(
            { formatVersion: FORMAT_VERSION, source: REPO, license: LICENSE, url: usedUrl, fetchedAt, days },
            null,
            2,
          )}\n`,
          { fs: fsImpl },
        );
      } catch (error) {
        logger.warn('calendar-sync: 写缓存失败（内存已更新，下次刷新重试）', year, error);
      }
      logger.info('calendar-sync: 节假日数据已更新', year, days.length);
      return true;
    } finally {
      clearTimeout(timer);
    }
  }

  /** @returns {Promise<void>} */
  function refreshInternal() {
    if (closed) {
      return Promise.resolve();
    }
    if (refreshing) {
      return refreshing;
    }
    const current = currentYear();
    const targetYears = [current, current + 1];
    refreshing = (async () => {
      for (const year of targetYears) {
        const fetchedAt = fetchedAtByYear.get(String(year));
        if (fetchedAt !== undefined && clock.now() - fetchedAt < ttlMs) {
          continue;
        }
        try {
          await fetchYear(year);
        } catch (error) {
          logger.warn('calendar-sync: 刷新年份失败', year, error);
        }
      }
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  function scheduleRefresh() {
    if (closed || refreshIntervalMs <= 0) {
      return;
    }
    refreshTimer = clock.setTimeout(() => {
      refreshTimer = null;
      void refreshInternal().finally(() => scheduleRefresh());
    }, refreshIntervalMs);
  }

  return Object.freeze({
    /**
     * 加载缓存 + 覆盖 + 打包数据；随后后台刷新（不阻塞启动）。
     *
     * @returns {Promise<void>}
     */
    async open() {
      if (closed) {
        throw new Error('calendar-sync: 已关闭');
      }
      if (opened) {
        return;
      }
      await loadCache();
      opened = true;
      // 后台刷新：不 await，失败只 log；启动先用缓存/打包数据。
      void refreshInternal().catch((error) => {
        logger.warn('calendar-sync: 后台刷新失败', error);
      });
      scheduleRefresh();
    },

    /**
     * 立即刷新当前年/下一年（尊重 TTL；force=true 忽略 TTL）。
     *
     * @param {{ force?: boolean }} [options]
     * @returns {Promise<void>}
     */
    async refresh(options = {}) {
      if (options.force) {
        const current = currentYear();
        fetchedAtByYear.delete(String(current));
        fetchedAtByYear.delete(String(current + 1));
      }
      await refreshInternal();
    },

    /** @returns {Readonly<Record<string, ReturnType<typeof freezeBucket>>>} 同步读取当前数据 */
    getYears() {
      return years;
    },

    /** @returns {Promise<void>} */
    async close() {
      closed = true;
      if (refreshTimer !== null) {
        clock.clearTimeout(refreshTimer);
        refreshTimer = null;
      }
      if (refreshing) {
        await refreshing.catch(() => {});
      }
    },
  });
}
