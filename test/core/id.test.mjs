import test from 'node:test';
import assert from 'node:assert/strict';

import { newId, newTaskId } from '../../src/core/id.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('newId returns UUID v4', () => {
  const id = newId();
  assert.match(id, UUID_V4);
});

test('newTaskId returns UUID v4 and is unique', () => {
  const ids = new Set(Array.from({ length: 100 }, () => newTaskId()));
  assert.equal(ids.size, 100);
  for (const id of ids) {
    assert.match(id, UUID_V4);
  }
});
