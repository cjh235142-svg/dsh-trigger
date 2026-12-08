/**
 * B20 鉴权代理（P2 §3.3 / §4.2 / D-P2-5）。
 *
 * 所有 Remote 方法（读/写）先经 B17 `authorizer.evaluateAction` 决策：
 * - `allow` → 继续；
 * - `ask` → 无 `confirmed:true` 时抛 `trigger/confirm-required`（details 带 action）；
 *   `confirmed === true` 且 action 在可确认集合内 → 放行；
 * - `deny` → 抛 `trigger/forbidden`（confirmed 不能越过 deny）。
 *
 * `confirmed` 只是 owner 的 UI 确认语义，**不是安全边界**；B16/B07/B03 的业务校验
 * 仍是最终防线。非 owner 在进入方法前已被宿主 Gateway 拒绝（P2 §1.4）。
 */

import { StoreError } from '../core/errors.js'
import { REMOTE_ERROR } from './errors.js'
import { isConfirmableAction } from './action-rules.js'

/** ask 兜底文案（规则未给 reason 时）。 */
const ASK_FALLBACK_REASON = 'dsh-trigger-task 需要用户确认本次操作'
/** deny 兜底文案。 */
const DENY_FALLBACK_REASON = 'dsh-trigger-task 授权规则拒绝本次操作'

/**
 * 创建鉴权代理。
 *
 * @param {{
 *   authorizer: { evaluateAction: (request: object) => import('../contracts/index.js').ActionAuthDecision },
 *   createRemoteError: (code: string, message: string, details?: object) => Error,
 * }} options
 * @returns {(request: { action: string, scope: object, callerSessionId?: string | null, confirmed?: unknown }) => void}
 */
export function createAuthz(options = {}) {
  const { authorizer, createRemoteError } = options
  if (
    authorizer === null
    || typeof authorizer !== 'object'
    || typeof authorizer.evaluateAction !== 'function'
  ) {
    throw new StoreError('invalid-input', 'createAuthz: authorizer.evaluateAction 必须是函数')
  }
  if (typeof createRemoteError !== 'function') {
    throw new StoreError('invalid-input', 'createAuthz: createRemoteError 必须是函数')
  }

  /**
   * 计算一次动作授权；不通过直接抛 RemoteError。
   *
   * @param {{ action: string, scope: { kind: 'session' | 'global', sessionId: string | null }, callerSessionId?: string | null, confirmed?: unknown }} request
   * @returns {void}
   */
  return function authorize(request) {
    const { action, scope, callerSessionId = null, confirmed } = request

    let decision
    try {
      decision = authorizer.evaluateAction({ action, scope, callerSessionId })
    } catch {
      // evaluateAction 契约上不抛错；防御性兜底仍 fail closed。
      throw createRemoteError(REMOTE_ERROR.FORBIDDEN, DENY_FALLBACK_REASON, { action })
    }

    if (decision !== null && typeof decision === 'object' && decision.kind === 'allow') {
      return
    }

    if (decision !== null && typeof decision === 'object' && decision.kind === 'ask') {
      // confirmed 只对"可确认动作"生效；非法/不可确认时忽略，仍要求确认。
      if (confirmed === true && isConfirmableAction(action)) {
        return
      }
      const reason =
        typeof decision.reason === 'string' && decision.reason.trim() !== ''
          ? decision.reason
          : ASK_FALLBACK_REASON
      throw createRemoteError(REMOTE_ERROR.CONFIRM_REQUIRED, reason, { action })
    }

    const reason =
      decision !== null
      && typeof decision === 'object'
      && typeof decision.reason === 'string'
      && decision.reason.trim() !== ''
        ? decision.reason
        : DENY_FALLBACK_REASON
    throw createRemoteError(REMOTE_ERROR.FORBIDDEN, reason, { action })
  }
}
