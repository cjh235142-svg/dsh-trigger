/**
 * B00 平台能力与文件系统写盘原语。
 *
 * 存储层只通过这里做「平台相关」的判断与重试，store 里不出现
 * `process.platform === 'win32'` 分支：
 * - Windows 不支持对目录句柄 `fsync`（返回 EPERM），目录同步降级为 no-op；
 * - Windows 上杀毒/索引器会让 rename / unlink / rm 瞬时失败（EPERM/EBUSY/EACCES），
 *   这类错误有限重试；
 * - 其余文件系统（exFAT、SMB、WSL 挂载）缺少同一能力时按错误码识别，同样降级。
 *
 * 设计见 docs/backend/Windows适配设计.md。
 */

import { promises as fs } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

/** 默认的 `node:fs/promises` 实现；注入实现时不做记忆化。 */
const DEFAULT_FS = fs;

/** 默认重试次数与退避基数（毫秒）。 */
export const DEFAULT_RETRY_ATTEMPTS = 3;
export const DEFAULT_RETRY_DELAY_MS = 25;

/** 「目录 fsync 不受支持」的错误码：降级为 no-op，不当作失败。 */
const UNSUPPORTED_DIR_SYNC_CODES = new Set([
  'EINVAL',
  'ENOTSUP',
  'EOPNOTSUPP',
  'EBADF',
  'EPERM',
  'EACCES',
  'EISDIR',
  'ENOSYS',
]);

/** 瞬时文件锁/占用类错误：可重试。 */
const TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'EAGAIN']);

/** 目录 fsync 是否已被判定为不受支持（只对默认 fs 记忆化）。 */
let directorySyncUnsupported = false;

/**
 * @param {unknown} error
 * @param {ReadonlySet<string>} codes
 * @returns {boolean}
 */
function hasCode(error, codes) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof /** @type {{ code?: unknown }} */ (error).code === 'string' &&
    codes.has(/** @type {{ code: string }} */ (error).code)
  );
}

/**
 * 是否为可重试的瞬时文件系统错误（Windows 杀毒/索引器、文件被打开占用等）。
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isTransientFsError(error) {
  return hasCode(error, TRANSIENT_FS_CODES);
}

/**
 * 是否为「该文件系统不支持目录 fsync」，应当降级而不是报错。
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isUnsupportedDirectorySync(error) {
  return hasCode(error, UNSUPPORTED_DIR_SYNC_CODES);
}

/**
 * @param {object} [options]
 * @param {number} [options.attempts]
 * @param {number} [options.delayMs]
 * @param {(ms: number) => Promise<unknown>} [options.sleep]
 * @returns {Promise<unknown>}
 */
async function withRetry(operation, options = {}) {
  const attempts = options.attempts ?? DEFAULT_RETRY_ATTEMPTS;
  const delayMs = options.delayMs ?? DEFAULT_RETRY_DELAY_MS;
  const sleepImpl = options.sleep ?? sleep;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const last = attempt === attempts - 1;
      if (last || !isTransientFsError(error)) {
        throw error;
      }
      if (delayMs > 0) {
        await sleepImpl(delayMs * (attempt + 1));
      }
    }
  }
  throw new Error('unreachable');
}

/**
 * 同步目录项（rename/unlink 的持久性）。
 *
 * Windows 上 `fsync(目录)` 返回 EPERM，其他文件系统可能返回 EINVAL/ENOTSUP 等；
 * 这些视为「该平台不支持目录 fsync」而跳过。目录不存在（ENOENT）照常抛出。
 *
 * @param {string} dir
 * @param {{ fs?: typeof fs }} [options]
 * @returns {Promise<void>}
 */
export async function syncDirectory(dir, options = {}) {
  const fsImpl = options.fs ?? DEFAULT_FS;
  const memoizable = fsImpl === DEFAULT_FS;
  if (memoizable && directorySyncUnsupported) {
    return;
  }

  let handle;
  try {
    handle = await fsImpl.open(dir, 'r');
    await handle.sync();
  } catch (error) {
    if (isUnsupportedDirectorySync(error)) {
      if (memoizable) {
        directorySyncUnsupported = true;
      }
      return;
    }
    throw error;
  } finally {
    if (handle) {
      await handle.close().catch(() => {});
    }
  }
}

/**
 * 重命名，瞬时锁错误有限重试（目标文件被占用时 Windows 会返回 EPERM）。
 *
 * @param {string} from
 * @param {string} to
 * @param {{ fs?: typeof fs, attempts?: number, delayMs?: number, sleep?: (ms: number) => Promise<unknown> }} [options]
 * @returns {Promise<void>}
 */
export async function renameWithRetry(from, to, options = {}) {
  const fsImpl = options.fs ?? DEFAULT_FS;
  await withRetry(() => fsImpl.rename(from, to), options);
}

/**
 * 删除文件/目录：`fs.rm` 自带重试（Windows 上文件被占用时首次会 EPERM/EBUSY）。
 *
 * @param {string} target
 * @param {{ fs?: typeof fs, recursive?: boolean, force?: boolean, attempts?: number, delayMs?: number, sleep?: (ms: number) => Promise<unknown> }} [options]
 * @returns {Promise<void>}
 */
export async function removeWithRetry(target, options = {}) {
  const fsImpl = options.fs ?? DEFAULT_FS;
  const recursive = options.recursive ?? true;
  const force = options.force ?? true;
  const attempts = options.attempts ?? DEFAULT_RETRY_ATTEMPTS;
  await fsImpl.rm(target, {
    recursive,
    force,
    maxRetries: Math.max(0, attempts - 1),
    retryDelay: options.delayMs ?? DEFAULT_RETRY_DELAY_MS,
  });
}

/**
 * 删除单个文件，瞬时锁错误有限重试；默认把「文件已不存在」当作成功。
 *
 * @param {string} file
 * @param {{ fs?: typeof fs, ignoreMissing?: boolean, attempts?: number, delayMs?: number, sleep?: (ms: number) => Promise<unknown> }} [options]
 * @returns {Promise<void>}
 */
export async function unlinkWithRetry(file, options = {}) {
  const fsImpl = options.fs ?? DEFAULT_FS;
  const ignoreMissing = options.ignoreMissing ?? true;
  try {
    await withRetry(() => fsImpl.unlink(file), options);
  } catch (error) {
    if (ignoreMissing && hasCode(error, new Set(['ENOENT']))) {
      return;
    }
    throw error;
  }
}

/**
 * 仅测试用：清空目录 fsync 的记忆化状态。
 */
export function resetPlatformCapsForTests() {
  directorySyncUnsupported = false;
}
