/**
 * dsh-trigger 基准性能（默认 < 60s；`--scale=N` 放大工作量）。
 *
 * 输出：人类可读表格 + 环境信息；`--json` 输出机器可读 JSON。
 * 计时统一用 process.hrtime.bigint()，固定 seed，warmup 后取多轮最优。
 *
 * 运行：npm run bench -- [--scale=2] [--json]
 */

import process from 'node:process';

import {
  FakeClock,
  T0,
  createDispatchHarness,
  createInbox,
  createLifecycleHarness,
  createRunStore,
  createStateStore,
  environmentInfo,
  elapsedMs,
  formatBytes,
  formatNumber,
  formatTable,
  makeLifecycleSpec,
  memorySnapshot,
  nowNs,
  opsPerSecond,
  parseArgs,
  scaled,
  silentLogger,
  withTempRoot,
  PLUGIN_VERSION,
  createRng,
  DEFAULT_SEED,
} from './lib/helpers.mjs';

const OPS = Object.freeze({
  messages: 'msgs',
  tasks: 'tasks',
  events: 'events',
  ops: 'ops',
  calls: 'calls',
});

/**
 * 多轮计时：先 warmup，再取 rounds 轮中的最优值（减少 JIT/GC 抖动）。
 *
 * @param {{
 *   name: string,
 *   ops: number,
 *   unit: string,
 *   rounds?: number,
 *   warmup?: number,
 *   note?: string,
 * }} meta
 * @param {() => Promise<void>} fn 每轮都重新准备状态
 * @param {Array<object>} results
 */
async function measure(meta, fn, results) {
  const rounds = meta.rounds ?? 3;
  const warmup = meta.warmup ?? 1;
  for (let i = 0; i < warmup; i += 1) {
    await fn();
  }
  const times = [];
  for (let i = 0; i < rounds; i += 1) {
    const start = nowNs();
    await fn();
    times.push(elapsedMs(start));
  }
  const best = Math.min(...times);
  const rate = opsPerSecond(meta.ops, best);
  const entry = {
    name: meta.name,
    ops: meta.ops,
    unit: meta.unit,
    ms: Number(best.toFixed(3)),
    rate: Number(rate.toFixed(2)),
    rounds,
    times: times.map((ms) => Number(ms.toFixed(3))),
    ...(meta.note === undefined ? {} : { note: meta.note }),
  };
  results.push(entry);
  return entry;
}

// ---------------------------------------------------------------------------
// inbox 入队吞吐
// ---------------------------------------------------------------------------

/**
 * @param {number} count
 * @param {'sync' | 'async'} kind
 */
async function inboxRound(count, kind) {
  const inbox = createInbox({ maxQueueSize: 0, logger: silentLogger() });
  inbox.register('trigger', kind === 'sync' ? () => {} : async () => {
    await null;
  });
  try {
    for (let i = 0; i < count; i += 1) {
      inbox.post({ opt: 'trigger', taskId: `t${i}`, taskVersion: 1 });
    }
    await inbox.flush();
  } finally {
    await inbox.close();
  }
}

async function benchInbox(scale, results, note) {
  const count = scaled(20_000, scale);
  await measure(
    {
      name: 'inbox.post → flush（同步 handler）',
      ops: count,
      unit: OPS.messages,
      note,
    },
    () => inboxRound(count, 'sync'),
    results,
  );
  await measure(
    {
      name: 'inbox.post → flush（async handler）',
      ops: count,
      unit: OPS.messages,
      note,
    },
    () => inboxRound(count, 'async'),
    results,
  );
}

// ---------------------------------------------------------------------------
// 分发 tasks/s
// ---------------------------------------------------------------------------

async function benchDispatch(scale, results, note) {
  // 简单 filter + action：N 个任务监听同一事件，全部执行一遍。
  {
    const taskCount = scaled(500, scale);
    const harness = createDispatchHarness({ maxRounds: 64 });
    try {
      for (let i = 0; i < taskCount; i += 1) {
        await harness.addTask({
          taskId: `simple-${i}`,
          sessionId: 'bench',
          triggerEvents: ['bench/root'],
          filter: 'true',
          action: 'sendEvent("bench/sink")',
        });
      }
      let totalTasks = 0;
      await measure(
        {
          name: `分发：简单 filter+action ×${taskCount}`,
          ops: taskCount,
          unit: OPS.tasks,
          note,
        },
        async () => {
          harness.resetCounts();
          const result = await harness.dispatcher.executeTask({
            rootEvent: 'bench/root',
            triggerUtcTime: T0,
          });
          if (result.stats.executed !== taskCount) {
            throw new Error(`期望 ${taskCount} 个任务执行，实际 ${result.stats.executed}`);
          }
          totalTasks += result.stats.executed;
        },
        results,
      );
      void totalTasks;
    } finally {
      await harness.rawTaskStorage.close();
    }
  }

  // 事件链：e0 → t0 → e1 → t1 → ...，每个事件最多分发一次。
  {
    const chainLength = scaled(50, scale);
    const harness = createDispatchHarness({ maxRounds: Math.max(64, chainLength + 4) });
    try {
      for (let i = 0; i < chainLength; i += 1) {
        await harness.addTask({
          taskId: `chain-${String(i).padStart(3, '0')}`,
          sessionId: 'bench',
          triggerEvents: [`bench/e${i}`],
          filter: 'true',
          action: i === chainLength - 1 ? null : `sendEvent("bench/e${i + 1}")`,
        });
      }
      await measure(
        {
          name: `分发：事件链 ×${chainLength}`,
          ops: chainLength,
          unit: OPS.tasks,
          note: `${note}，${chainLength} 轮事件链`,
        },
        async () => {
          harness.resetCounts();
          const result = await harness.dispatcher.executeTask({
            rootEvent: 'bench/e0',
            triggerUtcTime: T0,
          });
          if (result.stats.executed !== chainLength) {
            throw new Error(
              `事件链期望 ${chainLength} 次执行，实际 ${result.stats.executed}`,
            );
          }
          if (result.stats.errors !== 0 || result.truncated) {
            throw new Error('事件链出现错误或轮次截断');
          }
        },
        results,
      );
    } finally {
      await harness.rawTaskStorage.close();
    }
  }
}

// ---------------------------------------------------------------------------
// B16 命令吞吐（真实 B04/B05 临时目录 + 真实 B09/B16 + 假 B10）
// ---------------------------------------------------------------------------

async function benchCommands(scale, results, note) {
  await withTempRoot('dsh-trigger-bench-cmd', async (root) => {
    const clock = new FakeClock(T0);
    const harness = await createLifecycleHarness({ root, clock, timeZone: 'UTC' });
    const count = scaled(300, scale);
    const sessionId = 'bench-session';
    try {
      const created = [];
      let sequence = 0;
      const specFor = (taskId, index, name) =>
        makeLifecycleSpec({
          taskId,
          events: [`bench.e${index % 10}`],
          name,
          actions: [{ kind: 'sendEvent', event: 'bench.sink' }],
        });

      // create：每轮都用全新 taskId（measure 会跑 warmup + 多轮）。
      await measure(
        {
          name: 'B16 task.create',
          ops: count,
          unit: OPS.ops,
          note,
        },
        async () => {
          for (let i = 0; i < count; i += 1) {
            const taskId = `cmd-${String(sequence++).padStart(6, '0')}`;
            await harness.lifecycle.handleCommand({
              kind: 'task.create',
              sessionId,
              spec: specFor(taskId, i, `create-${i}`),
            });
            created.push(taskId);
          }
        },
        results,
      );

      // update：复用前 count 个任务，每轮全量替换一次（version 递增）。
      const updateIds = created.slice(0, count);
      await measure(
        {
          name: 'B16 task.update',
          ops: count,
          unit: OPS.ops,
          note,
        },
        async () => {
          for (let i = 0; i < count; i += 1) {
            await harness.lifecycle.handleCommand({
              kind: 'task.update',
              sessionId,
              taskId: updateIds[i],
              spec: specFor(updateIds[i], i, `update-${i}`),
            });
          }
        },
        results,
      );

      // delete：预建 count × (warmup+rounds) 个任务，计时只覆盖删除。
      const deleteSession = 'bench-delete';
      const deleteIds = [];
      for (let i = 0; i < count * 4; i += 1) {
        const taskId = `del-${String(i).padStart(6, '0')}`;
        await harness.lifecycle.handleCommand({
          kind: 'task.create',
          sessionId: deleteSession,
          spec: specFor(taskId, i, `delete-${i}`),
        });
        deleteIds.push(taskId);
      }
      let deleteCursor = 0;
      await measure(
        {
          name: 'B16 task.delete',
          ops: count,
          unit: OPS.ops,
          note,
        },
        async () => {
          for (let i = 0; i < count; i += 1) {
            const taskId = deleteIds[deleteCursor++];
            await harness.lifecycle.handleCommand({
              kind: 'task.delete',
              sessionId: deleteSession,
              taskId,
            });
          }
        },
        results,
      );

      const varOps = scaled(1000, scale);
      await measure(
        {
          name: 'B16 var.set',
          ops: varOps,
          unit: OPS.ops,
          note,
        },
        async () => {
          for (let i = 0; i < varOps; i += 1) {
            await harness.lifecycle.handleCommand({
              kind: 'var.set',
              sessionId,
              taskId: null,
              name: 'benchVar',
              value: i,
            });
          }
        },
        results,
      );
    } finally {
      await harness.close();
    }
  });
}

// ---------------------------------------------------------------------------
// B05 / B06 落盘吞吐
// ---------------------------------------------------------------------------

async function benchStores(scale, results, note) {
  await withTempRoot('dsh-trigger-bench-store', async (root) => {
    const clock = new FakeClock(T0);
    const logger = silentLogger();
    const stateStore = createStateStore({
      root,
      clock,
      pluginVersion: PLUGIN_VERSION,
      logger,
    });
    const runStore = createRunStore({
      root,
      clock,
      pluginVersion: PLUGIN_VERSION,
      logger,
    });
    const count = scaled(2000, scale);
    try {
      const stateScope = await stateStore.openScope(null);
      await measure(
        {
          name: 'B05 setState + flush',
          ops: count,
          unit: OPS.ops,
          note,
        },
        async () => {
          for (let i = 0; i < count; i += 1) {
            await stateScope.setState(`task-${i}`, {
              executedToday: i % 100,
              executedTotal: i,
              lastActionTime: clock.now(),
            });
          }
          await stateScope.flush();
        },
        results,
      );

      const runScope = await runStore.openScope(null);
      await measure(
        {
          name: 'B06 append + flush',
          ops: count,
          unit: OPS.ops,
          note,
        },
        async () => {
          for (let i = 0; i < count; i += 1) {
            await runScope.append({
              taskId: `task-${i}`,
              result: 'executed',
              detail: { round: 1, n: i },
            });
          }
          await runScope.flush();
        },
        results,
      );
    } finally {
      await stateStore.close();
      await runStore.close();
    }
  });
}

// ---------------------------------------------------------------------------
// B09 findTaskByEvent 查询
// ---------------------------------------------------------------------------

async function benchQuery(scale, results, note) {
  for (const baseSize of [100, 1000]) {
    const taskCount = scaled(baseSize, scale);
    const harness = createDispatchHarness();
    try {
      for (let i = 0; i < taskCount; i += 1) {
        await harness.addTask({
          taskId: `q-${String(i).padStart(5, '0')}`,
          sessionId: null,
          triggerEvents: [`global/q${i}`],
        });
      }
      const queryOps = scaled(5000, scale);
      await measure(
        {
          name: `B09 findTaskByEvent（${taskCount} 任务）`,
          ops: queryOps,
          unit: OPS.calls,
          note,
        },
        async () => {
          const wanted = `global/q${taskCount - 1}`;
          for (let i = 0; i < queryOps; i += 1) {
            const matched = harness.rawTaskStorage.findTaskByEvent([wanted]);
            if (matched.length !== 1) {
              throw new Error(`查询应命中 1 个任务，实际 ${matched.length}`);
            }
          }
        },
        results,
      );
    } finally {
      await harness.rawTaskStorage.close();
    }
  }
}

// ---------------------------------------------------------------------------
// 表达式求值
// ---------------------------------------------------------------------------

async function benchExpression(scale, results, note) {
  const harness = createDispatchHarness();
  try {
    const task = await harness.addTask({
      taskId: 'expr-task',
      sessionId: 'bench',
      triggerEvents: [],
      filter: 'contains("hello world", "world") && time.hour >= 0 && len("abc") == 3',
      action: 'sendEvent("bench.expr"); x = 1',
    });
    const snapshot = harness.actionExecutor.createTimeSnapshot(T0);
    const filterContext = {
      task,
      probe: null,
      triggerEvent: null,
      timeSnapshot: snapshot,
    };
    const filterOps = scaled(100_000, scale);
    await measure(
      {
        name: 'B14 filter 求值',
        ops: filterOps,
        unit: OPS.calls,
        note,
      },
      async () => {
        for (let i = 0; i < filterOps; i += 1) {
          const passed = harness.actionExecutor.runFilter(task.compiled.filter, filterContext);
          if (passed !== true) {
            throw new Error('filter 应返回 true');
          }
        }
      },
      results,
    );

    const actionOps = scaled(50_000, scale);
    await measure(
      {
        name: 'B14 action 求值（含 sendEvent）',
        ops: actionOps,
        unit: OPS.calls,
        note,
      },
      async () => {
        let events = 0;
        for (let i = 0; i < actionOps; i += 1) {
          const run = harness.actionExecutor.runAction(task.compiled.action, filterContext);
          events += run.events.length;
          if (run.changes.size !== 1) {
            throw new Error('action 应产生 1 个变量修改');
          }
        }
        if (events !== actionOps) {
          throw new Error(`action 应产生 ${actionOps} 个事件，实际 ${events}`);
        }
      },
      results,
    );
  } finally {
    await harness.rawTaskStorage.close();
  }
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

function printHelp() {
  console.log(`用法: node bench/bench.mjs [--scale=N] [--json] [--seed=N]

  --scale=N   工作量倍率（默认 1；2 表示约两倍操作量）
  --json      只输出机器可读 JSON
  --seed=N    随机种子（当前基准场景基本确定性，保留以便复现）
`);
}

async function main() {
  const args = parseArgs();
  if (args.help) {
    printHelp();
    return;
  }
  const seed = args.seed ?? DEFAULT_SEED;
  createRng(seed); // 固定 seed；当前基准场景不使用随机图。
  const note = args.scale === 1 ? '' : `scale=${args.scale}`;
  const env = environmentInfo();
  const memoryBefore = memorySnapshot();
  const results = [];
  const started = nowNs();

  await benchInbox(args.scale, results, note || '同步/异步各一轮');
  await benchDispatch(args.scale, results, note);
  await benchCommands(args.scale, results, note);
  await benchStores(args.scale, results, note);
  await benchQuery(args.scale, results, note);
  await benchExpression(args.scale, results, note);

  const wallMs = elapsedMs(started);
  const memoryAfter = memorySnapshot();
  const payload = {
    tool: 'dsh-trigger-bench',
    seed,
    scale: args.scale,
    startedAt: new Date().toISOString(),
    wallMs: Number(wallMs.toFixed(1)),
    env,
    memory: {
      before: memoryBefore,
      after: memoryAfter,
      rssDelta: memoryAfter.rss - memoryBefore.rss,
    },
    results,
  };

  if (args.json) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log('dsh-trigger bench');
  console.log(
    `node ${env.node} | ${env.platform} ${env.arch} | ${env.cpuCount} cores | `
      + `${env.cpuModel} | tz=${env.timeZone}`,
  );
  console.log(`seed=${seed} scale=${args.scale} wall=${formatNumber(wallMs)} ms`);
  console.log('');
  console.log(
    formatTable(
      ['benchmark', 'ops', 'time (ms)', 'rate (ops/s)', 'notes'],
      results.map((entry) => [
        entry.name,
        formatNumber(entry.ops),
        entry.ms.toFixed(2),
        formatNumber(entry.rate),
        entry.note ?? '',
      ]),
      { right: [1, 2, 3] },
    ),
  );
  console.log('');
  console.log(
    `RSS: before ${formatBytes(memoryBefore.rss)} → after ${formatBytes(memoryAfter.rss)} `
      + `(delta ${formatBytes(memoryAfter.rss - memoryBefore.rss)})`,
  );
  console.log('');
  console.log('JSON: 追加 --json 可获得机器可读结果。');
}

main().catch((error) => {
  console.error('bench 失败:', error);
  process.exitCode = 1;
});
