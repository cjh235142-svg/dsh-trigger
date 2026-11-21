/**
 * B13 ProbeInfo 归一化：把 B03 的 ShellResult / WebResult 映射成
 * contracts.ProbeInfo（消息 `probe` 字段 / B14 `probe.*` 变量来源）。
 *
 * 纯函数、防御式缺省：B03 正常返回时字段齐全，这里只保证形状稳定。
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function asString(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function asNullableNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function asDuration(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function asStatus(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.trunc(value)
    : fallback;
}

/**
 * ShellResult → ProbeInfo。
 *
 * `ok` 缺省时按 `exitCode === 0 && !timedOut` 推导（与 B03 语义一致）。
 *
 * @param {unknown} result
 * @returns {import('../contracts/index.js').ProbeInfo}
 */
export function normalizeShellResult(result) {
  const value = isPlainObject(result) ? result : {};
  const exitCode = asNullableNumber(value.exitCode);
  const timedOut = value.timedOut === true;
  const ok =
    typeof value.ok === 'boolean' ? value.ok : exitCode === 0 && !timedOut;

  return {
    kind: 'shell',
    ok,
    stdout: asString(value.stdout),
    stderr: asString(value.stderr),
    exitCode,
    signal: typeof value.signal === 'string' ? value.signal : null,
    truncated: value.truncated === true,
    timedOut,
    durationMs: asDuration(value.durationMs),
  };
}

/**
 * WebResult → ProbeInfo。
 *
 * WebResult 没有 `ok` 时按 `2xx && !timedOut` 推导。
 *
 * @param {unknown} result
 * @returns {import('../contracts/index.js').ProbeInfo}
 */
export function normalizeWebResult(result) {
  const value = isPlainObject(result) ? result : {};
  const status = asStatus(value.status);
  const timedOut = value.timedOut === true;
  const ok =
    typeof value.ok === 'boolean'
      ? value.ok
      : status >= 200 && status < 300 && !timedOut;

  return {
    kind: 'web',
    ok,
    status,
    body: asString(value.body),
    finalUrl: asString(value.finalUrl),
    truncated: value.truncated === true,
    timedOut,
    durationMs: asDuration(value.durationMs),
  };
}

/**
 * 按探针类型归一化。
 *
 * @param {'shell' | 'web'} kind
 * @param {unknown} result
 * @returns {import('../contracts/index.js').ProbeInfo}
 */
export function normalizeProbe(kind, result) {
  return kind === 'web' ? normalizeWebResult(result) : normalizeShellResult(result);
}
