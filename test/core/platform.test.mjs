import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { isWindows, posixOnly } from '../helpers/platform.mjs';
import {
  DEFAULT_RETRY_ATTEMPTS,
  DEFAULT_RETRY_DELAY_MS,
  isTransientFsError,
  isUnsupportedDirectorySync,
  removeWithRetry,
  renameWithRetry,
  syncDirectory,
  unlinkWithRetry,
} from '../../src/core/platform.js';

/**
 * @param {string} code
 * @returns {Error & { code: string }}
 */
function fsError(code) {
  const error = new Error(`${code}: injected`);
  Object.assign(error, { code });
  return /** @type {Error & { code: string }} */ (error);
}

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-trigger-platform-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('isTransientFsError: 只认占用/权限类瞬时错误', () => {
  for (const code of ['EPERM', 'EBUSY', 'EACCES', 'EAGAIN']) {
    assert.equal(isTransientFsError(fsError(code)), true, code);
  }
  for (const code of ['ENOENT', 'EISDIR', 'EINVAL', 'EXDEV']) {
    assert.equal(isTransientFsError(fsError(code)), false, code);
  }
  assert.equal(isTransientFsError(null), false);
  assert.equal(isTransientFsError(new Error('no code')), false);
});

test('isUnsupportedDirectorySync: Windows 与网络盘的"不支持"错误码', () => {
  for (const code of ['EPERM', 'EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'EBADF', 'EACCES', 'EISDIR', 'ENOSYS']) {
    assert.equal(isUnsupportedDirectorySync(fsError(code)), true, code);
  }
  // 目录不存在是调用方问题，不能静默降级。
  assert.equal(isUnsupportedDirectorySync(fsError('ENOENT')), false);
  assert.equal(isUnsupportedDirectorySync(null), false);
});

test('syncDirectory: 真实目录可同步（目录不存在时的错误码按平台差异处理）', async (t) => {
  const dir = await tempDir(t);
  await syncDirectory(dir);

  if (isWindows) {
    // Windows 对不存在路径可能返回 EPERM/EISDIR 等，会被当作"目录 fsync 不支持"降级；
    // 真实写盘路径里目录总是刚 mkdir 出来的，所以这个分支只在合成输入下可见。
    t.skip('Windows 无法区分"目录不存在"与"目录 fsync 不支持"的错误码');
    return;
  }
  await assert.rejects(syncDirectory(path.join(dir, 'missing')), { code: 'ENOENT' });
});

test('syncDirectory: 目录 fsync 不受支持时降级为成功', async (t) => {
  for (const code of ['EPERM', 'EINVAL', 'ENOTSUP', 'EBADF', 'EACCES', 'EISDIR', 'ENOSYS']) {
    let closed = 0;
    const fakeFs = {
      async open() {
        return {
          async sync() {
            throw fsError(code);
          },
          async close() {
            closed += 1;
          },
        };
      },
    };
    await syncDirectory('/whatever', { fs: /** @type {any} */ (fakeFs) });
    assert.equal(closed, 1, `${code}: 句柄要关闭`);
  }
});

test('syncDirectory: 其他错误照常抛出（不吞调用方 bug）', async () => {
  const fakeFs = {
    async open() {
      return {
        async sync() {
          throw fsError('EIO');
        },
        async close() {},
      };
    },
  };
  await assert.rejects(syncDirectory('/x', { fs: /** @type {any} */ (fakeFs) }), { code: 'EIO' });
});

test('renameWithRetry: 瞬时 EPERM 重试后成功，按次数线性退避', async () => {
  const sleeps = [];
  const calls = [];
  const fakeFs = {
    async rename(from, to) {
      calls.push([from, to]);
      if (calls.length < DEFAULT_RETRY_ATTEMPTS) {
        throw fsError('EPERM');
      }
    },
  };
  await renameWithRetry('a', 'b', {
    fs: /** @type {any} */ (fakeFs),
    sleep: async (ms) => sleeps.push(ms),
  });
  assert.equal(calls.length, DEFAULT_RETRY_ATTEMPTS);
  assert.deepEqual(sleeps, [DEFAULT_RETRY_DELAY_MS, DEFAULT_RETRY_DELAY_MS * 2]);
});

test('renameWithRetry: 非瞬时错误不重试；重试耗尽后抛最后一个错误', async () => {
  let missingCalls = 0;
  const missingFs = {
    async rename() {
      missingCalls += 1;
      throw fsError('ENOENT');
    },
  };
  await assert.rejects(renameWithRetry('a', 'b', { fs: /** @type {any} */ (missingFs) }), {
    code: 'ENOENT',
  });
  assert.equal(missingCalls, 1);

  let busyCalls = 0;
  const busyFs = {
    async rename() {
      busyCalls += 1;
      throw fsError('EBUSY');
    },
  };
  await assert.rejects(
    renameWithRetry('a', 'b', { fs: /** @type {any} */ (busyFs), sleep: async () => {} }),
    { code: 'EBUSY' },
  );
  assert.equal(busyCalls, DEFAULT_RETRY_ATTEMPTS);
});

test('removeWithRetry: 透传 recursive/force 与重试参数', async () => {
  const calls = [];
  const fakeFs = {
    async rm(target, options) {
      calls.push([target, options]);
    },
  };
  await removeWithRetry('/tmp/x', { fs: /** @type {any} */ (fakeFs) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/tmp/x');
  assert.equal(calls[0][1].recursive, true);
  assert.equal(calls[0][1].force, true);
  assert.equal(calls[0][1].maxRetries, DEFAULT_RETRY_ATTEMPTS - 1);
  assert.equal(calls[0][1].retryDelay, DEFAULT_RETRY_DELAY_MS);

  await removeWithRetry('/tmp/y', {
    fs: /** @type {any} */ (fakeFs),
    recursive: false,
    force: false,
    attempts: 5,
    delayMs: 7,
  });
  assert.deepEqual(calls[1][1], {
    recursive: false,
    force: false,
    maxRetries: 4,
    retryDelay: 7,
  });
});

test('unlinkWithRetry: 文件不存在视为成功；瞬时占用重试后成功', async () => {
  let missingCalls = 0;
  const missingFs = {
    async unlink() {
      missingCalls += 1;
      throw fsError('ENOENT');
    },
  };
  await unlinkWithRetry('/tmp/none', { fs: /** @type {any} */ (missingFs) });
  assert.equal(missingCalls, 1);

  let busyCalls = 0;
  const busyFs = {
    async unlink() {
      busyCalls += 1;
      if (busyCalls < 2) throw fsError('EBUSY');
    },
  };
  await unlinkWithRetry('/tmp/busy', {
    fs: /** @type {any} */ (busyFs),
    sleep: async () => {},
  });
  assert.equal(busyCalls, 2);

  await assert.rejects(
    unlinkWithRetry('/tmp/none', {
      fs: /** @type {any} */ (missingFs),
      ignoreMissing: false,
    }),
    { code: 'ENOENT' },
  );
});
