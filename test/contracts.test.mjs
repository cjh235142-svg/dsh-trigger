import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTRACTS_VERSION,
  ERROR_CODE,
  INTEROP_API_VERSION,
  INTEROP_IN_EVENT,
  INTEROP_IN_PREFIX,
  INTEROP_OUT_PREFIX,
  INTEROP_SERVICE_NAME,
  OPT,
  RESULT,
  SLOT,
  TASK_STATE_VAR_NAMES,
  isOpt,
  isSlot,
} from '../src/contracts/index.js';

test('contract constants are frozen and stable', () => {
  assert.equal(CONTRACTS_VERSION, 1);
  assert.ok(Object.isFrozen(SLOT));
  assert.ok(Object.isFrozen(OPT));
  assert.ok(Object.isFrozen(RESULT));
  assert.ok(Object.isFrozen(ERROR_CODE));
  assert.deepEqual(SLOT, { TRIGGER: 'trigger', DELAY: 'delay' });
  assert.deepEqual(OPT, { TRIGGER: 'trigger', COMMAND: 'command' });
  assert.equal(RESULT.DELAYED, 'delayed');
  assert.equal(ERROR_CODE.UNAUTHORIZED, 'unauthorized');
  assert.equal(ERROR_CODE.INTEROP_CLOSED, 'interop-closed');
});

test('plugin interop constants are stable', () => {
  assert.equal(INTEROP_SERVICE_NAME, 'dshTrigger');
  assert.equal(INTEROP_API_VERSION, 1);
  assert.equal(INTEROP_IN_EVENT, 'dsh-trigger.in');
  assert.equal(INTEROP_IN_PREFIX, 'dsh-trigger.in/');
  assert.equal(INTEROP_OUT_PREFIX, 'dsh-trigger.out/');
});

test('slot and opt guards accept only declared values', () => {
  assert.equal(isSlot('trigger'), true);
  assert.equal(isSlot('delay'), true);
  assert.equal(isSlot('other'), false);
  assert.equal(isSlot(null), false);

  assert.equal(isOpt('trigger'), true);
  assert.equal(isOpt('command'), true);
  for (const legacy of ['insert', 'update', 'delete']) {
    assert.equal(isOpt(legacy), false, `旧的占位 opt 不再是合法值: ${legacy}`);
  }
  assert.equal(isOpt('other'), false);
  assert.equal(isOpt(undefined), false);
});

test('task state variable names are frozen and stable', () => {
  assert.ok(Object.isFrozen(TASK_STATE_VAR_NAMES));
  assert.deepEqual([...TASK_STATE_VAR_NAMES], [
    'executedToday',
    'executedTotal',
    'lastActionTime',
  ]);
});
