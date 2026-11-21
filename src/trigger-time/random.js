/**
 * B11 随机分布采样：uniform / normal / exponential，以及周期触发的 jitter。
 *
 * 随机源由 B19 注入（`random(): number ∈ [0,1)`），测试注入固定序列。
 * 纯函数；非法采样结果由调用方（computePeriodicDelay）用 intervalMs 兜底。
 */

import {
  assertConfigShape,
  assertNonNegativeFiniteNumber,
  assertPositiveFiniteNumber,
  assertPositiveSafeInteger,
  invalidInput,
  isPlainObject,
} from './time.js';

const UNIFORM_KEYS = Object.freeze(['kind', 'minMs', 'maxMs']);
const NORMAL_KEYS = Object.freeze(['kind', 'meanMs', 'stddevMs']);
const EXPONENTIAL_KEYS = Object.freeze(['kind', 'meanMs']);

/**
 * 校验 RandomSpec（严格 allowlist）。
 *
 * @param {unknown} spec
 * @returns {void}
 */
export function validateRandomSpec(spec) {
  if (!isPlainObject(spec)) {
    throw invalidInput('random 必须是 plain object');
  }

  switch (spec.kind) {
    case 'uniform': {
      assertConfigShape(spec, 'uniform', UNIFORM_KEYS);
      const minMs = assertPositiveSafeInteger(spec.minMs, 'random.minMs');
      const maxMs = assertPositiveSafeInteger(spec.maxMs, 'random.maxMs');
      if (minMs > maxMs) {
        throw invalidInput('random.minMs 不能大于 random.maxMs');
      }
      return;
    }
    case 'normal': {
      assertConfigShape(spec, 'normal', NORMAL_KEYS);
      assertPositiveFiniteNumber(spec.meanMs, 'random.meanMs');
      assertNonNegativeFiniteNumber(spec.stddevMs, 'random.stddevMs');
      return;
    }
    case 'exponential': {
      assertConfigShape(spec, 'exponential', EXPONENTIAL_KEYS);
      assertPositiveFiniteNumber(spec.meanMs, 'random.meanMs');
      return;
    }
    default:
      throw invalidInput(`random.kind 未知：${String(spec.kind)}`);
  }
}

/**
 * 均匀分布采样：min + (max-min) * random()。
 *
 * @param {number} minMs
 * @param {number} maxMs
 * @param {() => number} random
 * @returns {number}
 */
export function sampleUniform(minMs, maxMs, random) {
  return minMs + (maxMs - minMs) * random();
}

/**
 * 正态分布采样（Box-Muller），结果截断到 >= 1。
 *
 * @param {number} meanMs
 * @param {number} stddevMs
 * @param {() => number} random
 * @returns {number}
 */
export function sampleNormal(meanMs, stddevMs, random) {
  const rawU1 = random();
  const rawU2 = random();
  if (!Number.isFinite(rawU1) || !Number.isFinite(rawU2)) {
    return Number.NaN;
  }

  // ln(0) = -Infinity、u=1 时 log 为 0；都夹到开区间内。
  const u1 = Math.min(Math.max(rawU1, Number.EPSILON), 1 - Number.EPSILON);
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rawU2);
  return Math.max(1, meanMs + stddevMs * z);
}

/**
 * 指数分布采样：-mean * ln(1 - random())，结果截断到 >= 1。
 *
 * @param {number} meanMs
 * @param {() => number} random
 * @returns {number}
 */
export function sampleExponential(meanMs, random) {
  const value = random();
  if (!Number.isFinite(value)) {
    return Number.NaN;
  }
  return Math.max(1, -meanMs * Math.log(1 - value));
}

/**
 * 按 RandomSpec 采样一个 delay；结果非有限/<=0 时返回 fallbackMs。
 *
 * @param {{ kind: 'uniform', minMs: number, maxMs: number }
 *   | { kind: 'normal', meanMs: number, stddevMs: number }
 *   | { kind: 'exponential', meanMs: number }} spec
 * @param {() => number} random
 * @param {number} fallbackMs
 * @returns {number}
 */
export function sampleRandomDelay(spec, random, fallbackMs) {
  let value;

  switch (spec.kind) {
    case 'uniform':
      value = sampleUniform(spec.minMs, spec.maxMs, random);
      break;
    case 'normal':
      value = sampleNormal(spec.meanMs, spec.stddevMs, random);
      break;
    case 'exponential':
      value = sampleExponential(spec.meanMs, random);
      break;
    default:
      throw invalidInput(`random.kind 未知：${String(spec.kind)}`);
  }

  if (!Number.isFinite(value) || value <= 0) {
    return fallbackMs;
  }
  return value;
}

/**
 * 在 baseMs 上叠加 uniform(-jitterMs, +jitterMs)，结果 >= 1。
 *
 * random 非有限时视为无抖动，返回 baseMs（同样保证 >= 1）。
 *
 * @param {number} baseMs
 * @param {number} jitterMs
 * @param {() => number} random
 * @returns {number}
 */
export function applyJitter(baseMs, jitterMs, random) {
  if (!Number.isFinite(jitterMs) || jitterMs <= 0) {
    return Math.max(1, baseMs);
  }

  const value = random();
  if (!Number.isFinite(value)) {
    return Math.max(1, baseMs);
  }

  return Math.max(1, baseMs + (value * 2 - 1) * jitterMs);
}
