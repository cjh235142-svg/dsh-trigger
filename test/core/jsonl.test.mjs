import test from 'node:test';
import { assertMode } from '../helpers/platform.mjs';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { appendJsonLine, readJsonLines } from '../../src/core/jsonl.js';

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-trigger-jsonl-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function collect(file, options) {
  const values = [];
  for await (const value of readJsonLines(file, options)) {
    values.push(value);
  }
  return values;
}

test('appends and reads records in order', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'nested', 'runs.jsonl');

  await appendJsonLine(file, { n: 1 });
  await appendJsonLine(file, { n: 2, text: '中文' });

  assert.deepEqual(await collect(file), [{ n: 1 }, { n: 2, text: '中文' }]);
  assertMode((await stat(file)).mode, 0o600, 'JSONL 文件应为 0600');
});

test('missing file reads as empty', async (t) => {
  const dir = await tempDir(t);
  assert.deepEqual(await collect(path.join(dir, 'missing.jsonl')), []);
});

test('skips blank and invalid lines, reporting invalid lines', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'runs.jsonl');
  await writeFile(file, '{"ok":1}\n\n{broken}\n{"ok":2}\n');

  const invalid = [];
  const values = await collect(file, {
    onInvalid: (info) => invalid.push(info),
  });

  assert.deepEqual(values, [{ ok: 1 }, { ok: 2 }]);
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].lineNumber, 3);
  assert.equal(invalid[0].reason, 'invalid-json');
  assert.ok(invalid[0].error instanceof Error);
});

test('skips over-long lines without parsing them', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'runs.jsonl');
  await appendJsonLine(file, { ok: 1 });
  await appendFile(file, `${JSON.stringify({ big: 'x'.repeat(64) })}\n`);
  await appendJsonLine(file, { ok: 2 });

  const invalid = [];
  const values = await collect(file, {
    maxLineLength: 32,
    onInvalid: (info) => invalid.push(info),
  });

  assert.deepEqual(values, [{ ok: 1 }, { ok: 2 }]);
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].reason, 'line-too-long');
});

test('accepts a valid final line without trailing newline', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'runs.jsonl');
  await writeFile(file, '{"ok":1}\n{"ok":2}');

  assert.deepEqual(await collect(file), [{ ok: 1 }, { ok: 2 }]);
});

test('rejects values that JSON cannot represent', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'runs.jsonl');

  await assert.rejects(appendJsonLine(file, undefined), TypeError);
  const circular = {};
  circular.self = circular;
  await assert.rejects(appendJsonLine(file, circular), TypeError);
  assert.equal(await readFile(file, 'utf8').catch((error) => error.code), 'ENOENT');
});
