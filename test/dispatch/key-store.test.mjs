import test from 'node:test';
import assert from 'node:assert/strict';

import { makeDispatcher, makeTask } from './helpers.mjs';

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
