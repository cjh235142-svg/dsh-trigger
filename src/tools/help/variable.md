# variable：变量变更触发

**用途**：当某个变量被任务动作写入新值时触发。等价于监听本任务作用域的 `var:<name>` 事件。

## 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 变量名（裸名，按任务作用域解析） |

## 触发条件（重要）

- 只由**任务动作链里的 `setVar`** 产生（`null` 删除同样产生）；
- **手动写不触发**：`trigger_var op=set`、Web 变量页改值都没有分发上下文，不产生事件；
- 只监听**本任务作用域**；跨作用域请用 `event`：`{ "type": "event", "events": ["global/var:buildDone"] }`；
- 触发时 filter/动作里读到的已经是**新值**。

## 示例

```jsonc
// 任务 A：探针命中后写变量（同时派生 var:buildStatus 事件）
{ "trigger": { "type": "shell", "command": "test -f /tmp/ok" },
  "actions": [{ "kind": "setVar", "name": "buildStatus", "expression": "\"done\"" }] }

// 任务 B：监听变量变化（A、B 必须在同一会话）
{ "trigger": { "type": "variable", "name": "buildStatus" },
  "filter": "buildStatus == \"done\"",
  "actions": [{ "kind": "sendPrompt", "prompt": "构建完成" }] }
```

## 常见坑

- 变量**未初始化**时，`x == "done"` 之类比较的结果是 None（filter 不通过）；判断存在用 `isNone(x)`，或先写默认值；
- 变量是**内存态**：重启 DSH 后丢失；变量事件也只在分发链内产生；
- 一次分发内同一变量事件只派发一次；链式循环有轮次上限。

相关：`scopes`（变量读写/作用域规则）、`actions`（setVar）、`simulate`（`variable` 参数验证）。