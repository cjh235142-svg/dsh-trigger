/**
 * B03 管道：仅支持 `|`，逐段白名单、无 shell 解释器、stdio 连接、超时杀全部。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createSecurity } from './helpers.mjs'
import {
  createSpawnMock,
  makeClock,
  makeLogger,
  makeRoot,
  waitFor,
  writePolicyFile,
} from './helpers.mjs'

const WHITELIST = ['uptime', "awk '{print $1}'", 'grep load']

async function openSecurity(t) {
  const root = await makeRoot(t)
  const clock = makeClock()
  const { logger } = makeLogger()
  const spawn = createSpawnMock()
  await writePolicyFile(root, { shellWhitelist: WHITELIST })
  const security = createSecurity({ root, clock, logger, spawnImpl: spawn })
  t.after(() => security.close())
  await security.open()
  return { clock, spawn, security }
}

/** @param {object} spawn @param {number} count */
async function waitForExecs(spawn, count) {
  await waitFor(() => spawn.execs().length >= count, `应 spawn ${count} 个进程`)
  return spawn.execs()
}

test('B03 管道: parsePipeline 只支持 |，其它 shell 语法仍拒绝', async (t) => {
  const { security } = await openSecurity(t)
  const ok = security.checkShellCommand({ command: "uptime | awk '{print $1}'" })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.stages, [['uptime'], ['awk', '{print $1}']])

  assert.throws(
    () => security.checkShellCommand({ command: 'uptime | | awk' }),
    (error) => error.code === 'invalid-input',
  )
  assert.throws(
    () => security.checkShellCommand({ command: 'uptime; rm -rf /' }),
    (error) => error.code === 'invalid-input',
  )
  const denied = security.checkShellCommand({ command: 'uptime | cat' })
  assert.equal(denied.ok, false)
  assert.match(denied.message, /第 2 段/)
})

test('B03 管道: 逐段白名单与执行（stdio 连接、stdout 取最后一段）', async (t) => {
  const { spawn, security } = await openSecurity(t)
  const pending = security.runShell({ command: "uptime | awk '{print $1}'" })
  const execs = await waitForExecs(spawn, 2)

  assert.deepEqual(execs[0].args.slice(-1), ['uptime'])
  assert.deepEqual(execs[1].args.slice(-2), ['awk', '{print $1}'])

  execs[0].child.stdout.emit('data', Buffer.from('load 5\n'))
  assert.equal(Buffer.concat(execs[1].child.stdin.chunks).toString(), 'load 5\n')

  execs[0].child.emit('close', 0, null)
  assert.equal(execs[1].child.stdin.ended, true)
  execs[1].child.stdout.emit('data', Buffer.from('5\n'))
  execs[1].child.emit('close', 0, null)

  const result = await pending
  assert.equal(result.ok, true)
  assert.equal(result.stdout, '5\n')
  assert.equal(result.pipeline, true)
})

test('B03 管道: 任一段非 0 退出 → ok=false', async (t) => {
  const { spawn, security } = await openSecurity(t)
  const pending = security.runShell({ command: 'uptime | grep load' })
  const execs = await waitForExecs(spawn, 2)
  execs[0].child.emit('close', 0, null)
  execs[1].child.emit('close', 1, null)
  const result = await pending
  assert.equal(result.ok, false)
  assert.equal(result.exitCode, 1)
})

test('B03 管道: 超时 kill 所有进程组', async (t) => {
  const { clock, spawn, security } = await openSecurity(t)
  const pending = security.runShell({ command: 'uptime | grep load', timeoutMs: 1_000 })
  const execs = await waitForExecs(spawn, 2)
  clock.fireAll()
  for (const exec of execs) {
    assert.ok(exec.killed.includes('SIGKILL'))
    exec.child.emit('close', null, 'SIGKILL')
  }
  const result = await pending
  assert.equal(result.timedOut, true)
  assert.equal(result.ok, false)
})
