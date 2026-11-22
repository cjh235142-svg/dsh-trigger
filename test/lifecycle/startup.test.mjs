/**
 * B16 《生命周期设计》§6 / §14-14/15/16/17/18：启动恢复。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import { createTimeTriggers } from '../../src/trigger-time/index.js'
import { localAt, makeHarness, makeSpec, T0 } from './helpers.mjs'

/**
 * 一份合法的 canonical TaskConfig（B04 落盘形状）。
 *
 * @param {Record<string, unknown>} [overrides]
 */
function seedConfig(overrides = {}) {
  return {
    taskId: 'seed-task',
    triggerType: 'cron',
    triggerConfig: { kind: 'cron', expression: '0 9 * * *' },
    triggerEvents: [],
    filterConfig: null,
    actionConfig: null,
    delayConfig: null,
    limitConfig: null,
    available: true,
    ...overrides,
  }
}

/** @returns {Map<string | null, object[]>} */
function seeds(entries) {
  return new Map(entries)
}

test('B16 §14-14/16: 按 global → sessions(id 排序) 打开 scope，listenAll 恢复 available 任务', async () => {
  const h = makeHarness({
    seeds: seeds([
      [
        null,
        [
          seedConfig({ taskId: 'global-1' }),
          seedConfig({ taskId: 'global-off', available: false }),
        ],
      ],
      ['sess-b', [seedConfig({ taskId: 'b-1' })]],
      ['sess-a', [seedConfig({ taskId: 'a-1' })]],
    ]),
  })

  assert.deepEqual(h.triggerCalls.listened, [], 'start 前不排期')
  await h.lifecycle.start()

  // 首次 open 顺序：global 优先，会话按 id 排序。
  const firstOpens = []
  for (const sessionId of h.configStore.opens) {
    if (!firstOpens.includes(sessionId)) {
      firstOpens.push(sessionId)
    }
  }
  assert.deepEqual(firstOpens, [null, 'sess-a', 'sess-b'])
  assert.equal(h.taskStorage.getList(null).size, 2)
  assert.equal(h.taskStorage.getList('sess-a').size, 1)
  assert.equal(h.taskStorage.getList('sess-b').size, 1)

  // listenAll：available 才排期。
  assert.deepEqual([...h.triggerCalls.listened].sort(), ['a-1', 'b-1', 'global-1'])
  assert.equal(h.triggerCalls.listened.includes('global-off'), false)

  // start 幂等。
  await h.lifecycle.start()
  assert.equal(h.triggerCalls.listened.length, 3)
})

test('B16 §14-14: 单会话 scope 失败只跳过该会话，其它照常', async () => {
  const h = makeHarness({
    seeds: seeds([
      ['sess-ok', [seedConfig({ taskId: 'ok-1' })]],
      ['sess-bad', [seedConfig({ taskId: 'bad-1' })]],
    ]),
  })
  h.configStore.failNext('session:sess-bad:openScope', new StoreError('storage-error', '坏目录'))

  await h.lifecycle.start()

  assert.equal(h.taskStorage.getList('sess-ok').size, 1)
  assert.equal(h.taskStorage.getList('sess-bad'), undefined)
  assert.deepEqual([...h.triggerCalls.listened], ['ok-1'])
  assert.match(h.logger.text('error'), /sess-bad/)
})

test('B16 §14-14: 全局 scope 失败 → start reject', async () => {
  const h = makeHarness({ seeds: seeds([[null, [seedConfig({ taskId: 'g' })] ]]) })
  h.configStore.failNext('global:openScope', new StoreError('storage-error', '全局坏了'))

  await assert.rejects(() => h.lifecycle.start(), (error) => {
    assert.equal(error.name, 'StoreError')
    assert.equal(error.code, 'storage-error')
    return true
  })
})

test('B16 §14-15: prepare 失败的单个任务被 skipped，其他任务正常并汇总日志', async () => {
  const h = makeHarness({
    seeds: seeds([
      [
        'sess-1',
        [
          seedConfig({ taskId: 'good' }),
          seedConfig({
            taskId: 'bad-action',
            actionConfig: 'bogus(',
          }),
          seedConfig({
            taskId: 'bad-trigger',
            triggerType: 'bogus',
            triggerConfig: { kind: 'bogus' },
          }),
        ],
      ],
    ]),
  })

  await h.lifecycle.start()

  const list = h.taskStorage.getList('sess-1')
  assert.equal(list.size, 1)
  assert.equal(list.getTask('good').taskId, 'good')
  assert.deepEqual(
    list.skipped.map((item) => item.taskId).sort(),
    ['bad-action', 'bad-trigger'],
  )
  assert.deepEqual([...h.triggerCalls.listened], ['good'])
  assert.match(h.logger.text('warn'), /启动跳过的任务配置（非法\/跨作用域重复等）.*2/)
})

test('B16 §14-17: 过期 at 任务不补发、配置保留、启动 warn 汇总', async () => {
  const h = makeHarness({
    seeds: seeds([
      [
        'sess-1',
        [
          seedConfig({
            taskId: 'expired',
            triggerType: 'at',
            triggerConfig: { kind: 'at', at: '2025-12-31T00:00:00' },
          }),
          seedConfig({
            taskId: 'future',
            triggerType: 'at',
            triggerConfig: { kind: 'at', at: localAt(600_000) },
          }),
          seedConfig({
            taskId: 'expired-off',
            available: false,
            triggerType: 'at',
            triggerConfig: { kind: 'at', at: '2025-12-31T00:00:00' },
          }),
        ],
      ],
    ]),
    registerTriggers: (manager) => {
      for (const trigger of createTimeTriggers()) {
        manager.register(trigger)
      }
    },
  })

  await h.lifecycle.start()

  // 过期任务保留（可见可删）但不排期；未来任务正常排 trigger 槽。
  assert.ok(h.taskStorage.getTaskById('expired'))
  assert.equal(h.timer.hasTask('expired', 'trigger'), false)
  assert.equal(h.timer.hasTask('future', 'trigger'), true)
  assert.match(h.logger.text('warn'), /1 个过期 at 任务/)
  assert.equal(h.clock.now(), T0)
})

test('B16 §14-18: listHostSessions 提供时清理孤儿会话目录', async () => {
  const h = makeHarness({
    seeds: seeds([
      ['sess-alive', []],
      ['sess-gone', []],
    ]),
    listHostSessions: async () => ['sess-alive'],
  })

  await h.lifecycle.start()

  assert.deepEqual(h.configStore.deletedSessions, ['sess-gone'])
  assert.match(h.logger.text('warn'), /孤儿会话配置目录.*sess-gone/)
})

test('B16 §14-18: 未提供 listHostSessions 或列表不可用时不动任何目录', async () => {
  const noLister = makeHarness({ seeds: seeds([['sess-gone', []]]) })
  await noLister.lifecycle.start()
  assert.deepEqual(noLister.configStore.deletedSessions, [])

  const brokenLister = makeHarness({
    seeds: seeds([['sess-gone', []]]),
    listHostSessions: () => {
      throw new Error('宿主未就绪')
    },
  })
  await brokenLister.lifecycle.start()
  assert.deepEqual(brokenLister.configStore.deletedSessions, [])
  assert.match(brokenLister.logger.text('warn'), /跳过孤儿目录清理/)

  const notArray = makeHarness({
    seeds: seeds([['sess-gone', []]]),
    listHostSessions: () => undefined,
  })
  await notArray.lifecycle.start()
  assert.deepEqual(notArray.configStore.deletedSessions, [])
})

test('B16 §14-18 / §6: 孤儿会话清理同时移除 B09 内存 scope（listenAll 不再排期）', async () => {
  const h = makeHarness({ listHostSessions: async () => [] })
  await h.lifecycle.handleCommand({
    kind: 'task.create',
    sessionId: 'sess-gone',
    spec: makeSpec({ taskId: 'orphan-task' }),
  })
  h.triggerCalls.listened.length = 0

  await h.lifecycle.start()

  assert.ok(h.configStore.deletedSessions.includes('sess-gone'))
  assert.equal(h.taskStorage.getList('sess-gone'), undefined)
  assert.equal(h.taskStorage.getTaskById('orphan-task'), undefined)
  assert.deepEqual(h.triggerCalls.listened, [])
})

test('B16 §14-15 / §4.4: 启动期静态 AST 越权 → skipped（跨会话写/sys 写/全局 sendPrompt）', async () => {
  const h = makeHarness({
    seeds: seeds([
      [
        'sess-1',
        [
          seedConfig({
            taskId: 'write-other',
            actionConfig: '${sess-2/x} = 1',
          }),
          seedConfig({
            taskId: 'write-sys',
            actionConfig: '${sys/x} = 1',
          }),
          seedConfig({ taskId: 'ok-session' }),
        ],
      ],
      [
        null,
        [
          seedConfig({
            taskId: 'global-prompt',
            actionConfig: 'sendPrompt("hi")',
          }),
          seedConfig({ taskId: 'ok-global' }),
        ],
      ],
    ]),
  })

  await h.lifecycle.start()

  assert.deepEqual([...h.triggerCalls.listened].sort(), ['ok-global', 'ok-session'])
  assert.equal(h.taskStorage.getTaskById('write-other'), undefined)
  assert.equal(h.taskStorage.getTaskById('write-sys'), undefined)
  assert.equal(h.taskStorage.getTaskById('global-prompt'), undefined)
  assert.match(h.logger.text('warn'), /启动跳过的任务配置.*3/)
  assert.equal(h.taskStorage.getList('sess-1').size, 1)
  assert.equal(h.taskStorage.getList(null).size, 1)
})
