/**
 * B02 定时器：维护「未来某一毫秒要执行的回调」，到点按 (at, seq) 顺序调用。
 *
 * 边界（见 定时器设计.md）：
 * - 纯内存、不持久化、不补发、不做业务判断；
 * - 只依赖注入的 Clock 与 contracts 的 SLOT；
 * - 全部同步 API，内部不 await；
 * - 任何时刻最多只有一个系统 setTimeout 处于待执行状态；
 * - 条目到期时先从索引移除再回调（回调内 hasTask 为 false，rearm 必须 insert）。
 */

import { SLOT } from '../contracts/index.js';
import { TimerError } from './errors.js';
import { MinHeap } from './heap.js';

/**
 * Node setTimeout 的 delay 上限（约 24.8 天）。超过会被溢出成 1ms，
 * 因此 arm 时截断；到点再 arm，未到期条目保持不动。
 */
export const MAX_ARM_DELAY = 2 ** 31 - 1;

/**
 * @typedef {object} Entry
 * @property {number} at 排期时间（UNIX 毫秒）
 * @property {string} taskId
 * @property {import('../contracts/index.js').Slot} slot
 * @property {import('../contracts/index.js').TimerCallback} callback
 * @property {number} seq 插入序号，用于同刻排序
 * @property {number} heapIndex 堆内下标（-1 表示不在堆内）
 */

/**
 * 创建定时器。
 *
 * @param {import('../contracts/index.js').TimerOptions} options
 * @returns {import('../contracts/index.js').Timer}
 */
export function createTimer(options = {}) {
  if (options === null || typeof options !== 'object') {
    throw new TimerError('invalid-input', 'createTimer: options 必须是对象');
  }
  const { clock, onError } = options;

  if (!isClock(clock)) {
    throw new TimerError(
      'invalid-input',
      'createTimer: clock 必传，且必须包含 now/setTimeout/clearTimeout 三个函数',
    );
  }
  if (onError !== undefined && typeof onError !== 'function') {
    throw new TimerError('invalid-input', 'createTimer: onError 必须是函数');
  }

  /** @type {MinHeap} 按 (at, seq) 排序的到期队列 */
  const heap = new MinHeap();
  /** @type {Map<import('../contracts/index.js').Slot, Map<string, Entry>>} 槽 → 任务 → 当前有效条目 */
  const index = new Map();
  /** @type {unknown | null} 单一系统定时器句柄 */
  let handle = null;
  /** 防陈旧回调的代数；每次 arm 自增 */
  let epoch = 0;
  /** 单调递增的插入序号 */
  let seq = 0;
  let closed = false;

  /**
   * 从索引移除条目；槽为空时顺手删掉槽 Map。
   *
   * @param {Entry} entry
   */
  function removeFromIndex(entry) {
    const slotMap = index.get(entry.slot);
    if (slotMap === undefined) {
      return;
    }
    slotMap.delete(entry.taskId);
    if (slotMap.size === 0) {
      index.delete(entry.slot);
    }
  }

  /**
   * 按当前堆顶重排唯一的系统定时器。
   * 幂等：每次先清旧句柄、epoch++，再按最新堆顶决定是否重排。
   */
  function arm() {
    if (closed) {
      return;
    }
    if (handle !== null) {
      clock.clearTimeout(handle);
      handle = null;
    }
    epoch += 1;

    if (heap.size === 0) {
      return;
    }

    const entry = heap.peek();
    const now = clock.now();
    const delay = entry.at <= now ? 0 : Math.min(entry.at - now, MAX_ARM_DELAY);
    const myEpoch = epoch;
    handle = clock.setTimeout(() => onTimeout(myEpoch), delay);
  }

  /**
   * 系统定时器到期：先收齐所有 `at <= now` 的条目并从索引移除，再依次回调。
   * 单个回调抛错只进 onError；onError 自身抛错也吞掉；finally 保证重新 arm。
   *
   * @param {number} myEpoch
   */
  function onTimeout(myEpoch) {
    if (closed || myEpoch !== epoch) {
      return;
    }
    handle = null;

    const now = clock.now();
    /** @type {Entry[]} */
    const due = [];
    while (heap.size > 0 && heap.peek().at <= now) {
      const entry = heap.pop();
      removeFromIndex(entry);
      due.push(entry);
    }

    try {
      // heap.pop() 已按 (at, seq) 升序，due 天然有序。
      // 回调期间新插入的条目不会进入本批，等 finally 的 arm 排到下一轮。
      for (const entry of due) {
        // close() 在回调中立即生效：同批剩余回调不再执行（设计 §4.3/§5）。
        if (closed) {
          break;
        }
        try {
          entry.callback(entry.taskId, entry.slot, entry.at);
        } catch (error) {
          if (typeof onError === 'function') {
            try {
              onError(error, { taskId: entry.taskId, slot: entry.slot, at: entry.at });
            } catch {
              // onError 自身抛错不能破坏定时链，静默吞掉。
            }
          }
        }
      }
    } finally {
      arm();
    }
  }

  /**
   * 关闭前置校验。
   *
   * @param {import('../contracts/index.js').Slot} slot
   * @param {string} taskId
   * @returns {Map<string, Entry> | undefined}
   */
  function assertOpen(slot, taskId) {
    if (closed) {
      throw new TimerError('timer-error', '定时器已关闭');
    }
    validateSlot(slot);
    validateTaskId(taskId);
    return index.get(slot);
  }

  /**
   * 登记一个新条目。
   *
   * @param {string} taskId
   * @param {import('../contracts/index.js').Slot} slot
   * @param {number} at
   * @param {import('../contracts/index.js').TimerCallback} callback
   */
  function insert(taskId, slot, at, callback) {
    const slotMap = assertOpen(slot, taskId);
    validateAt(at);
    validateCallback(callback);

    if (slotMap !== undefined && slotMap.has(taskId)) {
      throw new TimerError('timer-error', `条目已存在: ${slot}/${taskId}`);
    }
    if (at < clock.now()) {
      throw new TimerError('timer-error', `排期时间已过期: ${at}`);
    }

    /** @type {Entry} */
    const entry = {
      at,
      taskId,
      slot,
      callback,
      seq,
      heapIndex: -1,
    };
    seq += 1;
    heap.push(entry);

    if (slotMap === undefined) {
      index.set(slot, new Map([[taskId, entry]]));
    } else {
      slotMap.set(taskId, entry);
    }

    arm();
  }

  /**
   * 就地更新已存在条目的排期与回调。
   *
   * @param {string} taskId
   * @param {import('../contracts/index.js').Slot} slot
   * @param {number} at
   * @param {import('../contracts/index.js').TimerCallback} callback
   */
  function update(taskId, slot, at, callback) {
    const slotMap = assertOpen(slot, taskId);
    validateAt(at);
    validateCallback(callback);

    const entry = slotMap?.get(taskId);
    if (entry === undefined) {
      throw new TimerError('timer-error', `条目不存在: ${slot}/${taskId}`);
    }
    if (at < clock.now()) {
      throw new TimerError('timer-error', `排期时间已过期: ${at}`);
    }

    entry.at = at;
    entry.callback = callback;
    // 保留原 seq：update 不是新插入，同刻顺序仍按首次插入的 FIFO。
    heap.update(entry);
    arm();
  }

  /**
   * 删除已存在条目。
   *
   * @param {string} taskId
   * @param {import('../contracts/index.js').Slot} slot
   */
  function removeTask(taskId, slot) {
    const slotMap = assertOpen(slot, taskId);

    const entry = slotMap?.get(taskId);
    if (entry === undefined) {
      throw new TimerError('timer-error', `条目不存在: ${slot}/${taskId}`);
    }

    heap.removeAt(entry.heapIndex);
    slotMap.delete(taskId);
    if (slotMap.size === 0) {
      index.delete(slot);
    }

    arm();
  }

  /**
   * @param {string} taskId
   * @param {import('../contracts/index.js').Slot} slot
   * @returns {boolean}
   */
  function hasTask(taskId, slot) {
    if (closed) {
      return false;
    }
    validateSlot(slot);
    validateTaskId(taskId);
    return index.get(slot)?.has(taskId) === true;
  }

  /**
   * 只读：返回该槽当前排期时刻；无条目 → null。
   * 不消费、不 rearm、不 arm。
   *
   * @param {string} taskId
   * @param {import('../contracts/index.js').Slot} slot
   * @returns {number | null}
   */
  function getNextAt(taskId, slot) {
    // 与 hasTask 一致：关闭后只读查询返回 null（写操作才抛 timer-error）。
    if (closed) {
      return null;
    }
    validateSlot(slot);
    validateTaskId(taskId);
    return index.get(slot)?.get(taskId)?.at ?? null;
  }

  /** 关闭：清句柄、堆与索引；之后写操作抛 timer-error，arm 空操作。 */
  function close() {
    if (closed) {
      return;
    }
    closed = true;

    if (handle !== null) {
      clock.clearTimeout(handle);
      handle = null;
    }
    heap.clear();
    index.clear();
  }

  return {
    insert,
    update,
    delete: removeTask,
    hasTask,
    getNextAt,
    arm,
    close,
  };
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isClock(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.now === 'function' &&
    typeof value.setTimeout === 'function' &&
    typeof value.clearTimeout === 'function'
  );
}

/**
 * @param {unknown} slot
 */
function validateSlot(slot) {
  if (slot !== SLOT.TRIGGER && slot !== SLOT.DELAY) {
    throw new TimerError('invalid-input', `非法槽位: ${String(slot)}`);
  }
}

/**
 * @param {unknown} taskId
 */
function validateTaskId(taskId) {
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw new TimerError('invalid-input', 'taskId 必须是非空字符串');
  }
}

/**
 * @param {unknown} at
 */
function validateAt(at) {
  if (typeof at !== 'number' || !Number.isFinite(at)) {
    throw new TimerError('invalid-input', 'at 必须是有限数字（UNIX 毫秒）');
  }
}

/**
 * @param {unknown} callback
 */
function validateCallback(callback) {
  if (typeof callback !== 'function') {
    throw new TimerError('invalid-input', 'callback 必须是函数');
  }
}
