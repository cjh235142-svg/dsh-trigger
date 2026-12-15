/**
 * keyword 配置：字面关键词校验、归一化与匹配（不含思考）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  KEYWORD_MAX_COUNT,
  KEYWORD_MAX_COOLDOWN_TURNS,
  KEYWORD_MAX_LENGTH,
  compileKeywordMatcher,
  normalizeKeywordConfig,
} from '../../src/trigger-keyword/index.js';
import { isTriggerError } from '../trigger-event/helpers.mjs';

test('keyword config: 归一化去空白并补默认 source/caseSensitive', () => {
  assert.deepEqual(
    normalizeKeywordConfig({
      kind: 'keyword',
      keywords: ['  部署完成  ', 'DEPLOY_OK'],
    }),
    {
      kind: 'keyword',
      keywords: ['部署完成', 'DEPLOY_OK'],
      source: 'both',
      caseSensitive: false,
      cooldownTurns: null,
    },
  );
});

test('keyword config: cooldownTurns 缺省 null，0/N 保留，非法值拒绝', () => {
  assert.equal(
    normalizeKeywordConfig({ kind: 'keyword', keywords: ['x'], cooldownTurns: 3 }).cooldownTurns,
    3,
  );
  assert.equal(
    normalizeKeywordConfig({ kind: 'keyword', keywords: ['x'], cooldownTurns: 0 }).cooldownTurns,
    0,
  );
  for (const cooldownTurns of [-1, 1.5, '2', KEYWORD_MAX_COOLDOWN_TURNS + 1]) {
    assert.throws(
      () => normalizeKeywordConfig({ kind: 'keyword', keywords: ['x'], cooldownTurns }),
      (error) => isTriggerError(error, 'invalid-config'),
    );
  }
});

test('keyword config: 拒绝未知字段/非数组/空列表', () => {
  assert.throws(
    () => normalizeKeywordConfig({ kind: 'keyword', keywords: ['x'], regex: true }),
    (error) => isTriggerError(error, 'invalid-config'),
  );
  assert.throws(
    () => normalizeKeywordConfig({ kind: 'keyword', keywords: 'x' }),
    (error) => isTriggerError(error, 'invalid-config'),
  );
  assert.throws(
    () => normalizeKeywordConfig({ kind: 'keyword', keywords: [] }),
    (error) => isTriggerError(error, 'invalid-config'),
  );
});

test('keyword config: 拒绝空词/换行/超长/超数量/坏 source/坏 caseSensitive', () => {
  const bad = [
    { kind: 'keyword', keywords: ['  '] },
    { kind: 'keyword', keywords: ['a\nb'] },
    { kind: 'keyword', keywords: ['x'.repeat(KEYWORD_MAX_LENGTH + 1)] },
    { kind: 'keyword', keywords: Array.from({ length: KEYWORD_MAX_COUNT + 1 }, (_, i) => `k${i}`) },
    { kind: 'keyword', keywords: ['x'], source: 'nobody' },
    { kind: 'keyword', keywords: ['x'], caseSensitive: 'yes' },
  ];
  for (const config of bad) {
    assert.throws(
      () => normalizeKeywordConfig(config),
      (error) => isTriggerError(error, 'invalid-config'),
    );
  }
});

test('keyword matcher: 默认大小写不敏感，案例敏感按配置', () => {
  const insensitive = compileKeywordMatcher({
    kind: 'keyword',
    keywords: ['DEPLOY_OK'],
  });
  assert.equal(insensitive.matches(['deploy_ok']), true);
  assert.equal(insensitive.matches(['DEPLOY_OK']), true);

  const sensitive = compileKeywordMatcher({
    kind: 'keyword',
    keywords: ['DEPLOY_OK'],
    caseSensitive: true,
  });
  assert.equal(sensitive.matches(['deploy_ok']), false);
  assert.equal(sensitive.matches(['DEPLOY_OK']), true);
});

test('keyword matcher: 每个文本块独立匹配，不跨块拼接', () => {
  const matcher = compileKeywordMatcher({
    kind: 'keyword',
    keywords: ['部署完成'],
  });
  assert.equal(matcher.matches(['部署完成']), true);
  assert.equal(matcher.matches(['前面', '部署完成', '后面']), true);
  assert.equal(matcher.matches(['部署', '完成']), false);
  assert.equal(matcher.matches(['']), false);
});
