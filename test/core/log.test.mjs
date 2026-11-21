import test from 'node:test';
import assert from 'node:assert/strict';

import { createLogger } from '../../src/core/log.js';

function captureSink() {
  const calls = [];
  const sink = {};
  for (const level of ['debug', 'info', 'warn', 'error']) {
    sink[level] = (...args) => calls.push({ level, args });
  }
  return { calls, sink };
}

test('logger prefixes scope and forwards to the matching sink method', () => {
  const { calls, sink } = captureSink();
  const logger = createLogger('engine', { sink });

  logger.info('ready', { count: 2 });

  assert.deepEqual(calls, [
    { level: 'info', args: ['[engine]', 'ready', { count: 2 }] },
  ]);
});

test('logger filters below configured level', () => {
  const { calls, sink } = captureSink();
  const logger = createLogger('engine', { sink, level: 'warn' });

  logger.debug('debug');
  logger.info('info');
  logger.warn('warn');

  assert.deepEqual(calls, [{ level: 'warn', args: ['[engine]', 'warn'] }]);
});

test('logger falls back to sink.log when level method is missing', () => {
  const calls = [];
  const sink = { log: (...args) => calls.push(args) };
  const logger = createLogger('engine', { sink, level: 'error' });

  logger.error('boom');

  assert.deepEqual(calls, [['[engine]', 'boom']]);
});
