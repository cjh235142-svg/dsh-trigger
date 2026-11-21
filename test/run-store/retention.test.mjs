import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createRunStore } from '../../src/run-store/index.js';
import { parseDayFileName, runsDir } from '../../src/core/paths.js';
import { FakeClock } from './fake-clock.mjs';
import {
  PLUGIN_VERSION,
  dateNoon,
  isDirectory,
  listRunEntries,
  listRunFiles,
  makeRecord,
  makeRoot,
  pathExists,
  runFile,
  shiftDate,
  writeRunLines,
} from './helpers.mjs';

const TODAY = '2026-11-21';

/**
 * 写 31 个连续日期文件（today-30 .. today）。
 *
 * @param {string} root
 * @param {string} today
 * @returns {Promise<string[]>} 日期升序
 */
async function writeThirtyOneDays(root, today) {
  const dates = Array.from({ length: 31 }, (_, index) => shiftDate(today, index - 30));
  for (const date of dates) {
    await writeRunLines(root, date, [makeRecord({ time: dateNoon(date), taskId: date })]);
  }
  return dates;
}

test('B06 保留: 31 个日期文件只留最近 30 天，非日期条目不动', async (t) => {
  const root = await makeRoot(t);
  const dates = await writeThirtyOneDays(root, TODAY);
  const dir = runsDir(root, null);

  await writeFile(path.join(dir, 'notes.txt'), 'keep me', 'utf8');
  await writeFile(path.join(dir, '2026-02-30.jsonl'), 'not a real date\n', 'utf8');
  const future = shiftDate(TODAY, 1);
  await writeFile(path.join(dir, `${future}.jsonl`), 'future\n', 'utf8');
  // 名字合法但不是普通文件：不应被删除
  await mkdir(path.join(dir, '2025-01-01.jsonl'));

  const store = createRunStore({
    root,
    clock: new FakeClock(dateNoon(TODAY)),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  await store.openScope(null);

  assert.equal(await pathExists(runFile(root, dates[0])), false, 'today-30 应被删除');
  for (const date of dates.slice(1)) {
    assert.equal(await pathExists(runFile(root, date)), true, `${date} 应保留`);
  }

  const names = await listRunEntries(root);
  assert.ok(names.includes('notes.txt'));
  assert.ok(names.includes('2026-02-30.jsonl'));
  assert.ok(names.includes(`${future}.jsonl`), '未来日期文件不删除');
  assert.ok(names.includes('2025-01-01.jsonl'));
  assert.equal(await isDirectory(path.join(dir, '2025-01-01.jsonl')), true);

  const expectedDayFiles = [
    ...dates.slice(1).map((date) => `${date}.jsonl`),
    `${future}.jsonl`,
  ].sort();
  const dayFiles = (await listRunFiles(root)).filter(
    (name) => parseDayFileName(name) !== null,
  );
  assert.deepEqual(dayFiles, expectedDayFiles);
});

test('B06 保留: 跨天后 append 再次清理，窗口整体前移', async (t) => {
  const root = await makeRoot(t);
  const dates = await writeThirtyOneDays(root, TODAY);
  const clock = new FakeClock(dateNoon(TODAY));
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  // openScope 先删掉 today-30
  assert.equal(await pathExists(runFile(root, dates[0])), false);
  assert.equal(await pathExists(runFile(root, dates[1])), true);

  // 跨天：窗口变成 [today-28, today+1]，today-29 应被删除
  clock.set(dateNoon(shiftDate(TODAY, 1)));
  await scope.append({ taskId: 'next-day', result: 'executed' });

  assert.equal(await pathExists(runFile(root, dates[1])), false, 'today-29 应被删除');
  assert.equal(await pathExists(runFile(root, dates[2])), true, 'today-28 应保留');
  assert.equal(await pathExists(runFile(root, shiftDate(TODAY, 1))), true, '新日期文件应创建');
});

test('B06 保留: 空目录/无日期文件时 openScope 正常', async (t) => {
  const root = await makeRoot(t);
  const dir = runsDir(root, null);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'README'), 'x', 'utf8');

  const store = createRunStore({
    root,
    clock: new FakeClock(dateNoon(TODAY)),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  const scope = await store.openScope(null);
  assert.deepEqual(await scope.read(), { records: [], hasMore: false });
  assert.deepEqual(await listRunEntries(root), ['README']);
});
