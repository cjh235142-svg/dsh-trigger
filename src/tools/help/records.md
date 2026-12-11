# records：执行记录与排错

**用途**：每次触发都会写一条执行记录（保留 30 天；任务状态保留 7 天）。**排错先看记录**：为什么没执行、为什么被跳过、报了什么错、投递了什么正文。

## 查询

`trigger_record_list` 参数：`taskId?`、`result?`（`executed`/`skipped`/`delayed`/`error`）、`simulated?`（`true` 只看模拟、`false` 只看真实）、`from?`/`to?`（毫秒时间戳）、`limit?`/`offset?`、`scope?`。返回 `{ ok:true, records, hasMore }`（新→旧）。

```jsonc
{ "taskId": "t-1", "result": "skipped", "limit": 20 }   // 为什么没执行
{ "result": "error", "from": 1763720000000 }            // 最近报错
```

## 记录结构（精简）

```jsonc
{
  "v": 1,
  "time": 1763730000000,
  "taskId": "…",
  "result": "executed",
  "simulated": true,                  // 仅模拟记录有；真实记录没有该字段
  "detail": {
    "round": 1,
    "taskName": "示例任务",
    "triggerType": "periodic",
    "trigger": { "kind": "task", "taskId": "…", "eventName": null },
    "events": ["global/a"],
    "changes": [],
    "prompts": 1,
    "promptPreviews": ["投递正文预览（≤5 条 × 200 字符）"]
  }
}
```

- `detail.taskName` 是触发时的名字快照（任务删除后仍可读）；
- 事件链里派生任务的 `detail.trigger` 记录它自己命中的事件（`kind:"event"` + `eventName`），不是根任务；
- 模拟记录另有 `detail.simulationId` / `simulationAt` / `simulationRoot`；0.2.0 旧模拟记录只有 `detail.simulated`，读取侧兼容。

## result 四种

| result | 含义 |
|---|---|
| `executed` | 通过过滤并执行了动作（没有动作也算执行） |

> `executed` 只表示动作执行成功，**不代表提示词送达**：`detail.prompts` 是动作产出条数；`sendPrompt` 目标会话无活动 agent 时投递失败只写宿主日志，记录仍是 `executed`。
| `skipped` | 被跳过：filter 不通过、次数限额、任务停用、探针失败等 |
| `delayed` | 配了 `delayMs`，已排延时唤醒（之后会再过滤一次） |
| `error` | 执行中报错（动作越权、类型错误、投递失败等） |

`skipped` 的 `detail.reason`：

| reason | 含义 |
|---|---|
| `filter` | 过滤表达式没通过；`detail.filterValue` 为 `false`（明确不通过）或 `null`（结果为 None） |
| `limit-daily` / `limit-total` | 达到 `maxPerDay` / `maxTotal` |
| `unavailable` | 任务被停用 |
| `probe-error` | 探针执行失败/超时（含 `error.code`/`message`）；同一连续失败段只记一条 |
| `condition-error` | 探针条件表达式求值出错（编译在创建期已拦；运行期异常记此原因） |

## 模拟记录识别

- 顶层 `simulated: true` 即模拟记录（`trigger_simulate` 写入）；
- `trigger_record_list` 用 `simulated: true/false` 过滤来源；
- 模拟记录**不是**真实执行：不会真的发消息、改变量。

## 排错清单

| 现象 | 排查 |
|---|---|
| 任务不触发 | `trigger_get` 看 `available`、`nextAt`、`triggerType`；`at` 是否已过期（一次性触发后自删） |
| 有记录但没效果 | 看 `result` 与 `detail.prompts`/`changes`；`executed` 但无动作 = 没写 actions |
| filter 一直跳过 | 记录里看 `detail.filterValue`：`null` 多为变量未初始化/None 传染，用 `isNone` 判断 |
| 事件/变量触发不生效 | 事件名作用域是否匹配；变量触发只认动作链 `setVar`，手动 set 不触发 |
| 探针一直不命中 | 白名单/沙箱/SSRF 是否通过；`condition` 是否引用不存在的字段；`lastProbe` 首轮为空 |
| 探针任务刷 `probe-error` | 白名单、网络、bwrap 沙箱；看 `detail.error` |
| 收不到提示词 | 全局任务不能 sendPrompt；目标会话是否还有活动 Agent |
| 记录为空 | 任务未触发（看 `nextAt`）、记录超过 30 天、查询 scope 选错 |

相关：`simulate`（模拟运行）、各触发器主题、`scopes`（作用域）。