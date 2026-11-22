/**
 * B17 auth 核心测试：设计文档 §8 的 1–3、6–12，外加构造/注册参数校验。
 *
 * 风格与 test/inbox 一致：纯内存、假 logger / 假 waterfall，不接触宿主包。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createAuthorizer } from '../../src/auth/index.js';
import { currentSessionTask } from '../../src/auth/rules.js';
import {
  assertStoreError,
  createFakeHost,
  createFakeLogger,
  createNext,
  makeExec,
} from './helpers.mjs';

const MISSING_CALLER = '无法识别调用会话，已拒绝（dsh-trigger）';
const RULE_ERROR = 'dsh-trigger 授权规则异常，已拒绝';
const CLOSED = 'dsh-trigger 授权模块已关闭，已拒绝';
const CHAIN = 'dsh-trigger 授权处理链异常，已拒绝';
const ASK_FALLBACK_REASON = 'dsh-trigger 需要用户授权，请确认本次操作';
const ASK_FALLBACK_DISPLAY = {
  en: 'dsh-trigger needs approval for this operation',
  zh: 'dsh-trigger 需要授权执行本次操作',
};
const DENY_FALLBACK = 'dsh-trigger 授权规则拒绝本次操作';

// 构造参数校验。
test('auth: createAuthorizer 校验 options / onPreExecute / logger', () => {
  for (const options of [null, [], 'x', 1, true]) {
    assertStoreError(() => createAuthorizer(options), 'invalid-input');
  }
  assert.ok(createAuthorizer());
  assert.ok(createAuthorizer({}));
  assert.ok(createAuthorizer({ logger: null }));
  assert.ok(createAuthorizer({ onPreExecute: undefined }));
  assert.ok(createAuthorizer({ logger: {} }), 'logger 缺方法时退化为 no-op');

  for (const onPreExecute of [null, 1, 'x', {}, []]) {
    assertStoreError(() => createAuthorizer({ onPreExecute }), 'invalid-input');
  }
  for (const logger of ['x', 1, [], true]) {
    assertStoreError(() => createAuthorizer({ logger }), 'invalid-input');
  }

  let registered = 0;
  const authorizer = createAuthorizer({
    onPreExecute: () => {
      registered += 1;
      return () => {};
    },
  });
  assert.equal(registered, 1, '构造时立即注册监听器');
  authorizer.close();
});

// §8-1 注册/注销规则：注销后该工具恢复 next() 放行。
test('auth §8-1: 注册规则生效，注销后恢复 next() 放行且幂等', async () => {
  const authorizer = createAuthorizer();
  const next = createNext({ kind: 'allow' });
  const unregister = authorizer.registerRule('trigger_task', {
    evaluate: () => 'deny',
    reason: () => '规则拒绝',
  });

  assert.deepEqual(await authorizer.handle(makeExec(), next), {
    kind: 'deny',
    reason: '规则拒绝',
  });
  assert.equal(next.calls(), 0, '已注册工具不应调用 next');

  unregister();
  assert.deepEqual(await authorizer.handle(makeExec(), next), { kind: 'allow' });
  assert.equal(next.calls(), 1, '注销后交还下一跳');

  unregister();
  unregister();
  assert.equal(next.calls(), 1, '重复注销不产生副作用');
  authorizer.close();
});

// §8-1 补充：旧规则的注销函数不能删掉后注册的规则。
test('auth §8-1: 旧注销函数不会移除后来覆盖的同名规则', async () => {
  const authorizer = createAuthorizer();
  const unregisterFirst = authorizer.registerRule('trigger_task', {
    evaluate: () => 'deny',
    reason: () => 'first',
  });
  authorizer.registerRule('trigger_task', {
    evaluate: () => 'deny',
    reason: () => 'second',
  });

  unregisterFirst();
  assert.deepEqual(await authorizer.handle(makeExec(), createNext()), {
    kind: 'deny',
    reason: 'second',
  });
  authorizer.close();
});

// 注册参数校验。
test('auth: registerRule 校验 toolName 与 rule', () => {
  const authorizer = createAuthorizer();
  const rule = { evaluate: () => 'allow' };

  for (const toolName of ['', '   ', 1, null, undefined, {}, []]) {
    assertStoreError(() => authorizer.registerRule(toolName, rule), 'invalid-input');
  }
  for (const badRule of [null, undefined, 1, 'x', {}, { evaluate: 'allow' }, { evaluate: 1 }]) {
    assertStoreError(() => authorizer.registerRule('trigger_task', badRule), 'invalid-input');
  }
  authorizer.close();
  assertStoreError(
    () => authorizer.registerRule('trigger_task', rule),
    'invalid-input',
  );
});

// §8-2 未注册工具：handle 调 next() 并原样返回下一跳决策。
test('auth §8-2: 未注册工具调用 next() 并原样返回其决策', async () => {
  const authorizer = createAuthorizer();
  const decision = { kind: 'ask', reason: '下一跳的结果' };
  const next = createNext(decision);

  const result = await authorizer.handle(makeExec({ name: 'other_plugin_tool' }), next);
  assert.equal(result, decision, '应原样返回下一跳对象');
  assert.equal(next.calls(), 1);
  authorizer.close();
});

// §8-3 调用者缺失：已注册工具 → deny；未注册工具 → next。
test('auth §8-3: 已注册工具缺少调用者 → deny，未注册工具仍 next', async () => {
  const authorizer = createAuthorizer();
  let evaluated = 0;
  authorizer.registerRule('trigger_task', {
    evaluate: () => {
      evaluated += 1;
      return 'allow';
    },
  });

  const deny = await authorizer.handle(
    makeExec({ sessionId: undefined }),
    createNext(),
  );
  assert.deepEqual(deny, { kind: 'deny', reason: MISSING_CALLER });
  assert.equal(evaluated, 0, '识别不出会话时不应调用规则');

  for (const sessionId of [null, '', '   ', 1, {}]) {
    const exec = makeExec({ sessionId: undefined });
    if (sessionId !== undefined) {
      exec.agent = { session: { id: sessionId } };
    }
    assert.deepEqual(await authorizer.handle(exec, createNext()), {
      kind: 'deny',
      reason: MISSING_CALLER,
    });
  }

  const next = createNext();
  const unregistered = makeExec({ name: 'other_plugin_tool', sessionId: undefined });
  assert.deepEqual(await authorizer.handle(unregistered, next), { kind: 'allow' });
  assert.equal(next.calls(), 1);
  authorizer.close();
});

// §8-4 / §8-6 内置规则：当前会话 allow，其他会话/全局 ask，文案带 scope。
test('auth §8-4/§8-6: currentSessionTask 按 scope allow/ask，ask 文案带目标作用域', async () => {
  const authorizer = createAuthorizer();
  authorizer.registerRule('trigger_task', currentSessionTask());

  const execFor = (scope) => {
    const args = scope === undefined ? {} : { scope };
    return makeExec({ name: 'trigger_task', args, sessionId: 'session-caller' });
  };

  for (const args of [{}, { scope: undefined }, { scope: '' }, { scope: null }]) {
    assert.deepEqual(await authorizer.handle(makeExec({ name: 'trigger_task', args }), createNext()), {
      kind: 'allow',
    });
  }
  assert.deepEqual(await authorizer.handle(execFor('session-caller'), createNext()), {
    kind: 'allow',
  });

  const other = await authorizer.handle(execFor('session-other'), createNext());
  assert.equal(other.kind, 'ask');
  assert.equal(typeof other.reason, 'string');
  assert.ok(other.reason.length > 0);
  assert.match(other.reason, /session-other/);
  assert.equal(typeof other.displayReason, 'object');
  assert.match(other.displayReason.en, /session-other/);
  assert.match(other.displayReason.zh, /session-other/);

  const global = await authorizer.handle(execFor('global'), createNext());
  assert.equal(global.kind, 'ask');
  assert.match(global.reason, /global/);
  assert.match(global.reason, /全局作用域/);
  assert.match(global.displayReason.en, /global/);
  assert.match(global.displayReason.zh, /全局作用域/);

  authorizer.close();
});

// §8-5 固定规则。
test('auth §8-5: allowAll 永远 allow，askAll 永远 ask 且带 subject', async () => {
  const authorizer = createAuthorizer();
  authorizer.registerRule('trigger_meta', { evaluate: () => 'allow' });
  authorizer.registerRule('trigger_pool', {
    evaluate: () => 'ask',
    reason: () => '访问提示词池需要授权',
    displayReason: () => ({ en: 'prompt pool approval', zh: '提示词池授权' }),
  });

  assert.deepEqual(await authorizer.handle(makeExec({ name: 'trigger_meta' }), createNext()), {
    kind: 'allow',
  });
  const ask = await authorizer.handle(
    makeExec({ name: 'trigger_pool', args: { pool: 'p' } }),
    createNext(),
  );
  assert.deepEqual(ask, {
    kind: 'ask',
    reason: '访问提示词池需要授权',
    displayReason: { en: 'prompt pool approval', zh: '提示词池授权' },
  });
  authorizer.close();
});

// §8-6 ask 决策结构：规则没给文案时用兜底，structure 仍完整。
test('auth §8-6: ask 决策始终有非空 reason 与 en/zh displayReason', async () => {
  const authorizer = createAuthorizer();
  authorizer.registerRule('trigger_ask', { evaluate: () => 'ask' });

  const decision = await authorizer.handle(makeExec({ name: 'trigger_ask' }), createNext());
  assert.equal(decision.kind, 'ask');
  assert.equal(decision.reason, ASK_FALLBACK_REASON);
  assert.deepEqual(decision.displayReason, ASK_FALLBACK_DISPLAY);
  authorizer.close();
});

// §8-7 deny 决策结构；规则文案缺失/非法时用兜底。
test('auth §8-7: deny 决策包含非空 reason，非法文案回退兜底', async () => {
  const authorizer = createAuthorizer();
  authorizer.registerRule('trigger_deny', {
    evaluate: () => 'deny',
    reason: () => '不允许在无会话上下文下操作任务',
  });
  authorizer.registerRule('trigger_deny_fallback', {
    evaluate: () => 'deny',
    reason: () => '   ',
  });
  authorizer.registerRule('trigger_deny_non_string', {
    evaluate: () => 'deny',
    reason: () => 42,
  });

  const explicit = await authorizer.handle(makeExec({ name: 'trigger_deny' }), createNext());
  assert.deepEqual(explicit, {
    kind: 'deny',
    reason: '不允许在无会话上下文下操作任务',
  });
  for (const name of ['trigger_deny_fallback', 'trigger_deny_non_string']) {
    const decision = await authorizer.handle(makeExec({ name }), createNext());
    assert.deepEqual(decision, { kind: 'deny', reason: DENY_FALLBACK });
  }
  authorizer.close();
});

// 非法 displayReason（缺 en/zh、非对象、数组）也回退兜底。
test('auth: displayReason 非法时回退内置 en/zh 文案', async () => {
  const authorizer = createAuthorizer();
  const cases = [
    () => null,
    () => 'en: x',
    () => ({ en: 'only-en' }),
    () => ({ en: '', zh: '中文' }),
    () => ({ en: 'en', zh: 1 }),
    () => [],
  ];
  for (const [index, displayReason] of cases.entries()) {
    const name = `trigger_display_${index}`;
    authorizer.registerRule(name, {
      evaluate: () => 'ask',
      reason: () => '需要授权',
      displayReason,
    });
    const decision = await authorizer.handle(makeExec({ name }), createNext());
    assert.deepEqual(decision.displayReason, ASK_FALLBACK_DISPLAY, `case ${index}`);
  }
  authorizer.close();
});

// displayReason 合法的额外 locale 原样保留（宿主按 locale 取用）。
test('auth: displayReason 保留 en/zh 之外的合法 locale', async () => {
  const authorizer = createAuthorizer();
  authorizer.registerRule('trigger_locale', {
    evaluate: () => 'ask',
    reason: () => '需要授权',
    displayReason: () => ({ en: 'approval', zh: '授权', fr: 'approbation', bad: 1 }),
  });

  const decision = await authorizer.handle(makeExec({ name: 'trigger_locale' }), createNext());
  assert.deepEqual(decision.displayReason, {
    en: 'approval',
    zh: '授权',
    fr: 'approbation',
  });
  authorizer.close();
});

// §8-8 规则抛错 → deny + log error（fail closed）。
test('auth §8-8: evaluate 抛错 → deny 且记录 error，不泄漏参数', async () => {
  const logger = createFakeLogger();
  const authorizer = createAuthorizer({ logger });
  authorizer.registerRule('trigger_task', {
    evaluate: () => {
      throw new Error('规则内部崩了');
    },
  });

  const decision = await authorizer.handle(
    makeExec({ args: { prompt: 'TOP-SECRET-PROMPT' } }),
    createNext(),
  );
  assert.deepEqual(decision, { kind: 'deny', reason: RULE_ERROR });
  const errors = logger.errors();
  assert.equal(errors.length, 1);
  const text = logger.text('error');
  assert.match(text, /trigger_task/);
  assert.match(text, /规则内部崩了/);
  assert.doesNotMatch(text, /TOP-SECRET-PROMPT/);
  authorizer.close();
});

// 未知返回值 / Promise 返回值同样 fail closed。
test('auth §8-8: 规则返回未知值或 Promise → deny 且 log', async () => {
  const logger = createFakeLogger();
  const authorizer = createAuthorizer({ logger });
  authorizer.registerRule('trigger_unknown', { evaluate: () => 'maybe' });
  authorizer.registerRule('trigger_promise', { evaluate: async () => 'allow' });

  for (const name of ['trigger_unknown', 'trigger_promise']) {
    assert.deepEqual(await authorizer.handle(makeExec({ name }), createNext()), {
      kind: 'deny',
      reason: RULE_ERROR,
    });
  }
  assert.equal(logger.errors().length, 2);
  authorizer.close();
});

// reason / displayReason 函数自身抛错时回退兜底文案，且不阻断决策。
test('auth: 文案函数抛错时使用兜底文案', async () => {
  const logger = createFakeLogger();
  const authorizer = createAuthorizer({ logger });
  authorizer.registerRule('trigger_ask', {
    evaluate: () => 'ask',
    reason: () => {
      throw new Error('reason 崩了');
    },
    displayReason: () => {
      throw new Error('displayReason 崩了');
    },
  });

  const ask = await authorizer.handle(makeExec({ name: 'trigger_ask' }), createNext());
  assert.deepEqual(ask, {
    kind: 'ask',
    reason: ASK_FALLBACK_REASON,
    displayReason: ASK_FALLBACK_DISPLAY,
  });

  authorizer.registerRule('trigger_deny', {
    evaluate: () => 'deny',
    reason: () => {
      throw new Error('deny reason 崩了');
    },
  });
  const deny = await authorizer.handle(makeExec({ name: 'trigger_deny' }), createNext());
  assert.deepEqual(deny, { kind: 'deny', reason: DENY_FALLBACK });
  assert.equal(logger.warnings().length, 3);
  authorizer.close();
});

// arguments 不是 plain object 时按 {} 处理。
test('auth: arguments 非 plain object 时规则收到 {}', async () => {
  const authorizer = createAuthorizer();
  let received;
  authorizer.registerRule('trigger_task', {
    evaluate: (context) => {
      received = context;
      return 'allow';
    },
  });

  for (const args of [undefined, null, 'text', 1, ['a'], new Map([['scope', 'global']]), new Date()]) {
    const exec = makeExec({ args: undefined });
    exec.arguments = args;
    assert.deepEqual(await authorizer.handle(exec, createNext()), { kind: 'allow' });
    assert.deepEqual(received.args, {});
    assert.equal(received.callerSessionId, 'session-caller');
  }
  authorizer.close();
});

// 规则收到原始 plain object args 与 callerSessionId。
test('auth: evaluate 收到 { args, callerSessionId }', async () => {
  const authorizer = createAuthorizer();
  let received;
  const args = Object.freeze({ scope: 'session-other', n: 1 });
  authorizer.registerRule('trigger_task', {
    evaluate: (context) => {
      received = context;
      return 'allow';
    },
  });

  await authorizer.handle(makeExec({ args, sessionId: 'session-caller' }), createNext());
  assert.equal(received.args, args);
  assert.deepEqual(Object.keys(received).sort(), ['args', 'callerSessionId']);
  assert.equal(received.callerSessionId, 'session-caller');
  authorizer.close();
});

// next 非函数时防御性 deny。
test('auth: next 非函数时 deny（未注册工具也不放行）', async () => {
  const logger = createFakeLogger();
  const authorizer = createAuthorizer({ logger });
  for (const next of [undefined, null, 1, 'x', {}]) {
    assert.deepEqual(
      await authorizer.handle(makeExec({ name: 'other_plugin_tool' }), next),
      { kind: 'deny', reason: CHAIN },
    );
  }
  assert.equal(logger.errors().length, 5);
  authorizer.close();
});

// §8-9 同名规则重复注册 → 后者生效 + warn。
test('auth §8-9: 同名规则重复注册后者生效并 warn', async () => {
  const logger = createFakeLogger();
  const authorizer = createAuthorizer({ logger });
  authorizer.registerRule('trigger_task', {
    evaluate: () => 'deny',
    reason: () => 'first',
  });
  authorizer.registerRule('trigger_task', {
    evaluate: () => 'deny',
    reason: () => 'second',
  });

  const decision = await authorizer.handle(makeExec(), createNext());
  assert.deepEqual(decision, { kind: 'deny', reason: 'second' });
  assert.equal(logger.warnings().length, 1);
  assert.match(logger.text('warn'), /trigger_task/);
  assert.doesNotMatch(logger.text('warn'), /first|second/);
  authorizer.close();
});

// §8-10 close()：dispose 监听器、清空规则、幂等；之后 handle/registerRule 失效。
test('auth §8-10: close 幂等释放监听器与规则，之后 fail closed', async () => {
  const logger = createFakeLogger();
  const host = createFakeHost();
  const authorizer = createAuthorizer({ onPreExecute: host.onPreExecute, logger });
  const unregister = authorizer.registerRule('trigger_task', {
    evaluate: () => 'allow',
  });
  assert.equal(host.handlers.length, 1);

  authorizer.close();
  assert.equal(host.handlers.length, 0);
  assert.equal(host.disposed.length, 1);
  authorizer.close();
  assert.equal(host.disposed.length, 1, 'close 幂等，不重复 dispose');

  const decision = await authorizer.handle(makeExec(), createNext());
  assert.deepEqual(decision, { kind: 'deny', reason: CLOSED });
  assert.equal(logger.warnings().length, 1);
  assertStoreError(() => authorizer.registerRule('trigger_task', { evaluate: () => 'allow' }), 'invalid-input');
  assert.doesNotThrow(() => unregister(), 'close 后旧注销函数安全');
});

// close 时 disposer 抛错只记日志，不影响关闭语义。
test('auth: close 时 disposer 抛错只记录 error', () => {
  const logger = createFakeLogger();
  const authorizer = createAuthorizer({
    onPreExecute: () => () => {
      throw new Error('dispose 失败');
    },
    logger,
  });
  assert.doesNotThrow(() => authorizer.close());
  assert.equal(logger.errors().length, 1);
  assert.match(logger.text('error'), /dispose 失败/);
  assert.doesNotThrow(() => authorizer.close());
});

// §8-11 与宿主 waterfall 集成：我们只对注册工具下决策，其它返回 next 的结果。
test('auth §8-11: 假 waterfall 中只拦截已注册工具，其它交给下一环', async () => {
  const host = createFakeHost();
  const order = [];
  const authorizer = createAuthorizer({ onPreExecute: host.onPreExecute });
  authorizer.registerRule('trigger_task', { evaluate: () => 'allow' });

  host.onPreExecute(async (exec, next) => {
    order.push(`foreign:${exec.name}`);
    return next();
  });

  assert.deepEqual(await host.run(makeExec({ name: 'trigger_task' })), { kind: 'allow' });
  assert.deepEqual(order, [], '已注册工具由我们短路，不进入下一环');

  const terminal = { kind: 'deny', reason: '宿主兜底' };
  assert.deepEqual(
    await host.run(makeExec({ name: 'other_plugin_tool' }), async () => terminal),
    terminal,
  );
  assert.deepEqual(order, ['foreign:other_plugin_tool']);

  authorizer.close();
  assert.deepEqual(
    await host.run(makeExec({ name: 'trigger_task' }), async () => terminal),
    terminal,
    'close 后监听器已移除',
  );
});

// 多个 authorizer 串在一条 waterfall 上时互不干扰。
test('auth §8-11: 多个 authorizer 串联时各自只处理自己的规则', async () => {
  const host = createFakeHost();
  const first = createAuthorizer({ onPreExecute: host.onPreExecute });
  const second = createAuthorizer({ onPreExecute: host.onPreExecute });
  first.registerRule('trigger_one', { evaluate: () => 'ask', reason: () => 'one' });
  second.registerRule('trigger_two', { evaluate: () => 'deny', reason: () => 'two' });

  assert.deepEqual(await host.run(makeExec({ name: 'trigger_one' })), {
    kind: 'ask',
    reason: 'one',
    displayReason: ASK_FALLBACK_DISPLAY,
  });
  assert.deepEqual(await host.run(makeExec({ name: 'trigger_two' })), {
    kind: 'deny',
    reason: 'two',
  });
  assert.deepEqual(await host.run(makeExec({ name: 'trigger_none' })), { kind: 'allow' });

  first.close();
  second.close();
  assert.equal(host.handlers.length, 0);
});

// §8-12 文案不含敏感内容：只有 sessionId / global。
test('auth §8-12: ask/deny 文案不含 exec.arguments（提示词/变量值）', async () => {
  const host = createFakeHost();
  const authorizer = createAuthorizer({ onPreExecute: host.onPreExecute });
  authorizer.registerRule('trigger_task', currentSessionTask());

  const args = {
    scope: 'session-other',
    prompt: 'TOP-SECRET-PROMPT',
    value: 'TOP-SECRET-VALUE',
  };
  const ask = await host.run(makeExec({ name: 'trigger_task', args }));
  const askText = JSON.stringify(ask);
  assert.equal(ask.kind, 'ask');
  assert.match(askText, /session-other/);
  assert.doesNotMatch(askText, /TOP-SECRET/);

  authorizer.close();
});
