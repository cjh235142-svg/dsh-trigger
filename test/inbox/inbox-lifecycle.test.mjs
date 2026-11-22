/**
 * B08 inbox 生命周期测试：设计文档 §9 的 9–14（close/flush/队列满/size/长链/竞态）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { OPT, RESULT } from '../../src/contracts/index.js';
import { createInbox } from '../../src/inbox/index.js';
import {
  assertInboxError,
  createFakeLogger,
  deferred,
  expectPending,
  settle,
} from './support.mjs';

const { TRIGGER, COMMAND } = OPT;

// §9-9 close：拒绝新消息、drain 已入队、幂等。
test('inbox §9-9: close 拒绝新消息并 drain 已入队消息，重复调用返回同一 Promise', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const gate = deferred();
  const order = [];
  const results = [];

  inbox.register(TRIGGER, async (message) => {
    order.push(`start${message.n}`);
    if (message.n === 1) {
      await gate.promise;
    }
    order.push(`end${message.n}`);
    return RESULT.OK;
  });

  for (const n of [1, 2, 3]) {
    inbox.post({ opt: TRIGGER, n, cb: (error, result) => results.push({ n, error, result }) });
  }

  const closing = inbox.close();
  assertInboxError(() => inbox.post({ opt: TRIGGER, n: 4 }), 'closed');
  assert.equal(inbox.close(), closing, 'close 幂等：返回同一个 Promise');

  await expectPending(closing, 'close（队列仍在 drain）');
  gate.resolve();
  await closing;

  assert.deepEqual(order, ['start1', 'end1', 'start2', 'end2', 'start3', 'end3']);
  assert.equal(results.length, 3);
  assert.deepEqual(
    results.map((entry) => entry.n),
    [1, 2, 3],
  );
  for (const entry of results) {
    assert.equal(entry.error, null);
    assert.equal(entry.result, RESULT.OK);
  }
  assert.equal(inbox.size(), 0);
  assertInboxError(() => inbox.post({ opt: TRIGGER, n: 5 }), 'closed');
});

test('inbox §9-9: 空闲 inbox 的 close 立即 resolve，后续 close 仍是同一 Promise', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const first = inbox.close();
  await first;
  assert.equal(inbox.close(), first);
  assertInboxError(() => inbox.post({ opt: TRIGGER }), 'closed');
});

test('inbox §9-9: close 等待正在执行的 handler 结束', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const gate = deferred();
  let finished = false;

  inbox.register(TRIGGER, async () => {
    await gate.promise;
    finished = true;
  });
  inbox.post({ opt: TRIGGER });
  await settle();

  const closing = inbox.close();
  await expectPending(closing, 'close（handler 未结束）');
  assert.equal(finished, false);

  gate.resolve();
  await closing;
  assert.equal(finished, true);
});

// §9-10 队列满：maxQueueSize=2，第三个 post 抛 queue-full；处理完可继续 post。
test('inbox §9-10: 队列满抛 queue-full 且不调用 cb，drain 后可继续 post', async () => {
  const inbox = createInbox({ logger: createFakeLogger(), maxQueueSize: 2 });
  const gate = deferred();
  const processed = [];
  let rejectedCbCalled = false;

  inbox.register(TRIGGER, async (message) => {
    processed.push(message.n);
    if (message.n === 1) {
      await gate.promise;
    }
  });

  inbox.post({ opt: TRIGGER, n: 1 });
  inbox.post({ opt: TRIGGER, n: 2 });
  assert.equal(inbox.size(), 2);

  assertInboxError(
    () =>
      inbox.post({
        opt: TRIGGER,
        n: 3,
        cb: () => {
          rejectedCbCalled = true;
        },
      }),
    'queue-full',
  );
  assert.equal(rejectedCbCalled, false, '入队失败不调用 cb');
  assert.equal(inbox.size(), 2);

  gate.resolve();
  await inbox.flush();
  assert.deepEqual(processed, [1, 2]);

  inbox.post({ opt: TRIGGER, n: 4 });
  await inbox.flush();
  assert.deepEqual(processed, [1, 2, 4]);
});

// §9-11 flush：队列空立即 resolve；有消息等处理完；flush 期间新入队也被等待。
test('inbox §9-11: flush 在队列空时立即 resolve', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  await inbox.flush();

  let resolved = false;
  const promise = inbox.flush().then(() => {
    resolved = true;
  });
  await settle();
  assert.equal(resolved, true);
  await promise;
});

test('inbox §9-11: flush 等待已入队消息处理完，且包含 flush 期间新入队的消息', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const processed = [];
  const gate = deferred();

  inbox.register(TRIGGER, async (message) => {
    processed.push(`start${message.n}`);
    await gate.promise;
    processed.push(`end${message.n}`);
    if (message.n === 1) {
      inbox.post({ opt: TRIGGER, n: 2 });
    }
  });

  inbox.post({ opt: TRIGGER, n: 1 });
  const flushing = inbox.flush();
  await settle();
  assert.deepEqual(processed, ['start1']);

  // flush 期间再入队一条，flush 必须一起等。
  inbox.post({ opt: TRIGGER, n: 3 });
  await expectPending(flushing, 'flush');

  gate.resolve();
  await flushing;
  // 顺序：handler 1 结束后先处理 flush 期间入队的 3，再由 handler 1 重入入队的 2（FIFO）。
  assert.deepEqual(processed, ['start1', 'end1', 'start3', 'end3', 'start2', 'end2']);
  assert.equal(inbox.size(), 0);
});

// §9-12 size：入队增加、出队减少；running 中的消息不计。
test('inbox §9-12: size 只统计待处理消息，执行中的不计', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const gate = deferred();
  const sizesInHandler = [];

  inbox.register(TRIGGER, async () => {
    sizesInHandler.push(inbox.size());
    await gate.promise;
  });

  inbox.post({ opt: TRIGGER, n: 1 });
  inbox.post({ opt: TRIGGER, n: 2 });
  inbox.post({ opt: TRIGGER, n: 3 });
  assert.equal(inbox.size(), 3);

  await settle();
  assert.equal(inbox.size(), 2, '第 1 条正在执行，只剩 2 条待处理');
  assert.deepEqual(sizesInHandler, [2]);

  gate.resolve();
  await inbox.flush();
  assert.equal(inbox.size(), 0);
});

// §9-13 长链：handler 内连续 post 100 条，按序处理完，无栈溢出。
test('inbox §9-13: handler 内串行 post 100 条全部按序处理，无栈溢出', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const seen = [];

  inbox.register(TRIGGER, (message) => {
    seen.push(message.n);
    if (message.n < 100) {
      inbox.post({ opt: TRIGGER, n: message.n + 1 });
    }
  });

  inbox.post({ opt: TRIGGER, n: 1 });
  await inbox.flush();

  assert.equal(seen.length, 100);
  assert.deepEqual(
    seen,
    Array.from({ length: 100 }, (_, index) => index + 1),
  );
  assert.equal(inbox.size(), 0);
});

// §9-14 关闭与 flush 竞态：close 后 flush 仍能 resolve。
test('inbox §9-14: close 后 flush 仍 resolve，两者都等待 drain 完成', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const gate = deferred();
  const processed = [];

  inbox.register(TRIGGER, async (message) => {
    await gate.promise;
    processed.push(message.n);
  });
  inbox.post({ opt: TRIGGER, n: 1 });

  const closing = inbox.close();
  const flushing = inbox.flush();
  await expectPending(closing, 'close');
  await expectPending(flushing, 'flush');

  gate.resolve();
  await Promise.all([closing, flushing]);
  assert.deepEqual(processed, [1]);
  assert.equal(inbox.size(), 0);
});

test('inbox §9-14: 关闭态下的 flush 立即 resolve', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  await inbox.close();
  await inbox.flush();
});

// 关闭期间 handler 内 post 抛 closed：消息被拒绝但错误可由 handler 自行处理。
test('inbox: drain 期间 handler 内 post 抛 closed，队列仍完成剩余消息', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const processed = [];
  let reentrantError = null;

  inbox.register(TRIGGER, (message) => {
    processed.push(message.n);
    if (message.n === 1) {
      try {
        inbox.post({ opt: TRIGGER, n: 99 });
      } catch (error) {
        reentrantError = error;
      }
    }
  });

  inbox.post({ opt: TRIGGER, n: 1 });
  inbox.post({ opt: COMMAND, n: 2 });
  inbox.register(COMMAND, (message) => {
    processed.push(message.n);
  });

  const closing = inbox.close();
  await closing;

  assert.deepEqual(processed, [1, 2]);
  assert.equal(reentrantError?.name, 'InboxError');
  assert.equal(reentrantError?.code, 'closed');
  assert.equal(inbox.size(), 0);
});

// 关闭时未启动 pump 的兜底：close 会主动 drain（post 已同步启动 pump，此处验证不会挂起）。
test('inbox: 入队后立刻 close 不会丢消息', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const processed = [];
  inbox.register(TRIGGER, (message) => processed.push(message.n));

  inbox.post({ opt: TRIGGER, n: 1 });
  inbox.post({ opt: TRIGGER, n: 2 });
  inbox.post({ opt: TRIGGER, n: 3 });
  await inbox.close();

  assert.deepEqual(processed, [1, 2, 3]);
});
