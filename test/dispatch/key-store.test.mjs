import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createActionExecutor } from '../../src/action-exec/index.js';
import { createEvalFunctions } from '../../src/action-exec/functions.js';
import { SPECIAL_FUNCTION_SIGNATURES } from '../../src/action-exec/specials.js';
import { createExpressionEngine } from '../../src/expression/index.js';
import { createKeyStore } from '../../src/key-store/index.js';
import { makeClock, makeDispatcher, makeLogger, makeTask, makeTaskStorage } from './helpers.mjs';

test('dispatcher commits action keyChanges after a successful round', async () => {
  const commits = [];
  const keyStore = {
    get() {},
    async commit(changes) {
      commits.push([...changes]);
    },
  };
  const actionExecutor = {
    createTimeSnapshot: () => ({ timestamp: 1_000_000 }),
    runFilter: () => true,
    evaluateFilter: () => true,
    runAction: () => ({
      value: null,
      changes: new Map(),
      keyChanges: new Map([['sess-1/k', 7]]),
      events: [],
      prompts: [],
    }),
  };
  const task = makeTask({ taskId: 'task-kv', sessionId: 'sess-1', action: {} });
  const h = makeDispatcher({ actionExecutor, keyStore });
  h.taskStorage.add(task);

  const result = await h.dispatcher.executeTask({ rootTask: task });
  assert.equal(result.status, 'ok');
  assert.deepEqual(commits, [[['sess-1/k', 7]]]);
});

test('dispatcher drops keyChanges when the action fails', async () => {
  const commits = [];
  const keyStore = {
    get() {},
    async commit(changes) {
      commits.push([...changes]);
    },
  };
  const actionExecutor = {
    createTimeSnapshot: () => ({ timestamp: 1_000_000 }),
    runFilter: () => true,
    evaluateFilter: () => true,
    runAction: () => {
      const error = new Error('action failed');
      error.code = 'invalid-input';
      throw error;
    },
  };
  const task = makeTask({ taskId: 'task-kv-fail', sessionId: 'sess-1', action: {} });
  const h = makeDispatcher({ actionExecutor, keyStore });
  h.taskStorage.add(task);

  const result = await h.dispatcher.executeTask({ rootTask: task });
  assert.equal(result.status, 'error');
  assert.deepEqual(commits, []);
});

test('end-to-end: dispatcher → real keyStore → keys.jsonl → reload', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-trigger-kv-e2e-'));
  try {
    const clock = makeClock(1_000_000);
    const log = makeLogger();
    const keyStore = createKeyStore({ root, clock, logger: log.logger });
    await keyStore.openScope(null);
    await keyStore.openScope('sess-1');

    const taskStorage = makeTaskStorage();
    const poolStore = { draw: () => [] };
    const engine = createExpressionEngine({
      functions: createEvalFunctions({ poolStore }),
      signatures: SPECIAL_FUNCTION_SIGNATURES,
      strictCalls: true,
    });
    const actionExecutor = createActionExecutor({
      taskStorage,
      keyStore,
      poolStore,
      expressionEngine: engine,
      clock,
      timeZone: 'UTC',
      logger: log.logger,
    });
    const action = engine.compile('storeKey("sess-1/k", 7); storeKey("global/g", 9)', { mode: 'action' });
    const task = makeTask({ taskId: 'task-kv-e2e', sessionId: null, action });
    const h = makeDispatcher({ taskStorage, actionExecutor, keyStore, clock });
    h.taskStorage.add(task);

    const result = await h.dispatcher.executeTask({ rootTask: task });
    assert.equal(result.status, 'ok');
    await keyStore.flush();
    assert.equal(keyStore.get('sess-1/k'), 7);
    assert.equal(keyStore.get('global/g'), 9);

    const sessionFile = path.join(root, 'sessions', Buffer.from('sess-1').toString('base64url'), 'keys.jsonl');
    const globalFile = path.join(root, 'global', 'keys.jsonl');
    assert.match(await readFile(sessionFile, 'utf8'), /"key":"k","value":7/);
    assert.match(await readFile(globalFile, 'utf8'), /"key":"g","value":9/);

    await keyStore.close();
    const reloaded = createKeyStore({ root, clock, logger: log.logger });
    await reloaded.openScope('sess-1');
    await reloaded.openScope(null);
    assert.equal(reloaded.get('sess-1/k'), 7);
    assert.equal(reloaded.get('global/g'), 9);
    await reloaded.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
