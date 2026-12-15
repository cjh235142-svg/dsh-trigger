/**
 * keyword 触发器配置：字面关键词、来源与大小写规则。
 *
 * 这里只做纯函数校验/归一化与匹配；不接触宿主、事件或任务存储。
 * 只支持**字面包含**，不暴露正则，避免 ReDoS 把同进程事件循环卡死。
 */

import { TriggerCoreError } from '../trigger-core/errors.js';

/** 单任务最多关键词数。 */
export const KEYWORD_MAX_COUNT = 32;

/** 单个关键词最大字符数（按 UTF-16 长度计）。 */
export const KEYWORD_MAX_LENGTH = 128;

/** 可匹配的来源。 */
export const KEYWORD_SOURCES = Object.freeze(['user', 'assistant', 'both']);

const ALLOWED_KEYS = new Set(['kind', 'keywords', 'source', 'caseSensitive', 'cooldownTurns']);

/** 冷却轮数上限（防止配置写成离谱的大数）。 */
export const KEYWORD_MAX_COOLDOWN_TURNS = 1000;

/**
 * @param {string} message
 * @returns {TriggerCoreError}
 */
function invalidConfig(message) {
  return new TriggerCoreError('invalid-config', message);
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 校验并归一化 keyword 配置。
 *
 * 归一化后的形状固定包含 kind/keywords/source/caseSensitive，
 * 关键词会去掉首尾空白；空关键词、换行、超长、未知字段全部拒绝。
 *
 * @param {unknown} config
 * @returns {{ kind: 'keyword', keywords: string[], source: 'user' | 'assistant' | 'both',
 *   caseSensitive: boolean, cooldownTurns: number | null }}
 */
export function normalizeKeywordConfig(config) {
  if (!isPlainObject(config)) {
    throw invalidConfig('keyword 触发器配置必须是对象');
  }
  for (const key of Object.keys(config)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw invalidConfig(`keyword 触发器配置不支持字段: ${key}`);
    }
  }
  if (config.kind !== 'keyword') {
    throw invalidConfig(
      `keyword 触发器 kind 必须为 "keyword"，实际 ${String(config.kind)}`,
    );
  }
  if (!Array.isArray(config.keywords)) {
    throw invalidConfig('keyword 触发器 keywords 必须是数组');
  }
  if (config.keywords.length === 0) {
    throw invalidConfig('keyword 触发器 keywords 至少需要一个关键词');
  }
  if (config.keywords.length > KEYWORD_MAX_COUNT) {
    throw invalidConfig(
      `keyword 触发器 keywords 最多 ${KEYWORD_MAX_COUNT} 个，实际 ${config.keywords.length} 个`,
    );
  }

  const keywords = [];
  for (const [index, value] of config.keywords.entries()) {
    if (typeof value !== 'string') {
      throw invalidConfig(`keyword 触发器 keywords[${index}] 必须是字符串`);
    }
    const keyword = value.trim();
    if (keyword.length === 0) {
      throw invalidConfig(`keyword 触发器 keywords[${index}] 不能为空`);
    }
    if (keyword.length > KEYWORD_MAX_LENGTH) {
      throw invalidConfig(
        `keyword 触发器 keywords[${index}] 超过 ${KEYWORD_MAX_LENGTH} 字符`,
      );
    }
    if (/[\r\n]/.test(keyword)) {
      throw invalidConfig(`keyword 触发器 keywords[${index}] 不能包含换行`);
    }
    keywords.push(keyword);
  }

  const source = config.source === undefined ? 'both' : config.source;
  if (source !== 'user' && source !== 'assistant' && source !== 'both') {
    throw invalidConfig(
      `keyword 触发器 source 只允许 user/assistant/both，实际 ${String(source)}`,
    );
  }

  const caseSensitive = config.caseSensitive === undefined ? false : config.caseSensitive;
  if (typeof caseSensitive !== 'boolean') {
    throw invalidConfig('keyword 触发器 caseSensitive 只允许 boolean');
  }

  // 缺省 null = 保持旧行为：触发后直到下一条真实用户消息前不再触发。
  // 0 = 不冷却；N > 0 = 触发后跳过当前 turn 剩余部分与后续 N 个 turn。
  const rawCooldown = config.cooldownTurns === undefined || config.cooldownTurns === null
    ? null
    : config.cooldownTurns;
  if (
    rawCooldown !== null
    && (
      !Number.isInteger(rawCooldown)
      || rawCooldown < 0
      || rawCooldown > KEYWORD_MAX_COOLDOWN_TURNS
    )
  ) {
    throw invalidConfig(
      `keyword 触发器 cooldownTurns 必须是 0..${KEYWORD_MAX_COOLDOWN_TURNS} 的整数或省略`,
    );
  }

  return {
    kind: 'keyword',
    keywords,
    source,
    caseSensitive,
    cooldownTurns: rawCooldown,
  };
}

/**
 * 校验（不返回归一化结果）。
 *
 * @param {unknown} config
 * @returns {void}
 */
export function validateKeywordConfig(config) {
  normalizeKeywordConfig(config);
}

/**
 * 字面包含匹配器。
 *
 * 每个文本块单独匹配；不把多个块拼接，避免跨 reasoning/tool 边界误命中。
 *
 * @param {unknown} config
 * @returns {{ source: 'user' | 'assistant' | 'both', caseSensitive: boolean,
 *   cooldownTurns: number | null,
 *   keywords: readonly string[], matches: (texts: readonly string[]) => boolean }}
 */
export function compileKeywordMatcher(config) {
  const normalized = normalizeKeywordConfig(config);
  const haystacks = normalized.caseSensitive
    ? normalized.keywords
    : normalized.keywords.map((keyword) => keyword.toLowerCase());

  /**
   * @param {readonly string[]} texts
   * @returns {boolean}
   */
  function matches(texts) {
    if (!Array.isArray(texts)) {
      return false;
    }
    for (const text of texts) {
      if (typeof text !== 'string' || text.length === 0) {
        continue;
      }
      const haystack = normalized.caseSensitive ? text : text.toLowerCase();
      for (const keyword of haystacks) {
        if (haystack.includes(keyword)) {
          return true;
        }
      }
    }
    return false;
  }

  return {
    source: normalized.source,
    caseSensitive: normalized.caseSensitive,
    cooldownTurns: normalized.cooldownTurns,
    keywords: normalized.keywords,
    matches,
  };
}
