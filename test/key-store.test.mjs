/**
 * B22 key-store: key rules, scope reuse, append/replay, limits and compaction.
 */

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createKeyStore } from '../src/key-store/index.js';
import {
  isValidKeySegment,
  parseKeyRef,
  readKeyCandidates,
  resolveKeyWriteTarget,
} from '../src/key-store/keys.js';
import { buildKeyRecord } from '../src/key-store/records.js';
import { COMPACT_BYTES, COMPACT_LINES, MAX_KEYS, shouldCompact } from '../src/key-store/replay.js';
import { createEvalContext } from '../src/action-exec/context.js';
import { SPECIAL_FUNCTION_SIGNATURES } from '../src/action-exec/specials.js';
import { createExpressionEngine } from '../src/expression/index.js';

function logger() {
  const lines = [];
  return {
    lines,
    debug() {},
    info() {},
    warn(...args) { lines.push(['warn', ...args]); },
    error(...args) { lines.push(['error', ...args]); },
  };
}

async function withRoot(fn) {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-trigger-kv-'));
  try {
    return await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('key segment follows the variable-name grammar (no dash/colon)', () => {
  for (const key of ['weather.last', 'weather_2', '_private', 'a.b.c']) {
    assert.equal(isValidKeySegment(key), true, key);
  }
  for (const key of ['weather-last', 'weather:last', 'weather..last', '.hidden', 'a-b.c', 'a b']) {
    assert.equal(isValidKeySegment(key), false, key);
  }
  assert.equal(isValidKeySegment('x'.repeat(129)), false);
  assert.equal(isValidKeySegment('x'.repeat(128)), true);
});

test('parseKeyRef reuses scope parsing and rejects sys/long full keys', () => {
  assert.deepEqual(parseKeyRef('global/weather.last'), {
    kind: 'global', sessionId: null, segment: 'weather.last', fullName: 'global/weather.last',
  });
  assert.equal(parseKeyRef('s1/k').kind, 'session');
  assert.throws(() => parseKeyRef('sys/k'), /sys\//);
  assert.throws(() => parseKeyRef('k'.repeat(129)), /名字/);
});

test('read/write scope behavior matches variables', () => {
  assert.deepEqual(readKeyCandidates('s1', 'k'), ['s1/k', 'global/k']);
  assert.deepEqual(readKeyCandidates(null, 'k'), ['global/k']);
  assert.deepEqual(readKeyCandidates('s1', 'global/k'), ['global/k']);
  assert.equal(resolveKeyWriteTarget('s1', 'k'), 's1/k');
  assert.equal(resolveKeyWriteTarget(null, 's2/k'), 's2/k');
  assert.throws(() => resolveKeyWriteTarget('s1', 'global/k'), /全局/);
  assert.throws(() => resolveKeyWriteTarget('s1', 's2/k'), /其他会话/);
  assert.throws(() => resolveKeyWriteTarget(null, 'sys/k'), /sys\//);
});

test('commit appends, get reads memory, reload replays, null deletes', async () => {
  await withRoot(async (root) => {
    const log = logger();
    const clock = { now: () => 1000 };
    const store = createKeyStore({ root, clock, logger: log });
    const scope = await store.openScope(null);
    await scope.commit(new Map([['weather.last', 23.5], ['weather.updated_at', 1000]]));
    assert.equal(store.get('global/weather.last'), 23.5);
    assert.equal(store.get('global/weather.updated_at'), 1000);
    await store.close();

    const again = createKeyStore({ root, clock, logger: log });
    const reloaded = await again.openScope(null);
    assert.equal(reloaded.get('weather.last'), 23.5);
    await reloaded.commit(new Map([['weather.last', null]]));
    assert.equal(reloaded.get('weather.last'), undefined);
    await again.close();

    const file = path.join(root, 'global', 'keys.jsonl');
    const text = await readFile(file, 'utf8');
    assert.match(text, /"op":"del"/);
    assert.match(text, /"op":"set"/);
  });
});

test('value limits: scalar only, string <= 8 KB UTF-8, 256 keys per scope', async () => {
  await withRoot(async (root) => {
    const store = createKeyStore({ root, logger: logger() });
    const scope = await store.openScope(null);
    await assert.rejects(scope.commit(new Map([['k', { x: 1 }]])), /标量/);
    await assert.rejects(scope.commit(new Map([['k', 'x'.repeat(8193)]])), /8 KB/);
    await assert.rejects(scope.commit(new Map([['k', '中'.repeat(2731)]])), /8 KB/);
    await scope.commit(new Map([['k', '中'.repeat(2730)]]));
    await scope.commit(new Map([['k2', null]]));

    for (let index = 0; index < MAX_KEYS - 1; index += 1) {
      await scope.commit(new Map([[`key_${index}`, index]]));
    }
    await assert.rejects(scope.commit(new Map([['key_overflow', 1]])), /256/);
    // 更新已有 key 不受上限影响；删除后可再新增。
    await scope.commit(new Map([['key_0', 999]]));
    await scope.commit(new Map([['key_1', null]]));
    await scope.commit(new Map([['key_1', 1]]));
    await store.close();
  });
});

test('a single batch cannot bypass the 256-key limit', async () => {
  await withRoot(async (root) => {
    const store = createKeyStore({ root, logger: logger() });
    const scope = await store.openScope(null);
    const initial = new Map();
    for (let index = 0; index < MAX_KEYS - 1; index += 1) {
      initial.set(`k${index}`, index);
    }
    await scope.commit(initial);
    assert.equal(scope.count(), MAX_KEYS - 1);

    const overflow = new Map();
    for (let index = 0; index < 5; index += 1) {
      overflow.set(`overflow${index}`, index);
    }
    await assert.rejects(scope.commit(overflow), /256/);
    assert.equal(scope.count(), MAX_KEYS - 1);
    assert.equal(scope.has('overflow0'), false);
    await store.close();
  });
});

test('tombstone survives reload and a later set wins', async () => {
  await withRoot(async (root) => {
    const first = createKeyStore({ root, logger: logger() });
    const scope = await first.openScope(null);
    await scope.commit(new Map([['k', 1], ['k', null]]));
    await first.close();

    const second = createKeyStore({ root, logger: logger() });
    const reloaded = await second.openScope(null);
    assert.equal(reloaded.get('k'), undefined);
    await reloaded.commit(new Map([['k', 2]]));
    await second.close();

    const third = createKeyStore({ root, logger: logger() });
    const again = await third.openScope(null);
    assert.equal(again.get('k'), 2);
    await third.close();
  });
});

test('openScope tolerates a missing file and skips bad records', async () => {
  await withRoot(async (root) => {
    const file = path.join(root, 'global', 'keys.jsonl');
    await mkdir(path.dirname(file), { recursive: true });
    const good = buildKeyRecord('set', 'good', 1, 1);
    await writeFile(file, `${JSON.stringify(good)}\nnot-json\n{"v":2,"op":"set","key":"bad","value":1,"time":1}\n`, 'utf8');
    const log = logger();
    const store = createKeyStore({ root, logger: log });
    const scope = await store.openScope(null);
    assert.equal(scope.get('good'), 1);
    assert.equal(scope.get('bad'), undefined);
    assert.ok(log.lines.some(([level]) => level === 'warn'));
    await store.close();
  });
});

test('openScope fails open when keys.jsonl cannot be read', async () => {
  await withRoot(async (root) => {
    const file = path.join(root, 'global', 'keys.jsonl');
    await mkdir(file, { recursive: true });
    const log = logger();
    const store = createKeyStore({ root, logger: log });
    const scope = await store.openScope(null);
    assert.equal(scope.count(), 0);
    assert.ok(log.lines.some(([level]) => level === 'error'));
    await store.close();
  });
});

test('compaction triggers from lines or bytes, and does not repeat after a pass', async () => {
  await withRoot(async (root) => {
    const file = path.join(root, 'global', 'keys.jsonl');
    await mkdir(path.dirname(file), { recursive: true });
    const lines = [];
    for (let index = 0; index < COMPACT_LINES; index += 1) {
      lines.push(JSON.stringify(buildKeyRecord('set', 'hot', index, index)));
    }
    await writeFile(file, `${lines.join('\n')}\n`, 'utf8');

    const store = createKeyStore({ root, logger: logger() });
    const scope = await store.openScope(null);
    assert.equal(scope.get('hot'), COMPACT_LINES - 1);
    await store.close();

    assert.equal(shouldCompact(COMPACT_LINES, 0), true);
    assert.equal(shouldCompact(0, COMPACT_BYTES), true);
    const second = createKeyStore({ root, logger: logger() });
    await second.openScope(null);
    await second.close();

    const compacted = await readFile(file, 'utf8');
    assert.equal(compacted.trim().split('\n').length, 1, 'one active key after compaction');
    assert.equal(JSON.parse(compacted.trim()).key, 'hot');
  });
});

test('expression context: storeKey is action-only, readKey works in filter, read-your-writes', () => {
  const engine = createExpressionEngine({
    signatures: SPECIAL_FUNCTION_SIGNATURES,
    strictCalls: true,
  });
  const values = new Map([['k', 7]]);
  const keyStore = {
    hasScope: () => true,
    getScope: () => ({
      has: (key) => values.has(key),
      count: () => values.size,
    }),
    get: (fullKey) => values.get(fullKey.replace('s1/', '')),
  };
  const taskStorage = {
    getVar: () => undefined,
    getVarFullNameWr: () => 's1/x',
    getVarFullNameRd: () => null,
  };
  const make = () => createEvalContext({
    task: { taskId: 't1', sessionId: 's1', state: null },
    taskStorage,
    keyStore,
    poolStore: { draw: () => [] },
    expressionEngine: engine,
    logger: {},
  });

  const action = make();
  const program = engine.compile('storeKey("k", 8); x = readKey("k")', { mode: 'action' });
  engine.evaluate(program, action.context);
  assert.deepEqual([...action.keyChanges], [['s1/k', 8]]);

  const filter = make();
  const filterProgram = engine.compile('readKey("k", 0) == 7', { mode: 'filter' });
  assert.equal(engine.evaluate(filterProgram, filter.context), true);

  assert.throws(
    () => engine.compile('storeKey("k", 1)', { mode: 'filter' }),
    (error) => error.code === 'function-mode-denied',
  );
});

test('expression context rejects unloaded scopes, cross-scope writes and missing keyStore', () => {
  const engine = createExpressionEngine({
    signatures: SPECIAL_FUNCTION_SIGNATURES,
    strictCalls: true,
  });
  const taskStorage = {
    getVar: () => undefined,
    getVarFullNameWr: () => 's1/x',
    getVarFullNameRd: () => null,
  };
  const task = { taskId: 't1', sessionId: 's1', state: null };
  const program = engine.compile('storeKey("k", 1)', { mode: 'action' });

  const unloaded = createEvalContext({
    task,
    taskStorage,
    keyStore: { hasScope: () => false, getScope: () => undefined, get: () => undefined },
    poolStore: { draw: () => [] },
    expressionEngine: engine,
    logger: {},
  });
  assert.throws(() => engine.evaluate(program, unloaded.context), /未加载/);

  const crossScope = createEvalContext({
    task,
    taskStorage,
    keyStore: { hasScope: () => true, getScope: () => ({ has: () => false, count: () => 0 }), get: () => undefined },
    poolStore: { draw: () => [] },
    expressionEngine: engine,
    logger: {},
  });
  const globalProgram = engine.compile('storeKey("global/k", 1)', { mode: 'action' });
  assert.throws(() => engine.evaluate(globalProgram, crossScope.context), /全局/);

  const missing = createEvalContext({
    task,
    taskStorage,
    keyStore: undefined,
    poolStore: { draw: () => [] },
    expressionEngine: engine,
    logger: {},
  });
  assert.throws(() => engine.evaluate(program, missing.context), /未装配/);
});

test('updatedAt is tracked per key, survives reload, and disappears on delete', async () => {
  await withRoot(async (root) => {
    let now = 1000;
    const clock = { now: () => now };
    const store = createKeyStore({ root, clock, logger: logger() });
    const scope = await store.openScope(null);
    await scope.commit(new Map([['a', 1]]));
    now = 2000;
    await scope.commit(new Map([['a', 2], ['b', 'x']]));
    assert.deepEqual(scope.list(), [
      { key: 'a', value: 2, updatedAt: 2000 },
      { key: 'b', value: 'x', updatedAt: 2000 },
    ]);

    now = 3000;
    await scope.commit(new Map([['b', null]]));
    assert.deepEqual(scope.list(), [{ key: 'a', value: 2, updatedAt: 2000 }]);
    await store.close();

    const again = createKeyStore({ root, clock, logger: logger() });
    const reloaded = await again.openScope(null);
    assert.deepEqual(reloaded.list(), [{ key: 'a', value: 2, updatedAt: 2000 }]);
    await again.close();
  });
});

test('compaction keeps each key original time instead of the compact time', async () => {
  await withRoot(async (root) => {
    const file = path.join(root, 'global', 'keys.jsonl');
    await mkdir(path.dirname(file), { recursive: true });
    const lines = [];
    for (let index = 0; index < COMPACT_LINES; index += 1) {
      lines.push(JSON.stringify(buildKeyRecord('set', 'hot', index, 1)));
    }
    lines.push(JSON.stringify(buildKeyRecord('set', 'cold', 'x', 2)));
    await writeFile(file, `${lines.join('\n')}\n`, 'utf8');

    const store = createKeyStore({ root, clock: { now: () => 9999 }, logger: logger() });
    const scope = await store.openScope(null);
    assert.deepEqual(scope.list(), [
      { key: 'cold', value: 'x', updatedAt: 2 },
      { key: 'hot', value: COMPACT_LINES - 1, updatedAt: 1 },
    ]);
    await store.close();

    const text = await readFile(file, 'utf8');
    assert.match(text, /"key":"hot".*"time":1/);
    assert.match(text, /"key":"cold".*"time":2/);
  });
});
