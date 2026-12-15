/**
 * B14 创建期动作 AST 校验：在 B16 创建/修改任务时拒绝静态可判定的非法动作。
 *
 * 只做"目标/权限/字面量"检查；表达式的类型与函数名由 B01 负责。
 * 纯函数、无副作用；非法一律抛 `StoreError('invalid-input')`。
 */

import { ERROR_CODE, TASK_STATE_VAR_NAMES } from '../contracts/index.js';
import { StoreError } from '../core/errors.js';
import { validateTemplate } from '../expression/template.js';
import { isSpecialFunction } from './functions.js';
import {
  MAX_EVENT_POOL_COUNT,
  normalizeHostEventData,
  normalizeHostEventName,
  validateSendEventTarget,
} from './specials.js';

const READONLY_TASK_NAMES = new Set([
  'taskId',
  'sessionId',
  'taskName',
  'triggerEvent',
  ...TASK_STATE_VAR_NAMES,
]);

const SCOPE_LABEL_RE = /^[A-Za-z0-9_][0-9A-Za-z_.-]*$/;
const NAME_RE = /^[A-Za-z_][0-9A-Za-z._]*$/;

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message);
}

/**
 * @param {unknown} name
 * @returns {boolean}
 */
function isValidName(name) {
  return (
    typeof name === 'string'
    && NAME_RE.test(name)
    && !name.endsWith('.')
    && !name.includes('..')
  );
}

/**
 * @param {unknown} program
 * @returns {boolean}
 */
function isProgram(program) {
  return (
    program !== null
    && typeof program === 'object'
    && !Array.isArray(program)
    && program.type === 'program'
    && program.mode === 'action'
    && Array.isArray(program.statements)
  );
}

/**
 * @param {{ sessionId: string | null, taskStorage?: object }} state
 * @param {unknown} name
 * @returns {void}
 */
function validateAssignName(state, name) {
  if (typeof name !== 'string' || name.length === 0) {
    throw invalidInput('赋值目标必须是非空变量名');
  }

  const slash = name.indexOf('/');
  if (slash === -1) {
    if (READONLY_TASK_NAMES.has(name)) {
      throw invalidInput(`任务作用域变量只读，禁止写入: ${name}`);
    }
    if (name.startsWith('time.')) {
      throw invalidInput(`sys 时间变量只读，禁止写入: ${name}`);
    }
    if (!isValidName(name)) {
      throw invalidInput(`非法变量名: ${name}`);
    }
    if (state.taskStorage !== undefined) {
      state.taskStorage.getVarFullNameWr(state.sessionId, null, name);
    }
    return;
  }

  const prefix = name.slice(0, slash);
  const rest = name.slice(slash + 1);
  if (prefix === 'sys') {
    throw invalidInput(`sys/ 作用域只读，禁止写入: ${name}`);
  }
  if (state.taskStorage !== undefined) {
    state.taskStorage.getVarFullNameWr(state.sessionId, null, name);
    return;
  }

  if (!SCOPE_LABEL_RE.test(prefix) || !isValidName(rest)) {
    throw invalidInput(`非法变量名: ${name}`);
  }
  if (prefix === 'global') {
    if (state.sessionId !== null) {
      throw invalidInput(`会话任务不能写全局变量: ${name}`);
    }
    return;
  }
  if (state.sessionId !== null && prefix !== state.sessionId) {
    throw invalidInput(`会话任务不能写其他会话的变量: ${name}`);
  }
}

/**
 * @param {{ sessionId: string | null }} state
 * @param {object} node
 * @returns {void}
 */
function validateCall(state, node) {
  const name = /** @type {{ name: string, args: object[] }} */ (node).name;
  if (!isSpecialFunction(name)) {
    return;
  }

  const args = Array.isArray(/** @type {any} */ (node).args) ? /** @type {any} */ (node).args : [];

  switch (name) {
    case 'sendEvent': {
      const first = args[0];
      if (first !== undefined && first !== null && first.type === 'literal') {
        validateSendEventTarget(state.sessionId, first.value);
      }
      return;
    }

    case 'sendHostEvent': {
      const first = args[0];
      if (first !== undefined && first !== null && first.type === 'literal') {
        if (typeof first.value !== 'string') {
          throw invalidInput('sendHostEvent: name 必须是字符串字面量');
        }
        normalizeHostEventName(first.value);
      }
      const second = args[1];
      if (second !== undefined && second !== null && second.type === 'literal') {
        normalizeHostEventData(second.value, true);
      }
      return;
    }

    case 'sentEventPool': {
      const [nameArg, countArg] = args;
      if (nameArg !== undefined && nameArg !== null && nameArg.type === 'literal') {
        if (typeof nameArg.value !== 'string' || nameArg.value.length === 0) {
          throw invalidInput('sentEventPool: 池名必须是非空字符串字面量');
        }
      }
      if (countArg !== undefined && countArg !== null && countArg.type === 'literal') {
        const value = countArg.value;
        if (
          typeof value !== 'number'
          || !Number.isInteger(value)
          || value < 1
          || value > MAX_EVENT_POOL_COUNT
        ) {
          throw invalidInput(`sentEventPool: count 字面量必须是 1..${MAX_EVENT_POOL_COUNT} 的整数`);
        }
      }
      return;
    }

    case 'sendPrompt': {
      if (state.sessionId === null) {
        throw invalidInput('全局任务不能使用 sendPrompt');
      }
      const first = args[0];
      if (first !== undefined && first !== null && first.type === 'literal'
        && typeof first.value !== 'string') {
        throw invalidInput('sendPrompt: 模板必须是字符串字面量');
      }
      // 字面量模板在创建期做语法校验；非字面量（变量/池函数）只能运行期渲染。
      if (first !== undefined && first !== null && first.type === 'literal'
        && typeof first.value === 'string') {
        try {
          validateTemplate(first.value);
        } catch (error) {
          throw invalidInput(
            `sendPrompt: 模板解析失败（${/** @type {Error} */ (error).message}）`,
          );
        }
      }
      return;
    }

    default:
      return;
  }
}

/**
 * @param {{ sessionId: string | null, taskStorage?: object }} state
 * @param {unknown} node
 * @returns {void}
 */
function visit(state, node) {
  if (node === null || typeof node !== 'object') {
    return;
  }
  const typed = /** @type {Record<string, any>} */ (node);

  switch (typed.type) {
    case 'assign':
      validateAssignName(state, typed.name);
      visit(state, typed.expression);
      return;

    case 'call':
      validateCall(state, typed);
      for (const argument of typed.args ?? []) {
        visit(state, argument);
      }
      return;

    case 'binary':
      visit(state, typed.left);
      visit(state, typed.right);
      return;

    case 'unary':
      visit(state, typed.argument);
      return;

    default:
      return;
  }
}

/**
 * 遍历动作 AST，拒绝静态可判定的非法目标/权限/字面量。
 *
 * @param {object} program B01 `compile(source, { mode: 'action' })` 的产物
 * @param {{ sessionId: string | null, taskStorage?: object }} options
 *   `sessionId` 为 null 表示全局任务；可选 `taskStorage` 用于委托 B09 的写权限判定
 * @returns {void}
 */
export function validateActionAst(program, options = {}) {
  if (!isProgram(program)) {
    throw invalidInput('validateActionAst: program 必须是 compile() 产物');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw invalidInput('validateActionAst: options 必须是对象');
  }

  const { sessionId, taskStorage } = /** @type {Record<string, any>} */ (options);
  if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
    throw invalidInput('validateActionAst: sessionId 必须是 null 或非空字符串');
  }
  if (
    taskStorage !== undefined
    && (taskStorage === null
      || typeof taskStorage !== 'object'
      || typeof taskStorage.getVarFullNameWr !== 'function')
  ) {
    throw invalidInput('validateActionAst: taskStorage.getVarFullNameWr 必须是函数');
  }

  const state = { sessionId, taskStorage };
  for (const statement of program.statements) {
    visit(state, statement);
  }
}
