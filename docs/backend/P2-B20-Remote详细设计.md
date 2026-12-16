# P2：B20 Host Remote（ui-api）详细设计

> 状态：**已实现（TDD + 独立审计修复后，1438/1438 全绿）**｜前置：P1 已完成（`c025e1b`）｜上游框架：`../frontend/前端设计.md`
>
> P2 只做 **Host 侧 B20 Remote**（Typert 服务 + 鉴权代理 + 读视图 + 写命令）与 B17 动作级规则；不做客户端（P3 起）、不拆版本、不加存储格式。

---

## 0. 目标与非目标

**目标**

1. 新增 `src/ui-api/`：手写 Typert manifest + `TriggerService extends TypertRemoteService`，暴露浏览器可调用的 `trigger` 命名空间（读/写/轮询）。
2. B17 增**动作级规则**（与工具规则并列）：`registerActionRule` / `evaluateAction`；B20 用它在写操作前决策 `allow/ask/deny`。
3. 读方法直接组装 B09/B05/B06/B07/B03/B16 快照；**任务/变量写命令一律经 B08 inbox 命令通道**（与 B18 的 `postCommand` 相同，`inbox.post({opt:'command',command,cb})` 并等 cb），池/安全写走 B07/B03 自己的串行。
4. owner 的 `ask` 由 UI 确认 + `confirmed:true` 重试承担；**不是安全边界**（owner 可信），非 owner 由宿主 Gateway 直接拒绝。
5. 变更通知用**轮询**（宿主转发事件白名单是硬编码的，插件无法注册自定义 forwarded event；见 §2.6）：B20 暴露 `changes({since})`，客户端按 revision 轮询。
6. 合约测试锁 manifest ↔ service 方法 ↔ 共享 invocation 表；`npm test`/check/bench/stress 全绿。

**非目标**

- 客户端页面/组件/构建（P3+）、`lib/client.js`。
- 非 owner 的读授权 UI / remoteAccess 策略（本版 Gateway 默认拒绝，见 §2.5）。
- 新增存储格式、排期语义、消息队列语义。
- `clearRecords`（v1 不做；B06 已有保留策略）。

---

## 1. 调研结论（实现必须遵守）

### 1.1 Typert Remote 注册

- **手写 manifest + `ctx.typert.register(manifest)`**（旧插件 0.6.2 验证过的做法），不用 `./typert` 包导出自动注册：
  - loader 自动注册要求 strict codec（`create().parse()`，需要 zod），且要求 `model.services` 的 members/types/documentation 完整；手写成本高。
  - registry 的手动 `register(contribution)` 接受 `src-json` codec（`validateCodec` 允许），host 侧边界校验退化为 JSON 安全 + 结构校验，足够（B16 做业务校验）。
- manifest 形状（registry 实际校验字段）：

```js
{
  package: 'dsh-trigger',
  face: 'host',
  schemas: [],
  model: { services: [{ key, exportName, description, summary?, tags: [], members: [] }], events: [], objects: [] },
  invocations: buildInvocations(srcJsonCodec),   // 真正的 descriptor 数组，不是简化 spec
}
```

- invocation descriptor（`src/ui-api/remote-spec.js` 生成）：

```js
{
  id: 'dsh-trigger#trigger/<method>',
  service: 'trigger',
  namespace: 'trigger',
  method: '<method>',
  invocation: { kind: 'direct' },
  parameters: [{ name, wire, source: 'json', codec: srcJsonCodec('dsh-trigger#<Type>') }],
  result: srcJsonCodec('dsh-trigger#Json'),
}
```

- 服务类：`class TriggerService extends TypertRemoteService { constructor(ctx, deps) { super(ctx, 'trigger'); this.deps = deps } }`；Gateway 通过 `receiver.typertRemote` 绑定 + `descriptor.method` 反射调用，方法必须是真实原型方法（或 `implementation` 指定）。

### 1.2 宿主包 import 边界

- 仓库本地测试环境**无法解析** `@deepseek-ai/*`（无 node_modules，Node 直接 import 报 `ERR_MODULE_NOT_FOUND`），但真实 Host 以保留 symlink/NODE_PATH 加载；因此：
  - `TypertRemoteService`、`RemoteError` **只在 `src/entry/index.js` import**（与 schemastery/llm/tools 一致），经 `host.typert` 注入给 wire/ui-api。
  - `src/ui-api/**` 零宿主包 import，可用 fake base class / fake `RemoteError` 工厂做单测；manifest 是纯数据。
- `src/ui-api/service.js` 用工厂 `createTriggerServiceClass({ TypertRemoteService, createRemoteError })` 返回 class，避免静态继承宿主类。

### 1.3 错误模型

- 业务错误抛 `RemoteError`（host 侧，`entry` 注入构造函数）：
  - `new RemoteError('trigger/<code>', message, details?)`；客户端 `err.code`，`err.message`，`err.details`。
  - 错误码固定：`trigger/invalid-input`、`trigger/invalid-config`、`trigger/not-found`、`trigger/conflict`、`trigger/forbidden`、`trigger/confirm-required`、`trigger/storage-error`、`trigger/internal-error`。
- 服务内部捕获 `StoreError`/`TriggerCoreError`/`ExpressionError`/`SecurityError` 等 → 映射（§8）；未知异常 → `trigger/internal-error`，只 log 错误码/方法名，不打印提示词/变量值。

### 1.4 owner / 非 owner

- Remote 方法通过 `this.ctx.invocation` 能拿到 Peer principal；但**非 owner 在进入方法前就被 Gateway 拒绝**：手写服务没有资源 reader，Gateway 的 `callResources` 返回内置 `GLOBAL` 资源，再由 `ctx.remoteAccess.decide({principal, action, resources:[GLOBAL]})` 决策；本插件未注册任何 non-owner policy → 默认 `NO_ALLOW` → `remote-access/denied`（details.action=`trigger/<method>`）。
- 因此 B20 **不需要、也无法**在方法里做 principal 判定；文档写明"非 owner 一律拒绝（宿主 Gateway 默认策略）"，客户端对 `remote-access/denied` 显示无权限。
- 未来若要支持非 owner 只读当前会话，需要给方法加 `@Remote({ resources })` 资源元数据 + `remoteAccess.registerPolicy`，不在 P2。

### 1.5 `this.ctx.invocation` 没有 sessionId

- Peer principal 只有 `{kind:'owner'}`；**Remote 无法知道调用者当前会话**。
- 所有方法显式传 `scope: 'session'|'global'` + `sessionId`；"当前会话"由客户端用自己的 sessionId 填。owner 可信，因此服务端不做"调用者会话"推断（跨会话确认只是 UX，见 §9）。
- 客户端可另传 `callerSessionId` 仅用于确认语义（owner 可信，不参与安全判断），服务端只做形状校验。

### 1.6 变更事件不可推送（关键偏差）

- 宿主 `@deepseek-ai/dsh-api-remotes` 的 `API_REMOTE_FORWARDED_EVENTS` 是**硬编码 allowlist**；`ctx.typertGateway.registerRemoteEvents` 只允许注册**一个** source（宿主 App 已占用）。插件**无法**让 `ctx.remote.$on('trigger/changed')` 工作。
- 结论：P2 改为**revision 轮询**：
  - B19 `changes.js` 增只读 `revision`（每次实际 emit 一批 +1）。
  - B20 `changes({since})` → `{ revision, changed }`（`since !== revision` 即 changed）。
  - 客户端（P3）在管理页可见时每 2s 轮询；`connection/reset`、窗口 focus 时全量重取；写操作成功后本地立即重取一次。
- P1 的 Host 侧 `ctx.emit('trigger/changed')` 保留（进程内/未来宿主 allowlist 扩展时可用），但 **Remote 不依赖它**。

---

## 2. 模块与文件

```text
src/ui-api/
  remote-spec.js   # 纯数据：方法表 + SERVICE_MEMBERS + buildInvocations(codec) + srcJsonCodec/strictCodec（P3 客户端复用同一文件）
  manifest.js      # 手写 TYPERT_MANIFEST（package/face/model/invocations）
  service.js       # createTriggerServiceClass：所有 Remote 方法实现（依赖注入，不 import 宿主包）
  authz.js         # evaluateAction 封装 + confirmed 校验 + 可确认动作集合
  action-rules.js  # B17 动作级内置规则（注册到 authorizer）
  views.js         # 读视图组装（dashboard/catalog/detail/history/variables/pools/security/runtimeInfo）
  errors.js        # 业务错误 → RemoteError 映射 + 参数校验工具
  index.js         # createUiApi：校验依赖、实例化服务、registerManifest、返回 close
```

同时修改：

```text
src/contracts/index.js     # ActionAuthRule/evaluateAction、TaskViewWithNextAt.nextApproximate、TaskDetailView、Typert manifest 相关 typedef 可选
src/auth/index.js          # registerActionRule / evaluateAction
src/auth/rules.js          # 可选：通用动作规则构造器（或放 ui-api/action-rules.js）
src/lifecycle/query.js     # nextApproximate、taskDetail 返回 triggerConfig
src/entry/changes.js       # 暴露 revision
src/entry/index.js         # import TypertRemoteService/RemoteError；host.typert/host.ctx
src/entry/wire.js          # 装配 uiApi（可选）、关闭顺序、runtime.uiApi
package.json               # test globs + check 新文件
```

---

## 3. 对 P1 / 既有模块的回补

### 3.1 B16 查询增补

1. `TaskViewWithNextAt` 增 `nextApproximate: boolean`：
   - `random`、`shell`/`web` 探针、带 `random`/`jitterMs` 的 `periodic`、`at`（确定）以外的不可精确预测类型 → `true`；其余 `false`。
   - 计算在 `query.js` 内（task.config 可用），不新增 B10 接口。
2. `taskDetail` 返回 `TaskDetailView = TaskViewWithNextAt & { triggerConfig: object }`（canonical `triggerConfig` 只读浅拷贝）。
   - 列表 `listTasks` **不**返回 `triggerConfig`（避免列表变重/泄露内部配置）。
   - 无 `triggerConfig` 的旧数据返回 `{}`。
3. 现有 `occurrences` 不变。

### 3.2 B19 changes

- `createChangeNotifier` 增 `get revision()`：初始 0，每次真正 `emit('trigger/changed', payload)` 后 +1；`close` 后不再变。
- 不改变 payload/节流行为；测试补 revision 递增/关闭后不变。

### 3.3 B17 动作级授权（新增）

`src/auth/index.js` 增：

```js
registerActionRule(action, rule) // rule: { evaluate({ action, scope, callerSessionId }) => 'allow'|'ask'|'deny', reason?(ctx) }
evaluateAction({ action, scope, callerSessionId }) // => { kind:'allow' } | { kind:'ask', reason } | { kind:'deny', reason }
```

- action 非空字符串；rule 必须有 `evaluate`；重复注册覆盖并 warn；返回幂等注销函数。
- 未注册 action / 规则抛错 / 返回未知值 / 已 close → `deny`（fail closed）；日志只打 action 与 scope 标识。
- `scope`：`{ kind:'session'|'global', sessionId: string|null }`；非法 → `deny`。
- 与工具规则**互不影响**（工具 `handle` 仍只走 `#rules`）。

内置动作规则（`src/ui-api/action-rules.js`，B20 创建时注册）：

| action | allow 条件 | 否则 |
|---|---|---|
| `task.read` / `record.read` / `variable.read` / `pool.read` / `security.read` / `runtime.read` | 总是 allow | — |
| `task.create` | 总是 allow | — |
| `task.run` | 总是 allow | — |
| `task.update` / `task.toggle` | session scope 且（无 callerSessionId 或与 scope.sessionId 相同） | **ask** |
| `task.delete` | 从不 | **ask** |
| `variable.write` | session scope 且（无 callerSessionId 或相同） | **ask** |
| `pool.write` / `security.write` / `record.clear` | 从不 | **ask** |

- `ask` 文案只带 scope 标识（不包含任务名/变量值）；`reason` 供 RemoteError details。
- 客户端 `confirmed:true` 只能绕过 `ask`，**不能绕过 `deny`/参数校验/业务校验**；服务端校验 `confirmed===true` 且 action 属于"可确认集合"（上表所有可能 ask 的 action），否则忽略 confirmed 并按 ask 返回 `trigger/confirm-required`。

---

## 4. Remote 方法清单（接口接入点）

所有方法第一参都是 `request`（plain object，可省略则 `{}`）；返回值必须无损 JSON；错误见 §8。

- **读方法也走 `evaluateAction`**（`task.read/record.read/variable.read/pool.read/security.read/runtime.read`，当前矩阵全 allow）：统一 fail-closed 与未来策略扩展；对当前行为无影响。
- 写方法必须先 `evaluateAction`，任务/变量/KV 命令再经 `postCommand(inbox, command)` 等待 cb；池/安全写直接调 B07/B03。

### 4.1 读

| 方法 | 参数 | 返回 | 说明 |
|---|---|---|---|
| `dashboard` | `{ scope?, sessionId?, from, to, limit? }` | `{ occurrences, delays, nextRuns, stats }` | 汇总看板一次取齐（§5.1） |
| `catalog` | `{ sessionId?, includeGlobal? }` | `{ items: TaskViewWithNextAt[] }` | 会话 + 全局（默认含全局） |
| `catalogSessions` | `{}` | `{ items: [{ sessionId, total, active, nextAt }], global: {total,active,nextAt} }` | 全局看板/会话选择 |
| `task` | `{ scope?, sessionId?, taskId }` | `TaskDetailView` | 详情/编辑器 |
| `occurrences` | `{ scope?, sessionId?, from, to, taskIds?, includeGlobal? }` | `{ items: Occurrence[] }` | 日历；session scope 默认只看本会话，`includeGlobal:true` 合并全局 |
| `history` | `{ scope?, sessionId?, taskId?, result?, from?, to?, limit?, offset? }` | `{ records: RunRecord[], hasMore }` | B06 `read` |
| `variables` | `{ scope?, sessionId?, prefix? }` | `{ items: [{ name, value, scope }], sessionId }` | session 时合并 global（session 优先） |
| `kv` | `{ scope?, sessionId?, prefix? }` | `{ items: [{ key, scope, value, updatedAt }], sessionId }` | session 时合并 global（session 优先）；需 `openScope` 读取持久数据（0.5.0） |
| `pools` | `{}` | `{ prompts: PoolSummary[], events: PoolSummary[], revisions: {prompts, events} }` | 池列表 |
| `poolView` | `{ kind, name }` | `{ name, revision, weightSum, entries: PoolEntry[] }` | 单池 |
| `poolPreview` | `{ kind, name, count? }` | `{ entries: PoolEntry[] }` | `draw` 加权抽样（只读） |
| `security` | `{}` | `{ shellWhitelist, webWhitelist, fakeIpCidrs, sandbox }` | B03 快照 |
| `runtimeInfo` | `{}` | `{ version, storageRoot, timeZone, maxRounds, inboxQueueSize, sandbox }` | 设置页诊断 |
| `changes` | `{ since }` | `{ revision, changed }` | 轮询；§2.6 |

- `scope` 省略 = `'session'`；`scope:'session'` 必须给非空 `sessionId`；`scope:'global'` 忽略 `sessionId`。
- `dashboard` 从 P9 起**精确 scope**：session = 该会话自身，global = 仅全局任务（不再跨 scope 聚合；“损坏条目”根因即旧聚合把全局任务混进会话日历）。
- `catalogSessions` 仍是**跨会话聚合**：global 视图 = 全局 + 所有已加载会话（`taskStorage.listSessions()`），供会话 chip 与后续汇总页使用。
- `dashboard.limit` 默认 20，clamp **1..200**（非法 → invalid-input；客户端传更大值静默截断到 200）。
- `history` 的 `sessionId` 用目标 scope；全局任务记录在 `null` scope。
- `variables` 的 `name` 返回**裸名**，`value` 为标量；`prefix` 过滤裸名（不匹配 fullName）。
- `poolPreview` 的 `count` 默认 1，clamp 1..20；池不存在 → `trigger/not-found`（与 poolView 一致，不静默返回空）。
- `runtimeInfo` 只读 config，不暴露文件路径以外信息；不新增 timer/inbox 内部字段（需要时后续加）。

### 4.2 写

| 方法 | 参数 | 返回 | 动作/确认 |
|---|---|---|---|
| `createTask` | `{ scope?, sessionId?, spec }` | `{ task: TaskDetailView }` | `task.create`；spec 复用工具层 TaskSpec |
| `updateTask` | `{ scope?, sessionId?, taskId, patch }` | `{ task: TaskDetailView }` | `task.update`；patch 语义同 `trigger_update`（读 `specFromTask` → `applyPatch` → 全量 spec 提交） |
| `deleteTask` | `{ scope?, sessionId?, taskId, confirmed? }` | `{ taskId, deleted: true }` | `task.delete`；必确认 |
| `setTaskAvailable` | `{ scope?, sessionId?, taskId, available, confirmed? }` | `{ task: TaskDetailView }` | `task.toggle`；等价 update `{available}` |
| `runTaskNow` | `{ scope?, sessionId?, taskId, confirmed? }` | `{ queued: true, taskId }` | `task.run`；投 trigger 消息（§5.3）；不绕过 filter/delay/limit |
| `setVariable` | `{ scope?, sessionId?, name, value, confirmed? }` | `{ name, value }` | `variable.write`；`value:null` = 删除；**返回裸名**（不含 `session/`、`global/` 前缀，与 `variables` 一致） |
| `kvSet` | `{ scope?, sessionId?, key, value, confirmed? }` | `{ key, fullKey, value }` | `kv.write`；投 `kv.set` 命令；`value:null` = 删除（0.5.0） |
| `kvDelete` | `{ scope?, sessionId?, key, confirmed? }` | `{ key, fullKey, deleted: true }` | `kv.write`；等价 `kvSet(value:null)`（0.5.0） |
| `createPool` / `deletePool` | `{ kind, name, confirmed? }` | `{ kind, name, deleted? }` | `pool.write` |
| `poolEntrySet` | `{ kind, name, id?, value, weight?, confirmed? }` | `{ entry: PoolEntry }` | `pool.write`；无 id 新建 |
| `poolEntryDelete` | `{ kind, name, id, confirmed? }` | `{ deleted: true, id }` | `pool.write` |
| `saveSecurity` | `{ patch, confirmed? }` | `{ policy, sandbox }` | `security.write`；B03 `updatePolicy` |

- 写方法返回的 `task` 统一走 `taskDetail` 视图（含 `nextAt/nextApproximate/triggerConfig`）。
- `patch` 允许字段与 `trigger_update` 相同（`task-spec.js` 的 `assertPatch`）：`name/available/trigger/events/filter/actions/delayMs/maxPerDay/maxTotal`；空 patch → invalid-input。
- `confirmed` 只对 `ask` 生效；`deny`/校验失败不受影响。
- 所有写方法先 `evaluateAction` 再执行业务；任务/变量写用 `postCommand(inbox, command)`（与 B18 完全同语义：`{opt:'command',command,cb}`，等 cb），**与分发/其他命令严格互斥**；`pool/security` 写直接调 B07/B03（其内部已串行）。
- 写后回读：create/update/setTaskAvailable 成功后用 `lifecycle.taskDetail` 返回详情；若回读失败（极端情况），**降级返回命令结果里的 TaskView + `nextAt:null/nextApproximate:false/triggerConfig:{}`**，不把已成功的写入报成 internal-error。

### 4.3 错误码映射

| 来源 | Remote 错误码 |
|---|---|
| 参数形状/类型/scope/sessionId 非法 | `trigger/invalid-input` |
| `StoreError('invalid-config')` / `TriggerCoreError('invalid-config')` / 表达式编译失败 | `trigger/invalid-config` |
| `StoreError('not-found')` | `trigger/not-found` |
| `StoreError('invalid-input')`（含 delay 单例冲突） | `trigger/invalid-input` |
| `StoreError('storage-error')` / B05/B06/B07 写失败 | `trigger/storage-error` |
| B03 `SecurityError('invalid-input')` | `trigger/invalid-input` |
| `SecurityError` 其它 | `trigger/forbidden`（配置类）或 `trigger/storage-error` |
| 未注册动作 / non-owner（理论上到不了） | `trigger/forbidden` |
| 其它 | `trigger/internal-error`（log code/method，不打印正文） |

- 映射集中在 `errors.js`：`mapError(error, context)` → `createRemoteError(...)`；业务错误 message 可透传（用户能看到原因），但**不含变量值/提示词正文**（B16 错误本身已遵守）。
- 所有方法用统一包装 `runRemote(method, fn)`：捕获 → 映射 → 抛 RemoteError；成功日志只打方法名/耗时/scope，不打印 request 内容。

---

## 5. 视图组装细节

### 5.1 dashboard

```js
dashboard({ scope='session', sessionId?, from, to, limit=20 })
```

- 校验 `from/to` 安全整数、`from<=to`、跨度 ≤62 天（沿用 B16 规则；42 天? B16 已是 62）。
- 目标 scopes：
  - `session`：`[sessionId]` + global（合并）
  - `global`：`[null, ...taskStorage.listSessions()]`
- `occurrences`：对每个 scope 调 `lifecycle.occurrences({sessionId, includeGlobal:false, from, to})` 合并 → 总上限 2000（超出截断）；排序 at 升序。
- `tasks`：对每个 scope 调 `lifecycle.listTasks({sessionId, includeGlobal:false})` 合并（按 taskId 去重，session 优先）。
- `delays`：`triggerType==='after' && nextAt!=null`，按 nextAt 升序，最多 `limit` 条：`{taskId,sessionId,name,fireAt:nextAt}`。
- `nextRuns`：`nextAt!=null` 按升序，最多 `limit` 条：`{taskId,sessionId,name,triggerType,nextAt,nextApproximate}`。
- `stats`：
  ```js
  {
    total, active, paused,
    executedToday, executedTotal,       // 累加 Task.state（缺省 0）
    byTriggerType: { at: n, ... },      // 只含出现的类型
    sessions: scopes 中非 null 会话数（session scope 恒为 1；global 为 listSessions().length，含零任务会话）
  }
  ```
- 不调用 `history`（今日执行从 state 读，避免扫日志）。

### 5.2 catalog / catalogSessions / task

- `catalog`：`lifecycle.listTasks({sessionId, includeGlobal: includeGlobal!==false})`；`scope:'global'` 时 `listTasks({sessionId:null})`。
- `catalogSessions`：`listSessions()` 排序后逐会话 `listTasks({sessionId, includeGlobal:false})`；`nextAt` = 最小非 null；`active` = available 数；global 同法。不返回会话标题（客户端用自身 sessions store 补）。
- `task`：`lifecycle.taskDetail({sessionId: resolved, taskId})`；not found → `trigger/not-found`。

### 5.3 runTaskNow

- 用 `taskStorage.getTask(scopeSessionId, taskId)` 取当前任务（不存在 → not-found；`available=false` 允许手动运行但 B15 会记 skipped/unavailable——**决定：拒绝 unavailable**，返回 `trigger/invalid-input`，避免手动运行却无动作）。
- 投递 `{ opt:'trigger', taskId, sessionId, taskVersion: task.version, triggerUtcTime: clock.now(), isSingleTask:false, isDelayWake:false }` 到 inbox（不 await 结果；返回 `{queued:true}`）。
- 若任务级 delay 配置存在，B15 会走 delay 槽（与正常触发一致）。

### 5.4 history / variables / pools / security / runtimeInfo

- `history`：`runStore.openScope(sessionId).read({taskId,result,from,to,limit,offset})`（**会打开/创建 scope 目录并触发 B06 保留清理**，其余读方法只读内存）；`result` 只允许四个稳定值（非法 → invalid-input）；返回记录原样 + hasMore。
- `variables`：`taskStorage.getVarIterator(scopeSessionId)`；session 时再合并 `getVarIterator(null)`（同名 session 覆盖 global），按裸名排序；`prefix` 过滤；`scope` 字段标记来源。
- `pools`：`poolStore.listPools(kind).map(name => summary)`；summary `{name, entries: pool.entries.length, weightSum, revision}`；`revisions` 用 `getRevision(kind)`。
- `poolView`：`getPool`；不存在 → `trigger/not-found`。
- `security`：`security.getPolicy()` + `getSandboxStatus()`；深拷贝数组。
- `runtimeInfo`：`{version: PLUGIN_VERSION, storageRoot: config.root, timeZone: config.timeZone ?? '(host)', maxRounds: config.maxRounds, inboxQueueSize: config.inboxQueueSize, sandbox: security.getSandboxStatus()}`。

### 5.5 changes

- `changes({since})`：`since` 必须是安全整数 ≥0（省略视为 0）；返回 `{revision: changes.revision, changed: since !== changes.revision}`。
- 不返回 sessions/kinds（客户端只需要"是否变了"；全量重取）。

---

## 6. manifest / service 组装

### 6.1 `remote-spec.js`（纯数据，Host 与 P3 共用）

```js
export const REMOTE_PACKAGE = 'dsh-trigger';
export const REMOTE_NAMESPACE = 'trigger';
export const INVOCATION_SPECS = [ { method, parameters: [['request','<Type>']], result:'Json' }, ... ];
export const SERVICE_MEMBERS = [ { kind:'method', name, signature }, ... ]; // 与 INVOCATION_SPECS 一一对应
export const srcJsonCodec = (typeSymbol) => ({ mode:'src-json', typeSymbol });
export const strictCodec = (typeSymbol) => ({ mode:'strict', typeSymbol, create: () => ({}) }); // 客户端 $mount 只校验 mode
export function buildInvocations(codec) { ... } // id/service/namespace/method/parameters/result
```

- 参数统一单参 `request`（wire 名 `request`，JSON）；零参方法不声明 parameters。
- 结果统一 `Json`。
- 客户端（P3）用 `strictCodec` + `buildInvocations` 调 `ctx.remote.$mount({package, descriptors})`；`strictCodec.create()` 返回空对象即可（客户端 $mount 只校验 `mode==='strict'`，不做 parse；见 §1.1 调研）。
- **合约测试**锁：`INVOCATION_SPECS` 方法名集合 === `SERVICE_MEMBERS` 方法名集合 === `TriggerService.prototype` 可调用方法集合；id/namespace 唯一。

### 6.2 `manifest.js`

```js
import { SERVICE_MEMBERS, buildInvocations, srcJsonCodec, REMOTE_PACKAGE } from './remote-spec.js';
export const TYPERT_MANIFEST = Object.freeze({
  package: REMOTE_PACKAGE,
  face: 'host',
  schemas: [],
  model: {
    services: [{
      key: 'trigger', exportName: 'TriggerService',
      description: '...', summary: '...', tags: [],
      members: SERVICE_MEMBERS,
    }],
    events: [],
    objects: [],
  },
  invocations: buildInvocations(srcJsonCodec),
});
```

- `model.events` 为空（不声明 `trigger/changed`；§1.6）。
- 不提供 `./typert` 包导出（避免被 loader 自动注册要求 strict codec）。

### 6.3 `service.js`

- `createTriggerServiceClass({ TypertRemoteService, createRemoteError })`：
  - constructor(ctx, deps) → `super(ctx, REMOTE_NAMESPACE)`；`this.deps = deps`；`this.lifecycle` 等。
  - 每个 Remote 方法 = `return runRemote(this, '<method>', async () => { ... })`，内部只调 `this.deps`。
- deps 形状（由 wire 组装）：
  ```js
  {
    lifecycle,            // B16：listTasks/taskDetail/occurrences/handleCommand
    taskStorage,          // B09
    runStore,             // B06
    poolStore,            // B07
    security,             // B03
    inbox,                // B08（runNow）
    authorizer,           // B17（evaluateAction）
    changes,              // B19 notifier（revision）
    taskSpec: { specFromTask, assertPatch, applyPatch }, // 工具层纯函数
    config,               // resolved config
    pluginVersion,
    clock,
    timeZone,
    logger,
    createRemoteError,    // (code, message, details?) => Error
  }
  ```
- `deps` 校验在 `index.js`（缺方法 → `StoreError('invalid-input')` 装配失败）。

### 6.4 `index.js` / `createUiApi`

```js
createUiApi({ ctx, TypertRemoteService, createRemoteError, registerManifest, deps })
  -> { service, close }
```

- 校验 `ctx`、`registerManifest`（函数）、`deps`。
- `const ServiceClass = createTriggerServiceClass({ TypertRemoteService, createRemoteError })`；`new ServiceClass(ctx, deps)`。
- `const disposeManifest = registerManifest(TYPERT_MANIFEST)`；close 时调用一次（幂等，异常只 log）。
- `close()`：先标记 closed（直调服务方法时返回 `trigger/forbidden`），再 `disposeManifest()`。**经 Gateway 调用时**，manifest 撤销后端点先消失，客户端实际看到 `gateway/definition-unavailable`（宿主层错误，不是 `trigger/forbidden`）。
- 不在 createUiApi 里 import 宿主包。

### 6.5 B19 entry/wire 接线

- `src/entry/index.js`：
  ```js
  import { RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
  ...
  const typert = ctx.get('typert');
  const host = {
    ...
    ctx,
    typert: typert ? { TypertRemoteService, RemoteError, register: (m) => typert.register(m) } : null,
  };
  ```
  - `typert` 缺失（headless/无注册表）→ `host.typert=null`，wire 跳过 B20 并 log info；插件其余功能不受影响（tools/触发照常）。
  - `ctx.get` 用独服务读取，不加入 `inject`（避免 headless 久挂/不挂）。
- `src/entry/wire.js`：
  - `DEFAULT_MODULES` 增 `createUiApi`。
  - 在 dispatcher/authorizer/changes 之后、`lifecycle.start()` 之前/之后均可（建议 `authorizer` 之后、start 之前创建；B20 方法在 start 完成后才有完整数据，但页面在插件加载完成后才可调用）。
  - `const typertReady = host.typert && typeof host.typert.TypertRemoteService === 'function' && typeof host.typert.RemoteError === 'function' && typeof host.typert.register === 'function'`。
  - `host.typert` 缺失或**不完整**（缺任一成员）→ 不创建 uiApi，`logger.error` 说明跳过（**不**让插件装配失败；tools/触发继续可用）。
  - `const uiApi = typertReady ? track('uiApi', modules.createUiApi({ ctx: host.ctx, TypertRemoteService: typert.TypertRemoteService, createRemoteError: (c,m,d)=>new typert.RemoteError(c,m,d), registerManifest: typert.register, deps: {...} })) : null;`
  - **注册时机**：uiApi 必须在 `await lifecycle.start()` **之后**创建/注册（避免端点先可见、启动恢复未完成时写请求交错）；[tools.register] 前后均可，建议 start 后、tools.register 前。
  - 关闭顺序：`... → lifecycle.close → changes.close → triggerManager.close → authorizer.close → uiApi.close → tools.close → stores...`；uiApi 在 authorizer 之后关（不再需要授权），工具之后无所谓。
  - `createRuntime` 返回 `uiApi`（调试/测试）；`enabled:false` 不创建。
- 失败：`registerManifest` 抛错（重复 package 等）→ 装配失败，cleanup 逆序关闭已建资源（uiApi track 后会自动 close；manifest 可能未注册，close 幂等）。

---

## 7. 权限与安全

1. **非 owner 一律拒绝**：宿主 Gateway 在方法执行前用 `remote-access/denied` 拒绝——手写服务无资源 reader → `callResources` 返回内置 `GLOBAL`，`remoteAccess.decide` 因本插件未注册 non-owner policy 而默认 `NO_ALLOW`；B20 不处理。
2. **owner 可信**：浏览器操作视同用户本人；`ask → confirmed:true` 只是 UI 确认，**不是安全边界**；B16 业务校验（scope/单例/AST/回滚）仍是最终防线。
3. **不新增秘密通道**：Remote 方法不接受文件路径/任意命令；shell/web 探针仍走 B03 白名单；`saveSecurity` 只改白名单数组（B03 `updatePolicy` 校验）。
4. **日志**：只打 method/scope/耗时/错误码；不打印 spec、提示词、变量值、池条目文本。错误 message 透传但来自 B16/B03 的既有文案。
5. **输入大小**：`spec`/`patch`/池条目文本走 B16/B07 既有上限；B20 只做形状校验，不引入新的无界输入。

---

## 8. 测试计划（TDD）

新增 `test/ui-api/*.test.mjs`（test glob 增 `test/ui-api/*.test.mjs`）：

1. **manifest/合约**（`manifest.test.mjs`）
   - package/face/schemas/model 形状；invocations id/namespace/service/method 唯一。
   - `INVOCATION_SPECS` ↔ `SERVICE_MEMBERS` ↔ `TriggerService.prototype` 三方一致（缺/多/错名 → fail）。
   - 所有 codec 为 `src-json`；events 为空；`model.services[0].key === 'trigger'`。
2. **B17 动作规则**（`test/auth/action-rules.test.mjs`）
   - register/evaluate/覆盖/注销/未注册 deny/规则抛错 deny/未知返回 deny/close 后 deny/非法参数 invalid-input。
   - 矩阵：各 action 的 allow/ask（session/global/跨会话/callerSessionId 缺失）。
3. **authz 封装**（`test/ui-api/authz.test.mjs`）
   - allow 直接过；ask 无 confirmed → RemoteError `trigger/confirm-required` + `details.action`；asked + confirmed → 过；deny + confirmed → 仍 `trigger/forbidden`；不可确认 action 的 confirmed 被忽略。
4. **视图**（`test/ui-api/views.test.mjs`）
   - dashboard：精确 scope（session=本会话/global=仅全局）、occurrences 截断、delays/nextRuns 排序与 limit、stats 统计、62 天/from>to 校验。
   - catalog/catalogSessions/task（not-found）/history（result 非法）/variables（global 合并/prefix）/pools/poolPreview（count clamp）/security/runtimeInfo/changes（revision）。
   - 无损 JSON：每个返回值 JSON roundtrip 相等、无 `undefined`。
5. **写方法**（`test/ui-api/writes.test.mjs`）
   - createTask：spec 形状校验、scope 翻译（global→null）、错误映射。
   - updateTask：读→patch→全量 spec、空 patch/未知字段、not-found；setTaskAvailable 等价 update。
   - deleteTask/var/pool/security：命令/直接 store 调用参数正确、返回视图。
   - runTaskNow：inbox.post 消息形状（opt/taskId/taskVersion/triggerUtcTime/isSingleTask/isDelayWake）、unavailable 拒绝、not-found。
6. **wire/entry**（`test/entry/ui-api-wire.test.mjs`）
   - host.typert 缺失 → 不创建 uiApi、插件正常；提供 → registerManifest 调用一次、runtime.uiApi、close 调用 dispose；register 抛错 → 装配失败并清理；关闭顺序（uiApi.close 在 authorizer.close 后）。
7. **B16 回补**（`test/lifecycle/query.next-approximate.test.mjs` 或并入 `query.test.mjs`）
   - `nextApproximate` 各类型；`taskDetail.triggerConfig`；列表不含 triggerConfig。
8. **B19 revision**（并入 `test/entry/changes.test.mjs`）
   - revision 初始 0、每次 emit +1、空 pending 不变、close 后不变。

全部用 fake deps（无真实 timer/网络/宿主包）；`npm test`/check 回归。

---

## 9. 实现顺序

1. contracts 增量（ActionAuthRule/evaluateAction、TaskViewWithNextAt.nextApproximate、TaskDetailView）→ check。
2. B17 动作规则 + 测试。
3. B16 query 回补 + 测试；B19 changes revision + 测试。
4. `src/ui-api/remote-spec.js` + manifest + 合约测试。
5. `errors.js`/`authz.js`/`action-rules.js` + 测试。
6. `views.js` + 读方法 + 测试。
7. 写方法 + 测试。
8. `service.js`/`index.js` 组装 + wire/entry 接线 + 测试。
9. package.json test globs/check；全量回归（test/check/bench/stress）。

---

## 10. 验收清单

- [ ] manifest 合约测试通过；`TriggerService` 方法全部实现且签名与共享表一致。
- [ ] 读方法返回无损 JSON、scope 翻译正确、错误码符合 §4.3。
- [ ] 写方法全部经 `evaluateAction`；ask→confirm-required→confirmed 重试；deny 不可绕过。
- [ ] 非 owner 由 Gateway 拒绝（文档写明；不写自定义逻辑）。
- [ ] `changes` revision 轮询可用；P1 `trigger/changed` 保留但不被 Remote 依赖。
- [ ] `npm test`（P2 新增后全绿）、`npm run check`、`npm run bench`、`npm run stress`。
- [ ] `package.json` test glob 含 `test/ui-api/*.test.mjs`；check 含全部新文件。
- [ ] 文档同步：`../frontend/前端设计.md`（事件→轮询、接口表）、`授权设计.md` §4（动作规则）、`生命周期设计.md`（query 回补）、`入口装配设计.md`（B20 装配/关闭顺序/typert 注入）、`实现顺序.md` §7、`../frontend/前端实现顺序.md` P2 状态。

---

## 11. 决策记录

| # | 决策 | 理由 |
|---|---|---|
| D-P2-1 | 手写 manifest + `ctx.typert.register`（src-json codec），不用 `./typert` 自动注册 | loader 自动注册要求 strict codec（zod）与完整 members/types；手写方式旧插件已验证，零运行时依赖、可用纯 JS 测试 |
| D-P2-2 | 宿主包 import 只留在 `src/entry/index.js`，`TypertRemoteService/RemoteError` 注入 | 仓库本地测试无法解析 `@deepseek-ai/*`；ui-api 保持纯 JS 可测，与 B19 边界一致 |
| D-P2-3 | 变更通知改 **revision 轮询**，不做 `ctx.remote.$on` | 宿主 forwarded-event allowlist 硬编码且只允许一个 source，插件无法注册自定义事件（§1.6） |
| D-P2-4 | 非 owner 不做业务层判断，由 Gateway 拒绝 | 手写服务无资源声明 → Gateway 对非 owner 直接 deny；B20 无法在方法内拦截 |
| D-P2-5 | `ask` 只是 UI 确认（`confirmed:true`），不是安全边界 | owner 可信；B16/B03 业务校验是最终防线；与前端设计 §5 一致 |
| D-P2-6 | `updateTask` 复用工具层 `specFromTask/assertPatch/applyPatch` | 与 `trigger_update` 完全同语义，避免两套 patch 逻辑漂移 |
| D-P2-7 | `runTaskNow` 投 inbox trigger 消息（不直接执行） | 与正常触发同一管线（filter/delay/limit/记录/事件），保证行为一致 |
| D-P2-8 | `setTaskAvailable` 用 update patch `{available}` 实现，不新增 B16 命令 | 现有 update 已完整覆盖；避免扩生命周期命令面 |
| D-P2-9 | B16 `listTasks` 增 `nextApproximate`、`taskDetail` 增 `triggerConfig` | 看板需要"约"标注，编辑器需要 canonical trigger 配置；列表保持轻量 |
| D-P2-10 | ~~全局看板聚合"全局 + 所有已加载会话"~~ → P9 改为精确 scope | 旧聚合把全局任务混入会话日历，P9 分离全局/会话后无消费方；跨会话概览由 `catalogSessions`/汇总页承担 |
| D-P2-11 | 任务/变量写必须 `postCommand(inbox, command)`，不能直接 `lifecycle.handleCommand` | `handleCommand` 无锁，串行只由 inbox handler 提供；直接调用会绕过"写与分发互斥"（审计 P0） |
| D-P2-12 | 读方法也走 `evaluateAction`（当前全 allow） | 统一 fail-closed 与未来策略扩展；行为无变化 |
| D-P2-13 | manifest 在 `lifecycle.start()` 之后注册；host.typert 不完整时跳过 B20 而非装配失败 | 避免端点先于启动恢复可见；headless/不完整环境不影响插件其余功能 |
| D-P2-14 | `-0` 在 Remote 返回前归一为 `0`（深拷贝） | JSON 线上 `-0` 会变 `0`；归一后既无损又不会把合法变量值报成 internal-error |

---

## 12. 已知限制

- 已加载 scope 限制同 P1：插件启动后新建且从未写过任务的会话不在 `listSessions()` 中；B20 的会话视图首写后出现。
- `catalogSessions` 不返回会话标题（Remote 无宿主会话信息；客户端用自己的 sessions store 关联）。
- `dashboard.stats.sessions` = 参与 scope 的会话数（session scope 恒 1；global 含零任务会话）。
- `runtimeInfo` 不含 timer/inbox 内部水位（不扩 B02/B08 只读接口）；设置页只展示配置与沙箱状态。
- 非 owner 全部拒绝（含只读）；未来需要 `remoteAccess.registerPolicy` + 资源元数据。
- 轮询延迟最多 2s（P3 决定）；写操作成功后客户端应立即重取一次作为补偿。
- `history` 读 B06 日志可能受保留窗口（30 天）限制，不额外提示。
- `dashboard` 全局聚合随会话数线性增长；单次请求对每个 scope 调 occurrences/listTasks，会话数很多时可能慢（P3 可加缓存/分页，P2 不做）。
