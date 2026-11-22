/**
 * B08 inbox 核心语义测试：设计文档 §9 的 1–8、15，外加构造/注册参数校验。
 *
 * 风格与 test/timer 一致：纯内存、同步断言为主，等待消费用 flush/settle。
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

// §9-1 基本：post → 对应 handler 被调用；参数是原消息对象；跨 opt 全局 FIFO。
test('inbox §9-1: post 分发到对应 opt，参数是原消息对象，跨 opt 全局 FIFO', async () => {
  const logger = createFakeLogger();
  const inbox = createInbox({ logger });
  const seen = [];
  const received = [];

  for (const opt of [TRIGGER, COMMAND]) {
    inbox.register(opt, (message) => {
      seen.push(opt);
      received.push(message);
    });
  }

  const messages = [
    { opt: TRIGGER, taskId: 't-1', taskVersion: 0 },
    { opt: COMMAND, command: { kind: 'task.create', sessionId: 's-1', spec: {} } },
    { opt: TRIGGER, eventName: 'global/var:x' },
    { opt: COMMAND, command: { kind: 'task.update', sessionId: null, taskId: 't-1', spec: {} } },
    { opt: COMMAND, command: { kind: 'task.delete', sessionId: null, taskId: 't-1' } },
  ];
  for (const message of messages) {
    inbox.post(message);
  }

  assert.equal(inbox.size(), messages.length, 'post 同步入队，尚未被 pump 取走');
  await inbox.flush();

  assert.deepEqual(seen, [TRIGGER, COMMAND, TRIGGER, COMMAND, COMMAND]);
  messages.forEach((message, index) => {
    assert.equal(received[index], message, 'handler 收到的是同一个消息对象');
    assert.deepEqual(received[index], message);
  });
  assert.equal(logger.errors().length, 0);
});

// §9-2 register 覆盖：重复注册同一 opt，只有最后一次生效。
test('inbox §9-2: 重复 register 同一 opt 只有最后一次生效', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const calls = [];

  inbox.register(TRIGGER, () => calls.push('first'));
  inbox.register(TRIGGER, () => calls.push('second'));
  inbox.register(TRIGGER, () => calls.push('third'));
  inbox.post({ opt: TRIGGER });
  await inbox.flush();

  assert.deepEqual(calls, ['third']);
});

// §9-3 串行：handler A 未 resolve 前 handler B 不开始。
test('inbox §9-3: handler 串行，A resolve 前 B 不开始', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const gate = deferred();
  const order = [];

  inbox.register(TRIGGER, async () => {
    order.push('A:start');
    await gate.promise;
    order.push('A:end');
  });
  inbox.register(COMMAND, () => {
    order.push('B');
  });

  inbox.post({ opt: TRIGGER });
  inbox.post({ opt: COMMAND });

  await settle();
  assert.deepEqual(order, ['A:start'], 'A 未完成时 B 不得开始');
  assert.equal(inbox.size(), 1, 'A 正在执行不计入 size，B 仍在队列');

  gate.resolve();
  await inbox.flush();
  assert.deepEqual(order, ['A:start', 'A:end', 'B']);
});

// §9-4 异步 handler：await 完成后再取下一条；同步/异步混排顺序正确。
test('inbox §9-4: 同步与异步 handler 混排严格按入队顺序', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const order = [];

  inbox.register(TRIGGER, async (message) => {
    order.push(`trigger${message.n}:start`);
    await Promise.resolve();
    order.push(`trigger${message.n}:end`);
  });
  inbox.register(COMMAND, async (message) => {
    if (message.n === 1) {
      order.push('command-sync');
      return;
    }
    order.push('command2:start');
    await null;
    await null;
    order.push('command2:end');
  });

  inbox.post({ opt: TRIGGER, n: 1 });
  inbox.post({ opt: COMMAND, n: 1 });
  inbox.post({ opt: COMMAND, n: 2 });
  inbox.post({ opt: TRIGGER, n: 2 });
  await inbox.flush();

  assert.deepEqual(order, [
    'trigger1:start',
    'trigger1:end',
    'command-sync',
    'command2:start',
    'command2:end',
    'trigger2:start',
    'trigger2:end',
  ]);
});

// §9-5 重入：handler 内 post 新消息 → 当前消息结束后按 FIFO 处理，无交错。
test('inbox §9-5: handler 内 post 排到队尾，当前消息结束后按 FIFO 处理', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const order = [];

  inbox.register(TRIGGER, (message) => {
    order.push(`trigger${message.n}:start`);
    if (message.n === 1) {
      inbox.post({ opt: COMMAND, n: 2 });
      inbox.post({ opt: TRIGGER, n: 3 });
    }
    order.push(`trigger${message.n}:end`);
  });
  inbox.register(COMMAND, (message) => {
    order.push(`command${message.n}`);
  });

  inbox.post({ opt: TRIGGER, n: 1 });
  await inbox.flush();

  assert.deepEqual(order, [
    'trigger1:start',
    'trigger1:end',
    'command2',
    'trigger3:start',
    'trigger3:end',
  ]);
  assert.equal(inbox.size(), 0);
});

// §9-6 异常隔离：handler 抛错/reject → cb(error) + logger.error + 后续继续。
test('inbox §9-6: handler 抛错与 reject 都被隔离，cb 收到原错误，队列继续', async () => {
  const logger = createFakeLogger();
  const inbox = createInbox({ logger });
  const boom = new Error('boom');
  const rejection = new Error('rejection');
  const calls = [];
  const processed = [];

  inbox.register(TRIGGER, () => {
    throw boom;
  });
  inbox.register(COMMAND, async (message) => {
    if (message.n === 2) {
      throw rejection;
    }
    processed.push(message.n);
    return RESULT.OK;
  });

  inbox.post({ opt: TRIGGER, cb: (error, result) => calls.push({ n: 1, error, result }) });
  inbox.post({ opt: COMMAND, n: 2, cb: (error, result) => calls.push({ n: 2, error, result }) });
  inbox.post({ opt: COMMAND, n: 3, cb: (error, result) => calls.push({ n: 3, error, result }) });

  await inbox.flush();

  assert.equal(calls.length, 3);
  assert.equal(calls[0].error, boom, '同步抛出的错误原样交给 cb');
  assert.equal(calls[1].error, rejection, 'reject 的错误原样交给 cb');
  assert.equal(calls[2].error, null);
  assert.equal(calls[2].result, RESULT.OK);
  assert.deepEqual(processed, [3], '失败消息之后的合法消息仍被处理');

  const errors = logger.errors();
  assert.equal(errors.length, 2, '两条失败各记一次 error');
  assert.equal(errors[0].args[1], boom);
  assert.equal(errors[1].args[1], rejection);
  assert.match(String(errors[0].args[0]), /trigger/);
  assert.match(String(errors[1].args[0]), /command/);
  assert.equal(inbox.size(), 0);
});

// §9-6 附加：cb 自身抛错被隔离，不影响后续消息。
test('inbox §9-6: cb 自身抛错只记日志，队列继续', async () => {
  const logger = createFakeLogger();
  const inbox = createInbox({ logger });
  const results = [];
  const cbBoom = new Error('cb-boom');

  inbox.register(TRIGGER, () => 'value');
  inbox.register(COMMAND, () => 'next');

  inbox.post({
    opt: TRIGGER,
    cb: () => {
      throw cbBoom;
    },
  });
  inbox.post({ opt: COMMAND, cb: (error, result) => results.push([error, result]) });

  await inbox.flush();

  assert.deepEqual(results, [[null, 'next']]);
  assert.equal(logger.errors().length, 1);
  assert.equal(logger.errors()[0].args[1], cbBoom);
  assert.match(String(logger.errors()[0].args[0]), /cb|回调/);
});

// §9-7 返回值：handler 的返回值原样交给 cb(null, result)。
test('inbox §9-7: handler 返回值原样交给 cb(null, result)', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const calls = [];
  const payload = { result: RESULT.OK, detail: { n: 1 } };

  inbox.register(TRIGGER, () => payload);
  inbox.register(COMMAND, async (message) => {
    if (message.n === 1) {
      return RESULT.DELAYED;
    }
    return undefined;
  });

  inbox.post({ opt: TRIGGER, cb: (error, result) => calls.push([error, result]) });
  inbox.post({ opt: COMMAND, n: 1, cb: (error, result) => calls.push([error, result]) });
  inbox.post({ opt: COMMAND, n: 2, cb: (error, result) => calls.push([error, result]) });
  await inbox.flush();

  assert.deepEqual(calls, [
    [null, payload],
    [null, RESULT.DELAYED],
    [null, undefined],
  ]);
  assert.equal(calls[0][1], payload, '返回值不做拷贝/解释');
});

// §9-8 未知 opt：opt 合法但没注册 handler → cb/log 报错并继续。
test('inbox §9-8: 未注册 handler 的合法 opt 走错误路径且不中断队列', async () => {
  const logger = createFakeLogger();
  const inbox = createInbox({ logger });
  const calls = [];
  const processed = [];

  inbox.register(TRIGGER, (message) => {
    processed.push(message.n);
    return RESULT.OK;
  });

  inbox.post({ opt: COMMAND, n: 1, cb: (error, result) => calls.push({ error, result }) });
  inbox.post({ opt: COMMAND, n: 2, cb: (error, result) => calls.push({ error, result }) });
  inbox.post({ opt: TRIGGER, n: 3, cb: (error, result) => calls.push({ error, result }) });

  await inbox.flush();

  assert.deepEqual(processed, [3]);
  assert.equal(calls.length, 3);
  for (const call of calls.slice(0, 2)) {
    assert.ok(call.error instanceof Error);
    assert.equal(call.error.name, 'InboxError');
    assert.equal(call.error.code, 'invalid-message');
    assert.equal(call.result, undefined);
  }
  assert.equal(calls[2].error, null);
  assert.equal(calls[2].result, RESULT.OK);
  assert.equal(logger.errors().length, 2);
  assert.match(String(logger.errors()[0].args[0]), /command/);
});

// §9-8 非法消息/opt：post 同步抛 invalid-message。
test('inbox §9-8: 非 plain object 或 opt 非法时 post 同步抛 invalid-message', () => {
  const inbox = createInbox({ logger: createFakeLogger() });

  class Message {
    constructor() {
      this.opt = TRIGGER;
    }
  }

  const badMessages = [null, undefined, 'trigger', 42, true, [], new Message(), new Map(), Symbol('x')];
  for (const bad of badMessages) {
    assertInboxError(() => inbox.post(bad), 'invalid-message');
  }
  assertInboxError(() => inbox.post({}), 'invalid-message');
  assertInboxError(() => inbox.post({ opt: undefined }), 'invalid-message');
  assertInboxError(() => inbox.post({ opt: 'bogus' }), 'invalid-message');
  assertInboxError(() => inbox.post({ opt: 'TRIGGER' }), 'invalid-message');
  assert.equal(inbox.size(), 0);
});

// §9-15 泛型：消息字段原样传递，B08 不校验业务字段。
test('inbox §9-15: 任意业务字段原样传给 handler，不做校验或拷贝', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const message = {
    opt: COMMAND,
    command: { kind: 'var.set', sessionId: 'session-1', name: 'mood', value: 'calm' },
    sessionId: 'session-1',
    extra: '未知字段',
    cb: () => {},
  };
  let received;
  const results = [];

  inbox.register(COMMAND, (value) => {
    received = value;
    return RESULT.OK;
  });
  inbox.post(message);
  inbox.post({ ...message, cb: (error, result) => results.push([error, result]) });
  await inbox.flush();

  // 第一条已带 cb（空实现），第二条带记录 cb；handler 收到同一对象。
  assert.equal(received.opt, COMMAND);
  assert.equal(received.command.kind, 'var.set');
  assert.equal(received.command.name, 'mood');
  assert.equal(received.sessionId, 'session-1');
  assert.equal(received.extra, '未知字段');
  assert.deepEqual(results, [[null, RESULT.OK]]);
  assert.equal(inbox.size(), 0);
});

test('inbox: Object.create(null) 视为 plain object，可正常入队', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const message = Object.assign(Object.create(null), { opt: TRIGGER, n: 1 });
  let received;

  inbox.register(TRIGGER, (value) => {
    received = value;
    return RESULT.OK;
  });
  inbox.post(message);
  await inbox.flush();

  assert.equal(received, message);
});

// 构造：maxQueueSize 校验与默认值。
test('inbox: maxQueueSize 非法时构造抛 invalid-input，缺省为 1000', async () => {
  for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '100', null, true, {}]) {
    assertInboxError(() => createInbox({ maxQueueSize: bad }), 'invalid-input');
  }
  assertInboxError(() => createInbox(null), 'invalid-input');
  assertInboxError(() => createInbox('options'), 'invalid-input');

  const logger = createFakeLogger();
  const inbox = createInbox({ logger });
  let handled = 0;
  inbox.register(TRIGGER, () => {
    handled += 1;
  });

  for (let index = 0; index < 1000; index += 1) {
    inbox.post({ opt: TRIGGER, n: index });
  }
  assertInboxError(() => inbox.post({ opt: TRIGGER, n: 1000 }), 'queue-full');
  await inbox.flush();
  assert.equal(handled, 1000);
});

test('inbox: maxQueueSize=0 表示不限制', async () => {
  const inbox = createInbox({ logger: createFakeLogger(), maxQueueSize: 0 });
  const gate = deferred();
  let handled = 0;

  inbox.register(TRIGGER, async () => {
    handled += 1;
    await gate.promise;
  });

  for (let index = 0; index < 5; index += 1) {
    inbox.post({ opt: TRIGGER, n: index });
  }
  assert.equal(inbox.size(), 5);

  gate.resolve();
  await inbox.flush();
  assert.equal(handled, 5);
});

// 构造：logger 可选，方法缺失补 noop，非法 logger 抛 invalid-input。
test('inbox: logger 可选，缺失方法补 noop，非法 logger 抛 invalid-input', async () => {
  const bare = createInbox();
  bare.register(TRIGGER, () => {
    throw new Error('no logger 也要能隔离');
  });
  const calls = [];
  bare.post({ opt: TRIGGER, cb: (error) => calls.push(error) });
  bare.post({ opt: TRIGGER, cb: (error) => calls.push(error) });
  await bare.flush();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].message, 'no logger 也要能隔离');

  const partial = createInbox({ logger: { warn() {} } });
  partial.register(TRIGGER, () => {
    throw new Error('partial logger');
  });
  const partialCalls = [];
  partial.post({ opt: TRIGGER, cb: (error) => partialCalls.push(error) });
  await partial.flush();
  assert.equal(partialCalls.length, 1);

  // 非对象/数组非法；纯对象即使没有日志方法也算合法（方法缺失补 noop）。
  for (const bad of ['logger', 42, true, [], Symbol('x')]) {
    assertInboxError(() => createInbox({ logger: bad }), 'invalid-input');
  }
  assert.doesNotThrow(() => createInbox({ logger: {} }));
});

test('inbox: logger 自身抛错不打断队列', async () => {
  const logger = {
    debug() {},
    info() {},
    warn() {},
    error() {
      throw new Error('logger-boom');
    },
  };
  const inbox = createInbox({ logger });
  const results = [];
  inbox.register(TRIGGER, () => {
    throw new Error('handler-boom');
  });
  inbox.register(COMMAND, () => RESULT.OK);

  inbox.post({ opt: TRIGGER, cb: (error) => results.push(error) });
  inbox.post({ opt: COMMAND, cb: (error, result) => results.push([error, result]) });
  await inbox.flush();

  assert.equal(results.length, 2);
  assert.equal(results[0].message, 'handler-boom');
  assert.deepEqual(results[1], [null, RESULT.OK]);
  assert.equal(inbox.size(), 0);
});

// 注册参数校验（防御：设计只要求启动期调用，非法参数按 invalid-input 暴露调用方 bug）。
test('inbox: register 非法 opt 或非函数 handler 抛 invalid-input', () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  assertInboxError(() => inbox.register('bogus', () => {}), 'invalid-input');
  assertInboxError(() => inbox.register(TRIGGER, undefined), 'invalid-input');
  assertInboxError(() => inbox.register(TRIGGER, 'handler'), 'invalid-input');
  assertInboxError(() => inbox.register(undefined, () => {}), 'invalid-input');
  assert.doesNotThrow(() => inbox.register(TRIGGER, () => {}));
});

// 边界：handler 尚未开始执行时 flush 必须等它跑完（running 但队列空）。
test('inbox: 队列空但 handler 仍在执行时 flush 等待其结束', async () => {
  const inbox = createInbox({ logger: createFakeLogger() });
  const gate = deferred();
  const order = [];

  inbox.register(TRIGGER, async () => {
    order.push('start');
    await gate.promise;
    order.push('end');
  });
  inbox.post({ opt: TRIGGER });
  await settle();
  assert.deepEqual(order, ['start']);

  const flushing = inbox.flush();
  await expectPending(flushing, 'flush');
  gate.resolve();
  await flushing;
  assert.deepEqual(order, ['start', 'end']);
});

// 错误处理里不打印完整 config（设计 §8）：日志参数只含 opt/错误/队列长度等元信息。
test('inbox: 失败日志只含元信息，不含完整 config', async () => {
  const logger = createFakeLogger();
  const inbox = createInbox({ logger });
  const secret = 'SUPER-SECRET-PROMPT';
  inbox.register(TRIGGER, () => {
    throw new Error('bad');
  });
  inbox.post({ opt: TRIGGER, config: { prompt: secret } });
  await inbox.flush();

  const serialized = JSON.stringify(logger.entries);
  assert.equal(serialized.includes(secret), false, '日志不得泄漏 config 内容');
});

test('inbox §5: maxQueueSize=0 大队列 drain 保持 FIFO（head 索引出队）', async () => {
  const inbox = createInbox({ maxQueueSize: 0 })
  const seen = []
  inbox.register(TRIGGER, (message) => {
    seen.push(message.n)
  })

  const total = 5000
  for (let n = 0; n < total; n += 1) {
    inbox.post({ opt: TRIGGER, n })
  }
  assert.equal(inbox.size(), total)
  await inbox.flush()
  assert.equal(inbox.size(), 0)
  assert.equal(seen.length, total)
  for (let n = 0; n < total; n += 1) {
    assert.equal(seen[n], n, `第 ${n} 条出队顺序错误`)
  }
})

test('inbox §5: handler 自喂链定期压缩已处理前缀，size() 不累计历史', async () => {
  const inbox = createInbox({ maxQueueSize: 2 })
  const seen = []
  inbox.register(TRIGGER, (message) => {
    seen.push(message.n)
    if (message.n < 3000) {
      inbox.post({ opt: TRIGGER, n: message.n + 1 })
    }
  })

  inbox.post({ opt: TRIGGER, n: 0 })
  await inbox.flush()

  assert.equal(seen.length, 3001)
  for (let n = 0; n < seen.length; n += 1) {
    assert.equal(seen[n], n, `自喂链第 ${n} 条顺序错误`)
  }
  assert.equal(inbox.size(), 0)
})
