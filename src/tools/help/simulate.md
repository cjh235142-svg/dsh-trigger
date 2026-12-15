# simulate：模拟运行（dry-run）

**用途**：验证"这条任务现在触发会发生什么"。按真实链路跑一遍 filter → 次数限制 → delay（虚拟时钟）→ 动作 → 链式事件/变量 → 派生任务；但**不执行命令、不投递提示词、不写真实状态与变量、不排真实定时器、不删任务**，只写一条标记为模拟的执行记录并返回摘要。

## 参数

| 参数 | 说明 |
|---|---|
| `taskId` | 必填；可以是停用的任务 |
| `now` | 虚拟触发时刻（epoch ms），默认当前时间；影响 `time.*` 与延时 |
| `probe` | 假装的探针原始结果：shell `{ok,exitCode,stdout,…}` / web `{ok,status,body,…}`；**不给则不评估探针条件，按直接命中模拟** |
| `lastProbe` | 上一轮探针结果（`lastProbe.*`） |
| `vars` | 触发期变量覆盖（如 `probe.stdout`），自定义优先 |
| `event` | `event` 任务：假装命中的事件名（必须是该任务配置的事件） |
| `variable` | `variable` 任务：假装变更的变量 `{name, value}`；该值会注入 filter/动作上下文 |
| `text` | `keyword` 任务：假装出现的正文，用于字面匹配；不给则按“直接命中”模拟 |
| `state` | 根任务状态覆盖（`executedToday`/`executedTotal`/`lastActionTime` 等） |
| `variables` | 存储变量覆盖（完整名如 `global/x` 或裸名） |
| `maxRounds` / `maxDelayWakes` / `maxVirtualMs` | 链式轮次上限（64）、虚拟延时唤醒上限（16）、虚拟时钟上限（7 天） |
| `includeRecords` | 返回值是否包含本次写入的记录（默认 true） |

## 返回

```jsonc
{
  "ok": true,
  "fired": true,             // 根任务是否真正执行了动作
  "skippedReason": null,     // fired=false 时看这里（filter/limit/unavailable/probe-error…）
  "stats": { "rounds": 1, "tasks": 1, "events": 0, "errors": 0 },
  "records": [ … ]           // 本次写入的模拟记录（顶层 simulated:true）
}
```

- `fired=false`：先看 `skippedReason`；`skippedReason="filter"` 时看记录里的 `detail.filterValue`（`false` 或 `null`）；
- `stats.errors > 0`：看 `records[].detail.error`（含 `code`/`message`）；
- 记录里 `simulationRoot.forcedUnavailable` 只表示"模拟把根任务按停用态跑"（为了能模拟停用任务），**不代表动作被跳过**。

## 链式触发的边界

- 根任务可以是停用的；由它的动作产生的事件/变量会继续触发**其它已激活**任务；
- `vars`/`variables`/`state` 覆盖只在本次模拟的内存 overlay 生效：与真实变量合并、自定义优先，**不写回**；
- 链式事件/变量只会派发到 `available:true` 的任务；`delayMs` 由虚拟时钟推进；
- 派生任务按真实规则过滤/限额/动作，但全部是虚拟执行；
- 模拟写入的记录带顶层 `simulated:true`，`trigger_record_list` 可用 `simulated` 参数区分来源。

## 示例

```jsonc
// 探针命中会怎样
{ "taskId": "t-1", "probe": { "ok": true, "exitCode": 0, "stdout": "UP" } }

// filter 不命中时看原因
{ "taskId": "t-1", "vars": { "count": 10 } }

// 验证变量任务
{ "taskId": "t-2", "variable": { "name": "buildStatus", "value": "done" } }

// 验证关键词任务（不命中 → skippedReason:"keyword"）
{ "taskId": "t-3", "text": "这里部署完成，继续" }
```

## 常见坑

- 不给 `probe` 时不会跑真实命令，而是"假设条件命中"——想验证条件分支必须给 `probe`；
- 模拟不会真正写变量/发消息，别用它验证"投递是否成功"；
- 模拟记录与真实记录混在同一列表，注意用 `simulated` 过滤；
- 需要真实执行时用 `trigger_get` 的 `nextAt` 等真实触发，或直接在 Web 界面点"立即运行"。

相关：`records`（记录字段与原因码）、各触发器主题、`expressions`（filter）。
