/**
 * B16 微事件中心（P1 §7.1）：进程内变更事件，供 B19 汇总成 `trigger/changed`。
 *
 * 契约：永远不向 emit 调用方抛错；监听器异常只 log 并继续；
 * 对外传冻结浅拷贝，避免监听器改动影响其它订阅者。
 */

import { ERROR_CODE } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError(ERROR_CODE.INVALID_INPUT, message)
}

/**
 * 创建变更事件总线。
 *
 * @param {{ logger?: import('../contracts/index.js').Logger }} [options]
 * @returns {{
 *   on: (listener: (change: import('../contracts/index.js').ChangeEvent) => void) => () => void,
 *   emit: (change: object) => void,
 *   close: () => void,
 *   readonly listenerCount: number,
 * }}
 */
export function createChangeBus(options = {}) {
  const logger =
    options !== null && typeof options === 'object' ? options.logger : undefined

  /** @type {Set<(change: import('../contracts/index.js').ChangeEvent) => void>} */
  const listeners = new Set()
  let closed = false

  /** @param {unknown} error @param {string} message */
  function warnSafely(error, message) {
    try {
      if (logger !== undefined && logger !== null && typeof logger.warn === 'function') {
        logger.warn(message, error)
      }
    } catch {
      // 日志实现自身异常不能破坏 emit 的 no-throw 契约。
    }
  }

  /**
   * 订阅变更事件；返回幂等退订函数。
   *
   * @param {unknown} listener
   * @returns {() => void}
   */
  function on(listener) {
    if (typeof listener !== 'function') {
      throw invalidInput('onChanged: listener 必须是函数')
    }
    if (closed) {
      return () => {}
    }
    // Set 里的元素就是 listener；退订按引用删除。
    listeners.add(listener)
    let active = true
    return () => {
      if (!active) {
        return
      }
      active = false
      listeners.delete(listener)
    }
  }

  /**
   * 广播一次变更；忽略非对象；永不抛错。
   *
   * @param {unknown} change
   * @returns {void}
   */
  function emit(change) {
    if (closed) {
      return
    }
    if (change === null || typeof change !== 'object' || Array.isArray(change)) {
      return
    }

    const payload = Object.freeze({ .../** @type {Record<string, unknown>} */ (change) })
    for (const listener of [...listeners]) {
      try {
        listener(payload)
      } catch (error) {
        warnSafely(error, 'lifecycle: onChanged 监听器抛错（已隔离）')
      }
    }
  }

  /** 清空监听器；幂等。 */
  function close() {
    if (closed) {
      return
    }
    closed = true
    listeners.clear()
  }

  return {
    on,
    emit,
    close,
    get listenerCount() {
      return listeners.size
    },
  }
}
