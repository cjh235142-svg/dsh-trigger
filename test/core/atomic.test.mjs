import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { writeFileAtomic } from '../../src/core/atomic.js';

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-trigger-atomic-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('writes a new file and creates parent directories', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'nested', 'config.json');

  await writeFileAtomic(file, '{"a":1}\n');

  assert.equal(await readFile(file, 'utf8'), '{"a":1}\n');
  assert.equal((await stat(file)).mode & 0o777, 0o600);
});

test('replaces existing content atomically and leaves no temp file', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'config.json');
  await writeFile(file, 'old');

  await writeFileAtomic(file, 'new');

  assert.equal(await readFile(file, 'utf8'), 'new');
  assert.deepEqual(await readdir(dir), ['config.json']);
});

test('accepts binary content', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'data.bin');
  const bytes = Uint8Array.from([0, 1, 2, 255]);

  await writeFileAtomic(file, bytes);

  assert.deepEqual(await readFile(file), Buffer.from(bytes));
});

test('cleans up the temp file when replacement fails', async (t) => {
  const dir = await tempDir(t);
  const target = path.join(dir, 'target');
  await writeFile(target, 'x');

  await assert.rejects(writeFileAtomic(dir, 'content'));
  assert.deepEqual(await readdir(dir), ['target']);
});
