/**
 * 存储根单实例锁（B19 装配期）。
 *
 * 背景：多个 DSH profile/进程共用同一个 storage root 时，插件的启动孤儿清理
 * 会把"不在本进程 host 会话列表里"的会话目录当成孤儿删掉（2026-12-11 事故）。
 * 这里用 `<root>/.instance-lock.json` 记录当前持有者 pid：
 * - 已有存活的其他 pid → 直接装配失败，提示为第二个实例配置独立 root/DSH_HOME；
 * - 已死进程的陈旧锁 → 覆盖；
 * - 同一 pid（同进程多实例/测试）→ 允许，更新锁。
 *
 * 只是 advisory lock，不处理临界区竞态；目标是让"第二个实例"在启动时就报错而不是静默删数据。
 */

import { readFileSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { StoreError } from '../core/errors.js';

const LOCK_FILE = '.instance-lock.json';

/**
 * @param {number} pid
 * @returns {boolean}
 */
function isProcessAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM：进程存在但无权限发信号，仍视为存活。
    return error !== null && typeof error === 'object' && error.code === 'EPERM';
  }
}

/**
 * 读取 `/proc/<pid>/stat` 的 starttime（第 22 字段）。
 *
 * 用同一个 pid 的启动时间判断“是不是同一个进程”，可同时解决 pid 复用与
 * PID 命名空间错位（例如 bwrap 内记录的是命名空间 pid）导致的误判。
 * 非 Linux/读取失败 → null。
 *
 * @param {number} pid
 * @returns {string | null}
 */
function readPidStart(pid) {
  if (process.platform !== 'linux') {
    return null;
  }
  try {
    const text = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const end = text.lastIndexOf(')');
    if (end < 0) {
      return null;
    }
    // comm 之后从 state(3) 开始；starttime 是整行第 22 字段 → 下标 19。
    const fields = text.slice(end + 1).trim().split(/\s+/);
    return fields[19] ?? null;
  } catch {
    return null;
  }
}

/**
 * @param {string} file
 * @returns {Promise<object | null>}
 */
async function readLock(file) {
  try {
    const text = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 获取存储根锁。
 *
 * @param {{
 *   root: string,
 *   clock: { now: () => number },
 *   logger?: import('../contracts/index.js').Logger,
 *   pluginVersion?: string,
 * }} options
 * @returns {Promise<{ file: string, release: () => Promise<void> }>}
 */
export async function acquireInstanceLock(options) {
  const { root, clock, logger, pluginVersion } = options;
  const file = path.join(root, LOCK_FILE);

  try {
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
  } catch (error) {
    // 存储根不可创建/不可写时锁没有意义：真正的存储模块随后会给出 storage-error。
    // 这里只降级跳过锁（测试里的虚拟 root、只读挂载等），不让装配因锁本身失败。
    if (logger !== undefined) {
      logger.warn(`dsh-trigger: 跳过存储根实例锁（无法创建 ${root}）`, error);
    }
    return { file, release: async () => {}, close: async () => {} };
  }

  const existing = await readLock(file);
  const existingPid = existing?.pid;
  const existingStart = existing?.pidStart;
  let existingAlive = false;
  if (Number.isSafeInteger(existingPid) && existingPid !== process.pid) {
    if (existingStart !== undefined && existingStart !== null) {
      const currentStart = readPidStart(existingPid);
      existingAlive = currentStart !== null && String(currentStart) === String(existingStart);
    } else if (process.platform === 'linux') {
      // 旧锁（无 pidStart）在 Linux 上无法可靠区分同 namespace/陈旧进程，按陈旧处理。
      existingAlive = false;
    } else {
      existingAlive = isProcessAlive(existingPid);
    }
  }
  if (existingAlive) {
    throw new StoreError(
      'storage-error',
      `dsh-trigger: 存储根 ${root} 正被另一个 DSH 进程（pid=${existingPid}）使用。`
        + ' 同一个 storage root 不能同时挂载两个插件实例（会互相清理会话数据）；'
        + ' 请为另一个 profile 设置独立的 DSH_HOME，或用插件配置 root 指向独立目录。',
    );
  }

  const payload = {
    pid: process.pid,
    pidStart: readPidStart(process.pid),
    startedAt: clock.now(),
    pluginVersion: pluginVersion ?? null,
  };
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tmp, `${JSON.stringify(payload)}\n`, { mode: 0o600 });
    await fs.rename(tmp, file);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    if (logger !== undefined) {
      logger.warn(`dsh-trigger: 跳过存储根实例锁（无法写入 ${file}）`, error);
    }
    return { file, release: async () => {}, close: async () => {} };
  }

  if (logger !== undefined && existingPid !== undefined && existingPid !== process.pid) {
    logger.warn(`dsh-trigger: 覆盖陈旧实例锁（原 pid=${existingPid}，已不在运行）`);
  }

  let released = false;
  /** @returns {Promise<void>} */
  async function release() {
      if (released) {
        return;
      }
      released = true;
      const current = await readLock(file);
      if (current === null || current.pid !== process.pid) {
        return;
      }
      try {
        await fs.rm(file, { force: true });
      } catch (error) {
        if (logger !== undefined) {
          logger.warn(`dsh-trigger: 释放实例锁失败 ${file}`, error);
        }
      }
  }

  return { file, release, close: release };
}
