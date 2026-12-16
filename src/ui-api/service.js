/**
 * B20 Remote 服务实现（P2 §6.3）。
 *
 * `createTriggerServiceClass({ TypertRemoteService, createRemoteError })` 返回 class，
 * 避免静态 import 宿主包（本地测试无法解析 `@deepseek-ai/*`，见 D-P2-2）。
 *
 * 约定：
 * - 每个方法都是真实原型方法、`async`，第一参是 `request`（可省略）；
 * - 方法体只经 `runRemote` 包装：关闭检查 → 参数/授权/业务 → `-0` 归一 →
 *   无损 JSON 校验 → 错误映射成 `trigger/*`；成功日志只打方法名/耗时/scope；
 * - 写方法一律先 `evaluateAction` 再执行业务；任务/变量写命令经 B08 inbox 命令通道
 *   （`postCommand`，与 B18 同语义），池/安全写走 B07/B03 自己的串行；
 *   业务校验仍由 B16/B07/B03 承担。
 */

import { ERROR_CODE, OPT } from '../contracts/index.js'
import { StoreError } from '../core/errors.js'
import { ACTION } from './action-rules.js'
import { createAuthz } from './authz.js'
import {
  REMOTE_ERROR,
  assertLosslessJson,
  errorLabel,
  invalidInput,
  isPlainObject,
  mapError,
  normalizeLossless,
  requireBoolean,
  requireNonEmptyString,
  requirePoolKind,
  requireVarValue,
  resolveCallerSessionId,
  resolveScope,
} from './errors.js'
import { createViews, normalizeRequest } from './views.js'
import { REMOTE_NAMESPACE } from './remote-spec.js'

/** 全局作用域（无 request scope 的读方法使用）。 */
const GLOBAL_SCOPE = Object.freeze({ kind: 'global', sessionId: null })

/**
 * 日志里的 scope 标签：只从原始 request 的 `scope` 字面量推断，不校验、不打印其它字段。
 *
 * @param {unknown} request
 * @returns {'global' | 'session'}
 */
function scopeLabelOf(request) {
  if (request !== null && typeof request === 'object' && request.scope === 'global') {
    return 'global'
  }
  return 'session'
}

/**
 * 注入时钟的当前毫秒：只有缺 clock.now 时才退回 Date.now（P2 §6.3）。
 *
 * @param {Record<string, any>} deps
 * @returns {number}
 */
function nowMs(deps) {
  const clock = deps.clock
  return clock !== null && typeof clock?.now === 'function' ? clock.now() : Date.now()
}

/**
 * 投递一条 B16 生命周期命令并等待结果（与 B18 `postCommand` 同语义）。
 *
 * 任务/变量写必须走 B08 inbox 的命令通道：B16 的 `handleCommand` 自身无锁，
 * 串行只由 inbox handler 提供；直接调用会绕过“写与 B15 分发/其他命令互斥”。
 *
 * `inbox.post` 的同步异常（队列满/已关闭）直接转成 Promise rejection。
 *
 * @param {{ post: (message: object) => void }} inbox
 * @param {import('../contracts/index.js').LifecycleCommand} command
 * @returns {Promise<unknown>}
 */
function postCommand(inbox, command) {
  return new Promise((resolve, reject) => {
    try {
      inbox.post({
        opt: OPT.COMMAND,
        command,
        cb: (error, result) => (error ? reject(error) : resolve(result)),
      })
    } catch (error) {
      reject(error)
    }
  })
}

/**
 * 统一 Remote 方法包装：关闭检查、`-0` 归一、无损 JSON、错误映射、成功日志。
 *
 * @template T
 * @param {{ deps: Record<string, any> }} service
 * @param {string} method
 * @param {unknown} request
 * @param {() => T | Promise<T>} fn
 * @returns {Promise<T>}
 */
async function runRemote(service, method, request, fn) {
  const { deps } = service
  const started = nowMs(deps)

  try {
    if (typeof deps.isClosed === 'function' && deps.isClosed()) {
      throw deps.createRemoteError(REMOTE_ERROR.FORBIDDEN, 'dsh-trigger: ui-api 已关闭')
    }
    const result = await fn()
    // JSON 线上 `-0` 会变 `0`：先深拷贝归一，再做无损校验并返回归一后的值（D-P2-14）。
    const normalized = normalizeLossless(result)
    assertLosslessJson(normalized, { method })
    logSuccess(deps, method, scopeLabelOf(request), started)
    return normalized
  } catch (error) {
    const mapped = mapError(error, { method, createRemoteError: deps.createRemoteError })
    logFailure(deps, method, mapped, error)
    throw mapped
  }
}

/**
 * @param {Record<string, any>} deps
 * @param {string} method
 * @param {'global' | 'session'} scopeLabel
 * @param {number} started
 * @returns {void}
 */
function logSuccess(deps, method, scopeLabel, started) {
  const elapsed = Math.max(0, nowMs(deps) - started)
  try {
    deps.logger?.debug?.(`ui-api: ${method} 完成（scope=${scopeLabel}，${elapsed}ms）`)
  } catch {
    // 日志失败不影响返回值。
  }
}

/**
 * @param {Record<string, any>} deps
 * @param {string} method
 * @param {{ code: string }} mapped
 * @param {unknown} original
 * @returns {void}
 */
function logFailure(deps, method, mapped, original) {
  try {
    if (mapped.code === REMOTE_ERROR.INTERNAL) {
      // 未知/内部错误只记 name/code（不含 message、request、正文）。
      deps.logger?.error?.(
        `ui-api: ${method} 内部失败（code=${mapped.code}，error=${errorLabel(original)}）`,
      )
      return
    }
    deps.logger?.debug?.(`ui-api: ${method} 失败（code=${mapped.code}）`)
  } catch {
    // 日志失败不影响错误返回。
  }
}

/**
 * 写命令成功但回读详情失败时的降级视图：命令结果里的 TaskView + 空 next/triggerConfig。
 *
 * 写入已经成功，不能因为极端回读失败把它报成 internal-error（否则客户端重试会重复创建）。
 *
 * @param {unknown} taskView
 * @returns {Record<string, any> | null}
 */
function fallbackDetail(taskView) {
  if (!isPlainObject(taskView)) {
    return null
  }
  return { ...taskView, nextAt: null, nextApproximate: false, triggerConfig: {} }
}

/**
 * 写后回读 TaskDetailView；回读失败时用命令结果里的 TaskView 降级（§6.3）。
 *
 * @param {{ taskDetail: (options: object) => object | null }} lifecycle
 * @param {string | null} sessionId
 * @param {string} taskId
 * @param {unknown} taskView 命令结果中的 `result.task`
 * @returns {object}
 */
function readDetail(lifecycle, sessionId, taskId, taskView) {
  const detail = lifecycle.taskDetail({ sessionId, taskId })
  if (detail !== null && detail !== undefined) {
    return detail
  }
  const fallback = fallbackDetail(taskView)
  if (fallback !== null) {
    return fallback
  }
  throw new StoreError(
    ERROR_CODE.INTERNAL,
    `ui-api: 写入后读取任务详情失败（taskId=${taskId}）`,
  )
}

/**
 * 从 B16 返回的完整变量名（`session/x` / `global/x`）还原裸名（与 variables 视图一致）。
 *
 * @param {unknown} fullName
 * @param {string} fallbackName
 * @returns {string}
 */
function bareVarName(fullName, fallbackName) {
  if (typeof fullName !== 'string') {
    return fallbackName
  }
  const slash = fullName.indexOf('/')
  return slash > 0 && slash < fullName.length - 1 ? fullName.slice(slash + 1) : fallbackName
}

/**
 * 池入口 value 校验：允许空字符串（B07 只要求 string）。
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireEntryValue(value) {
  if (typeof value !== 'string') {
    throw invalidInput('value 必须是字符串')
  }
  return value
}

/**
 * 入口 weight 校验：可选、有限数且 >= 0（与 B07 一致）。
 *
 * @param {unknown} weight
 * @returns {number | undefined}
 */
function optionalWeight(weight) {
  if (weight === undefined || weight === null) {
    return undefined
  }
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
    throw invalidInput('weight 必须是有限数且 >= 0')
  }
  return weight
}

/**
 * 创建 TriggerService 类。
 *
 * @param {{
 *   TypertRemoteService: Function,
 *   createRemoteError: (code: string, message: string, details?: object) => Error,
 * }} options
 * @returns {Function}
 */
export function createTriggerServiceClass({ TypertRemoteService, createRemoteError } = {}) {
  if (typeof TypertRemoteService !== 'function') {
    throw new StoreError('invalid-input', 'createTriggerServiceClass: TypertRemoteService 必须是类')
  }
  if (typeof createRemoteError !== 'function') {
    throw new StoreError(
      'invalid-input',
      'createTriggerServiceClass: createRemoteError 必须是函数',
    )
  }

  return class TriggerService extends TypertRemoteService {
    /**
     * @param {object} ctx Cordis Context（宿主注入）
     * @param {object} deps wire 组装的依赖（P2 §6.3）
     */
    constructor(ctx, deps) {
      super(ctx, REMOTE_NAMESPACE)
      const resolved = deps ?? {}
      // deps.createRemoteError 是 runRemote 的统一错误工厂（P2 §6.3）。
      this.deps = { ...resolved, createRemoteError }
      this.views = createViews(resolved)
      this.authorize = createAuthz({ authorizer: resolved.authorizer, createRemoteError })
    }

    // ———————————————— 读（14） ————————————————

    async dashboard(request) {
      return runRemote(this, 'dashboard', request, () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        this.authorize({
          action: ACTION.TASK_READ,
          scope,
          callerSessionId: resolveCallerSessionId(req),
        })
        return this.views.dashboard({ scope, request: req })
      })
    }

    async catalog(request) {
      return runRemote(this, 'catalog', request, () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        this.authorize({
          action: ACTION.TASK_READ,
          scope,
          callerSessionId: resolveCallerSessionId(req),
        })
        return this.views.catalog({ scope, request: req })
      })
    }

    async catalogSessions(_request) {
      return runRemote(this, 'catalogSessions', _request, () => {
        this.authorize({ action: ACTION.TASK_READ, scope: GLOBAL_SCOPE })
        return this.views.catalogSessions()
      })
    }

    async task(request) {
      return runRemote(this, 'task', request, () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        this.authorize({
          action: ACTION.TASK_READ,
          scope,
          callerSessionId: resolveCallerSessionId(req),
        })
        const detail = this.views.task({ scope, request: req })
        if (detail === null || detail === undefined) {
          throw new StoreError(ERROR_CODE.NOT_FOUND, `任务不存在: ${String(req.taskId)}`)
        }
        return detail
      })
    }

    async occurrences(request) {
      return runRemote(this, 'occurrences', request, () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        this.authorize({
          action: ACTION.TASK_READ,
          scope,
          callerSessionId: resolveCallerSessionId(req),
        })
        return this.views.occurrences({ scope, request: req })
      })
    }

    async history(request) {
      return runRemote(this, 'history', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        this.authorize({
          action: ACTION.RECORD_READ,
          scope,
          callerSessionId: resolveCallerSessionId(req),
        })
        return this.views.history({ scope, request: req })
      })
    }

    async variables(request) {
      return runRemote(this, 'variables', request, () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        this.authorize({
          action: ACTION.VARIABLE_READ,
          scope,
          callerSessionId: resolveCallerSessionId(req),
        })
        return this.views.variables({ scope, request: req })
      })
    }

    async kv(request) {
      return runRemote(this, 'kv', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        this.authorize({
          action: ACTION.KV_READ,
          scope,
          callerSessionId: resolveCallerSessionId(req),
        })
        return this.views.kv({ scope, request: req })
      })
    }

    async pools(_request) {
      return runRemote(this, 'pools', _request, () => {
        this.authorize({ action: ACTION.POOL_READ, scope: GLOBAL_SCOPE })
        return this.views.pools()
      })
    }

    async poolView(request) {
      return runRemote(this, 'poolView', request, () => {
        const req = normalizeRequest(request)
        this.authorize({ action: ACTION.POOL_READ, scope: GLOBAL_SCOPE })
        return this.views.poolView(req)
      })
    }

    async poolPreview(request) {
      return runRemote(this, 'poolPreview', request, () => {
        const req = normalizeRequest(request)
        this.authorize({ action: ACTION.POOL_READ, scope: GLOBAL_SCOPE })
        return this.views.poolPreview(req)
      })
    }

    async security(_request) {
      return runRemote(this, 'security', _request, () => {
        this.authorize({ action: ACTION.SECURITY_READ, scope: GLOBAL_SCOPE })
        return this.views.security()
      })
    }

    async runtimeInfo(_request) {
      return runRemote(this, 'runtimeInfo', _request, () => {
        this.authorize({ action: ACTION.RUNTIME_READ, scope: GLOBAL_SCOPE })
        return this.views.runtimeInfo()
      })
    }

    async changes(request) {
      return runRemote(this, 'changes', request, () => {
        const req = normalizeRequest(request)
        this.authorize({ action: ACTION.RUNTIME_READ, scope: GLOBAL_SCOPE })
        return this.views.changes(req)
      })
    }

    // ———————————————— 写（13） ————————————————

    async createTask(request) {
      return runRemote(this, 'createTask', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({ action: ACTION.TASK_CREATE, scope, callerSessionId })

        if (!isPlainObject(req.spec)) {
          throw invalidInput('spec 必须是对象（TaskSpec）')
        }
        // 任务写统一经 inbox 命令通道（串行、与分发互斥）。
        const result = await postCommand(this.deps.inbox, {
          kind: 'task.create',
          sessionId: scope.sessionId,
          spec: req.spec,
        })
        return {
          task: readDetail(this.deps.lifecycle, scope.sessionId, result.task.taskId, result.task),
        }
      })
    }

    async updateTask(request) {
      return runRemote(this, 'updateTask', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({ action: ACTION.TASK_UPDATE, scope, callerSessionId, confirmed: req.confirmed })

        const taskId = requireNonEmptyString(req.taskId, 'taskId')
        const patch = this.deps.taskSpec.assertPatch(req.patch)
        const existing = this.deps.taskStorage.getTask(scope.sessionId, taskId)
        if (existing === undefined || existing === null) {
          throw new StoreError(ERROR_CODE.NOT_FOUND, `任务不存在: ${taskId}`)
        }
        const base = this.deps.taskSpec.specFromTask(existing)
        const spec = this.deps.taskSpec.applyPatch(base, patch)
        const result = await postCommand(this.deps.inbox, {
          kind: 'task.update',
          sessionId: scope.sessionId,
          taskId,
          spec,
        })
        return {
          task: readDetail(this.deps.lifecycle, scope.sessionId, taskId, result?.task),
        }
      })
    }

    async deleteTask(request) {
      return runRemote(this, 'deleteTask', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({ action: ACTION.TASK_DELETE, scope, callerSessionId, confirmed: req.confirmed })

        const taskId = requireNonEmptyString(req.taskId, 'taskId')
        await postCommand(this.deps.inbox, {
          kind: 'task.delete',
          sessionId: scope.sessionId,
          taskId,
        })
        return { taskId, deleted: true }
      })
    }

    async setTaskAvailable(request) {
      return runRemote(this, 'setTaskAvailable', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({ action: ACTION.TASK_TOGGLE, scope, callerSessionId, confirmed: req.confirmed })

        const taskId = requireNonEmptyString(req.taskId, 'taskId')
        const available = requireBoolean(req.available, 'available')
        const existing = this.deps.taskStorage.getTask(scope.sessionId, taskId)
        if (existing === undefined || existing === null) {
          throw new StoreError(ERROR_CODE.NOT_FOUND, `任务不存在: ${taskId}`)
        }
        const spec = this.deps.taskSpec.applyPatch(this.deps.taskSpec.specFromTask(existing), {
          available,
        })
        const result = await postCommand(this.deps.inbox, {
          kind: 'task.update',
          sessionId: scope.sessionId,
          taskId,
          spec,
        })
        return {
          task: readDetail(this.deps.lifecycle, scope.sessionId, taskId, result?.task),
        }
      })
    }

    async runTaskNow(request) {
      return runRemote(this, 'runTaskNow', request, () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({ action: ACTION.TASK_RUN, scope, callerSessionId, confirmed: req.confirmed })

        const taskId = requireNonEmptyString(req.taskId, 'taskId')
        const task = this.deps.taskStorage.getTask(scope.sessionId, taskId)
        if (task === undefined || task === null) {
          throw new StoreError(ERROR_CODE.NOT_FOUND, `任务不存在: ${taskId}`)
        }
        if (task.available === false) {
          throw invalidInput('任务不可用（available=false），请先启用后再手动运行')
        }
        this.deps.inbox.post({
          opt: 'trigger',
          taskId,
          sessionId: scope.sessionId,
          taskVersion: task.version,
          triggerUtcTime: this.deps.clock.now(),
          isSingleTask: false,
          isDelayWake: false,
        })
        return { queued: true, taskId }
      })
    }

    async setVariable(request) {
      return runRemote(this, 'setVariable', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({
          action: ACTION.VARIABLE_WRITE,
          scope,
          callerSessionId,
          confirmed: req.confirmed,
        })

        const name = requireNonEmptyString(req.name, 'name')
        if (!Object.hasOwn(req, 'value')) {
          throw invalidInput('value 必填（null 表示删除）')
        }
        const value = requireVarValue(req.value)
        // 变量写同样经 inbox 命令通道；返回裸名（与 variables 视图的 name 一致）。
        const result = await postCommand(this.deps.inbox, {
          kind: 'var.set',
          sessionId: scope.sessionId,
          name,
          value,
        })
        return {
          name: bareVarName(result?.name, name),
          value: result?.value ?? null,
        }
      })
    }

    async kvSet(request) {
      return runRemote(this, 'kvSet', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({
          action: ACTION.KV_WRITE,
          scope,
          callerSessionId,
          confirmed: req.confirmed,
        })

        const key = requireNonEmptyString(req.key, 'key')
        if (!Object.hasOwn(req, 'value')) {
          throw invalidInput('value 必填（null 表示删除）')
        }
        const value = requireVarValue(req.value)
        const result = await postCommand(this.deps.inbox, {
          kind: 'kv.set',
          sessionId: scope.sessionId,
          key,
          value,
        })
        return {
          key: result?.key ?? key,
          fullKey: result?.fullKey ?? null,
          value: result?.value ?? null,
        }
      })
    }

    async kvDelete(request) {
      return runRemote(this, 'kvDelete', request, async () => {
        const req = normalizeRequest(request)
        const scope = resolveScope(req)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({
          action: ACTION.KV_WRITE,
          scope,
          callerSessionId,
          confirmed: req.confirmed,
        })

        const key = requireNonEmptyString(req.key, 'key')
        const result = await postCommand(this.deps.inbox, {
          kind: 'kv.set',
          sessionId: scope.sessionId,
          key,
          value: null,
        })
        return {
          key: result?.key ?? key,
          fullKey: result?.fullKey ?? null,
          deleted: true,
        }
      })
    }

    async createPool(request) {
      return runRemote(this, 'createPool', request, async () => {
        const req = normalizeRequest(request)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({
          action: ACTION.POOL_WRITE,
          scope: GLOBAL_SCOPE,
          callerSessionId,
          confirmed: req.confirmed,
        })

        const kind = requirePoolKind(req.kind)
        const name = requireNonEmptyString(req.name, 'name')
        await this.deps.poolStore.createPool(kind, name)
        return { kind, name }
      })
    }

    async deletePool(request) {
      return runRemote(this, 'deletePool', request, async () => {
        const req = normalizeRequest(request)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({
          action: ACTION.POOL_WRITE,
          scope: GLOBAL_SCOPE,
          callerSessionId,
          confirmed: req.confirmed,
        })

        const kind = requirePoolKind(req.kind)
        const name = requireNonEmptyString(req.name, 'name')
        await this.deps.poolStore.deletePool(kind, name)
        return { kind, name, deleted: true }
      })
    }

    async poolEntrySet(request) {
      return runRemote(this, 'poolEntrySet', request, async () => {
        const req = normalizeRequest(request)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({
          action: ACTION.POOL_WRITE,
          scope: GLOBAL_SCOPE,
          callerSessionId,
          confirmed: req.confirmed,
        })

        const kind = requirePoolKind(req.kind)
        const name = requireNonEmptyString(req.name, 'name')
        const value = requireEntryValue(req.value)
        const weight = optionalWeight(req.weight)
        const id = req.id === undefined || req.id === null
          ? null
          : requireNonEmptyString(req.id, 'id')

        if (id === null) {
          const entry = await this.deps.poolStore.upsertEntry(kind, name, {
            value,
            weight: weight === undefined ? 1 : weight,
          })
          return { entry: { ...entry } }
        }
        const patch = weight === undefined ? { value } : { value, weight }
        const entry = await this.deps.poolStore.updateEntry(kind, name, id, patch)
        return { entry: { ...entry } }
      })
    }

    async poolEntryDelete(request) {
      return runRemote(this, 'poolEntryDelete', request, async () => {
        const req = normalizeRequest(request)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({
          action: ACTION.POOL_WRITE,
          scope: GLOBAL_SCOPE,
          callerSessionId,
          confirmed: req.confirmed,
        })

        const kind = requirePoolKind(req.kind)
        const name = requireNonEmptyString(req.name, 'name')
        const id = requireNonEmptyString(req.id, 'id')
        await this.deps.poolStore.deleteEntry(kind, name, id)
        return { deleted: true, id }
      })
    }

    async saveSecurity(request) {
      return runRemote(this, 'saveSecurity', request, async () => {
        const req = normalizeRequest(request)
        const callerSessionId = resolveCallerSessionId(req)
        this.authorize({
          action: ACTION.SECURITY_WRITE,
          scope: GLOBAL_SCOPE,
          callerSessionId,
          confirmed: req.confirmed,
        })

        const patch = req.patch
        if (!isPlainObject(patch)) {
          throw invalidInput('patch 必须是对象（shellWhitelist/webWhitelist/fakeIpCidrs）')
        }
        await this.deps.security.updatePolicy(patch)
        const policy = this.deps.security.getPolicy()
        return {
          policy: {
            shellWhitelist: [...(policy?.shellWhitelist ?? [])],
            webWhitelist: [...(policy?.webWhitelist ?? [])],
            fakeIpCidrs: [...(policy?.fakeIpCidrs ?? [])],
          },
          sandbox: this.deps.security.getSandboxStatus(),
        }
      })
    }
  }
}
