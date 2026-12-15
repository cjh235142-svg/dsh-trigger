# scopes：作用域、变量与事件命名

**用途**：解释任务/变量/事件属于哪个"对话"，以及变量怎么读写。**新手记住两条**：默认都在当前会话，不用管作用域；变量是同会话任务间的小便签（内存态，重启丢失）。

## 作用域

| 作用域 | 工具里怎么写 | 说明 |
|---|---|---|
| 当前会话 | 省略 `scope` | 默认；`trigger_delay` 只能建在这里 |
| 全局 | `scope: "global"` | 没有会话：不能 `sendPrompt`；可读写全局变量与事件 |
| 指定会话 | `scope: "<sessionId>"` | 跨会话操作，需要用户授权 |

授权：当前会话的任务/变量/记录直接允许；global/其它会话需要用户授权；安全白名单全部需要授权。

## 变量

- 值只允许标量：`null` / boolean / number（有限数）/ string；`null` 表示删除；
- 名字：首字符字母/下划线，其余 `[0-9A-Za-z._]`；`:` 保留给 `var:` 语法，`/` 只作作用域前缀；
- 完整名：会话任务 `<sessionId>/<name>`、全局任务 `global/<name>`、系统 `sys/...`（只读）；
- **内存态**：重启 DSH 后丢失；任务状态与执行记录才持久化。需要跨重启的键值用 `storeKey/readKey`（见 `trigger_help("actions")`），与变量独立。

## 读取顺序（小作用域 → 大作用域）

1. 本次动作内尚未提交的写入（`x = 1; y = x` 读到 1）
2. 触发期变量 `probe.*` / `lastProbe.*`（会遮蔽同名存储变量）
3. 任务字段：`taskId`、`sessionId`、`taskName`、`triggerEvent`
4. 任务状态：`executedToday`、`executedTotal`、`lastActionTime`
5. 会话变量（裸名或 `<sid>/name`）
6. 全局变量（`global/name`）
7. 系统/时间：`time.*`、`sys/...`
8. 未命中 → None

## 写入规则

- 裸名：写当前任务作用域（会话任务 → 本会话；全局任务 → 全局）；命中任务级只读名会拒绝；
- 带前缀：`global/x`、`<sid>/x` 需要权限（会话任务不能写全局/其它会话）；`sys/` 一律拒绝；
- **任务级只读名**：`taskId`、`sessionId`、`taskName`、`triggerEvent`、`executedToday`、`executedTotal`、`lastActionTime`、`probe.*`、`lastProbe.*`、`time.*`、`sys/...`；
- 写入不立即落盘：本动作内可读回，整轮成功后统一提交并派发 `var:` 事件；
- 变量变更事件只由动作链 `setVar` 产生；手动 `trigger_var op=set` 不触发 `variable` 触发器。

## 事件命名

- 裸名 = 任务作用域（会话任务 `<sid>/x`、全局任务 `global/x`）；
- 显式跨作用域：`global/…`、`<sid>/…`、`sys/…`；
- 点分层次前缀：监听 `global/weather` 命中 `global/weather.rain`；
- 字符：`[A-Za-z_][0-9A-Za-z._]*`，**不能含 `-`**；
- 变量事件写作 `var:<变量名>`；跨作用域监听用 `event`：`global/var:name`。

## 示例

```jsonc
// 全局任务写全局变量
{ "trigger": { "type": "periodic", "intervalMs": 3600000 },
  "actions": [{ "kind": "setVar", "name": "global/buildStatus", "expression": "\"done\"" }] }

// 会话任务读全局变量（只读）
"filter": "isNone(global/buildStatus) == false"
```

## 常见坑

- 未初始化变量的比较结果是 None（filter 不通过）：判空用 `isNone`，或先写默认值；
- 同名遮蔽是正常的作用域覆盖，不是冲突；
- 越权写（跨作用域、写 `sys/`、写只读名）→ `invalid-input`，本次任务记 `error`；
- "手动 set + variable 触发器"不会联动（没有分发上下文）。

相关：`variable`（变量触发）、`actions`（setVar）、`event`（事件名）、`trigger_var` 工具。