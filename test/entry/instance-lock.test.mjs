/**
 * B19 实例锁：同一 storage root 只允许一个存活插件实例。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { acquireInstanceLock } from '../../src/entry/instance-lock.js'

async function makeRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-trigger-lock-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

const clock = { now: () => 1_700_000_000_000 }

test('instance-lock: 获取/释放/同 pid 重入', async (t) => {
  const root = await makeRoot(t)

  const first = await acquireInstanceLock({ root, clock })
  const payload = JSON.parse(await readFile(path.join(root, '.instance-lock.json'), 'utf8'))
  assert.equal(payload.pid, process.pid)

  // 同进程第二个实例（测试/重入）允许，并覆盖锁。
  const second = await acquireInstanceLock({ root, clock })
  await second.close()

  await first.release()
  await assert.rejects(readFile(path.join(root, '.instance-lock.json'), 'utf8'), /ENOENT/)

  // 释放后可再次获取。
  const third = await acquireInstanceLock({ root, clock })
  await third.close()
})

/** @param {number} pid */
function startOf(pid) {
  const text = readFileSync(`/proc/${pid}/stat`, 'utf8')
  const end = text.lastIndexOf(')')
  return text.slice(end + 1).trim().split(/\s+/)[19]
}

test('instance-lock: 存活的其它 pid → 装配失败并提示隔离 DSH_HOME', async (t) => {
  if (process.platform !== 'linux') {
    t.skip('pidStart 校验只在 Linux 下生效')
    return
  }
  const root = await makeRoot(t)
  const lockFile = path.join(root, '.instance-lock.json')
  await writeFile(lockFile, `${JSON.stringify({ pid: process.ppid, pidStart: startOf(process.ppid), startedAt: 0 })}\n`)

  await assert.rejects(
    acquireInstanceLock({ root, clock }),
    (error) => error?.code === 'storage-error' && /另一个 DSH 进程/.test(error.message) && /DSH_HOME/.test(error.message),
  )
})

test('instance-lock: 已死 pid 的陈旧锁可覆盖', async (t) => {
  const root = await makeRoot(t)
  const lockFile = path.join(root, '.instance-lock.json')
  await writeFile(lockFile, `${JSON.stringify({ pid: 2 ** 30, startedAt: 0 })}\n`)

  const lock = await acquireInstanceLock({ root, clock })
  const payload = JSON.parse(await readFile(lockFile, 'utf8'))
  assert.equal(payload.pid, process.pid)
  await lock.release()
})

test('instance-lock: 根目录不可创建时降级跳过（不阻塞装配）', async (t) => {
  // 用一个"父路径是文件"的 root 模拟无法 mkdir 的情况。
  const base = await makeRoot(t)
  const fileAsRoot = path.join(base, 'not-a-dir')
  await writeFile(fileAsRoot, 'x')

  const lock = await acquireInstanceLock({ root: fileAsRoot, clock })
  await lock.close()
})
