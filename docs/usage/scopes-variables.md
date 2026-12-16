# 作用域与变量

> **一句话**：作用域回答"这条任务/这个变量属于哪个对话"；变量是任务之间传递状态的小便签。
>
> **新手记住两条**：① 默认都在当前对话里，不用管作用域；② 变量只在同对话的任务之间可见，重启 DSH 会丢。

## 作用域（scope）

每个任务、变量、执行记录都属于一个作用域：

| 作用域 | 标识 | 说明 |
|---|---|---|
| 当前会话 | 省略 `scope`（工具里传 sessionId） | 会话级任务/变量，`trigger_delay` 只能建在这里 |
| 全局 | `scope: "global"` | 没有会话：不能 `sendPrompt`；可读写任意会话/全局变量与事件 |
| 指定会话 | `scope: "<sessionId>"` | 跨会话操作，需要用户授权 |

**授权（工具侧）**

| 操作 | 决策 |
|---|---|
| 当前会话的任务/变量/记录：查看/创建/修改/删除 | 直接允许 |
| `global` 或其他会话的任务/变量/记录（读/写） | 需要用户授权 |
| 安全白名单查看（`trigger_security op=get`） | 直接允许 |
| 安全白名单修改（`update`/`add`/`remove`） | 需要用户授权 |
| 内容池查看（list/get/preview） | 直接允许 |
| 内容池创建/修改/删除（含条目） | 需要用户授权 |
| 创建 shell/web 探针任务 | 直接允许（但必须通过白名单/沙箱预检） |

浏览器 UI 的"确认弹窗"是 UX 提示，不是安全边界；宿主侧的授权规则才是。

## 变量模型

变量是任务可读写的小型状态，适合计数、开关、保存最近一次结果等。

- **值**：只允许标量 `null` / `boolean` / `number`（有限数）/ `string`；`null` 表示删除。
- **名字**：首字符字母/下划线，其余 `[0-9A-Za-z._]`，区分大小写；`:` 保留给 `var:` 语法，`/` 只用于作用域前缀。
- **完整名**：
  - 会话任务：`<sessionId>/<name>`
  - 全局任务：`global/<name>`
  - 系统：`sys/...`（只读）
- **存储**：变量是**内存态**，重启 dsh 后丢失（设计如此）；任务状态 `executedToday/executedTotal/lastActionTime` 与执行记录是单独持久化的。

## 读取顺序（小作用域 → 大作用域）

1. **本次动作内尚未提交的写入**（read-your-writes，`x = 1; y = x` 读到 1）
2. **触发期变量**：`probe.*` / `lastProbe.*`（仅探针触发时存在；会**遮蔽**同名存储变量，不写回）
3. **任务字段**：`taskId`、`sessionId`、`taskName`（无名字时 None）、`triggerEvent`（事件触发时为完整事件名）
4. **任务状态**：`executedToday`、`executedTotal`、`lastActionTime`
5. **会话变量**（裸名或 `<sid>/name`）
6. **全局变量**（`global/name`）
7. **系统/时间**：`time.*`、`sys/...`
8. 未命中 → None

带前缀读：`global/x`、`<sid>/x`、`sys/time.hour`。裸名按"当前任务作用域"解析（会话任务先查本会话，再查全局）。

## 写入规则

在动作里赋值：`name = expression`，或动作糖 `{ "kind":"setVar", "name":"name", "expression":"…" }`。

- **裸名**：先"写前先读"任务级作用域——若命中任务级只读名（见下）→ 拒绝（`invalid-input`）；否则写当前任务作用域（会话任务 → 本会话，全局任务 → 全局）。
- **带前缀**：`global/x`、`<sid>/x` 需要权限（会话任务不能写全局/其他会话）；`sys/` 一律拒绝。
- **值**：只允许标量；`null` = 删除。
- 写入不会立即落盘：本动作内可读到新值；整轮执行后由分发引擎统一应用并派发 `var:` 事件。

**任务级只读名（不能写）**：

| 类别 | 名字 |
|---|---|
| 任务字段 | `taskId`、`sessionId`、`taskName`、`triggerEvent` |
| 任务状态 | `executedToday`、`executedTotal`、`lastActionTime` |
| 触发期变量 | `probe.*`、`lastProbe.*`（仅本次触发命中时只读） |
| 系统/时间 | `time.*`、`sys/...` |

> 注意：会话/全局作用域里**可以存在**与任务字段同名的普通变量；写入时被任务层遮蔽是正常的作用域覆盖，不算冲突。

## 显式 KV 持久化（storeKey / readKey）

变量仍是内存态；需要跨重启保留的数据，用独立的显式 KV：

```text
storeKey("weather.last", 23.5)      // 仅 action；null = 删除
x = readKey("weather.last", 0)      // filter/action 都可读；缺失返回 default 或 None
```

- key 与变量名同一套规则（不允许 `-` / `:`）；裸 key = 当前任务作用域，`global/…`、`<sid>/…` 可跨作用域；
- 写权限同变量：会话任务不能写 `global/` 或其他会话；`sys/` 拒绝；写未加载 scope 报 `invalid-input`，读未加载 scope 返回 default / None；
- 每作用域最多 256 个 key，key ≤128 字节，字符串值 ≤8 KB；
- `storeKey` 只在本轮成功后提交；同一动作内 read-your-writes，跨任务下一轮可见；
- 删除只删目标 scope；裸 key 读取仍按“会话 → global”回退（删掉会话 key 后可能读到 global 同名 key）。
- 存储文件：`~/.dsh/storages/dsh-trigger/{global,sessions/<b64>}/keys.jsonl`；
- KV 与变量是两套命名空间：`storeKey("x")` 不会创建/修改变量 `x`。

### 查看与维护：`trigger_kv` 与 Web「键值」页

- 模型工具 `trigger_kv`：`op=list`（只回 key、类型、时间和 200 字符预览）、`op=get`（完整值）、`op=set`（写入；`value:null` 删除）；
- Web 全局页「键值」tab 看/改 global KV；会话面板「键值」页看本会话 KV（global 行只读标记）；
- 任务配置的动作编辑器有「写 KV」动作：填 key + 值表达式，保存后等价 `storeKey("key", <表达式>)`；key 输入框会建议当前作用域已有的 key，也可直接输入新 key；
- 工具/页面写入同样走 `kv.set` 命令，串行提交、不触发任何触发器事件；KV 页面不自动刷新。

## 变量变更事件与 `variable` 触发器

- 动作链里的 `setVar`（包括 `null` 删除）在分发结束后产生事件 **`<scope>/var:<name>`**。
- `variable` 触发器 = 监听本任务作用域的 `var:<name>`；跨作用域监听用 `event`：`global/var:name`。
- **手动写变量不触发**：`trigger_var op=set`、Web 变量页、`setVariable` Remote 调用都没有分发上下文，不产生事件（设计如此）。要让 `variable` 触发器工作，必须由任务动作 `setVar` 写入。
- 一次分发内每种事件最多分发一次、每个任务最多执行一次；链式分发有轮次上限（默认 64）。

## 会话级变量：典型用法

**1) 计数器 / 限流**

```jsonc
// filter：还没到 5 次才执行
"filter": "count == null || count < 5",
// actions：先写变量再发消息
"actions": [
  { "kind": "expression", "source": "count = (count == null ? 0 : count) + 1" },
  { "kind": "sendPrompt", "prompt": "第 {{count}} 次提醒" }
]
```

**2) 开关（暂停某类通知）**

先初始化变量（建任务时 `trigger_var op=set muted=false`，或用一次性任务写一次）：

```jsonc
// 任务 A：收到事件就改开关
{ "trigger": { "type": "event", "events": ["cmd.mute"] },
  "actions": [{ "kind": "setVar", "name": "muted", "expression": "true" }] }

// 任务 B：发送前检查（muted 已初始化）
"filter": "muted == false"
```

> 注意 None 语义：变量**未初始化**时 `muted == false` 的比较结果是 None（filter 不通过），
> 所以依赖变量做开关前一定要先写入默认值。

**3) 跨任务协作**

任务 A 把结果写进 `buildStatus`，任务 B 监听变量变化：

```jsonc
// A：定时检查，把结果写入变量（同时派生 var:buildStatus 事件）
{ "trigger": { "type": "shell", "command": "test -f /tmp/ok", "intervalMs": 60000,
               "condition": "probe.ok == true" },
  "actions": [{ "kind": "setVar", "name": "buildStatus", "expression": "\"done\"" }] }

// B：变量触发（只在本任务作用域；B 与 A 必须在同一个会话里）
{ "trigger": { "type": "variable", "name": "buildStatus" },
  "filter": "buildStatus == \"done\"",
  "actions": [{ "kind": "sendPrompt", "prompt": "构建完成" }] }
```

**4) 保存探针上一轮结果**

探针触发时可直接读 `probe.*` / `lastProbe.*`（上一轮），无需自己存；例：`probe.stdout != lastProbe.stdout` 去重。`lastProbe` 只存在探针内存里，重启/编辑任务后为空。

## 工具与 UI

- `trigger_var op=get`：读单个变量（不存在 `value:null`；`name` 可带作用域前缀）。
- `trigger_var op=list`：列可见变量；缺省合并全局（需授权），`includeGlobal:false` 只列当前会话（免授权）。
- `trigger_var op=set`：写变量（标量，`null` 删除；可带 `scope`/`taskId` 影响裸名解析）。
- Web「变量」tab：session/global 合并视图，内联编辑四种标量、新建/删除；只读名会报错回显。
- 变量变更不会自动刷新 UI；需要手动刷新页面。

## 权限与错误

- 越权写（跨作用域、写 `sys/`、写任务级只读名）→ `invalid-input`，动作执行失败（任务本次记为 `error`）。
- 写非标量（对象/数组/NaN/Infinity/undefined）→ `invalid-input`。
- 变量事件只在分发链内产生，不要用"手动 set + variable 触发器"做联动（不会触发）。
