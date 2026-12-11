/**
 * B18/B21：trigger_simulate 只组装参数并投递 `task.simulate` 命令。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { assertStoreError, commandsOf, makeExec, makeHarness, SESS } from './helpers.mjs'

test('B21 trigger_simulate: 投递 task.simulate 命令并透传参数', async () => {
  const h = makeHarness()
  h.inbox.setResponder(() => ({ ok: true, simulationId: 'sim-1', fired: true }))

  const result = await h
    .get('trigger_simulate')
    .execute(
      {
        scope: SESS,
        taskId: 't-1',
        probe: { ok: true, stdout: 'up' },
        vars: { 'probe.exitCode': 0 },
        state: { executedTotal: 1 },
        variables: { x: 2 },
        maxRounds: 3,
        includeRecords: false,
      },
      makeExec(),
    )

  const command = commandsOf(h.inbox)[0]
  assert.equal(command.kind, 'task.simulate')
  assert.equal(command.sessionId, SESS)
  assert.equal(command.taskId, 't-1')
  assert.deepEqual(command.params, {
    probe: { ok: true, stdout: 'up' },
    vars: { 'probe.exitCode': 0 },
    state: { executedTotal: 1 },
    variables: { x: 2 },
    maxRounds: 3,
    includeRecords: false,
  })
  assert.equal(result.ok, true)
  assert.equal(result.simulationId, 'sim-1')
})

test('B21 trigger_simulate: 省略 scope → 当前会话；缺 taskId → invalid-input', async () => {
  const h = makeHarness()
  h.inbox.setResponder(() => ({ ok: true }))

  await h.get('trigger_simulate').execute({ taskId: 't-1' }, makeExec())
  assert.equal(commandsOf(h.inbox)[0].sessionId, SESS)

  await assertStoreError(() => h.get('trigger_simulate').execute({}, makeExec()), 'invalid-input')
})
