/**
 * Client test helpers: deterministic translator, fake timers, flush.
 *
 * No DOM, no Host packages, no jsdom — pure Node.
 */

import { zh } from '../../src/client/i18n/zh.js'

/** Fill `{name}` placeholders the same way the shell locale service does. */
export function fill(template, params) {
  if (params === undefined || params === null) return template
  return String(template).replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  )
}

/**
 * Build a translator backed by a flat dictionary. Missing keys fall back to the
 * key itself (same as the shell) so tests can assert on keys when needed.
 *
 * @param {Record<string, string>} [dictionary]
 * @returns {(key: string, params?: Record<string, unknown>) => string}
 */
export function makeT(dictionary = zh) {
  return (key, params) => {
    const template = dictionary[key]
    if (typeof template !== 'string') return key
    return fill(template, params)
  }
}

/** Wait for pending microtasks (and one macrotask tick when needed). */
export function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * Tiny deterministic timer queue. `tick(ms)` advances time, runs every due
 * callback in time order, then flushes microtasks so awaited work settles.
 */
export function createFakeTimers() {
  let now = 0
  let nextId = 1
  /** @type {Map<number, { at: number, fn: () => void }>} */
  const tasks = new Map()

  return {
    now: () => now,
    setTimeout(fn, ms = 0) {
      const id = nextId
      nextId += 1
      tasks.set(id, { at: now + Math.max(0, Number(ms) || 0), fn })
      return id
    },
    clearTimeout(id) {
      tasks.delete(id)
    },
    async tick(ms = 0) {
      now += Math.max(0, ms)
      for (;;) {
        const due = [...tasks.entries()]
          .filter(([, task]) => task.at <= now)
          .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
        if (due === undefined) break
        tasks.delete(due[0])
        due[1].fn()
        await flush()
      }
      await flush()
    },
    /** Delays of pending timers relative to the current time, ascending. */
    pending() {
      return [...tasks.values()].map((task) => task.at - now).sort((a, b) => a - b)
    },
    size() {
      return tasks.size
    },
  }
}

/**
 * Fake `document` visibility source.
 *
 * @param {{ hidden?: boolean }} [options]
 */
export function createFakeVisibility(options = {}) {
  const listeners = new Set()
  const source = {
    hidden: options.hidden === true,
    visibilityState: options.hidden === true ? 'hidden' : 'visible',
    addEventListener(type, listener) {
      if (type === 'visibilitychange') listeners.add(listener)
    },
    removeEventListener(type, listener) {
      if (type === 'visibilitychange') listeners.delete(listener)
    },
    setHidden(hidden) {
      source.hidden = hidden
      source.visibilityState = hidden ? 'hidden' : 'visible'
      for (const listener of [...listeners]) listener({ type: 'visibilitychange' })
    },
    listenerCount: () => listeners.size,
  }
  return source
}

/**
 * Fake window / event target that records listeners and can dispatch.
 */
export function createFakeEventTarget() {
  const listeners = new Map()
  return {
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(listener)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
    dispatch(type) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener({ type })
    },
    count(type) {
      return listeners.get(type)?.size ?? 0
    },
  }
}

/**
 * A fake DashboardView with a small deterministic payload.
 *
 * @param {object} [overrides]
 */
export function makeDashboard(overrides = {}) {
  return {
    occurrences: [],
    delays: [],
    nextRuns: [],
    stats: {
      total: 0,
      active: 0,
      paused: 0,
      executedToday: 0,
      executedTotal: 0,
      byTriggerType: {},
      sessions: 1,
    },
    ...overrides,
  }
}

/** Deferred promise helper for race-ordering tests. */
export function createDeferred() {
  /** @type {(value: unknown) => void} */
  let resolve
  /** @type {(error: unknown) => void} */
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
