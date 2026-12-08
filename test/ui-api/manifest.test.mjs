/**
 * P2 §6.1/§6.2/§8-1：手写 Typert manifest 与共享方法表。
 *
 * 锁三件事：
 * - manifest 形状（package/face/schemas/model/events/invocations）；
 * - 所有 codec 为 src-json（Host 侧），零参方法不声明 parameters；
 * - INVOCATION_SPECS ↔ SERVICE_MEMBERS ↔ TriggerService.prototype 三方一致。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  INVOCATION_SPECS,
  REMOTE_NAMESPACE,
  REMOTE_PACKAGE,
  REMOTE_SERVICE_EXPORT,
  SERVICE_MEMBERS,
  buildInvocations,
  srcJsonCodec,
  strictCodec,
} from '../../src/ui-api/remote-spec.js'
import { TYPERT_MANIFEST } from '../../src/ui-api/manifest.js'
import { createTriggerServiceClass } from '../../src/ui-api/service.js'

/** 零参方法（不看 request）。 */
const ZERO_ARG_METHODS = ['catalogSessions', 'pools', 'security', 'runtimeInfo']

/** 取类的可调用原型方法名（排除 constructor）。 */
function prototypeMethods(Class) {
  return Object.getOwnPropertyNames(Class.prototype)
    .filter((name) => name !== 'constructor')
    .sort()
}

test('manifest: package/face/schemas/model 形状符合 registry 要求', () => {
  assert.equal(TYPERT_MANIFEST.package, 'dsh-trigger-task')
  assert.equal(TYPERT_MANIFEST.face, 'host')
  assert.deepEqual(TYPERT_MANIFEST.schemas, [])

  const model = TYPERT_MANIFEST.model
  assert.equal(Array.isArray(model.services), true)
  assert.equal(model.services.length, 1)
  const service = model.services[0]
  assert.equal(service.key, 'trigger')
  assert.equal(service.key, REMOTE_NAMESPACE)
  assert.equal(service.exportName, REMOTE_SERVICE_EXPORT)
  assert.equal(typeof service.description, 'string')
  assert.ok(service.description.length > 0)
  assert.equal(typeof service.summary, 'string')
  assert.deepEqual(service.tags, [])
  assert.deepEqual(service.members, SERVICE_MEMBERS)

  // 变更通知走 revision 轮询：不声明任何 forwarded event。
  assert.deepEqual(model.events, [])
  assert.deepEqual(model.objects, [])
})

test('manifest: invocations 与 INVOCATION_SPECS 一一对应、id/namespace 唯一', () => {
  const invocations = TYPERT_MANIFEST.invocations
  assert.equal(invocations.length, INVOCATION_SPECS.length)

  const ids = new Set()
  const wires = new Set()
  for (const descriptor of invocations) {
    assert.equal(descriptor.id, `dsh-trigger-task#trigger/${descriptor.method}`)
    assert.equal(ids.has(descriptor.id), false, `重复 id: ${descriptor.id}`)
    ids.add(descriptor.id)

    const wire = `${descriptor.namespace}/${descriptor.method}`
    assert.equal(wires.has(wire), false, `重复 namespace/method: ${wire}`)
    wires.add(wire)

    assert.equal(descriptor.service, 'trigger')
    assert.equal(descriptor.namespace, 'trigger')
    assert.deepEqual(descriptor.invocation, { kind: 'direct' })

    for (const parameter of descriptor.parameters) {
      assert.equal(parameter.name, 'request')
      assert.equal(parameter.wire, 'request')
      assert.equal(parameter.source, 'json')
      assert.equal(parameter.codec.mode, 'src-json')
      assert.match(parameter.codec.typeSymbol, /^dsh-trigger-task#[A-Za-z]+$/)
    }
    assert.equal(descriptor.result.mode, 'src-json')
    assert.equal(descriptor.result.typeSymbol, 'dsh-trigger-task#Json')
  }

  assert.deepEqual(
    invocations.map((descriptor) => descriptor.method).sort(),
    INVOCATION_SPECS.map((spec) => spec.method).sort(),
  )
})

test('manifest: 零参方法不声明 parameters；其余方法只有一个 request 参数', () => {
  const byMethod = new Map(
    TYPERT_MANIFEST.invocations.map((descriptor) => [descriptor.method, descriptor]),
  )
  for (const method of ZERO_ARG_METHODS) {
    assert.deepEqual(byMethod.get(method).parameters, [], method)
  }
  for (const descriptor of TYPERT_MANIFEST.invocations) {
    if (ZERO_ARG_METHODS.includes(descriptor.method)) {
      continue
    }
    assert.equal(descriptor.parameters.length, 1, descriptor.method)
    assert.equal(descriptor.parameters[0].wire, 'request', descriptor.method)
  }
})

test('manifest: manifest 可无损 JSON（无函数/undefined，冻结不影响序列化）', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(TYPERT_MANIFEST)), TYPERT_MANIFEST)
})

test('remote-spec: buildInvocations(strictCodec) 产出 strict 参数 codec（P3 客户端复用）', () => {
  const invocations = buildInvocations(strictCodec)
  assert.equal(invocations.length, INVOCATION_SPECS.length)
  for (const descriptor of invocations) {
    for (const parameter of descriptor.parameters) {
      assert.equal(parameter.codec.mode, 'strict')
      assert.equal(typeof parameter.codec.create, 'function')
      assert.deepEqual(parameter.codec.create(), {})
    }
  }
  // 结果 codec 走 Host 的 src-json（客户端 $mount 接受）。
  assert.equal(invocations[0].result.mode, 'src-json')
})

test('remote-spec: srcJsonCodec/strictCodec 形状', () => {
  assert.deepEqual(srcJsonCodec('dsh-trigger-task#X'), { mode: 'src-json', typeSymbol: 'dsh-trigger-task#X' })
  const strict = strictCodec('dsh-trigger-task#X')
  assert.equal(strict.mode, 'strict')
  assert.equal(strict.typeSymbol, 'dsh-trigger-task#X')
  assert.deepEqual(strict.create(), {})
})

test('合约: INVOCATION_SPECS ↔ SERVICE_MEMBERS ↔ TriggerService.prototype 三方一致', () => {
  const specNames = INVOCATION_SPECS.map((spec) => spec.method)
  assert.equal(new Set(specNames).size, specNames.length, '方法名唯一')

  const memberNames = SERVICE_MEMBERS.map((member) => member.name)
  assert.equal(new Set(memberNames).size, memberNames.length, 'members 名唯一')
  assert.deepEqual([...memberNames].sort(), [...specNames].sort(), '方法表与 members 一致')

  for (const member of SERVICE_MEMBERS) {
    assert.equal(member.kind, 'method')
    assert.match(member.signature, new RegExp(`^${member.name}\\(.*\\): Promise<Json>$`))
  }

  const TriggerService = createTriggerServiceClass({
    TypertRemoteService: class {
      constructor(ctx, key) {
        this.ctx = ctx
        this.name = key
      }
    },
    createRemoteError: (code, message, details) => ({ code, message, details }),
  })
  assert.deepEqual(prototypeMethods(TriggerService), [...specNames].sort(), 'service 方法集合一致')
  assert.equal(typeof TriggerService.prototype.constructor, 'function')
})
