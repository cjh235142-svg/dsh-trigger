/**
 * B02 测试用假时钟。
 *
 * 只实现 contracts 里的 Clock 形状（now/setTimeout/clearTimeout），并额外提供：
 * - advance(ms) / advanceTo(t)：按时间顺序触发到期回调；
 * - jumpTo(t)：只改当前时间、不触发回调，模拟休眠或手动改系统时间；
 * - fire(handle)：无视 clearTimeout 直接调用回调，模拟「已 clear 但回调已入队」；
 * - pending()/scheduled()/clearedHandles()：观察待执行与历史定时器。
 *
 * 推进语义按「事件循环轮次」模拟：同一轮先取到期快照再依次执行，回调中新排的
 * 0ms 定时器进入下一轮；被 clear 掉的同轮定时器不再执行。这样既能模拟正常推进，
 * 也能验证定时器的批次语义与陈旧回调防护。
 */

export class FakeClock {
  #now;
  #nextId = 1;
  #records = new Map();
  #active = new Set();
  #cleared = [];
  #fired = [];

  /**
   * @param {number} [start] 初始 UNIX 毫秒
   */
  constructor(start = 0) {
    assertFinite(start, 'start');
    this.#now = start;
  }

  /** @returns {number} 当前 UNIX 毫秒 */
  now() {
    return this.#now;
  }

  /**
   * 登记一个定时器，返回自增数字句柄。
   *
   * @param {() => void} callback
   * @param {number} delayMs
   * @returns {number}
   */
  setTimeout(callback, delayMs) {
    if (typeof callback !== 'function') {
      throw new TypeError('FakeClock.setTimeout: callback 必须是函数');
    }
    assertFinite(delayMs, 'delayMs');
    const delay = Math.max(0, delayMs);
    const id = this.#nextId++;
    this.#records.set(id, {
      id,
      callback,
      delayMs: delay,
      dueAt: this.#now + delay,
      cleared: false,
      fired: false,
    });
    this.#active.add(id);
    return id;
  }

  /**
   * 清除定时器。句柄仍保留在历史记录里，供 fire() 模拟陈旧回调。
   *
   * @param {unknown} handle
   */
  clearTimeout(handle) {
    this.#cleared.push(handle);
    const record = this.#records.get(handle);
    if (record) {
      record.cleared = true;
      this.#active.delete(handle);
    }
  }

  /**
   * 当前待执行定时器快照，按 (dueAt, id) 升序；返回浅拷贝。
   *
   * @returns {Array<{ id: number, callback: () => void, delayMs: number, dueAt: number, cleared: boolean, fired: boolean }>}
   */
  pending() {
    return [...this.#active]
      .map((id) => this.#records.get(id))
      .sort((a, b) => a.dueAt - b.dueAt || a.id - b.id)
      .map((record) => ({ ...record }));
  }

  /** @returns {number} 当前待执行定时器数量 */
  pendingCount() {
    return this.#active.size;
  }

  /** @returns {Array<object>} 曾经登记过的全部定时器快照（含已清除/已触发） */
  scheduled() {
    return [...this.#records.values()].map((record) => ({ ...record }));
  }

  /** @returns {unknown[]} clearTimeout 的调用顺序记录 */
  clearedHandles() {
    return [...this.#cleared];
  }

  /** @returns {number[]} 已实际执行过的定时器句柄，按执行顺序 */
  firedHandles() {
    return this.#fired.map((record) => record.id);
  }

  /**
   * 把时钟推进 ms 毫秒，并按时间顺序执行期间到期的回调。
   *
   * @param {number} ms
   * @returns {number} 推进后的 now
   */
  advance(ms) {
    assertFinite(ms, 'ms');
    if (ms < 0) {
      throw new RangeError('FakeClock.advance: ms 不能为负；回退时间请用 jumpTo');
    }
    const target = this.#now + ms;
    for (;;) {
      // 一轮 = 一个事件循环 tick：先收齐本轮到期项，再依次执行。
      // 回调里新排的 0ms 定时器不会插进本轮，只能进入下一轮。
      const due = [...this.#active]
        .map((id) => this.#records.get(id))
        .filter((record) => record.dueAt <= target)
        .sort((a, b) => a.dueAt - b.dueAt || a.id - b.id);
      if (due.length === 0) {
        break;
      }
      for (const record of due) {
        if (!this.#active.has(record.id)) {
          continue; // 本轮中被前一个回调 clear
        }
        this.#active.delete(record.id);
        this.#now = Math.max(this.#now, record.dueAt);
        record.fired = true;
        this.#fired.push(record);
        record.callback();
      }
    }
    this.#now = Math.max(this.#now, target);
    return this.#now;
  }

  /**
   * 推进到指定时间；不允许回退（回退用 jumpTo）。
   *
   * @param {number} timestamp
   * @returns {number}
   */
  advanceTo(timestamp) {
    assertFinite(timestamp, 'timestamp');
    if (timestamp < this.#now) {
      throw new RangeError('FakeClock.advanceTo: 不能推进到过去；回退时间请用 jumpTo');
    }
    return this.advance(timestamp - this.#now);
  }

  /**
   * 只修改当前时间，不触发任何回调；用于模拟系统时钟向前/向后跳变。
   *
   * @param {number} timestamp
   * @returns {number}
   */
  jumpTo(timestamp) {
    assertFinite(timestamp, 'timestamp');
    this.#now = timestamp;
    return this.#now;
  }

  /**
   * 无视 clearTimeout 直接执行一次回调，模拟「已 clear 但回调仍已入队」。
   * 不修改时钟；同一句柄只应模拟一次。
   *
   * @param {unknown} handle
   */
  fire(handle) {
    const record = this.#records.get(handle);
    if (!record) {
      throw new Error(`FakeClock.fire: 未知句柄 ${String(handle)}`);
    }
    this.#active.delete(handle);
    record.fired = true;
    this.#fired.push(record);
    record.callback();
  }
}

/**
 * @param {unknown} value
 * @param {string} name
 */
function assertFinite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`FakeClock: ${name} 必须是有限数字`);
  }
}
