import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createCalendarStore } from '../../src/core/calendar-sync.js';
import { holidayInfo } from '../../src/core/calendar.js';

const NOW = Date.UTC(2030, 2, 4, 12, 0, 0); // 本地日期 2030-03-04（host TZ 下近似，仅取年份）
const DAY = 24 * 60 * 60 * 1000;

function makeClock(start = NOW) {
  let value = start;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => value,
    setTimeout(callback, delayMs) {
      const id = nextId++;
      timers.set(id, { callback, at: value + delayMs });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      value += ms;
    },
    pending: () => [...timers.values()],
    fireAll() {
      for (const [id, timer] of [...timers]) {
        timers.delete(id);
        timer.callback();
      }
    },
  };
}

async function makeRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-trigger-calendar-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

/** @param {Record<number, object[]>} table 年份 → days */
function makeFetch(table) {
  const calls = [];
  let behavior = 'ok';
  async function fetchImpl(url) {
    calls.push(url);
    if (behavior === 'throw') {
      throw new Error('network down');
    }
    const year = Number(/(\d{4})\.json$/.exec(url)?.[1]);
    if (!(year in table)) {
      return { ok: false, status: 404, text: async () => '' };
    }
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          year,
          papers: [],
          days: table[year],
        }),
    };
  }
  fetchImpl.calls = calls;
  fetchImpl.setBehavior = (next) => {
    behavior = next;
  };
  return fetchImpl;
}

const BUNDLED = {
  2030: { holidays: { '2030-01-01': '打包元旦' }, workdays: [] },
};

const FETCHED = {
  2030: [
    { name: '元旦', date: '2030-01-01', isOffDay: true },
    { name: '春节', date: '2030-02-03', isOffDay: true },
    { name: '春节', date: '2030-02-02', isOffDay: false },
  ],
};

test('calendar-sync: 首次启动先用打包数据，刷新后写缓存并更新内存', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const fetch = makeFetch(FETCHED);
  const store = createCalendarStore({
    root,
    clock,
    fetchImpl: fetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: DAY,
  });
  t.after(() => store.close());

  await store.open();
  // 打开后立即可以读（打包数据兜底）
  assert.equal(holidayInfo('2030-01-01', store.getYears()).holiday, '打包元旦');

  await store.refresh({ force: true });
  assert.equal(holidayInfo('2030-02-03', store.getYears()).holiday, '春节');
  assert.equal(holidayInfo('2030-02-02', store.getYears()).isWorkday, true);

  const cacheFile = path.join(root, 'calendar', 'china-holidays-2030.json');
  const cached = JSON.parse(await readFile(cacheFile, 'utf8'));
  assert.equal(cached.formatVersion, 1);
  assert.equal(cached.source, 'NateScarlet/holiday-cn');
  assert.equal(cached.license, 'MIT');
  assert.ok(fetch.calls.length >= 1);
});

test('calendar-sync: 缓存新鲜时不重复抓取，离线也能用缓存', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const fetch = makeFetch(FETCHED);
  const first = createCalendarStore({
    root,
    clock,
    fetchImpl: fetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: DAY,
  });
  await first.open();
  await first.refresh({ force: true });
  await first.close();

  const offlineFetch = makeFetch(FETCHED);
  offlineFetch.setBehavior('throw');
  const second = createCalendarStore({
    root,
    clock,
    fetchImpl: offlineFetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: DAY,
  });
  t.after(() => second.close());
  await second.open();
  assert.equal(holidayInfo('2030-02-03', second.getYears()).holiday, '春节', '离线仍用缓存');
});

test('calendar-sync: 首次离线（无缓存）回退打包数据，不抛错', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const fetch = makeFetch(FETCHED);
  fetch.setBehavior('throw');
  const store = createCalendarStore({
    root,
    clock,
    fetchImpl: fetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: DAY,
  });
  t.after(() => store.close());

  await store.open();
  await store.refresh();
  assert.equal(holidayInfo('2030-01-01', store.getYears()).holiday, '打包元旦');
  assert.equal(store.getYears()[2030].holidays['2030-02-03'], undefined);
});

test('calendar-sync: TTL 过期后刷新会重新抓取', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const fetch = makeFetch(FETCHED);
  const store = createCalendarStore({
    root,
    clock,
    fetchImpl: fetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: DAY,
    ttlMs: 60_000,
  });
  t.after(() => store.close());

  await store.open();
  await store.refresh();
  const firstCalls = fetch.calls.length;
  clock.advance(120_000);
  await store.refresh();
  assert.ok(fetch.calls.length > firstCalls, 'TTL 过期后应重抓');
});

test('calendar-sync: 下一年未发布（404）不报错，该年 known=false', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const fetch = makeFetch(FETCHED); // 2031 无数据 → 404
  const store = createCalendarStore({
    root,
    clock,
    fetchImpl: fetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: DAY,
  });
  t.after(() => store.close());

  await store.open();
  await store.refresh({ force: true });
  const nextYear = holidayInfo('2031-01-01', store.getYears());
  assert.equal(nextYear.known, false);
  assert.equal(holidayInfo('2030-02-03', store.getYears()).holiday, '春节');
});

test('calendar-sync: 缓存损坏被忽略；calendar.json 覆盖优先于缓存', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const fetch = makeFetch(FETCHED);
  await mkdir(path.join(root, 'calendar'), { recursive: true });
  await writeFile(path.join(root, 'calendar', 'china-holidays-2030.json'), '{bad json');
  await writeFile(
    path.join(root, 'calendar.json'),
    JSON.stringify({
      formatVersion: 1,
      years: { 2030: { holidays: { '2030-03-03': '手工覆盖' }, workdays: [] } },
    }),
  );

  const store = createCalendarStore({
    root,
    clock,
    fetchImpl: fetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: DAY,
  });
  t.after(() => store.close());
  await store.open();

  assert.equal(holidayInfo('2030-03-03', store.getYears()).holiday, '手工覆盖');
});

test('calendar-sync: 后台刷新与周期调度不阻塞 open，close 清理定时器', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const fetch = makeFetch(FETCHED);
  const store = createCalendarStore({
    root,
    clock,
    fetchImpl: fetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: 60_000,
  });

  await store.open();
  assert.ok(clock.pending().length >= 1, '应安排周期刷新');
  await store.close();
  assert.equal(clock.pending().length, 0, 'close 后清理刷新定时器');
});

test('calendar-sync: 缓存写入失败时内存仍更新，只记 warn（N10）', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const fetch = makeFetch(FETCHED);
  const warnings = [];
  const logger = {
    debug() {},
    info() {},
    warn(...args) {
      warnings.push(args.map((arg) => String(arg)).join(' '));
    },
  };
  const realFs = await import('node:fs/promises');
  const fsImpl = new Proxy(realFs, {
    get(target, property, receiver) {
      if (property === 'open') {
        return async (file, flags, mode) => {
          if (String(file).includes('.tmp-')) {
            const error = new Error('EPERM: injected');
            Object.assign(error, { code: 'EPERM' });
            throw error;
          }
          return realFs.open(file, flags, mode);
        };
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const store = createCalendarStore({
    root,
    clock,
    logger,
    fetchImpl: fetch,
    bundledYears: BUNDLED,
    refreshIntervalMs: DAY,
    fsImpl,
  });
  t.after(() => store.close());

  await store.open();
  await store.refresh({ force: true });

  // 抓取成功 → 内存已更新，缓存文件没写成也不影响使用。
  assert.equal(holidayInfo('2030-02-03', store.getYears()).holiday, '春节');
  assert.equal(
    warnings.some((line) => line.includes('写缓存失败')),
    true,
    `warn 应包含写缓存失败：${warnings.join(' | ')}`,
  );
  await assert.rejects(
    readFile(path.join(root, 'calendar', 'china-holidays-2030.json'), 'utf8'),
    { code: 'ENOENT' },
  );
});
