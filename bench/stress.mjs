/**
 * dsh-trigger 随机压力 + 健壮性（默认 < 60s；`--scale=N` 放大）。
 *
 * 以 B08 inbox 为分界：
 *   A. 入队侧（生产者）：吞吐、有界背压、关闭竞态、随机消息 fuzz；
 *   B. 消费侧（消费者）：分发图、生命周期命令流、delay 槽压力（真实模块 + 临时目录）；
 *   C. 健壮性：非法规格 fuzz、存储失败注入、timer/DST/clamp/关闭语义、并发命令。
 *
 * 每个 suite 独立装配/清理；断言失败只终止当前 suite，最终 exit 1。
 * 运行：npm run stress -- [--scale=2] [--seed=N]
 */

import process from 'node:process';

import { normalizeDelayConfig } from '../src/dispatch/index.js';
import { StoreError } from '../src/core/errors.js';
import {
  AtTrigger,
  AfterTrigger,
  computePeriodicDelay,
  localToEpoch,
} from '../src/trigger-time/index.js';
import { normalizeTaskConfig } from '../src/task-model/index.js';
import {
  FakeClock,
  OPT,
  PLUGIN_VERSION,
  SLOT,
  T0,
  createAssert,
  createDispatchHarness,
  createFullStackHarness,
  createInbox,
  createLifecycleHarness,
  createRealTimer,
  createRecordingLogger,
  createRng,
  createRunStore,
  captureUnhandledRejections,
  elapsedMs,
  formatNumber,
  makeLifecycleSpec,
  nowNs,
  parseArgs,
  reloadTasksFromDisk,
  scaled,
  settle,
  silentLogger,
  withTempRoot,
  assertStoreErrorShape,
} from './lib/helpers.mjs';

const ALLOWED_STORE_CODES = new Set([
  'invalid-input',
  'invalid-config',
  'not-found',
  'storage-error',
  'timer-error',
  'expression-error',
]);

/** @param {unknown} error */
function errorLabel(error) {
  if (error instanceof Error) {
    return `${error.name}${error.code ? `(${error.code})` : ''}: ${error.message}`;
  }
  return String(error);
}

/** 可外部 resolve 的 Promise。 */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * 轮询等待条件；默认 5s 超时。
 *
 * @param {() => boolean} predicate
 * @param {string} label
 * @param {number} [timeoutMs]
 */
async function waitFor(predicate, label, timeoutMs = 5000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`等待超时: ${label}`);
    }
    await settle();
  }
}

/** @param {unknown} error */
function assertStableError(error) {
  if (error?.name === 'ExpressionError') {
    if (typeof error.code !== 'string' || error.code.length === 0) {
      throw new Error('ExpressionError.code 必须是稳定非空字符串');
    }
    return 'ExpressionError';
  }
  assertStoreErrorShape(error);
  if (!ALLOWED_STORE_CODES.has(/** @type {any} */ (error).code)) {
    throw new Error(`StoreError code 不在允许集合: ${/** @type {any} */ (error).code}`);
  }
  return 'StoreError';
}

/**
 * 失败前后快照：B09 内存任务 + B04 磁盘配置 + 假 B10 调用次数。
 *
 * @param {Awaited<ReturnType<typeof createLifecycleHarness>>} harness
 * @param {string[]} sessions
 */
async function snapshotLifecycleHarness(harness, sessions) {
  const scopes = {};
  for (const sessionId of [null, ...sessions]) {
    const scope = await harness.configStore.openScope(sessionId);
    scopes[sessionId ?? 'global'] = JSON.parse(JSON.stringify(scope.listTasks()));
  }
  return {
    tasks: [null, ...sessions].map((sessionId) => harness.snapshotTasks(sessionId)),
    scopes,
    listened: harness.triggerManager.calls.listened.length,
    removed: harness.triggerManager.calls.removed.length,
    updated: harness.triggerManager.calls.updated.length,
  };
}

// ---------------------------------------------------------------------------
// A. 入队侧
// ---------------------------------------------------------------------------

async function suiteInboxThroughput(check, scale) {
  const count = scaled(20_000, scale);
  for (const kind of ['sync', 'async']) {
    let processed = 0;
    const inbox = createInbox({ maxQueueSize: 0, logger: silentLogger() });
    inbox.register(
      'trigger',
      kind === 'sync'
        ? () => {
            processed += 1;
          }
        : async () => {
            await null;
            processed += 1;
          },
    );
    const start = nowNs();
    for (let i = 0; i < count; i += 1) {
      inbox.post({ opt: 'trigger', taskId: `t${i}`, taskVersion: 1 });
    }
    await inbox.flush();
    const ms = elapsedMs(start);
    check.equal(processed, count, `${kind} handler 应处理全部消息`);
    check.ok(ms > 0, '耗时应为正数');
    check.ok(count / (ms / 1000) > 0, '吞吐应为正数');
    await inbox.close();
    summaryMetrics.push({
      name: `inbox ${kind}`,
      ops: count,
      ms: Number(ms.toFixed(2)),
      rate: Number((count / (ms / 1000)).toFixed(2)),
    });
  }
}

async function suiteInboxBackpressure(check) {
  const inbox = createInbox({ maxQueueSize: 1000, logger: silentLogger() });
  let processed = 0;
  inbox.register('trigger', () => {
    processed += 1;
  });

  let accepted = 0;
  let rejected = 0;
  for (let i = 0; i < 5000; i += 1) {
    try {
      inbox.post({ opt: 'trigger', seq: i });
      accepted += 1;
    } catch (error) {
      check.equal(error?.name, 'InboxError', '队列满应抛 InboxError');
      check.equal(error?.code, 'queue-full', '队列满错误码应为 queue-full');
      rejected += 1;
    }
  }
  check.equal(accepted, 1000, '同步连续 post 应有 1000 条入队');
  check.equal(rejected, 4000, '其余 4000 条应被 queue-full 拒绝');
  await inbox.flush();
  check.equal(processed, 1000, '排空后应处理已接受的 1000 条');

  let resumed = 0;
  for (let i = 0; i < 10; i += 1) {
    inbox.post({ opt: 'trigger', seq: 1000 + i });
    resumed += 1;
  }
  await inbox.flush();
  check.equal(resumed, 10, '排空后应能继续 post');
  check.equal(processed, 1010, '恢复后应继续处理');
  await inbox.close();
}

async function suiteInboxCloseRace(check, rng, scale) {
  const perRound = scaled(800, scale);
  const rounds = 6;
  const { unhandled } = await captureUnhandledRejections(async () => {
    for (let round = 0; round < rounds; round += 1) {
      const inbox = createInbox({ maxQueueSize: 0, logger: silentLogger() });
      let processed = 0;
      inbox.register('trigger', async () => {
        await null;
        processed += 1;
        if (rng.chance(0.2)) {
          throw new Error('handler 随机失败（应被隔离）');
        }
      });
      const closeAt = 1 + rng.int(perRound - 1);
      let closed = false;
      let accepted = 0;
      let rejectedClosed = 0;
      for (let i = 0; i < perRound; i += 1) {
        if (!closed && i === closeAt) {
          await inbox.close();
          closed = true;
        }
        try {
          inbox.post({ opt: 'trigger', seq: i });
          accepted += 1;
          check.ok(!closed, 'close 之后 post 不应成功');
        } catch (error) {
          check.equal(error?.name, 'InboxError', '关闭后 post 应抛 InboxError');
          check.equal(error?.code, 'closed', '关闭后 post 错误码应为 closed');
          rejectedClosed += 1;
        }
        if (rng.chance(0.05)) {
          await null;
        }
      }
      const [a, b] = await Promise.all([inbox.close(), inbox.close()]);
      check.equal(a, undefined, 'close 幂等（返回值一致）');
      check.equal(b, undefined, 'close 幂等（返回值一致）');
      await inbox.flush();
      check.equal(processed, accepted, '已接受消息应全部处理');
      check.equal(accepted + rejectedClosed, perRound, '每条 post 只有成功/closed 两种结果');
      check.equal(inbox.size(), 0, '关闭排空后队列为空');
    }
  });
  check.equal(unhandled.length, 0, '关闭竞态不应产生 unhandledRejection');
}

async function suiteInboxFuzz(check, rng) {
  const logger = createRecordingLogger();
  const inbox = createInbox({ maxQueueSize: 0, logger: logger.logger });
  /** @type {number[]} */
  const order = [];
  /** 每条接受消息的 opt，用于断言 cb result。 */
  /** @type {{ seq: number, calls: number, error: unknown, result: unknown }[]} */
  const callbacks = [];

  const handler = (expectedOpt) => (message) => {
    order.push(message.seq);
    if (message.seq % 7 === 0) {
      throw new Error(`handler 故障 seq=${message.seq}`);
    }
    return `${expectedOpt}:${message.seq}`;
  };
  inbox.register('trigger', handler('trigger'));
  inbox.register('command', handler('command'));

  // 非法形状/opt：必须同步抛 invalid-message。
  const invalidMessages = [
    null,
    undefined,
    'trigger',
    42,
    [],
    {},
    { opt: null },
    { opt: 'bogus' },
    { opt: 1 },
    { opt: 'insert' },
    new Map([['opt', 'trigger']]),
  ];
  for (const message of invalidMessages) {
    const error = (() => {
      try {
        inbox.post(message);
      } catch (caught) {
        return caught;
      }
      return null;
    })();
    check.ok(error !== null, '非法消息必须同步抛错');
    check.equal(error?.name, 'InboxError', '非法消息错误类型应为 InboxError');
    check.equal(error?.code, 'invalid-message', '非法消息错误码应为 invalid-message');
  }

  const accepted = [];
  const total = 500;
  for (let i = 0; i < total; i += 1) {
    const opt = accepted.length % 2 === 0 ? OPT.TRIGGER : OPT.COMMAND;
    const seq = accepted.length;
    const entry = { seq, opt, calls: 0, error: undefined, result: undefined };
    callbacks.push(entry);
    /** @type {Record<string, unknown>} */
    const message = {
      opt,
      seq,
      // 奇怪但合法的字段类型/超长字段：B08 不应解释业务字段。
      ...(opt === OPT.TRIGGER ? { taskId: `t-${seq}`, taskVersion: seq } : {}),
      ...(opt === OPT.COMMAND ? { command: { kind: 'var.set', name: 'x', value: seq } } : {}),
      nested: { a: [1, 2, 3], b: rng.bool() },
      huge: rng.chance(0.01) ? 'x'.repeat(100_000) : 'short',
      weird: rng.pick([1n, Symbol('s'), new Date(0), Number.NaN, Infinity, -0]),
      cb(error, result) {
        entry.calls += 1;
        entry.error = error;
        entry.result = result;
        if (seq % 11 === 0) {
          throw new Error('cb 自身抛错（应被隔离）');
        }
      },
    };
    if (rng.chance(0.03)) {
      // 缺业务字段也应被接受（B08 不校验业务字段）。
      delete message.taskId;
      delete message.taskVersion;
      delete message.command;
    }
    try {
      inbox.post(message);
      accepted.push(seq);
    } catch (error) {
      check.fail(`合法消息不应被拒绝: ${errorLabel(error)}`);
    }
  }

  await inbox.flush();
  check.equal(order.length, accepted.length, 'handler 调用次数应等于接受消息数');
  check.deepEqual(order, accepted, 'FIFO 顺序不应乱');
  for (const entry of callbacks) {
    check.equal(entry.calls, 1, `cb 对 seq=${entry.seq} 必须恰好调用一次`);
    if (entry.seq % 7 === 0) {
      check.ok(entry.error instanceof Error, 'handler 抛错应通过 cb(error) 回传');
      check.equal(entry.result, undefined, '失败消息不应有 result');
    } else {
      check.equal(entry.error, null, '成功消息 cb 第一个参数应为 null');
      check.equal(
        entry.result,
        `${entry.opt}:${entry.seq}`,
        '成功消息 result 应为 handler 返回值',
      );
    }
  }
  check.ok(logger.count('error') > 0, 'handler/cb 错误应记录日志');
  // 至少验证一批“缺字段”消息确实被接受（总数范围内）。
  check.ok(accepted.length > 0, 'fuzz 应实际投递消息');
  await inbox.close();
}

// ---------------------------------------------------------------------------
// B.1 分发图
// ---------------------------------------------------------------------------

async function suiteDispatchGraph(check, rng, scale) {
  const chainLength = Math.max(2, scaled(20, scale));
  const extraCount = scaled(40, scale);
  const dispatches = scaled(80, scale);
  const harness = createDispatchHarness({
    maxRounds: Math.max(64, chainLength + 4),
  });
  try {
    for (let i = 0; i < chainLength; i += 1) {
      await harness.addTask({
        taskId: `chain-${String(i).padStart(3, '0')}`,
        sessionId: 's1',
        triggerEvents: [`s1/e${i}`],
        filter: 'true',
        action:
          i === 0
            ? 'x = 1; y = 1; sendEvent("s1/e1")'
            : i === chainLength - 1
              ? null
              : `sendEvent("s1/e${i + 1}")`,
      });
    }
    await harness.addTask({
      taskId: 'var-x-listener',
      sessionId: 's1',
      triggerEvents: ['s1/var:x'],
      action: 'y = 2',
    });
    /** 随机额外监听者：监听链上事件或变量变更事件（种子随机）。 */
    const extraTaskIds = [];
    for (let i = 0; i < extraCount; i += 1) {
      const taskId = `extra-${String(i).padStart(3, '0')}`;
      const triggerEvents = rng.chance(0.2)
        ? [rng.chance(0.5) ? 's1/var:x' : 's1/var:y']
        : [`s1/e${rng.int(chainLength)}`];
      await harness.addTask({
        taskId,
        sessionId: 's1',
        triggerEvents,
        filter: rng.chance(0.5) ? 'true' : null,
      });
      extraTaskIds.push(taskId);
    }

    const expectedTasks = chainLength + 1 + extraCount;
    const expectedTaskIds = new Set([
      ...Array.from({ length: chainLength }, (_, i) => `chain-${String(i).padStart(3, '0')}`),
      'var-x-listener',
      ...extraTaskIds,
    ]);
    const start = nowNs();
    let totalExecuted = 0;
    for (let round = 0; round < dispatches; round += 1) {
      harness.resetCounts();
      const result = await harness.dispatcher.executeTask({
        rootEvent: 's1/e0',
        triggerUtcTime: T0,
      });
      check.equal(result.status, 'ok', '根事件分发应成功');
      check.equal(result.stats.errors, 0, '不应有任务错误');
      check.equal(result.stats.skipped, 0, '不应有任务被跳过');
      check.equal(result.stats.delayed, 0, '不应有任务进入延时');
      check.equal(result.stats.executed, expectedTasks, '执行任务数应等于图中全部任务');
      // 根事件分发先花一轮把事件解析成候选任务，因此链长 K 需要 K+1 轮。
      check.equal(result.rounds, chainLength + 1, '事件链轮次应为链长 + 1（根事件解析轮）');
      check.equal(result.truncated, false, '不应触发 maxRounds');

      check.equal(
        harness.counts.stateSetTaskIds.length,
        expectedTasks,
        'writeState 次数应等于执行任务数',
      );
      check.equal(
        new Set(harness.counts.stateSetTaskIds).size,
        expectedTasks,
        '每个任务最多执行一次',
      );
      for (const taskId of expectedTaskIds) {
        check.ok(
          harness.counts.stateSetTaskIds.includes(taskId),
          `任务 ${taskId} 应执行一次`,
        );
      }
      check.equal(
        new Set(harness.counts.findCalls).size,
        harness.counts.findCalls.length,
        '每种事件最多反查/分发一次',
      );
      check.equal(
        harness.rawTaskStorage.getVar('s1', null, 'x'),
        1,
        '变量变更应应用',
      );
      check.equal(
        harness.rawTaskStorage.getVar('s1', null, 'y'),
        2,
        '同轮变量后者覆盖、变量监听任务应读到新值',
      );
      check.ok(harness.counts.updateVarsCalls >= 1, '每轮应批量应用变量');
      totalExecuted += result.stats.executed;
    }
    const ms = elapsedMs(start);
    check.ok(totalExecuted > 0, '分发应实际执行任务');
    summaryMetrics.push({
      name: 'dispatch graph',
      ops: totalExecuted,
      ms: Number(ms.toFixed(2)),
      rate: Number((totalExecuted / (ms / 1000)).toFixed(2)),
    });

    // 入口 handleTrigger 也应返回 ok，且任务/事件不重复。
    harness.resetCounts();
    const result = await harness.dispatcher.handleTrigger({
      opt: OPT.TRIGGER,
      eventName: 's1/e0',
      triggerUtcTime: T0,
    });
    check.equal(result, 'ok', 'handleTrigger 事件分支应返回 ok');
    check.equal(
      harness.counts.stateSetTaskIds.length,
      expectedTasks,
      '入口分发执行任务数应一致',
    );
  } finally {
    await harness.rawTaskStorage.close();
  }
}

// ---------------------------------------------------------------------------
// B.2 生命周期命令流
// ---------------------------------------------------------------------------

async function suiteLifecycleCommands(check, rng, scale) {
  await withTempRoot('dsh-trigger-stress-lifecycle', async (root) => {
    const clock = new FakeClock(T0);
    const logger = createRecordingLogger();
    const harness = await createLifecycleHarness({ root, clock, logger });
    const sessions = ['sess-a', 'sess-b', 'sess-c'];
    /** @type {Map<string, { sessionId: string | null, version: number, taskId: string }>} */
    const model = new Map();
    const keyOf = (sessionId, taskId) => `${sessionId ?? 'global'}::${taskId}`;
    let sequence = 0;
    const attempts = scaled(2000, scale);
    let createOk = 0;
    let updateOk = 0;
    let deleteOk = 0;
    let varOk = 0;
    const start = nowNs();

    try {
      // delay 单例：同会话第二条 after → invalid-input；删除后释放名额。
      const afterSpec = makeLifecycleSpec({
        taskId: 'singleton-after-1',
        triggerType: 'after',
        events: [],
        delayMs: 60_000,
      });
      await harness.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-a',
        spec: afterSpec,
      });
      const beforeSingleton = await snapshotLifecycleHarness(harness, sessions);
      let singletonError;
      try {
        await harness.lifecycle.handleCommand({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: makeLifecycleSpec({
            taskId: 'singleton-after-2',
            triggerType: 'after',
            events: [],
            delayMs: 60_000,
          }),
        });
      } catch (error) {
        singletonError = error;
      }
      check.equal(singletonError?.name, 'StoreError', 'delay 单例冲突应为 StoreError');
      check.equal(singletonError?.code, 'invalid-input', 'delay 单例冲突错误码应为 invalid-input');
      check.deepEqual(
        await snapshotLifecycleHarness(harness, sessions),
        beforeSingleton,
        'delay 单例失败零残留',
      );
      await harness.lifecycle.handleCommand({
        kind: 'task.delete',
        sessionId: 'sess-a',
        taskId: 'singleton-after-1',
      });
      await harness.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-a',
        spec: makeLifecycleSpec({
          taskId: 'singleton-after-3',
          triggerType: 'after',
          events: [],
          delayMs: 60_000,
        }),
      });
      check.ok(
        harness.taskStorage.getTaskById('singleton-after-3') !== undefined,
        '删除旧 after 任务后应能重新创建',
      );
      await harness.lifecycle.handleCommand({
        kind: 'task.delete',
        sessionId: 'sess-a',
        taskId: 'singleton-after-3',
      });

      for (let attempt = 0; attempt < attempts; attempt += 1) {
        const roll = rng.next();
        const existing = [...model.values()];
        if (roll < 0.4 || existing.length === 0) {
          const sessionId = rng.pick(sessions);
          const taskId = `t-${String(sequence).padStart(6, '0')}`;
          sequence += 1;
          const triggerType = rng.pick(['event', 'event', 'event', 'variable', 'at', 'periodic']);
          const spec = makeLifecycleSpec({
            taskId,
            triggerType,
            events: [`evt.${rng.int(5)}`],
            variableName: `watched${rng.int(3)}`,
            name: `任务 ${taskId}`,
            actions:
              rng.chance(0.5)
                ? [{ kind: 'sendEvent', event: `out.${rng.int(3)}` }]
                : [],
          });
          const result = await harness.lifecycle.handleCommand({
            kind: 'task.create',
            sessionId,
            spec,
          });
          check.equal(result.task.version, 1, 'create 后 version 应为 1');
          check.equal(result.task.sessionId, sessionId, 'TaskView sessionId 应一致');
          const task = harness.taskStorage.getTaskById(taskId);
          check.ok(task !== undefined, 'create 后 B09 应有任务');
          check.equal(task.sessionId, sessionId, '任务作用域应一致');
          const disk = await harness.configStore.openScope(sessionId);
          check.ok(disk.getTask(taskId) !== undefined, 'create 后磁盘应有任务');
          check.ok(
            harness.triggerManager.calls.listened.includes(taskId),
            'create 后应调用 B10 listenTask',
          );
          model.set(keyOf(sessionId, taskId), { sessionId, taskId, version: 1 });
          createOk += 1;
        } else if (roll < 0.65) {
          const target = rng.pick(existing);
          const spec = makeLifecycleSpec({
            taskId: target.taskId,
            triggerType: rng.pick(['event', 'variable']),
            events: [`evt.${rng.int(5)}`],
            variableName: `watched${rng.int(3)}`,
            name: `更新 ${target.taskId}`,
            actions: rng.chance(0.5)
              ? [{ kind: 'sendEvent', event: `out.${rng.int(3)}` }]
              : [],
          });
          const result = await harness.lifecycle.handleCommand({
            kind: 'task.update',
            sessionId: target.sessionId,
            taskId: target.taskId,
            spec,
          });
          check.equal(
            result.task.version,
            target.version + 1,
            'update 后 version 应单调 +1',
          );
          check.ok(result.task.version > target.version, 'version 必须递增');
          const task = harness.taskStorage.getTaskById(target.taskId);
          check.equal(task.version, result.task.version, 'B09 任务 version 应同步');
          target.version = result.task.version;
          updateOk += 1;
        } else if (roll < 0.8) {
          const target = rng.pick(existing);
          const result = await harness.lifecycle.handleCommand({
            kind: 'task.delete',
            sessionId: target.sessionId,
            taskId: target.taskId,
          });
          check.equal(result.deleted, true, 'delete 应返回 deleted=true');
          check.equal(
            harness.taskStorage.getTaskById(target.taskId),
            undefined,
            'delete 后 B09 不应再有任务',
          );
          check.ok(
            harness.triggerManager.calls.removed.includes(target.taskId),
            'delete 后应调用 B10 removeTask',
          );
          model.delete(keyOf(target.sessionId, target.taskId));
          deleteOk += 1;
        } else {
          const sessionId = rng.pick([...sessions, null]);
          const scopePrefix = sessionId === null ? 'g' : `s${sessions.indexOf(sessionId)}`;
          const name = `${scopePrefix}v${rng.int(5)}`;
          const value = rng.pick([rng.int(100), `s${rng.int(100)}`, rng.bool(), null]);
          const result = await harness.lifecycle.handleCommand({
            kind: 'var.set',
            sessionId,
            taskId: null,
            name,
            value,
          });
          check.equal(result.value, value, 'var.set 返回值应回显');
          check.ok(typeof result.name === 'string' && result.name.length > 0, 'var.set 应返回完整名');
          const read = harness.taskStorage.getVar(sessionId, null, name);
          if (value === null) {
            check.equal(read, undefined, 'var.set(null) 应删除变量');
          } else {
            check.equal(read, value, 'var.set 后应能读回');
          }
          varOk += 1;
        }
      }

      // 不存在任务：not-found 且零残留。
      for (const kind of ['task.update', 'task.delete']) {
        const before = await snapshotLifecycleHarness(harness, sessions);
        const command =
          kind === 'task.update'
            ? {
                kind,
                sessionId: 'sess-a',
                taskId: 'missing-task',
                spec: makeLifecycleSpec({
                  taskId: 'missing-task',
                  events: ['evt.0'],
                }),
              }
            : { kind, sessionId: 'sess-a', taskId: 'missing-task' };
        let error;
        try {
          await harness.lifecycle.handleCommand(command);
        } catch (caught) {
          error = caught;
        }
        check.equal(error?.name, 'StoreError', `${kind} 不存在任务应为 StoreError`);
        check.equal(error?.code, 'not-found', `${kind} 不存在任务错误码应为 not-found`);
        check.deepEqual(
          await snapshotLifecycleHarness(harness, sessions),
          before,
          `${kind} 失败零残留`,
        );
        zeroResidualChecks += 1;
      }

      // 磁盘与内存一致：flush 后用全新 store 实例重开 scope 比对。
      await harness.flushStores(sessions);
      const reloaded = await reloadTasksFromDisk({
        root,
        clock,
        sessions,
        logger: silentLogger(),
      });
      const memorySessions = [null, ...sessions];
      for (const sessionId of memorySessions) {
        const expected = harness
          .snapshotTasks(sessionId)
          .map((config) => ({ taskId: config.taskId, config }))
          .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
        check.deepEqual(
          reloaded.get(sessionId) ?? [],
          expected,
          `${sessionId ?? 'global'} 磁盘任务应与内存一致`,
        );
      }
      check.equal(model.size, harness.snapshotTasks(null).length
        + sessions.reduce((sum, sessionId) => sum + harness.snapshotTasks(sessionId).length, 0),
        '模型任务数应与 B09 一致');

      const ms = elapsedMs(start);
      summaryMetrics.push({
        name: 'lifecycle commands',
        ops: attempts,
        ms: Number(ms.toFixed(2)),
        rate: Number((attempts / (ms / 1000)).toFixed(2)),
      });
      check.ok(createOk > 0, '应有 create 成功');
      check.ok(updateOk > 0, '应有 update 成功');
      check.ok(deleteOk > 0, '应有 delete 成功');
      check.ok(varOk > 0, '应有 var.set 成功');
    } finally {
      await harness.close();
    }
  });
}

// ---------------------------------------------------------------------------
// B.3 delay 槽压力
// ---------------------------------------------------------------------------

async function suiteDelaySlots(check, rng, scale) {
  const taskCount = scaled(200, scale);
  const harness = createDispatchHarness();
  try {
    const tasks = [];
    for (let i = 0; i < taskCount; i += 1) {
      const task = await harness.addTask({
        taskId: `delay-${String(i).padStart(4, '0')}`,
        sessionId: 's1',
        triggerEvents: [],
        delayMs: 1000 + i,
        action: `sendEvent("s1/wake${i}")`,
      });
      tasks.push(task);
    }

    let delayed = 0;
    let cancelled = 0;
    let versionDropped = 0;
    let woke = 0;
    let singleCleanup = 0;

    for (const [index, task] of tasks.entries()) {
      const mode = index % 7 === 0 ? 'version' : index % 5 === 0 ? 'cancel' : 'fire';
      harness.resetCounts();
      const result = await harness.dispatcher.executeTask({
        rootTask: task,
        triggerUtcTime: T0,
        isSingleTask: index % 2 === 0,
      });
      check.equal(result.status, 'delayed', 'delay 任务首次触发应为 delayed');
      check.equal(result.stats.delayed, 1, 'delayed 统计应为 1');
      delayed += 1;
      check.ok(harness.timer.has(task.taskId), 'delay 槽应存在');
      check.equal(harness.sent.length, 0, '排期时不应立即发唤醒消息');
      const insertCount = harness.timer.inserts().length;

      // 在途重复触发：丢弃本次，不重复插槽。
      const duplicate = await harness.dispatcher.executeTask({
        rootTask: task,
        triggerUtcTime: T0 + 1,
        isSingleTask: index % 2 === 0,
      });
      check.equal(duplicate.status, 'delayed', '在途重复触发应仍返回 delayed');
      check.equal(
        harness.timer.inserts().length,
        insertCount,
        '在途重复触发不应重复插槽',
      );

      if (mode === 'cancel') {
        harness.dispatcher.cancelDelay(task.taskId);
        check.ok(!harness.timer.has(task.taskId), 'cancelDelay 应删除 delay 槽');
        cancelled += 1;
        continue;
      }

      if (mode === 'version') {
        const updated = harness.rawTaskStorage.updateTask(
          's1',
          task.taskId,
          normalizeTaskConfig({
            ...task.config,
            name: `updated-${index}`,
          }),
        );
        check.equal(updated.version, 2, 'update 后版本应 +1');
        harness.timer.fire(task.taskId);
        check.equal(harness.sent.length, 1, '应发出旧版本唤醒消息');
        const message = harness.sent[0];
        check.equal(message.taskVersion, 1, '唤醒消息应携带旧版本');
        harness.resetCounts();
        const handled = await harness.dispatcher.handleTrigger(message);
        check.equal(handled, 'version-mismatch', '旧版本唤醒应被丢弃');
        check.equal(harness.counts.runs.length, 0, '旧版本唤醒不应执行任务');
        versionDropped += 1;
        continue;
      }

      harness.timer.fire(task.taskId);
      check.equal(harness.sent.length, 1, '到期应发出唤醒消息');
      const message = harness.sent[0];
      check.equal(message.isDelayWake, true, '唤醒消息应标记 isDelayWake');
      harness.resetCounts();
      const handled = await harness.dispatcher.handleTrigger(message);
      check.equal(handled, 'ok', '唤醒应执行成功');
      check.equal(harness.counts.runs.length, 1, '唤醒应执行一次');
      check.ok(!harness.timer.has(task.taskId), '唤醒后 delay 槽应释放');
      if (index % 2 === 0) {
        check.equal(harness.counts.deleteTaskCalls.length, 1, '一次性任务应触发收尾');
        singleCleanup += 1;
      } else {
        check.equal(harness.counts.deleteTaskCalls.length, 0, '非一次性任务不应收尾');
      }
      woke += 1;
    }

    check.equal(delayed, taskCount, '每个 delay 任务首次触发都应进入 delayed');
    check.ok(
      woke + cancelled + versionDropped === taskCount,
      '每个 delay 任务应走到 fire / cancel / version 之一',
    );
    check.ok(singleCleanup > 0, '应有一批一次性任务完成收尾');
    check.equal(harness.timer.size(), 0, '结束后不应残留 delay 槽');
    summaryMetrics.push({
      name: 'delay slots',
      ops: taskCount,
      ms: 0,
      rate: 0,
    });
  } finally {
    await harness.rawTaskStorage.close();
  }
}

// ---------------------------------------------------------------------------
// C.1 非法规格 fuzz
// ---------------------------------------------------------------------------

async function suiteInvalidSpecFuzz(check, rng, scale) {
  await withTempRoot('dsh-trigger-stress-fuzz', async (root) => {
    const clock = new FakeClock(T0);
    const harness = await createLifecycleHarness({ root, clock });
    const sessions = ['sess-a', 'sess-b'];
    try {
      await harness.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-a',
        spec: makeLifecycleSpec({
          taskId: 'base-task',
          events: ['base.event'],
          actions: [{ kind: 'sendEvent', event: 'base.out' }],
        }),
      });
      await harness.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: null,
        spec: makeLifecycleSpec({
          taskId: 'global-base',
          events: ['global.base'],
        }),
      });
      await harness.lifecycle.handleCommand({
        kind: 'var.set',
        sessionId: 'sess-a',
        taskId: null,
        name: 'baseVar',
        value: 1,
      });
      await harness.flushStores(sessions);

      const invalidCommands = [
        () => null,
        () => ({ kind: 'unknown.kind' }),
        () => ({ kind: 'task.create', sessionId: 'sess-a', spec: null }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: makeLifecycleSpec({ taskId: 'bad-trigger-type', triggerType: 'bogus' }),
        }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: { ...makeLifecycleSpec({ taskId: 'past-at' }), trigger: { type: 'at', at: '2000-01-01T00:00:00' } },
        }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: makeLifecycleSpec({ taskId: 'bad-event', events: ['bad name'] }),
        }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: makeLifecycleSpec({ taskId: 'zero-delay', delayMs: 0 }),
        }),
        () => ({
          kind: 'task.create',
          sessionId: null,
          spec: makeLifecycleSpec({
            taskId: 'global-prompt-2',
            events: [],
            actions: [{ kind: 'sendPrompt', template: 'hi' }],
          }),
        }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: {
            ...makeLifecycleSpec({ taskId: 'unknown-field' }),
            extra: true,
          },
        }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: {
            ...makeLifecycleSpec({ taskId: 'bad-available' }),
            available: 'yes',
          },
        }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: makeLifecycleSpec({ taskId: 'base-task', events: ['dup.event'] }),
        }),
        () => ({
          kind: 'task.update',
          sessionId: 'sess-a',
          taskId: 'base-task',
          spec: makeLifecycleSpec({ taskId: 'different-id', events: ['evt.x'] }),
        }),
        () => ({
          kind: 'task.update',
          sessionId: 'sess-a',
          taskId: 'missing-task',
          spec: makeLifecycleSpec({ taskId: 'missing-task', events: ['evt.x'] }),
        }),
        () => ({ kind: 'task.delete', sessionId: 'sess-a', taskId: 'missing-task' }),
        () => ({ kind: 'task.delete', sessionId: null, taskId: 'base-task' }),
        () => ({
          kind: 'var.set',
          sessionId: 'sess-a',
          taskId: null,
          name: 'badVar',
          value: { object: true },
        }),
        () => ({ kind: 'var.set', sessionId: 'sess-a', taskId: null, name: 'badVar' }),
        () => ({
          kind: 'var.set',
          sessionId: 'sess-a',
          taskId: null,
          name: 'sys/secret',
          value: 1,
        }),
        () => ({
          kind: 'var.set',
          sessionId: 'sess-a',
          taskId: null,
          name: 'bad name',
          value: 1,
        }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: makeLifecycleSpec({ taskId: 'bad-filter', filter: '(' }),
        }),
        () => ({
          kind: 'task.create',
          sessionId: 'sess-a',
          spec: makeLifecycleSpec({
            taskId: 'bad-action',
            actions: [{ kind: 'expression', source: '(' }],
          }),
        }),
      ];

      let storeErrors = 0;
      let expressionErrors = 0;
      const randomRounds = scaled(40, scale);
      const total = invalidCommands.length + randomRounds;
      for (let index = 0; index < total; index += 1) {
        const factory = index < invalidCommands.length
          ? invalidCommands[index]
          : invalidCommands[rng.int(invalidCommands.length)];
        const command = factory();
        const before = await snapshotLifecycleHarness(harness, sessions);
        let error;
        try {
          await harness.lifecycle.handleCommand(command);
        } catch (caught) {
          error = caught;
        }
        check.ok(error !== undefined, `非法规格必须失败: ${JSON.stringify(command)?.slice(0, 120)}`);
        const kind = assertStableError(error);
        if (kind === 'StoreError') {
          storeErrors += 1;
        } else {
          expressionErrors += 1;
        }
        check.deepEqual(
          await snapshotLifecycleHarness(harness, sessions),
          before,
          '非法命令必须零残留（B04/B09/B10 无变化）',
        );
        zeroResidualChecks += 1;
      }
      check.ok(storeErrors > 0, '非法规格应产生 StoreError');
      // 编译期错误按设计是 ExpressionError（《生命周期设计》§10），不强制包成 StoreError。
      check.equal(
        storeErrors + expressionErrors,
        total,
        '所有失败都应归入稳定错误码（StoreError / ExpressionError）',
      );
      summaryMetrics.push({
        name: 'invalid fuzz',
        ops: total,
        ms: 0,
        rate: 0,
      });
      summaryMetrics.push({
        name: 'invalid fuzz codes',
        ops: storeErrors + expressionErrors,
        ms: 0,
        rate: 0,
        detail: `StoreError=${storeErrors} ExpressionError=${expressionErrors}`,
      });

      // TaskConfig envelope 纯校验：非法输入必须 StoreError('invalid-input')。
      for (const badConfig of [
        null,
        {},
        { taskId: 'x' },
        { taskId: 'x', triggerType: 'event', triggerConfig: 'no', triggerEvents: [] },
        { taskId: 'x', triggerType: 'event', triggerConfig: {}, triggerEvents: ['bad name'] },
        { taskId: 'x', triggerType: 'event', triggerConfig: {}, triggerEvents: [], unknown: 1 },
      ]) {
        let error;
        try {
          normalizeTaskConfig(badConfig);
        } catch (caught) {
          error = caught;
        }
        check.equal(error?.name, 'StoreError', 'TaskConfig 非法应抛 StoreError');
        check.equal(error?.code, 'invalid-input', 'TaskConfig 非法错误码应为 invalid-input');
      }
    } finally {
      await harness.close();
    }
  });
}

// ---------------------------------------------------------------------------
// C.2 存储失败注入
// ---------------------------------------------------------------------------

async function suiteStorageFailures(check, rng, scale) {
  const logger = createRecordingLogger();
  const fail = {
    setState: false,
    append: false,
    updateVars: false,
    deleteTask: false,
  };
  const harness = createDispatchHarness({
    logger,
    failures: {
      setState: () => (fail.setState ? new StoreError('storage-error', '注入 setState 失败') : null),
      append: () => (fail.append ? new StoreError('storage-error', '注入 append 失败') : null),
      updateVars: () => (fail.updateVars ? new StoreError('storage-error', '注入 updateVars 失败') : null),
      deleteTask: () => (fail.deleteTask ? new StoreError('storage-error', '注入 deleteTask 失败') : null),
    },
  });
  try {
    const root = await harness.addTask({
      taskId: 'fail-root',
      sessionId: 's1',
      triggerEvents: [],
      action: 'sendEvent("s1/evt"); x = 1',
    });
    await harness.addTask({
      taskId: 'on-evt',
      sessionId: 's1',
      triggerEvents: ['s1/evt'],
    });
    await harness.addTask({
      taskId: 'on-var',
      sessionId: 's1',
      triggerEvents: ['s1/var:x'],
    });

    const message = {
      opt: OPT.TRIGGER,
      taskId: root.taskId,
      taskVersion: root.version,
      triggerUtcTime: T0,
      isSingleTask: false,
    };

    /** 运行一次，返回 handleTrigger 结果与执行数。 */
    async function fireRoot() {
      harness.resetCounts();
      const result = await harness.dispatcher.handleTrigger(message);
      return { result, runs: harness.counts.stateSetTaskIds.length };
    }

    fail.setState = false;
    fail.append = false;
    fail.updateVars = false;
    fail.deleteTask = false;
    logger.clear();
    const baseline = await fireRoot();
    check.equal(baseline.result, 'ok', '无失败时根任务应 ok');
    check.equal(baseline.runs, 3, '无失败时应执行 root + evt + var 三个任务');
    check.equal(harness.rawTaskStorage.getVar('s1', null, 'x'), 1, '无失败时变量应写入');

    // setState fail-open：任务照常执行，内存状态已前进。
    fail.setState = true;
    logger.clear();
    const beforeState = { ...(harness.stateStore.dump('s1')['fail-root'] ?? {}) };
    const stateRun = await fireRoot();
    check.equal(stateRun.result, 'ok', 'setState 失败时任务仍应 ok');
    check.equal(stateRun.runs, 3, 'setState 失败不应改变执行数');
    check.ok(logger.text('error').includes('状态写入失败'), 'setState 失败应记录日志');
    const afterState = harness.stateStore.dump('s1')['fail-root'] ?? {};
    check.equal(
      (afterState.executedTotal ?? 0),
      (beforeState.executedTotal ?? 0) + 1,
      'setState 失败时内存状态仍应立即前进',
    );
    fail.setState = false;

    // append fail-open。
    fail.append = true;
    logger.clear();
    const appendRun = await fireRoot();
    check.equal(appendRun.result, 'ok', 'append 失败时任务仍应 ok');
    check.equal(appendRun.runs, 3, 'append 失败不应改变执行数');
    check.ok(logger.text('error').includes('执行记录写入失败'), 'append 失败应记录日志');
    fail.append = false;

    // updateVars 失败：整轮变量不应用，不能派生 var 事件；根任务与事件派生任务继续。
    fail.updateVars = true;
    logger.clear();
    const updateVarsRun = await fireRoot();
    check.equal(updateVarsRun.result, 'ok', 'updateVars 失败时根任务仍应 ok');
    check.equal(updateVarsRun.runs, 2, 'updateVars 失败时不应触发变量变更事件');
    check.ok(logger.text('error').includes('批量应用变量失败'), 'updateVars 失败应记录日志');
    check.equal(
      harness.rawTaskStorage.getVar('s1', null, 'x'),
      1,
      'updateVars 失败不应回滚已写入的旧变量值',
    );
    fail.updateVars = false;

    // deleteTask 失败：一次性收尾失败只 log，不影响分发结果。
    fail.deleteTask = true;
    logger.clear();
    harness.resetCounts();
    const single = await harness.dispatcher.handleTrigger({ ...message, isSingleTask: true });
    check.equal(single, 'ok', '一次性收尾失败不应改变分发结果');
    check.equal(harness.counts.deleteTaskCalls.length, 1, '应尝试一次性收尾');
    check.ok(logger.text('error').includes('一次性任务收尾失败'), 'deleteTask 失败应记录日志');
    check.ok(harness.rawTaskStorage.getTaskById('fail-root') !== undefined, '收尾失败任务应保留');
    fail.deleteTask = false;

    // 随机组合注入：任何组合都不能让分发抛错。
    const rounds = scaled(120, scale);
    for (let i = 0; i < rounds; i += 1) {
      fail.setState = rng.chance(0.25);
      fail.append = rng.chance(0.25);
      fail.updateVars = rng.chance(0.2);
      harness.resetCounts();
      const result = await harness.dispatcher.handleTrigger(message);
      check.equal(result, 'ok', '随机存储失败组合下分发应 ok');
      check.ok(
        harness.counts.stateSetTaskIds.length === 2
          || harness.counts.stateSetTaskIds.length === 3,
        '随机存储失败下执行数应为 2 或 3',
      );
    }
    fail.setState = false;
    fail.append = false;
    fail.updateVars = false;
  } finally {
    await harness.rawTaskStorage.close();
  }
}

// ---------------------------------------------------------------------------
// C.3 定时器 / DST / clamp / 关闭
// ---------------------------------------------------------------------------

async function suiteTimerEdgeCases(check) {
  const clock = new FakeClock(T0);
  const errors = [];
  const fired = [];
  const timer = createRealTimer({
    clock,
    onError: (error, info) => errors.push({ error, info }),
  });
  timer.insert('a', SLOT.TRIGGER, T0 + 1000, () => {
    throw new Error('callback boom');
  });
  timer.insert('b', SLOT.TRIGGER, T0 + 1000, () => {
    fired.push('b');
  });
  clock.advance(1000);
  check.equal(errors.length, 1, '单个回调抛错应交给 onError');
  check.deepEqual(fired, ['b'], '同批其它回调应继续执行');
  check.ok(!timer.hasTask('a', SLOT.TRIGGER), '到期条目应先移除');

  timer.insert('c', SLOT.TRIGGER, T0 + 2000, () => {
    fired.push('c');
  });
  clock.advance(1000);
  check.ok(fired.includes('c'), '抛错后定时链应继续');
  timer.close();
  let closedError;
  try {
    timer.insert('d', SLOT.TRIGGER, clock.now() + 1000, () => {});
  } catch (error) {
    closedError = error;
  }
  check.equal(closedError?.name, 'TimerError', '关闭后 insert 应抛 TimerError');
  check.equal(closedError?.code, 'timer-error', '关闭后 insert 错误码应为 timer-error');
  check.equal(timer.hasTask('c', SLOT.TRIGGER), false, '关闭后 hasTask 应为 false');

  // onError 自身抛错也不能破坏定时链。
  const clock2 = new FakeClock(T0);
  const timer2 = createRealTimer({
    clock: clock2,
    onError: () => {
      throw new Error('onError boom');
    },
  });
  timer2.insert('x', SLOT.TRIGGER, T0 + 10, () => {
    throw new Error('callback boom');
  });
  clock2.advance(10);
  check.ok(true, 'onError 抛错不应冒泡');

  // at / DST / clamp。
  const at = new AtTrigger();
  for (const bad of [
    { kind: 'at', at: 'not-a-date' },
    { kind: 'at', at: '2026-02-30T00:00:00' },
    { kind: 'at' },
    null,
  ]) {
    let error;
    try {
      at.validateConfig(bad);
    } catch (caught) {
      error = caught;
    }
    check.equal(error?.name, 'TriggerCoreError', '非法 at 配置应抛 TriggerCoreError');
    check.equal(error?.code, 'invalid-config', '非法 at 配置错误码应为 invalid-config');
  }
  check.equal(
    localToEpoch('2026-03-08T02:30:00', 'America/New_York'),
    null,
    'DST spring-forward gap 应返回 null',
  );
  const dstTask = {
    taskId: 'dst',
    config: { triggerConfig: { kind: 'at', at: '2026-03-08T02:30:00' } },
  };
  check.equal(
    at.nextAt({ clock: new FakeClock(T0), timeZone: 'America/New_York' }, dstTask),
    null,
    'DST gap 的 at 应无触发点',
  );

  const after = new AfterTrigger();
  const afterTask = (delayMs) => ({
    taskId: 'after',
    config: { triggerConfig: { kind: 'after', delayMs } },
  });
  const afterClock = new FakeClock(T0);
  check.equal(
    after.nextAt({ clock: afterClock, timeZone: 'UTC' }, afterTask(10)),
    T0 + 1000,
    'after.delayMs 低于下限应 clamp 到 1s',
  );
  check.equal(
    after.nextAt({ clock: afterClock, timeZone: 'UTC' }, afterTask(999 * 86_400_000)),
    T0 + 365 * 86_400_000,
    'after.delayMs 超过上限应 clamp 到 365d',
  );

  check.equal(computePeriodicDelay({ intervalMs: 0 }, () => 0.5), 1000, 'intervalMs 下界 clamp 到 1s');
  check.equal(
    computePeriodicDelay({ intervalMs: 999 * 86_400_000 }, () => 0.5),
    86_400_000,
    'intervalMs 上界 clamp 到 24h',
  );
  check.equal(
    computePeriodicDelay({ intervalMs: 1000, jitterMs: 500 }, () => 0.5),
    1000,
    'jitter 中值不应偏移',
  );

  check.deepEqual(normalizeDelayConfig({ delayMs: 10 }), { delayMs: 1000 }, 'delayMs 下界 clamp');
  check.deepEqual(
    normalizeDelayConfig({ delayMs: 999 * 86_400_000 }),
    { delayMs: 86_400_000 },
    'delayMs 上界 clamp',
  );
  let delayError;
  try {
    normalizeDelayConfig({ delayMs: 0 });
  } catch (error) {
    delayError = error;
  }
  check.equal(delayError?.name, 'StoreError', '非法 delayMs 应抛 StoreError');
  check.equal(delayError?.code, 'invalid-config', '非法 delayMs 错误码应为 invalid-config');

  // timer 参数边界。
  const timer3 = createRealTimer({ clock: new FakeClock(T0) });
  let pastError;
  try {
    timer3.insert('past', SLOT.TRIGGER, T0 - 1, () => {});
  } catch (error) {
    pastError = error;
  }
  check.equal(pastError?.code, 'timer-error', '过去时间的 insert 应抛 timer-error');
  let slotError;
  try {
    timer3.insert('bad-slot', 'nope', T0 + 1000, () => {});
  } catch (error) {
    slotError = error;
  }
  check.equal(slotError?.code, 'invalid-input', '非法槽位应抛 invalid-input');
  timer3.close();

  // 关闭后的 inbox / dispatcher / lifecycle / stores。
  const inbox = createInbox({ logger: silentLogger() });
  await inbox.close();
  let inboxError;
  try {
    inbox.post({ opt: 'trigger' });
  } catch (error) {
    inboxError = error;
  }
  check.equal(inboxError?.name, 'InboxError', '关闭后 post 应抛 InboxError');
  check.equal(inboxError?.code, 'closed', '关闭后 post 错误码应为 closed');

  const dispatchHarness = createDispatchHarness();
  dispatchHarness.dispatcher.close();
  check.equal(
    await dispatchHarness.dispatcher.handleTrigger({
      opt: OPT.TRIGGER,
      eventName: 's1/e0',
      triggerUtcTime: T0,
    }),
    'error',
    '关闭后 handleTrigger 应返回 error',
  );
  check.equal(
    (await dispatchHarness.dispatcher.executeTask({ rootEvent: 's1/e0' })).status,
    'error',
    '关闭后 executeTask 应返回 error 状态',
  );
  await dispatchHarness.rawTaskStorage.close();

  await withTempRoot('dsh-trigger-stress-closed', async (root) => {
    const clock3 = new FakeClock(T0);
    const lifecycleHarness = await createLifecycleHarness({ root, clock: clock3 });
    const runStore = createRunStore({
      root,
      clock: clock3,
      pluginVersion: PLUGIN_VERSION,
      logger: silentLogger(),
    });
    const stateScope = await lifecycleHarness.stateStore.openScope(null);
    const runScope = await runStore.openScope(null);
    await lifecycleHarness.lifecycle.close();
    let lifecycleError;
    try {
      await lifecycleHarness.lifecycle.handleCommand({ kind: 'var.set', sessionId: null, name: 'x', value: 1, taskId: null });
    } catch (error) {
      lifecycleError = error;
    }
    check.equal(lifecycleError?.name, 'StoreError', '关闭后 lifecycle 命令应抛 StoreError');
    check.equal(lifecycleError?.code, 'invalid-input', '关闭后 lifecycle 命令错误码应为 invalid-input');
    await lifecycleHarness.stateStore.close();
    let stateError;
    try {
      await stateScope.setState('t', { executedToday: 0, executedTotal: 0, lastActionTime: null });
    } catch (error) {
      stateError = error;
    }
    check.equal(stateError?.code, 'storage-error', '关闭后 stateStore 写应 reject storage-error');
    await runStore.close();
    let runError;
    try {
      await runScope.append({ taskId: 't', result: 'executed' });
    } catch (error) {
      runError = error;
    }
    check.equal(runError?.code, 'storage-error', '关闭后 runStore 追加应 reject storage-error');
    await lifecycleHarness.close();
  });
}

// ---------------------------------------------------------------------------
// C.4 分发进行中并发命令（inbox 串行）
// ---------------------------------------------------------------------------

async function suiteConcurrentCommands(check) {
  await withTempRoot('dsh-trigger-stress-concurrent', async (root) => {
    const clock = new FakeClock(T0);
    const gate = deferred();
    let delivered = false;
    const deliveryCalls = [];
    const delivery = {
      async sendPrompt(sessionId, prompt) {
        deliveryCalls.push({ sessionId, prompt });
        await gate.promise;
        delivered = true;
      },
    };
    const harness = await createFullStackHarness({ root, clock, delivery });
    try {
      const spec = makeLifecycleSpec({
        taskId: 'conc-root',
        events: [],
        actions: [{ kind: 'sendPrompt', template: '并发测试' }],
      });
      await harness.lifecycle.handleCommand({
        kind: 'task.create',
        sessionId: 'sess-c',
        spec,
      });
      const root = harness.taskStorage.getTaskById('conc-root');
      check.ok(root !== undefined, '并发测试任务应创建成功');

      harness.inbox.post({
        opt: OPT.TRIGGER,
        taskId: root.taskId,
        taskVersion: root.version,
        triggerUtcTime: T0,
        isSingleTask: false,
      });
      await waitFor(() => deliveryCalls.length === 1, '分发应进入 sendPrompt');
      check.equal(delivered, false, 'sendPrompt 应被闸门卡住');

      /** @type {{ error: unknown, result: unknown, deliveredAtCallback: boolean }[]} */
      const outcomes = [];
      harness.inbox.post({
        opt: OPT.COMMAND,
        command: {
          kind: 'task.create',
          sessionId: 'sess-c',
          spec: makeLifecycleSpec({ taskId: 'conc-child', events: ['child.event'] }),
        },
        cb(error, result) {
          outcomes.push({ error, result, deliveredAtCallback: delivered });
        },
      });
      harness.inbox.post({
        opt: OPT.COMMAND,
        command: {
          kind: 'var.set',
          sessionId: 'sess-c',
          taskId: null,
          name: 'concurrentVar',
          value: 42,
        },
        cb(error, result) {
          outcomes.push({ error, result, deliveredAtCallback: delivered });
        },
      });

      await settle();
      await settle();
      check.equal(outcomes.length, 0, '分发未完成时命令不应开始执行');
      check.equal(
        harness.taskStorage.getTaskById('conc-child'),
        undefined,
        '命令排队期间不应创建任务',
      );
      check.equal(
        harness.taskStorage.getVar('sess-c', null, 'concurrentVar'),
        undefined,
        '命令排队期间不应改变量',
      );

      gate.resolve();
      await harness.inbox.flush();
      check.equal(delivered, true, '闸门放开后交付应完成');
      check.equal(outcomes.length, 2, '两条排队命令应全部完成');
      for (const outcome of outcomes) {
        check.equal(outcome.error, null, '排队命令不应失败');
        check.equal(outcome.deliveredAtCallback, true, '命令必须在分发完成后才执行');
      }
      check.ok(
        harness.taskStorage.getTaskById('conc-child') !== undefined,
        '分发完成后命令应生效（任务已创建）',
      );
      check.equal(
        harness.taskStorage.getVar('sess-c', null, 'concurrentVar'),
        42,
        '分发完成后命令应生效（变量已写入）',
      );
      const runRecords = await (await harness.runStore.openScope('sess-c')).read({ limit: 10 });
      check.ok(
        runRecords.records.some((record) => record.taskId === 'conc-root' && record.result === 'executed'),
        '分发应写入 executed 记录',
      );
      const state = await (await harness.stateStore.openScope('sess-c')).getState('conc-root');
      check.equal(state?.executedTotal, 1, '分发统计应只增加一次');
    } finally {
      gate.resolve();
      await harness.close();
    }
  });
}

// ---------------------------------------------------------------------------
// 运行器
// ---------------------------------------------------------------------------

/** @type {{ name: string, ops: number, ms: number, rate: number, detail?: string }[]} */
const summaryMetrics = [];
let zeroResidualChecks = 0;

async function main() {
  const args = parseArgs();
  const rng = createRng(args.seed);
  const started = nowNs();
  console.log(
    `dsh-trigger stress: seed=${args.seed} scale=${args.scale} node=${process.version}`,
  );

  /** @type {{ name: string, ok: boolean, assertions: number, ms: number, error?: unknown }[]} */
  const suites = [];
  async function runSuite(name, fn) {
    const check = createAssert();
    const suiteStarted = nowNs();
    try {
      await fn(check);
      const ms = elapsedMs(suiteStarted);
      suites.push({ name, ok: true, assertions: check.count, ms });
      console.log(`  [ok]   ${name.padEnd(28)} ${String(check.count).padStart(5)} assertions  ${ms.toFixed(1)} ms`);
    } catch (error) {
      const ms = elapsedMs(suiteStarted);
      suites.push({ name, ok: false, assertions: check.count, ms, error });
      console.error(`  [FAIL] ${name.padEnd(28)} ${String(check.count).padStart(5)} assertions  ${ms.toFixed(1)} ms`);
      console.error(`         ${errorLabel(error)}`);
      if (error?.stack) {
        console.error(String(error.stack).split('\n').slice(1, 4).join('\n'));
      }
    }
  }

  console.log('A. 入队侧（生产者）');
  await runSuite('A1 inbox 吞吐', (check) => suiteInboxThroughput(check, args.scale));
  await runSuite('A2 有界背压', (check) => suiteInboxBackpressure(check));
  await runSuite('A3 关闭竞态', (check) => suiteInboxCloseRace(check, rng, args.scale));
  await runSuite('A4 随机消息 fuzz', (check) => suiteInboxFuzz(check, rng));

  console.log('B. 消费侧（消费者）');
  await runSuite('B1 分发图', (check) => suiteDispatchGraph(check, rng, args.scale));
  await runSuite('B2 生命周期命令流', (check) => suiteLifecycleCommands(check, rng, args.scale));
  await runSuite('B3 delay 槽压力', (check) => suiteDelaySlots(check, rng, args.scale));

  console.log('C. 健壮性（失败注入）');
  await runSuite('C1 非法规格 fuzz', (check) => suiteInvalidSpecFuzz(check, rng, args.scale));
  await runSuite('C2 存储失败注入', (check) => suiteStorageFailures(check, rng, args.scale));
  await runSuite('C3 timer/DST/clamp/关闭', (check) => suiteTimerEdgeCases(check));
  await runSuite('C4 分发中并发命令', (check) => suiteConcurrentCommands(check));

  const wallMs = elapsedMs(started);
  const failed = suites.filter((suite) => !suite.ok);
  const assertions = suites.reduce((sum, suite) => sum + suite.assertions, 0);
  console.log('');
  for (const metric of summaryMetrics) {
    if (metric.rate > 0) {
      console.log(
        `  metric ${metric.name.padEnd(20)} ${formatNumber(metric.ops)} ops  `
          + `${metric.ms.toFixed(1)} ms  ${formatNumber(metric.rate)} ops/s`,
      );
    } else if (metric.detail) {
      console.log(`  metric ${metric.name.padEnd(20)} ${metric.detail}`);
    }
  }
  console.log(
    `SUMMARY ${failed.length === 0 ? 'PASS' : 'FAIL'} | ${suites.length} suites | `
      + `${assertions} assertions | 零残留检查 ${zeroResidualChecks} | `
      + `${(wallMs / 1000).toFixed(1)}s`,
  );
  if (failed.length > 0) {
    console.error('失败 suite:', failed.map((suite) => suite.name).join(', '));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('stress 运行失败:', error);
  process.exitCode = 1;
});
