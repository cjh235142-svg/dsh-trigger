/**
 * B20 Remote 共享规格（纯数据，Host manifest 与 P3 客户端共用）。
 *
 * 这里是"方法表"的唯一来源：
 * - Host（`manifest.js`）用 `buildInvocations(srcJsonCodec)` 生成 Typert descriptor；
 * - Client（P3）用 `buildInvocations(strictCodec)` + `$mount` 挂载同一张表；
 * - `SERVICE_MEMBERS` 是 `model.services[].members`，与 `INVOCATION_SPECS` 一一对应；
 * - 合约测试锁 `INVOCATION_SPECS` ↔ `SERVICE_MEMBERS` ↔ `TriggerService.prototype` 三方一致。
 *
 * 参数统一为单参 `request`（JSON）；零参方法不声明 parameters；结果统一 `Json`。
 * 本文件不 import 任何模块（含宿主包），可被两侧直接复制/打包。
 */

/** Typert manifest 的 package 名（服务类名与之一致）。 */
export const REMOTE_PACKAGE = 'dsh-trigger-task'

/** Remote 命名空间 / Cordis service key / invocation service。 */
export const REMOTE_NAMESPACE = 'trigger'

/** manifest 里服务类的导出名（与 entry 装配的服务类同名，便于反射/调试）。 */
export const REMOTE_SERVICE_EXPORT = 'TriggerService'

/**
 * 方法表（顺序即 manifest 中的顺序：先读后写）。
 *
 * `parameters` 是 `[wire 名, 类型符号]` 二元组；`source` 固定 `'json'`。
 *
 * @typedef {object} InvocationSpec
 * @property {string} method
 * @property {ReadonlyArray<readonly [string, string]>} parameters
 * @property {string} result
 */

/** @type {ReadonlyArray<InvocationSpec>} */
export const INVOCATION_SPECS = Object.freeze([
  // —— 读（14）——
  Object.freeze({
    method: 'dashboard',
    parameters: Object.freeze([['request', 'DashboardRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'catalog',
    parameters: Object.freeze([['request', 'CatalogRequest']]),
    result: 'Json',
  }),
  Object.freeze({ method: 'catalogSessions', parameters: Object.freeze([]), result: 'Json' }),
  Object.freeze({
    method: 'task',
    parameters: Object.freeze([['request', 'TaskRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'occurrences',
    parameters: Object.freeze([['request', 'OccurrencesRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'history',
    parameters: Object.freeze([['request', 'HistoryRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'variables',
    parameters: Object.freeze([['request', 'VariablesRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'kv',
    parameters: Object.freeze([['request', 'KvRequest']]),
    result: 'Json',
  }),
  Object.freeze({ method: 'pools', parameters: Object.freeze([]), result: 'Json' }),
  Object.freeze({
    method: 'poolView',
    parameters: Object.freeze([['request', 'PoolViewRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'poolPreview',
    parameters: Object.freeze([['request', 'PoolPreviewRequest']]),
    result: 'Json',
  }),
  Object.freeze({ method: 'security', parameters: Object.freeze([]), result: 'Json' }),
  Object.freeze({ method: 'runtimeInfo', parameters: Object.freeze([]), result: 'Json' }),
  Object.freeze({
    method: 'changes',
    parameters: Object.freeze([['request', 'ChangesRequest']]),
    result: 'Json',
  }),

  // —— 写（13）——
  Object.freeze({
    method: 'createTask',
    parameters: Object.freeze([['request', 'CreateTaskRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'updateTask',
    parameters: Object.freeze([['request', 'UpdateTaskRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'deleteTask',
    parameters: Object.freeze([['request', 'DeleteTaskRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'setTaskAvailable',
    parameters: Object.freeze([['request', 'SetTaskAvailableRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'runTaskNow',
    parameters: Object.freeze([['request', 'RunTaskNowRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'setVariable',
    parameters: Object.freeze([['request', 'SetVariableRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'kvSet',
    parameters: Object.freeze([['request', 'KvSetRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'kvDelete',
    parameters: Object.freeze([['request', 'KvDeleteRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'createPool',
    parameters: Object.freeze([['request', 'PoolRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'deletePool',
    parameters: Object.freeze([['request', 'PoolRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'poolEntrySet',
    parameters: Object.freeze([['request', 'PoolEntrySetRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'poolEntryDelete',
    parameters: Object.freeze([['request', 'PoolEntryDeleteRequest']]),
    result: 'Json',
  }),
  Object.freeze({
    method: 'saveSecurity',
    parameters: Object.freeze([['request', 'SaveSecurityRequest']]),
    result: 'Json',
  }),
])

/**
 * 方法签名文案（`model.services[].members[].signature`）。
 *
 * 只做展示/反射说明，不参与运行期校验；与 INVOCATION_SPECS 一一对应。
 *
 * @param {InvocationSpec} spec
 * @returns {string}
 */
function signatureOf(spec) {
  const args = spec.parameters.map(([name, type]) => `${name}: ${type}`).join(', ')
  return `${spec.method}(${args}): Promise<${spec.result}>`
}

/** @type {ReadonlyArray<{ kind: 'method', name: string, signature: string }>} */
export const SERVICE_MEMBERS = Object.freeze(
  INVOCATION_SPECS.map((spec) =>
    Object.freeze({ kind: 'method', name: spec.method, signature: signatureOf(spec) }),
  ),
)

/**
 * Host 侧参数 codec：接受 JSON 源值，边界只做 JSON 安全 + 结构校验（P2 D-P2-1）。
 *
 * @param {string} typeSymbol
 * @returns {{ mode: 'src-json', typeSymbol: string }}
 */
export const srcJsonCodec = (typeSymbol) => ({ mode: 'src-json', typeSymbol })

/**
 * Client 侧 strict codec：`$mount` 只校验 `mode === 'strict'` 与 `create()` 存在，
 * 不做 parse；这里返回空对象即可。
 *
 * @param {string} typeSymbol
 * @returns {{ mode: 'strict', typeSymbol: string, create: () => object }}
 */
export const strictCodec = (typeSymbol) => ({
  mode: 'strict',
  typeSymbol,
  create: () => ({}),
})

/**
 * 生成 Typert invocation descriptor 数组。
 *
 * @param {(typeSymbol: string) => object} codec 参数 codec 工厂
 * @returns {object[]} descriptor 数组
 */
export function buildInvocations(codec) {
  return INVOCATION_SPECS.map((spec) => ({
    id: `${REMOTE_PACKAGE}#${REMOTE_NAMESPACE}/${spec.method}`,
    service: REMOTE_NAMESPACE,
    namespace: REMOTE_NAMESPACE,
    method: spec.method,
    invocation: { kind: 'direct' },
    parameters: spec.parameters.map(([name, typeSymbol]) => ({
      name,
      wire: name,
      source: 'json',
      codec: codec(`${REMOTE_PACKAGE}#${typeSymbol}`),
    })),
    result: srcJsonCodec(`${REMOTE_PACKAGE}#${spec.result}`),
  }))
}
