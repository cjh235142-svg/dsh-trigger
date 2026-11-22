/**
 * Monotonic request tokens for "latest request wins" async state.
 *
 * `useAsync` reads the detail/catalog endpoints while the user can re-target the
 * pane faster than the Host answers. Every run takes a token; only the response
 * whose token is still the latest may publish. Older responses are dropped
 * instead of overwriting (or getting stuck on) the newer request.
 *
 * Framework-free and side-effect-free so the ordering rules can be unit-tested
 * without React or a DOM.
 */

/**
 * @typedef {{
 *   next: () => number,
 *   current: () => number,
 *   isCurrent: (token: unknown) => boolean,
 *   cancel: () => void,
 * }} RequestSequence
 */

/**
 * @returns {RequestSequence}
 */
export function createRequestSequence() {
  let latest = 0
  return {
    /** Stamp a newly started run; older tokens stop being current. */
    next() {
      latest += 1
      return latest
    },
    /** The token of the most recently started run (0 = none yet). */
    current() {
      return latest
    },
    /** Whether `token` still belongs to the latest run. */
    isCurrent(token) {
      return token === latest
    },
    /** Invalidate every in-flight run (component teardown). */
    cancel() {
      latest += 1
    },
  }
}
