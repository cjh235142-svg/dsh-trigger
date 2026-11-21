/**
 * B00 原子文件写。
 *
 * 写临时文件 -> fsync -> rename 覆盖目标 -> fsync 父目录。
 * 读者要么看到旧完整文件，要么看到新完整文件。
 */

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * @param {string} filename
 * @param {string | Uint8Array} content
 * @param {{ mode?: number, dirMode?: number }} [options]
 * @returns {Promise<void>}
 */
export async function writeFileAtomic(filename, content, options = {}) {
  const mode = options.mode ?? 0o600;
  const dirMode = options.dirMode ?? 0o700;
  const dir = path.dirname(filename);
  const temp = path.join(dir, `.${path.basename(filename)}.tmp-${process.pid}-${randomUUID()}`);

  await fs.mkdir(dir, { recursive: true, mode: dirMode });

  let handle;
  try {
    handle = await fs.open(temp, 'wx', mode);
    await handle.writeFile(content);
    await handle.sync();
    await handle.close();
    handle = undefined;

    await fs.rename(temp, filename);
    await syncDirectory(dir);
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {});
    }
    await fs.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

async function syncDirectory(dir) {
  let handle;
  try {
    handle = await fs.open(dir, 'r');
    await handle.sync();
  } catch (error) {
    if (!isUnsupportedDirectorySync(error)) {
      throw error;
    }
  } finally {
    if (handle) {
      await handle.close().catch(() => {});
    }
  }
}

function isUnsupportedDirectorySync(error) {
  return (
    error &&
    (error.code === 'EINVAL' || error.code === 'ENOTSUP' || error.code === 'EBADF')
  );
}
