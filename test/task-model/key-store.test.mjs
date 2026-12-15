import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createKeyStore } from '../../src/key-store/index.js';
import { createTaskStorage } from '../../src/task-model/index.js';
import { makeConfigStore, makeLogger, makeStateStore } from './helpers.mjs';

test('TaskStorage opens/drops the KV scope with the task scope', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-trigger-kv-scope-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const keyStore = createKeyStore({ root, logger: makeLogger().logger });
  const storage = createTaskStorage({
    configStore: makeConfigStore(),
    stateStore: makeStateStore(),
    keyStore,
    logger: makeLogger().logger,
  });
  t.after(() => storage.close());

  await storage.openScope(null);
  await storage.openScope('s1');
  assert.equal(keyStore.hasScope(null), true);
  assert.equal(keyStore.hasScope('s1'), true);

  await keyStore.getScope('s1').commit(new Map([['k', 1]]));
  assert.equal(keyStore.get('s1/k'), 1);

  await storage.closeKeyScope('s1');
  assert.equal(keyStore.hasScope('s1'), false);
  storage.removeScope('s1');
  assert.equal(keyStore.hasScope('s1'), false);
});
