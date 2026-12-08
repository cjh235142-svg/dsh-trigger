import test from 'node:test';
import assert from 'node:assert/strict';
import * as realFs from 'node:fs/promises';

const { mkdtemp, readdir, readFile, rm, stat, writeFile } = realFs;
import { tmpdir } from 'node:os';
import path from 'node:path';

import { writeFileAtomic } from '../../src/core/atomic.js';
import { assertMode } from '../helpers/platform.mjs';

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
  assertMode((await stat(file)).mode, 0o600, '文件应为 0600');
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


/* ------------------------------------- Windows 语义：注入 fs 模拟目录 fsync/rename 失败 */

function fsError(code) {
  const error = new Error(`${code}: injected`);
  Object.assign(error, { code });
  return error;
}

/** 在真实 fs.promises 之上覆盖部分方法。 */
function wrapFs(overrides) {
  return new Proxy(realFs, {
    get(target, property, receiver) {
      if (Object.hasOwn(overrides, property)) return overrides[property];
      const value = Reflect.get(target, property, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

test('目录 fsync 返回 EPERM 时原子写照常成功（Windows 降级）', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'config.json');
  const fsImpl = wrapFs({
    async open(target, flags, mode) {
      if (path.resolve(target) === path.resolve(dir)) {
        return {
          async sync() {
            throw fsError('EPERM');
          },
          async close() {},
        };
      }
      return realFs.open(target, flags, mode);
    },
  });

  await writeFileAtomic(file, '{"a":1}\n', { fs: fsImpl });

  assert.equal(await readFile(file, 'utf8'), '{"a":1}\n');
});

test('rename 瞬时 EPERM 会重试，最终成功', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'config.json');
  let attempts = 0;
  const fsImpl = wrapFs({
    async rename(from, to) {
      attempts += 1;
      if (attempts < 2) throw fsError('EPERM');
      return realFs.rename(from, to);
    },
  });

  await writeFileAtomic(file, 'new', { fs: fsImpl });

  assert.equal(attempts, 2);
  assert.equal(await readFile(file, 'utf8'), 'new');
});

test('rename 持续失败时抛原始错误且清理临时文件', async (t) => {
  const dir = await tempDir(t);
  const target = path.join(dir, 'target');
  await writeFile(target, 'x');
  const fsImpl = wrapFs({
    async rename() {
      throw fsError('EBUSY');
    },
  });

  await assert.rejects(writeFileAtomic(target, 'content', { fs: fsImpl }), {
    code: 'EBUSY',
  });
  assert.deepEqual(await readdir(dir), ['target']);
});
