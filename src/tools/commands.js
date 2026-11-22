/**
 * B18 命令投递（《工具层设计》§6）。
 *
 * 写操作统一走 B08 inbox：`post({ opt:'command', command, cb })` 包成 Promise。
 * B16 命令串行执行，因此工具调用天然与分发互斥。
 *
 * `inbox.post` 的同步异常（队列满/已关闭）直接转成 Promise rejection，
 * 保留原始错误码，交由宿主渲染。
 */

import { OPT } from '../contracts/index.js'

/**
 * 投递一条生命周期命令并等待结果。
 *
 * @param {{ post: (message: object) => void }} inbox
 * @param {import('../contracts/index.js').LifecycleCommand} command
 * @returns {Promise<unknown>}
 */
export function postCommand(inbox, command) {
  return new Promise((resolve, reject) => {
    try {
      inbox.post({
        opt: OPT.COMMAND,
        command,
        cb: (error, result) => (error ? reject(error) : resolve(result)),
      })
    } catch (error) {
      // 队列满/已关闭：post 本身失败，cb 不会被调用。
      reject(error)
    }
  })
}
