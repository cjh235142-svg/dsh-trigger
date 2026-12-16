/**
 * B20 内置动作级授权规则（《P2 §3.3》矩阵）。
 *
 * 只生成 allow/ask 决策与 reason 文案；不做任何业务判断，也不读写任务/变量/池。
 * 文案只带 scope 标识（global 或 sessionId），不包含任务名、提示词、变量值。
 *
 * 矩阵（P2 §3.3）：
 * - task.create / task.run / 全部 *.read：总是 allow；
 * - task.update / task.toggle / variable.write：仅"本会话"allow，否则 ask；
 * - task.delete / pool.write / security.write / record.clear：从不 allow，总是 ask。
 *
 * `ask` 只是 UI 确认语义（owner 可信），不是安全边界；真正的业务校验仍在 B16/B07/B03。
 */

import { StoreError } from '../core/errors.js'

/** 动作名常量（B20 service 与规则表共用，避免字符串漂移）。 */
export const ACTION = Object.freeze({
  TASK_READ: 'task.read',
  TASK_CREATE: 'task.create',
  TASK_UPDATE: 'task.update',
  TASK_DELETE: 'task.delete',
  TASK_TOGGLE: 'task.toggle',
  TASK_RUN: 'task.run',
  RECORD_READ: 'record.read',
  RECORD_CLEAR: 'record.clear',
  VARIABLE_READ: 'variable.read',
  VARIABLE_WRITE: 'variable.write',
  KV_READ: 'kv.read',
  KV_WRITE: 'kv.write',
  POOL_READ: 'pool.read',
  POOL_WRITE: 'pool.write',
  SECURITY_READ: 'security.read',
  SECURITY_WRITE: 'security.write',
  RUNTIME_READ: 'runtime.read',
})

/**
 * 可能返回 `ask` 的动作 = 客户端可带 `confirmed:true` 重试的集合。
 *
 * confirmed 只能绕过 ask，不能绕过 deny / 参数校验 / 业务校验。
 */
export const CONFIRMABLE_ACTIONS = Object.freeze([
  ACTION.TASK_UPDATE,
  ACTION.TASK_TOGGLE,
  ACTION.TASK_DELETE,
  ACTION.VARIABLE_WRITE,
  ACTION.KV_WRITE,
  ACTION.POOL_WRITE,
  ACTION.SECURITY_WRITE,
  ACTION.RECORD_CLEAR,
])

/**
 * `true` = 该动作允许 owner 用 `confirmed:true` 确认；B20 authz 使用。
 *
 * @param {unknown} action
 * @returns {boolean}
 */
export function isConfirmableAction(action) {
  return typeof action === 'string' && CONFIRMABLE_ACTIONS.includes(action)
}

/**
 * 作用域文案（只含标识，不含业务内容）。
 *
 * @param {{ kind: 'session' | 'global', sessionId: string | null }} scope
 * @returns {string}
 */
function scopeLabel(scope) {
  return scope.kind === 'global' ? 'global' : scope.sessionId
}

/**
 * 总是放行（只读动作、create/run）。
 *
 * @returns {import('../contracts/index.js').ActionAuthRule}
 */
function allowRule() {
  return { evaluate: () => 'allow' }
}

/**
 * 总是 ask：删除 / 池写 / 安全写 / 记录清理。
 *
 * @param {string} subject 资源名（中文，用于文案）
 * @returns {import('../contracts/index.js').ActionAuthRule}
 */
function askRule(subject) {
  return {
    evaluate: () => 'ask',
    reason: (context) =>
      `dsh-trigger-task 需要用户确认：${subject}（scope=${scopeLabel(context.scope)}）`,
  }
}

/**
 * 仅"本会话"allow：scope 是 session 且（调用方未知或与 scope 一致）→ allow；否则 ask。
 *
 * callerSessionId 只服务 UX（当前会话的操作不弹确认），不参与安全判断（owner 可信）。
 *
 * @param {string} subject
 * @returns {import('../contracts/index.js').ActionAuthRule}
 */
function currentSessionRule(subject) {
  return {
    evaluate(context) {
      if (context.scope.kind !== 'session') {
        return 'ask'
      }
      if (context.callerSessionId === null) {
        return 'allow'
      }
      return context.callerSessionId === context.scope.sessionId ? 'allow' : 'ask'
    },
    reason: (context) =>
      `dsh-trigger-task 需要用户确认：${subject}（scope=${scopeLabel(context.scope)}）`,
  }
}

/** 内置动作规则表（冻结；B20 创建时注册，测试可直接查矩阵）。 */
export const ACTION_RULES = Object.freeze({
  [ACTION.TASK_READ]: allowRule(),
  [ACTION.TASK_CREATE]: allowRule(),
  [ACTION.TASK_UPDATE]: currentSessionRule('修改任务'),
  [ACTION.TASK_DELETE]: askRule('删除任务'),
  [ACTION.TASK_TOGGLE]: currentSessionRule('启停任务'),
  [ACTION.TASK_RUN]: allowRule(),
  [ACTION.RECORD_READ]: allowRule(),
  [ACTION.RECORD_CLEAR]: askRule('清理执行记录'),
  [ACTION.VARIABLE_READ]: allowRule(),
  [ACTION.VARIABLE_WRITE]: currentSessionRule('修改变量'),
  [ACTION.KV_READ]: allowRule(),
  [ACTION.KV_WRITE]: currentSessionRule('修改键值'),
  [ACTION.POOL_READ]: allowRule(),
  [ACTION.POOL_WRITE]: askRule('修改提示词池/事件池'),
  [ACTION.SECURITY_READ]: allowRule(),
  [ACTION.SECURITY_WRITE]: askRule('修改安全白名单'),
  [ACTION.RUNTIME_READ]: allowRule(),
})

/** 内置动作名（注册顺序稳定）。 */
export const ACTION_NAMES = Object.freeze(Object.keys(ACTION_RULES))

/**
 * 把内置动作规则注册到 B17 authorizer。
 *
 * @param {{ registerActionRule: (action: string, rule: object) => () => void }} authorizer
 * @returns {() => void} 幂等注销函数：注销全部内置规则
 */
export function registerActionRules(authorizer) {
  if (
    authorizer === null
    || typeof authorizer !== 'object'
    || typeof authorizer.registerActionRule !== 'function'
  ) {
    throw new StoreError(
      'invalid-input',
      'registerActionRules: authorizer.registerActionRule 必须是函数',
    )
  }
  /** @type {(() => void)[]} */
  const disposers = []
  for (const action of ACTION_NAMES) {
    disposers.push(authorizer.registerActionRule(action, ACTION_RULES[action]))
  }
  let active = true
  return () => {
    if (!active) {
      return
    }
    active = false
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // 注销失败不影响关闭流程（authorizer.close 后规则本就清空）。
      }
    }
  }
}
