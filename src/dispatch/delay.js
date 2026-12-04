/**
 * B15 delay 槽：排期延时唤醒、构造唤醒消息、取消。
 *
 * delay 槽归 B15 独占；触发器子类不碰 `(taskId, 'delay')`。
 */

import { OPT, SLOT } from '../contracts/index.js'

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 排一次延时唤醒；`timer.insert` 的错误交给调用方（runTask 记 error）。
 *
 * 唤醒消息是一次新的分发：快照用唤醒时刻，`isSingleTask` 从原触发透传，
 * 原触发的 `vars` 一并透传（探针任务在唤醒复查/动作里仍可读 `probe.*` / `lastProbe.*`），
 * 任务在延时期间被改/删时由入口的版本校验丢弃。
 *
 * 唤醒投递失败只 log：一次性任务可能滞留且没有后续触发（B16 恢复策略负责）。
 *
 * @param {{
 *   timer: import('../contracts/index.js').Timer,
 *   clock: import('../contracts/index.js').Clock,
 *   sendTrigger: (message: import('../contracts/index.js').TriggerMessage) => void,
 *   logger: import('../contracts/index.js').Logger,
 * }} deps
 * @param {import('../contracts/index.js').Task} task
 * @param {{
 *   delayMs: number,
 *   isSingleTask: boolean,
 *   vars?: ReadonlyMap<string, import('../contracts/index.js').VarValue> | null,
 * }} options
 * @returns {void}
 */
export function scheduleDelayWake(deps, task, { delayMs, isSingleTask, vars = null }) {
  const { timer, clock, sendTrigger, logger } = deps
  const at = clock.now() + delayMs

  timer.insert(task.taskId, SLOT.DELAY, at, () => {
    try {
      sendTrigger({
        opt: OPT.TRIGGER,
        taskId: task.taskId,
        sessionId: task.sessionId,
        taskVersion: task.version,
        triggerUtcTime: clock.now(),
        isSingleTask,
        isDelayWake: true,
        ...(vars ? { vars } : {}),
      })
    } catch (error) {
      // 保留日志：一次性任务可能滞留、无后续触发（恢复策略归 B16）。
      logger.error(
        `dispatch: 延时唤醒消息投递失败（taskId=${task.taskId}，${errorMessage(error)}）`,
      )
    }
  })
}

/**
 * 取消 delay 槽：只有存在才 delete；timer 抛错只 log。
 *
 * @param {{
 *   timer: import('../contracts/index.js').Timer,
 *   logger: import('../contracts/index.js').Logger,
 * }} deps
 * @param {string} taskId
 * @returns {void}
 */
export function cancelDelay(deps, taskId) {
  const { timer, logger } = deps
  try {
    if (timer.hasTask(taskId, SLOT.DELAY)) {
      timer.delete(taskId, SLOT.DELAY)
    }
  } catch (error) {
    logger.error(`dispatch: 取消 delay 槽失败（taskId=${taskId}，${errorMessage(error)}）`)
  }
}
