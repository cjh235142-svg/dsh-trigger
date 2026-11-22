/**
 * B17 auth 内置规则测试：设计文档 §8 的 4–6、12。
 *
 * 规则是纯函数对象，不依赖 authorizer；这里直接调用 evaluate / 文案函数。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  askAll,
  allowAll,
  currentSessionTask,
  parseScope,
} from '../../src/auth/rules.js';

// §5 作用域参数约定。
test('auth rules: parseScope 按可读名解析当前/全局/指定会话', () => {
  assert.deepEqual(parseScope(undefined, 's-caller'), {
    kind: 'current',
    sessionId: 's-caller',
  });
  assert.deepEqual(parseScope({}, 's-caller'), {
    kind: 'current',
    sessionId: 's-caller',
  });
  for (const scope of [undefined, null, '']) {
    assert.deepEqual(parseScope({ scope }, 's-caller'), {
      kind: 'current',
      sessionId: 's-caller',
    });
  }
  assert.deepEqual(parseScope({ scope: 'global' }, 's-caller'), { kind: 'global' });
  assert.deepEqual(parseScope({ scope: 'session-other' }, 's-caller'), {
    kind: 'session',
    sessionId: 'session-other',
  });
  // 非法类型不猜作用域，按最保守的当前会话处理（具体参数校验在 B18/B16）。
  for (const scope of [1, true, {}, []]) {
    assert.deepEqual(parseScope({ scope }, 's-caller'), {
      kind: 'current',
      sessionId: 's-caller',
    });
  }
});

// §8-4 currentSessionTask：缺省/等于 caller allow；其他会话/global ask。
test('auth §8-4: currentSessionTask 对当前会话 allow，其他会话/global ask', () => {
  const rule = currentSessionTask();
  const evaluate = (args, callerSessionId = 's-caller') =>
    rule.evaluate({ args, callerSessionId });

  assert.equal(evaluate({}), 'allow');
  assert.equal(evaluate({ scope: '' }), 'allow');
  assert.equal(evaluate({ scope: 's-caller' }), 'allow');
  assert.equal(evaluate({ scope: 's-other' }), 'ask');
  assert.equal(evaluate({ scope: 'global' }), 'ask');
});

// §8-6 ask 文案带目标 scope，且 en/zh 都完整。
test('auth §8-6: currentSessionTask 的 ask 文案带 sessionId 或 global', () => {
  const rule = currentSessionTask();

  const otherReason = rule.reason({ scope: 's-other' });
  assert.equal(typeof otherReason, 'string');
  assert.ok(otherReason.length > 0);
  assert.match(otherReason, /s-other/);

  const otherDisplay = rule.displayReason({ scope: 's-other' });
  assert.deepEqual(Object.keys(otherDisplay).sort(), ['en', 'zh']);
  assert.match(otherDisplay.en, /s-other/);
  assert.match(otherDisplay.zh, /s-other/);

  const globalReason = rule.reason({ scope: 'global' });
  assert.match(globalReason, /global/);
  assert.match(globalReason, /全局作用域/);
  const globalDisplay = rule.displayReason({ scope: 'global' });
  assert.match(globalDisplay.en, /global/);
  assert.match(globalDisplay.zh, /全局作用域/);
});

// §8-5 askAll：永远 ask，文案带 subject。
test('auth §8-5: askAll 永远 ask，reason 与 en/zh 都带 subject', () => {
  const cases = ['提示词池', '事件池', '安全白名单'];
  for (const subject of cases) {
    const rule = askAll({ subject });
    assert.equal(rule.evaluate({ args: { secret: 'TOP-SECRET' }, callerSessionId: 's' }), 'ask');

    const reason = rule.reason({ secret: 'TOP-SECRET' });
    const display = rule.displayReason({ secret: 'TOP-SECRET' });
    assert.match(reason, new RegExp(subject));
    assert.match(display.en, new RegExp(subject));
    assert.match(display.zh, new RegExp(subject));
    assert.doesNotMatch(JSON.stringify({ reason, display }), /TOP-SECRET/);
  }
});

// subject 缺失/非法时仍有完整非空文案。
test('auth §8-5: askAll 缺少 subject 时使用兜底 subject', () => {
  for (const options of [undefined, {}, { subject: '' }, { subject: 1 }, { subject: null }]) {
    const rule = askAll(options);
    assert.equal(rule.evaluate({ args: {}, callerSessionId: 's' }), 'ask');
    assert.ok(rule.reason({}).length > 0);
    assert.ok(rule.displayReason({}).en.length > 0);
    assert.ok(rule.displayReason({}).zh.length > 0);
  }
});

// §8-5 allowAll：永远 allow，不受参数影响。
test('auth §8-5: allowAll 永远 allow', () => {
  const rule = allowAll();
  assert.equal(rule.evaluate({ args: {}, callerSessionId: 's' }), 'allow');
  assert.equal(rule.evaluate({ args: { scope: 'global' }, callerSessionId: 's' }), 'allow');
  assert.equal(rule.evaluate({ args: { scope: 's-other' }, callerSessionId: 's' }), 'allow');
});

// §8-12 内置 ask 文案只含 scope 标识，不含其他参数。
test('auth §8-12: currentSessionTask 文案不泄漏 args 中的提示词/变量值', () => {
  const rule = currentSessionTask();
  const args = {
    scope: 's-other',
    prompt: 'TOP-SECRET-PROMPT',
    value: 'TOP-SECRET-VALUE',
  };
  const text = JSON.stringify({
    reason: rule.reason(args),
    display: rule.displayReason(args),
  });
  assert.match(text, /s-other/);
  assert.doesNotMatch(text, /TOP-SECRET/);
});
