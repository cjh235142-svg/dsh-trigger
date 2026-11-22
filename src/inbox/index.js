/**
 * B08 inbox：串行消息队列 + opt→handler 分发表。
 *
 * 边界（见 消息队列设计.md）：
 * - 全局单队列、全局 FIFO：任一时刻至多一个 handler 在执行；
 * - post 同步入队、异步消费：定时器回调里调用不引入 await；
 * - 错误隔离：单条消息失败（抛错/reject/未知 opt/cb 抛错）只影响该消息；
 * - 结果通过消息自带的 cb(error, result) 回传，B08 不解释返回值；
 * - close() 拒绝新消息、drain 已入队消息，幂等；flush() 等待队列排空；
 * - 有界背压：默认 1000 条，满即拒绝（0 表示不限制）；
 * - 不校验业务字段（taskId/config/taskVersion 由注册的 handler 负责）。
 */

import { isOpt, OPT } from '../contracts/index.js';
import { InboxError } from './errors.js';

const NOOP = () => {};

const DEFAULT_MAX_QUEUE_SIZE = 1000;

const NOOP_LOGGER = Object.freeze({
  debug: NOOP,
  info: NOOP,
  warn: NOOP,
  error: NOOP,
});

/**
 * 规范化注入的 logger：缺失方法退化为 no-op，logger 本身非法则 invalid-input。
 *
 * @param {unknown} logger
 * @returns {import('../contracts/index.js').Logger}
 */
function resolveLogger(logger) {
  if (logger === undefined || logger === null) {
    return NOOP_LOGGER;
  }
  if (typeof logger !== 'object' || Array.isArray(logger)) {
    throw new InboxError('invalid-input', 'createInbox: logger 必须是对象或省略');
  }
  const pick = (level) =>
    typeof logger[level] === 'function' ? logger[level].bind(logger) : NOOP;
  return Object.freeze({
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  });
}

/**
 * 校验并规范化 maxQueueSize：非负整数，缺省 1000，0 表示不限制。
 *
 * @param {unknown} value
 * @returns {number}
 */
function resolveMaxQueueSize(value) {
  if (value === undefined) {
    return DEFAULT_MAX_QUEUE_SIZE;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || !Number.isFinite(value)) {
    throw new InboxError('invalid-input', 'createInbox: maxQueueSize 必须是非负整数');
  }
  return value;
}

/**
 * plain object：字面量或 Object.create(null)；数组/类实例/Map 等一律不算。
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * 串行消息队列。
 *
 * 队列与 pump 的关系：post 只入队，必要时同步启动唯一 pump；
 * pump 先让出一次微任务再开始取消息，这样同一 tick 内的多次 post 会先全部入队
 * （size() 与「队列满」的语义因此与设计 §6/§9-10 一致），
 * 且 post 不会同步执行 handler 业务代码。
 */
class Inbox {
  /** @type {Array<import('../contracts/index.js').TriggerMessage>} 待处理消息（不含正在执行的） */
  #queue = [];
  /**
   * 队头下标。出队用 `#queue[#head++]` 而不是 `Array.shift()`：
   * 后者每次 O(n) 搬移，`maxQueueSize=0`（不限）时大队列 drain 会退化成 O(n²)。
   * 队列排空后整体清空并把 head 归零。
   */
  #head = 0;
  /** @type {Map<import('../contracts/index.js').Opt, import('../contracts/index.js').InboxHandler>} */
  #handlers = new Map();
  /** 是否有 pump 在跑；保证任意时刻至多一个 pump。 */
  #running = false;
  #closed = false;
  /** 0 表示不限制。 */
  #maxQueueSize;
  /** @type {Promise<void> | null} close() 返回的稳定 Promise。 */
  #pendingClose = null;
  /** @type {Array<() => void>} flush()/close() 的等待者，队列排空时统一 resolve。 */
  #idleWaiters = [];
  /** @type {import('../contracts/index.js').Logger} */
  #logger;

  /**
   * @param {object} options
   * @param {import('../contracts/index.js').Logger} options.logger 已规范化的 logger
   * @param {number} options.maxQueueSize 已校验的上限
   */
  constructor({ logger, maxQueueSize }) {
    this.#logger = logger;
    this.#maxQueueSize = maxQueueSize;
  }

  /** 待处理消息数（不含正在执行的）。 */
  #pending() {
    return this.#queue.length - this.#head;
  }

  /**
   * 同步入队。只对入队失败（消息非法/已关闭/队列满）抛 InboxError；
   * 入队失败时不调用消息的 cb（调用方拿到的是同步异常）。
   *
   * @param {import('../contracts/index.js').TriggerMessage} message
   * @returns {void}
   */
  post(message) {
    if (!isPlainObject(message)) {
      throw new InboxError('invalid-message', 'inbox.post: message 必须是 plain object');
    }
    if (!isOpt(message.opt)) {
      throw new InboxError(
        'invalid-message',
        `inbox.post: opt 非法（${String(message.opt)}），只接受 ${Object.values(OPT).join('/')}`,
      );
    }
    if (this.#closed) {
      throw new InboxError('closed', 'inbox.post: 队列已关闭');
    }
    if (this.#maxQueueSize !== 0 && this.#pending() >= this.#maxQueueSize) {
      throw new InboxError(
        'queue-full',
        `inbox.post: 队列已满（上限 ${this.#maxQueueSize}）`,
      );
    }

    this.#queue.push(message);
    this.#ensurePump();
  }

  /**
   * 注册/覆盖某个 opt 的 handler；启动阶段调用，运行期覆盖不报错。
   *
   * @param {import('../contracts/index.js').Opt} opt
   * @param {import('../contracts/index.js').InboxHandler} handler
   * @returns {void}
   */
  register(opt, handler) {
    if (!isOpt(opt)) {
      throw new InboxError('invalid-input', `inbox.register: opt 非法（${String(opt)}）`);
    }
    if (typeof handler !== 'function') {
      throw new InboxError('invalid-input', 'inbox.register: handler 必须是函数');
    }
    this.#handlers.set(opt, handler);
  }

  /**
   * 等待「调用时已入队 + 期间新入队」的消息全部处理完。
   * 队列空且没有 pump 在跑时立即 resolve。
   *
   * @returns {Promise<void>}
   */
  flush() {
    if (!this.#running && this.#pending() === 0) {
      return Promise.resolve();
    }
    this.#ensurePump();
    return new Promise((resolve) => {
      this.#idleWaiters.push(resolve);
    });
  }

  /**
   * 关闭：置关闭态、拒绝新消息、drain 已入队消息；幂等（同一 Promise）。
   *
   * @returns {Promise<void>}
   */
  close() {
    if (this.#pendingClose !== null) {
      return this.#pendingClose;
    }
    this.#closed = true;
    this.#ensurePump();
    this.#pendingClose = this.flush();
    return this.#pendingClose;
  }

  /**
   * 待处理消息数（不含正在执行的）；诊断/测试用。
   *
   * @returns {number}
   */
  size() {
    return this.#pending();
  }

  /** 队列非空且没有 pump 时补一个（post/flush/close 的兜底）。 */
  #ensurePump() {
    if (this.#running || this.#pending() === 0) {
      return;
    }
    this.#running = true;
    // pump 内部全 catch，不会向外抛；catch 只是兜底，避免理论上的 unhandled rejection。
    void this.#pump().catch((error) => this.#logFailure(null, error));
  }

  /**
   * 唯一 pump：取一条、分发、等 handler settle、再取下一条。
   * 先 await null 让同一 tick 的 post 全部入队（见类注释）。
   *
   * @returns {Promise<void>}
   */
  async #pump() {
    try {
      await null;
      while (this.#head < this.#queue.length) {
        const message = this.#queue[this.#head];
        this.#head += 1;
        await this.#dispatch(message);
        // 自喂链（handler 内继续 post）时 pump 不退出：定期压缩已处理前缀，
        // 否则数组随总处理条数增长、有界队列只能限"待处理数"而不能限内存。
        if (this.#head >= 1024) {
          this.#queue = this.#queue.slice(this.#head);
          this.#head = 0;
        }
      }
    } finally {
      // 排空后释放已处理的槽位（shift 语义的等价物，但整体只做一次）。
      if (this.#head > 0 && this.#head >= this.#queue.length) {
        this.#queue = [];
        this.#head = 0;
      }
      this.#running = false;
      this.#notifyIdle();
    }
  }

  /**
   * 分发单条消息：handler 抛错/reject/未注册都转成错误路径，本方法永不 reject。
   *
   * @param {import('../contracts/index.js').TriggerMessage} message
   * @returns {Promise<void>}
   */
  async #dispatch(message) {
    const opt = message.opt;
    const handler = this.#handlers.get(opt);

    let failed = false;
    /** @type {unknown} */
    let error;
    /** @type {unknown} */
    let result;

    if (handler === undefined) {
      failed = true;
      error = new InboxError('invalid-message', `inbox: opt=${opt} 没有注册 handler`);
    } else {
      try {
        result = await handler(message);
      } catch (cause) {
        failed = true;
        error = cause;
      }
    }

    if (failed) {
      this.#logFailure(opt, error);
    }
    this.#settleCallback(message, failed, error, result);
  }

  /**
   * 调用消息的 cb：成功 cb(null, result)，失败 cb(error)；cb 自身抛错只记日志。
   *
   * @param {import('../contracts/index.js').TriggerMessage} message
   * @param {boolean} failed
   * @param {unknown} error
   * @param {unknown} result
   */
  #settleCallback(message, failed, error, result) {
    const cb = message.cb;
    if (typeof cb !== 'function') {
      return;
    }
    try {
      if (failed) {
        cb(error);
      } else {
        cb(null, result);
      }
    } catch (cbError) {
      this.#logFailure(message.opt, cbError, 'inbox: 消息回调抛错（已隔离）');
    }
  }

  /**
   * 队列排空且 pump 已退出时唤醒所有 flush()/close() 等待者。
   */
  #notifyIdle() {
    if (this.#running || this.#pending() > 0) {
      return;
    }
    const waiters = this.#idleWaiters;
    if (waiters.length === 0) {
      return;
    }
    this.#idleWaiters = [];
    for (const resolve of waiters) {
      resolve();
    }
  }

  /**
   * 记录失败：只带 opt、错误对象与队列长度，不打印完整消息（可能含提示词）。
   * 日志本身抛错也不能打断队列。
   *
   * @param {string | null} opt
   * @param {unknown} error
   * @param {string} [prefix]
   */
  #logFailure(opt, error, prefix) {
    const summary = prefix ?? (opt === null ? 'inbox: pump 异常' : `inbox: 消息处理失败 opt=${opt}`);
    try {
      this.#logger.error(`${summary} queue=${this.#pending()}`, error);
    } catch {
      // 日志失败不能影响消息处理。
    }
  }
}

/**
 * 创建串行消息队列。
 *
 * @param {import('../contracts/index.js').InboxOptions} [options]
 * @returns {import('../contracts/index.js').Inbox}
 */
export function createInbox(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new InboxError('invalid-input', 'createInbox: options 必须是对象或省略');
  }
  const logger = resolveLogger(options.logger);
  const maxQueueSize = resolveMaxQueueSize(options.maxQueueSize);
  return new Inbox({ logger, maxQueueSize });
}
