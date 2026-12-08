/**
 * B00 原子文件写。
 *
 * 写临时文件 -> fsync -> rename 覆盖目标 -> fsync 父目录。
 * 读者要么看到旧完整文件，要么看到新完整文件。
 *
 * 平台差异（目录 fsync 在 Windows 上返回 EPERM、rename 可能被占用）由
 * `core/platform.js` 统一处理，本模块只负责顺序与失败清理。
 */

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { removeWithRetry, renameWithRetry, syncDirectory } from './platform.js';

/**
 * @param {string} filename
 * @param {string | Uint8Array} content
 * @param {{ mode?: number, dirMode?: number, fs?: typeof fs }} [options]
 * @returns {Promise<void>}
 */
export async function writeFileAtomic(filename, content, options = {}) {
  const fsImpl = options.fs ?? fs;
  const mode = options.mode ?? 0o600;
  const dirMode = options.dirMode ?? 0o700;
  const dir = path.dirname(filename);
  const temp = path.join(dir, `.${path.basename(filename)}.tmp-${process.pid}-${randomUUID()}`);

  await fsImpl.mkdir(dir, { recursive: true, mode: dirMode });

  let handle;
  try {
    handle = await fsImpl.open(temp, 'wx', mode);
    await handle.writeFile(content);
    await handle.sync();
    await handle.close();
    handle = undefined;

    await renameWithRetry(temp, filename, { fs: fsImpl });
    await syncDirectory(dir, { fs: fsImpl });
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {});
    }
    await removeWithRetry(temp, { fs: fsImpl }).catch(() => {});
    throw error;
  }
}
