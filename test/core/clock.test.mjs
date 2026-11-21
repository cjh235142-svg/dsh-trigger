import test from 'node:test';
import assert from 'node:assert/strict';

import { createClock, systemClock } from '../../src/core/clock.js';

test('systemClock.now returns a Unix millisecond timestamp', () => {
  const before = Date.now();
  const value = systemClock.now();
  const after = Date.now();

  assert.equal(typeof value, 'number');
  assert.ok(value >= before && value <= after);
});

test('createClock applies overrides', () => {
  let scheduled;
  let cleared;
  const clock = createClock({
    now: () => 42,
    setTimeout: (callback, delayMs) => {
      scheduled = { callback, delayMs };
      return 'handle';
    },
    clearTimeout: (handle) => {
      cleared = handle;
    },
  });

  assert.equal(clock.now(), 42);
  const handle = clock.setTimeout(() => {}, 250);
  assert.equal(handle, 'handle');
  assert.equal(scheduled.delayMs, 250);
  clock.clearTimeout('handle');
  assert.equal(cleared, 'handle');
});

test('createClock without overrides uses systemClock behavior', () => {
  const clock = createClock();
  assert.equal(clock.now, systemClock.now);
  assert.equal(clock.setTimeout, systemClock.setTimeout);
  assert.equal(clock.clearTimeout, systemClock.clearTimeout);
});
