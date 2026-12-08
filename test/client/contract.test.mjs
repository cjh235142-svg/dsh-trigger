/**
 * P3 contract test — the frozen Host method table, the client wrapper and the
 * test fake must expose exactly the same 24 methods; the committed client
 * bundle must keep the ModuleLoader shape and only load react.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  INVOCATION_SPECS,
  REMOTE_NAMESPACE,
  REMOTE_PACKAGE,
  SERVICE_MEMBERS,
  buildInvocations,
  strictCodec,
} from '../../src/ui-api/remote-spec.js'
import { FAKE_METHODS, createFakeRemote } from '../../src/client/shared/fake-remote.js'
import { REMOTE_METHODS, createTriggerRemote } from '../../src/client/shared/remote.js'
import { makeDashboard } from './helpers.mjs'

const CONTRACT_METHODS = INVOCATION_SPECS.map((spec) => spec.method)

/** Remote methods the P4 task module is allowed to call (contract §4–§5). */
const P4_METHODS = [
  'catalog',
  'task',
  'changes',
  'dashboard',
  'createTask',
  'updateTask',
  'deleteTask',
  'setTaskAvailable',
  'runTaskNow',
]
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

function wrapperMethodNames() {
  const trigger = Object.fromEntries(CONTRACT_METHODS.map((method) => [method, async () => {}]))
  const remote = createTriggerRemote({ ctx: { remote: { trigger } } })
  return Object.keys(remote)
}

test('Host invocation table, SERVICE_MEMBERS and wrapper agree on 24 methods', () => {
  assert.equal(CONTRACT_METHODS.length, 24)
  assert.deepEqual(SERVICE_MEMBERS.map((member) => member.name), CONTRACT_METHODS)
  assert.deepEqual([...REMOTE_METHODS], CONTRACT_METHODS)
  assert.deepEqual(wrapperMethodNames().sort(), [...CONTRACT_METHODS].sort())
  assert.deepEqual([...FAKE_METHODS].sort(), [...CONTRACT_METHODS].sort())
})

test('buildInvocations(strictCodec) produces the client mount descriptors', () => {
  const descriptors = buildInvocations(strictCodec)
  assert.equal(descriptors.length, 24)
  assert.deepEqual(
    descriptors.map((descriptor) => descriptor.id),
    CONTRACT_METHODS.map((method) => `${REMOTE_PACKAGE}#${REMOTE_NAMESPACE}/${method}`),
  )
  for (const descriptor of descriptors) {
    assert.equal(descriptor.service, REMOTE_NAMESPACE)
    assert.equal(descriptor.namespace, REMOTE_NAMESPACE)
    assert.equal(descriptor.invocation.kind, 'direct')
    for (const parameter of descriptor.parameters) {
      assert.equal(parameter.codec.mode, 'strict')
      assert.equal(typeof parameter.codec.create, 'function')
    }
  }
})

test('fake remote implements the contract surface and scope/range filtering', async () => {
  const fake = createFakeRemote()
  assert.deepEqual(Object.keys(fake).filter((key) => key !== 'calls').sort(), [...CONTRACT_METHODS].sort())

  const from = new Date(2026, 10, 21, 0, 0, 0, 0).getTime()
  const to = new Date(2026, 10, 23, 23, 59, 59, 999).getTime()
  const dashboard = await fake.dashboard({ scope: 'global', from, to, limit: 2 })
  assert.ok(Array.isArray(dashboard.occurrences))
  assert.ok(dashboard.occurrences.every((item) => item.at >= from && item.at <= to))
  assert.ok(dashboard.delays.length <= 2)
  assert.ok(dashboard.nextRuns.length <= 2)
  assert.equal(typeof dashboard.stats.total, 'number')
  assert.equal(fake.calls.at(-1).method, 'dashboard')
})

test('fake remote changes revision and reports drift', async () => {
  const fake = createFakeRemote()
  assert.deepEqual(await fake.changes({ since: 0 }), { revision: 0, changed: false })
  const next = fake.advance()
  assert.deepEqual(await fake.changes({ since: 0 }), { revision: next, changed: true })
  assert.deepEqual(await fake.changes({ since: next }), { revision: next, changed: false })
})

test('fake remote failNext injects contract-shaped errors once', async () => {
  const fake = createFakeRemote()
  fake.failNext('trigger/storage-error')
  await assert.rejects(
    fake.pools(),
    (error) => {
      assert.equal(error.code, 'trigger/storage-error')
      assert.equal(error.isDSHRemoteError, true)
      return true
    },
  )
  await assert.doesNotReject(fake.pools())
})

test('fake remote write methods return contract shapes', async () => {
  const fake = createFakeRemote()
  const created = await fake.createTask({ spec: { name: 'new', trigger: { type: 'after', delayMs: 1000 } } })
  assert.equal(typeof created.task.taskId, 'string')
  assert.equal(created.task.triggerType, 'after')
  const updated = await fake.updateTask({ taskId: created.task.taskId, patch: { name: 'renamed' } })
  assert.equal(updated.task.name, 'renamed')
  const toggled = await fake.setTaskAvailable({ taskId: created.task.taskId, available: false })
  assert.equal(toggled.task.taskId, created.task.taskId)
  assert.equal(toggled.task.available, false)
  assert.deepEqual(await fake.deleteTask({ taskId: created.task.taskId }), {
    taskId: created.task.taskId,
    deleted: true,
  })
})

test('fake remote exposes an empty-state variant', async () => {
  const fake = createFakeRemote({ empty: true })
  const dashboard = await fake.dashboard({ scope: 'global', from: 0, to: 1 })
  assert.deepEqual(dashboard, makeDashboard({ stats: { ...makeDashboard().stats, sessions: 0 } }))
})

test('committed lib/client.js keeps the ModuleLoader contract', () => {
  const artifact = join(ROOT, 'lib', 'client.js')
  assert.equal(existsSync(artifact), true, 'run npm run build:client and commit lib/client.js')
  const source = readFileSync(artifact, 'utf8')
  assert.match(source, /window\.__ModuleLoader__\.load\(/)
  assert.match(source, /id:\s*'dsh-trigger-task'|id:\s*"dsh-trigger-task"/)
  assert.match(source, /exports\.apply/)
  assert.match(source, /exports\.inject/)
  const requires = [...source.matchAll(/require\(["']([^"']+)["']\)/g)].map((match) => match[1])
  assert.deepEqual([...new Set(requires)].sort(), ['react', 'react/jsx-runtime'])
})

test('P4 task module only uses frozen contract methods', () => {
  for (const method of P4_METHODS) {
    assert.ok(CONTRACT_METHODS.includes(method), `${method} must stay in the contract`)
  }
  assert.equal(P4_METHODS.length, 9)
})
