import test from 'node:test';
import assert from 'node:assert/strict';

import { compile } from '../../src/expression/index.js';
import { StoreError } from '../../src/core/errors.js';
import { validateActionAst } from '../../src/action-exec/validate.js';
import { SPECIAL_FUNCTIONS, isSpecialFunction } from '../../src/action-exec/functions.js';
import { assertInvalidInput } from './helpers.mjs';

function validate(source, options = { sessionId: 'sess-1' }) {
  return validateActionAst(compile(source, { mode: 'action' }), options);
}

test('SPECIAL_FUNCTIONS 名单与判定', () => {
  assert.deepEqual(
    [...SPECIAL_FUNCTIONS].sort(),
    ['readKey', 'sendEvent', 'sendHostEvent', 'sendPrompt', 'sentEventPool', 'storeKey'],
  );
  assert.equal(isSpecialFunction('sendEvent'), true);
  assert.equal(isSpecialFunction('sendHostEvent'), true);
  assert.equal(isSpecialFunction('promptPool'), false);
  assert.equal(isSpecialFunction('unknownFn'), false);
});

test('validateActionAst：合法动作通过（会话任务）', () => {
  assert.doesNotThrow(() =>
    validate(
      'x = 1; y = x; sendEvent("evt"); sendPrompt("hi"); '
      + 'sentEventPool("p", 2); promptPool("q"); len("abc") > 0',
    ));
});

test('validateActionAst：sendPrompt 字面量模板创建期解析（E2E D-04）', () => {
  // 结构化模板语法错误在创建期即报，而不是等运行期执行记录里才出现 error。
  assertInvalidInput(() => validate('sendPrompt("{{ 1 + }}")'))
  assertInvalidInput(() => validate('sendPrompt("前缀 {{ a b }} 后缀")'))
  assertInvalidInput(() => validate('sendPrompt("{{ unterminated")'))
  assert.doesNotThrow(() => validate('sendPrompt("hi {{ x + 1 }}")'))
  // 非字面量（变量/池函数）无法静态解析，保持运行期渲染。
  assert.doesNotThrow(() => validate('sendPrompt(promptPool("p"))'))
})

test('validateActionAst：全局任务合法动作通过（写 global/与 <sid>/）', () => {
  assert.doesNotThrow(() =>
    validate('x = 1; ${global/g} = 2; ${sess-2/v} = 3; sendEvent("sess-2/evt")', {
      sessionId: null,
    }));
});

test('validateActionAst：裸名命中只读任务作用域/time.* → invalid-input', () => {
  const readonly = [
    'taskId',
    'sessionId',
    'taskName',
    'triggerEvent',
    'executedToday',
    'executedTotal',
    'lastActionTime',
    'time.hour',
    'time.isWorkday',
    'time.whatever',
  ];
  for (const name of readonly) {
    assertInvalidInput(() => validate(`${name} = 1`), name);
    assertInvalidInput(() => validate(`\${${name}} = 1`), name);
  }
});

test('validateActionAst：点分名不保留命名空间（触发期 vars 命中才只读，属运行期判定）', () => {
  // 创建期不知道触发期 vars，因此点分名按普通变量名放行。
  assert.doesNotThrow(() => validate('probe.ok = 1'));
  assert.doesNotThrow(() => validate('a.b = 1'));
  assert.doesNotThrow(() => validate('probe.ok = 1', { sessionId: null }));
});

test('validateActionAst：前缀赋值权限矩阵', () => {
  // 会话任务：自己会话可写，global/他人会话/sys 拒绝
  assert.doesNotThrow(() => validate('${sess-1/v} = 1'));
  assertInvalidInput(() => validate('${global/v} = 1'));
  assertInvalidInput(() => validate('${sess-2/v} = 1'));
  assertInvalidInput(() => validate('${sys/v} = 1'));

  // 全局任务：global/与任意 <sid>/ 可写，sys 拒绝
  assert.doesNotThrow(() => validate('${global/v} = 1', { sessionId: null }));
  assert.doesNotThrow(() => validate('${sess-2/v} = 1', { sessionId: null }));
  assertInvalidInput(() => validate('${sys/v} = 1', { sessionId: null }));

  // 非法名字
  assertInvalidInput(() => validate('${global/} = 1', { sessionId: null }));
  assertInvalidInput(() => validate('${bad prefix/x} = 1', { sessionId: null }));
});

test('validateActionAst：sendEvent 字面量参数做发送权限校验', () => {
  // 会话任务
  assert.doesNotThrow(() => validate('sendEvent("evt")'));
  assert.doesNotThrow(() => validate('sendEvent("sess-1/evt")'));
  assertInvalidInput(() => validate('sendEvent("global/evt")'));
  assertInvalidInput(() => validate('sendEvent("sess-2/evt")'));
  assertInvalidInput(() => validate('sendEvent("sys/evt")'));

  // 全局任务
  assert.doesNotThrow(() => validate('sendEvent("evt")', { sessionId: null }));
  assert.doesNotThrow(() => validate('sendEvent("global/evt")', { sessionId: null }));
  assert.doesNotThrow(() => validate('sendEvent("sess-2/evt")', { sessionId: null }));
  assertInvalidInput(() => validate('sendEvent("sys/evt")', { sessionId: null }));

  // 非字面量参数允许（运行期再校验）
  assert.doesNotThrow(() => validate('sendEvent(evtName)'));
  assert.doesNotThrow(() => validate('sendEvent("prefix" + suffix)'));
});

test('validateActionAst：sendEvent 字面量类型/空名拒绝', () => {
  assertInvalidInput(() => validate('sendEvent("")'));
  assertInvalidInput(() => validate('sendEvent(None)'));
  assertInvalidInput(() => validate('sendEvent(123)'));
  assertInvalidInput(() => validate('sendEvent(true)'));
});

test('validateActionAst：sentEventPool 字面量 name/count 校验', () => {
  assert.doesNotThrow(() => validate('sentEventPool("p")'));
  assert.doesNotThrow(() => validate('sentEventPool("p", 100)'));
  assert.doesNotThrow(() => validate('sentEventPool("p", n)'));

  assertInvalidInput(() => validate('sentEventPool("")'));
  assertInvalidInput(() => validate('sentEventPool(123)'));
  assertInvalidInput(() => validate('sentEventPool("p", 0)'));
  assertInvalidInput(() => validate('sentEventPool("p", 101)'));
  assertInvalidInput(() => validate('sentEventPool("p", 1.5)'));
  assertInvalidInput(() => validate('sentEventPool("p", "2")'));
  assertInvalidInput(() => validate('sentEventPool("p", true)'));
});

test('validateActionAst：全局任务出现 sendPrompt 拒绝；字面量模板必须是字符串', () => {
  assert.doesNotThrow(() => validate('sendPrompt("hi")'));
  assertInvalidInput(() => validate('sendPrompt("hi")', { sessionId: null }));
  assertInvalidInput(() => validate('sendPrompt(template)', { sessionId: null }));
  assertInvalidInput(() => validate('sendPrompt(123)'));
  assertInvalidInput(() => validate('sendPrompt(None)'));
});

test('validateActionAst：遍历嵌套表达式中的调用与赋值右值', () => {
  assertInvalidInput(() => validate('x = 1 + len(sendEvent("sys/x"))'));
  assertInvalidInput(() => validate('sendEvent("evt") && sendEvent("global/x")'));

  const taskStorage = {
    getVarFullNameWr(sessionId, taskId, name) {
      if (name === 'global/x') {
        throw new StoreError('invalid-input', '越权');
      }
      return `${sessionId === null ? 'global' : sessionId}/${name}`;
    },
  };
  assertInvalidInput(() => validate('${global/x} = 1', { sessionId: 'sess-1', taskStorage }));
  assert.doesNotThrow(() => validate('v = 1', { sessionId: 'sess-1', taskStorage }));
});

test('validateActionAst：未知函数名不在本校验范围（由 B01 函数表负责）', () => {
  assert.doesNotThrow(() => validate('unknownFn("x")'));
});

test('validateActionAst：非法 program / sessionId 抛 invalid-input', () => {
  assertInvalidInput(() => validateActionAst(null, { sessionId: 'sess-1' }));
  assertInvalidInput(() => validateActionAst({}, { sessionId: 'sess-1' }));
  assertInvalidInput(() => validateActionAst({ type: 'program', mode: 'action', statements: [] }, {}));
});

test('B14 validateAst: 一元/嵌套调用节点也会遍历；filter 程序被拒绝', () => {
  assert.throws(
    () =>
      validateActionAst(compile('x = -sendEvent("sys/x")', { mode: 'action' }), {
        sessionId: 'sess-1',
      }),
    (error) => error?.name === 'StoreError' && error.code === 'invalid-input',
  );
  assert.throws(
    () =>
      validateActionAst(compile('x > 1', { mode: 'filter' }), {
        sessionId: 'sess-1',
      }),
    (error) => error?.name === 'StoreError' && error.code === 'invalid-input',
  );
});
