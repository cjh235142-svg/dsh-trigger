/**
 * B02 位置索引最小堆。
 *
 * 按 (at, seq) 比较：at 小的优先；同 at 时 seq 小的优先（FIFO）。
 * 每个条目在 push 时写入 heapIndex，swap 时同步维护；因此 removeAt/update
 * 都能 O(log n) 直接定位，实现真删除，不保留 stale 条目。
 *
 * 堆条目形状（由定时器定义，本模块只要求 at/seq/heapIndex）：
 *   { at: number, seq: number, heapIndex: number, ... }
 */

/**
 * 堆条目最小接口。
 *
 * @typedef {object} HeapEntry
 * @property {number} at UNIX 毫秒
 * @property {number} seq 插入序号
 * @property {number} heapIndex 当前在数组中的下标（堆内部维护）
 */

/**
 * 按 (at, seq) 升序比较两个条目。
 *
 * @param {{ at: number, seq: number }} a
 * @param {{ at: number, seq: number }} b
 * @returns {number} 负数表示 a 在前
 */
export function compareEntries(a, b) {
  if (a.at !== b.at) {
    return a.at < b.at ? -1 : 1;
  }
  return a.seq - b.seq;
}

export class MinHeap {
  /** @type {HeapEntry[]} */
  #items = [];

  /** @returns {number} 堆内有效条目数 */
  get size() {
    return this.#items.length;
  }

  /**
   * 压入条目，并写入 heapIndex。
   *
   * @param {HeapEntry} entry
   * @returns {HeapEntry} 同一个条目
   */
  push(entry) {
    entry.heapIndex = this.#items.length;
    this.#items.push(entry);
    this.#siftUp(entry.heapIndex);
    return entry;
  }

  /** @returns {HeapEntry | undefined} 最近到期条目（不删除） */
  peek() {
    return this.#items[0];
  }

  /**
   * 弹出最近到期条目。
   *
   * @returns {HeapEntry | undefined}
   */
  pop() {
    if (this.#items.length === 0) {
      return undefined;
    }
    return this.removeAt(0);
  }

  /**
   * 按下标真删除条目，修复堆序；被删条目的 heapIndex 置为 -1。
   *
   * @param {number} index
   * @returns {HeapEntry}
   */
  removeAt(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#items.length) {
      throw new RangeError(`MinHeap.removeAt: 非法下标 ${String(index)}`);
    }

    const removed = this.#items[index];
    const last = this.#items.pop();

    if (index < this.#items.length) {
      // 用最后一个条目填洞；它可能比父小（需上浮）或比子大（需下沉）。
      this.#items[index] = last;
      last.heapIndex = index;
      this.#siftDown(index);
      this.#siftUp(last.heapIndex);
    }

    removed.heapIndex = -1;
    return removed;
  }

  /**
   * 就地更新条目后恢复堆序。调用方先改 entry.at（或 seq），再调用本方法；
   * 不删除再插入，保证索引/引用不变。
   *
   * @param {HeapEntry} entry 必须已经在堆内，且 heapIndex 与当前位置一致
   * @returns {HeapEntry} 同一个条目
   */
  update(entry) {
    const index = entry.heapIndex;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.#items.length ||
      this.#items[index] !== entry
    ) {
      throw new RangeError('MinHeap.update: 条目不在堆内或 heapIndex 不一致');
    }

    // 变大时 siftUp 不动、siftDown 生效；变小时反之。
    this.#siftUp(index);
    this.#siftDown(entry.heapIndex);
    return entry;
  }

  /** 清空堆，所有条目的 heapIndex 置为 -1。 */
  clear() {
    for (const entry of this.#items) {
      entry.heapIndex = -1;
    }
    this.#items.length = 0;
  }

  /**
   * @param {number} index
   */
  #siftUp(index) {
    let current = index;
    while (current > 0) {
      const parent = (current - 1) >> 1;
      if (compareEntries(this.#items[current], this.#items[parent]) >= 0) {
        break;
      }
      this.#swap(current, parent);
      current = parent;
    }
  }

  /**
   * @param {number} index
   */
  #siftDown(index) {
    const length = this.#items.length;
    let current = index;
    for (;;) {
      const left = current * 2 + 1;
      const right = left + 1;
      let smallest = current;

      if (left < length && compareEntries(this.#items[left], this.#items[smallest]) < 0) {
        smallest = left;
      }
      if (right < length && compareEntries(this.#items[right], this.#items[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === current) {
        break;
      }

      this.#swap(current, smallest);
      current = smallest;
    }
  }

  /**
   * @param {number} i
   * @param {number} j
   */
  #swap(i, j) {
    const items = this.#items;
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
    items[i].heapIndex = i;
    items[j].heapIndex = j;
  }
}

/** @returns {MinHeap} 空堆 */
export function createHeap() {
  return new MinHeap();
}
