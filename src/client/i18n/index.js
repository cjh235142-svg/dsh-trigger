/**
 * Locale namespaces and dictionary bundles.
 *
 * The shell exposes `ctx.locale.register(ns, { zh, en })`; both namespaces use
 * the same flat dictionary, so a key resolves the same from the panel label
 * (`dsh-trigger`) and the manager page (`dsh-trigger.manager`).
 */

import { en } from './en.js'
import { zh } from './zh.js'

export { en, zh }

/** General namespace (panel label, shared copy). */
export const NS = 'dsh-trigger-task'

/** Manager-page namespace. */
export const MANAGER_NS = 'dsh-trigger-task.manager'

/** Bundle passed to `ctx.locale.register`. */
export const DICTIONARIES = Object.freeze({ zh, en })
