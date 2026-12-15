/**
 * B19 interop：只读变量/KV Service 的契约测试。
 *
 * 先于实现编写：createInterop 目前尚不存在，预期失败。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { StoreError } from '../../src/core/errors.js';
import { createInterop } from '../../src/interop/read-service.js';

/** @param {unknown} error @param {string} code */
function hasCode(error, code) {
  return error instanceof StoreError && error.code === code;
}

function makeLogger() {
  const entries = [];
  const record = (level) => (...args) => entries.push({ level, args });
  return {
    logger: { debug: record('debug'), info: record('info'), warn: record('warn'), error: record('error') },
    entries,
  };
}

function makeTaskStorage() {
  const vars = new Map();
  return {
    vars,
    getVarFullNameRd(scopeId, taskId, name) {
      const slash = name.indexOf('/');
      if (slash !== -1) {
        return vars.has(name) ? name : null;
      }
      if (scopeId !== null && vars.has(`${scopeId}/${name}`)) {
        return `${scopeId}/${name}`;
      }
      return vars.has(`global/${name}`) ? `global/${name}` : null;
    },
    getVar(scopeId, taskId, name) {
      const full = this.getVarFullNameRd(scopeId, taskId, name);
      return full === null ? undefined : vars.get(full);
    },
    getVarIterator(scopeId, options = {}) {
      const includeGlobal = options.includeGlobal !== false;
      const prefix = scopeId === null ? 'global/' : `${scopeId}/`;
      return [...vars]
        .filter(([key]) => {
          if (key.startsWith(prefix)) return true;
          return includeGlobal && key.startsWith('global/');
        })
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
  };
}

function makeKeyStore() {
  const scopes = new Map();
  return {
    scopes,
    seed(scopeId, key, value) {
      const scope = scopes.get(scopeId) ?? new Map();
      scope.set(key, value);
      scopes.set(scopeId, scope);
    },
    get(fullKey) {
      const slash = fullKey.indexOf('/');
      const scopeId = fullKey.slice(0, slash) === 'global' ? null : fullKey.slice(0, slash);
      return scopes.get(scopeId)?.get(fullKey.slice(slash + 1));
    },
    getScope(scopeId) {
      const scope = scopes.get(scopeId);
      if (scope === undefined) return undefined;
      return {
        list: () => [...scope].map(([key, value]) => ({ key, value })),
      };
    },
  };
}

function makeLifecycle() {
  const calls = [];
  return {
    calls,
    async ensureScope(scopeId) {
      calls.push(scopeId);
    },
  };
}

function makeProvide() {
  const calls = [];
  return {
    calls,
    provide(name, value) {
      calls.push({ name, value });
      return () => {};
    },
  };
}

function makeInterop(overrides = {}) {
  const lifecycle = overrides.lifecycle ?? makeLifecycle();
  const taskStorage = overrides.taskStorage ?? makeTaskStorage();
  const keyStore = overrides.keyStore ?? makeKeyStore();
  const provide = overrides.provideImpl ?? makeProvide();
  const log = makeLogger();
  const interop = createInterop({
    lifecycle,
    taskStorage,
    keyStore,
    provide: provide.provide,
    pluginVersion: '9.9.9-test',
    logger: log.logger,
  });
  return { interop, lifecycle, taskStorage, keyStore, provide: provide.calls, log };
}

test('interop: 注册 dshTrigger，暴露 apiVersion/pluginVersion/capabilities', () => {
  const { interop, provide } = makeInterop();
  assert.equal(provide.length, 1);
  assert.equal(provide[0].name, 'dshTrigger');
  assert.equal(interop.api, provide[0].value);
  assert.equal(interop.api.apiVersion, 1);
  assert.equal(interop.api.pluginVersion, '9.9.9-test');
  assert.deepEqual(interop.api.capabilities, ['variables.read', 'kv.read']);
});

test('interop: getVariable 会话裸名优先本会话，再回退 global', async () => {
  const { interop, taskStorage } = makeInterop();
  taskStorage.vars.set('sess-1/x', 1);
  taskStorage.vars.set('global/y', 2);

  assert.deepEqual(await interop.api.getVariable({ scope: 'sess-1', name: 'x' }), {
    name: 'sess-1/x',
    value: 1,
  });
  assert.deepEqual(await interop.api.getVariable({ scope: 'sess-1', name: 'y' }), {
    name: 'global/y',
    value: 2,
  });
  assert.equal(await interop.api.getVariable({ scope: 'sess-1', name: 'missing' }), null);
});

test('interop: getVariable 显式 global/会话名只读对应作用域', async () => {
  const { interop, taskStorage } = makeInterop();
  taskStorage.vars.set('global/x', 'g');
  taskStorage.vars.set('sess-1/x', 's');
  taskStorage.vars.set('sess-2/x', 'other');

  assert.deepEqual(await interop.api.getVariable({ scope: 'global', name: 'x' }), {
    name: 'global/x',
    value: 'g',
  });
  assert.deepEqual(await interop.api.getVariable({ scope: 'sess-1', name: 'global/x' }), {
    name: 'global/x',
    value: 'g',
  });
  assert.deepEqual(await interop.api.getVariable({ scope: 'sess-1', name: 'sess-1/x' }), {
    name: 'sess-1/x',
    value: 's',
  });
  assert.deepEqual(await interop.api.getVariable({ scope: 'sess-1', name: 'sess-2/x' }), {
    name: 'sess-2/x',
    value: 'other',
  });
});

test('interop: listVariables 默认含 global，可关闭；返回完整名', async () => {
  const { interop, taskStorage } = makeInterop();
  taskStorage.vars.set('sess-1/a', 1);
  taskStorage.vars.set('global/b', 2);

  assert.deepEqual(await interop.api.listVariables({ scope: 'sess-1' }), [
    { name: 'global/b', value: 2 },
    { name: 'sess-1/a', value: 1 },
  ]);
  assert.deepEqual(await interop.api.listVariables({ scope: 'sess-1', includeGlobal: false }), [
    { name: 'sess-1/a', value: 1 },
  ]);
  assert.deepEqual(await interop.api.listVariables({ scope: 'global' }), [
    { name: 'global/b', value: 2 },
  ]);
});

test('interop: getKV 会话裸名优先本会话，再回退 global；缺失 null', async () => {
  const { interop, keyStore } = makeInterop();
  keyStore.seed('sess-1', 'k', 's');
  keyStore.seed(null, 'k2', 'g');

  assert.deepEqual(await interop.api.getKV({ scope: 'sess-1', key: 'k' }), {
    key: 'sess-1/k',
    value: 's',
  });
  assert.deepEqual(await interop.api.getKV({ scope: 'sess-1', key: 'k2' }), {
    key: 'global/k2',
    value: 'g',
  });
  assert.equal(await interop.api.getKV({ scope: 'sess-1', key: 'missing' }), null);
  assert.deepEqual(await interop.api.getKV({ scope: 'sess-1', key: 'global/k2' }), {
    key: 'global/k2',
    value: 'g',
  });
});

test('interop: listKV 只列目标 scope，返回完整 key', async () => {
  const { interop, keyStore } = makeInterop();
  keyStore.seed('sess-1', 'b', 2);
  keyStore.seed('sess-1', 'a', 1);
  keyStore.seed(null, 'g', 3);

  assert.deepEqual(await interop.api.listKV({ scope: 'sess-1' }), [
    { key: 'sess-1/a', value: 1 },
    { key: 'sess-1/b', value: 2 },
  ]);
  assert.deepEqual(await interop.api.listKV({ scope: 'global' }), [
    { key: 'global/g', value: 3 },
  ]);
});

test('interop: 读之前 ensureScope；会话读取同时确保 global 已打开', async () => {
  const { interop, lifecycle, taskStorage } = makeInterop();
  taskStorage.vars.set('global/y', 2);
  await interop.api.getVariable({ scope: 'sess-1', name: 'y' });
  assert.deepEqual(lifecycle.calls, ['sess-1', null]);
});

test('interop: 非法 scope/name → invalid-input', async () => {
  const { interop } = makeInterop();
  for (const scope of ['', '   ', 42, []]) {
    await assert.rejects(
      () => interop.api.getVariable({ scope, name: 'x' }),
      (error) => hasCode(error, 'invalid-input'),
      String(scope),
    );
  }
  await assert.rejects(
    () => interop.api.getVariable({ scope: 'global', name: '' }),
    (error) => hasCode(error, 'invalid-input'),
  );
});

test('interop: close 幂等，之后读方法返回 interop-closed，disposer 只调用一次', async () => {
  let disposed = 0;
  const { interop } = makeInterop({
    provideImpl: {
      provide() {
        return () => {
          disposed += 1;
        };
      },
    },
  });

  await interop.close();
  await interop.close();
  assert.equal(disposed, 1);
  await assert.rejects(
    () => interop.api.getVariable({ scope: 'global', name: 'x' }),
    (error) => hasCode(error, 'interop-closed'),
  );
});

test('interop: 无 provide 时跳过注册，不抛错', async () => {
  const log = makeLogger();
  const interop = createInterop({
    lifecycle: makeLifecycle(),
    taskStorage: makeTaskStorage(),
    keyStore: makeKeyStore(),
    provide: undefined,
    pluginVersion: '9.9.9-test',
    logger: log.logger,
  });
  assert.equal(interop.api, null);
  await assert.doesNotReject(() => interop.close());
  assert.equal(log.entries.some((entry) => entry.level === 'warn' || entry.level === 'info'), true);
});

test('interop: provide 抛重复服务名时跳过，不抛错', async () => {
  const log = makeLogger();
  const interop = createInterop({
    lifecycle: makeLifecycle(),
    taskStorage: makeTaskStorage(),
    keyStore: makeKeyStore(),
    provide() {
      throw new Error('service "dshTrigger" has been registered');
    },
    pluginVersion: '9.9.9-test',
    logger: log.logger,
  });
  assert.equal(interop.api, null);
  assert.equal(log.entries.some((entry) => entry.level === 'error'), true);
});
