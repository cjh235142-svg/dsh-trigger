# after：稍后继续（会话内自唤醒）

**用途**：给 agent 自己的异步等待原语——N 毫秒后向本会话投递一条提示词，把自己唤醒后继续（等构建、下载、审批完成，然后复查状态）。不要用 shell 里的长 `sleep`：长 sleep 会先撞工具超时并转后台，醒来后上下文已经接不上。

## 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `delayMs` | 是 | 延迟毫秒，实际排期 clamp **1s ~ 365 天** |
| `prompt` | 否 | 唤醒提示词；缺省用内置文案 |
| `filter` | 否 | 唤醒前过滤表达式，见 `trigger_help("expressions")` |

## 示例

```jsonc
// 30 分钟后把自己叫回来
{ "delayMs": 1800000, "prompt": "复查构建结果" }
```

这是 `trigger_delay` 的入参（等价于一条 `after` 触发 + `sendPrompt` 动作）。

## 语义与边界

- **单等待槽**：每个会话最多一条 `after` 任务（含用 `trigger_create` 建的 after）；重复创建会被拒绝并返回现有 `taskId`；
- 触发后自动删除；重启后从重启时刻重新计时（相对语义）；
- `trigger_delay` 返回 `{ ok:true, task, fireAtHint }`，`task.taskId` 可用于 `trigger_get` / `trigger_record_list`。

## 常见坑

- 需要**多条**相对定时：用 `at` + `relative`（不受单槽限制）；
- 等待时间有上限（365 天），超长等待不适合用本工具；
- 它是"给自己"的：投递目标是当前会话，global 任务不能建 after。

相关：`at`（绝对/相对单次）、`trigger_delay` 工具、`trigger_help("simulate")`（虚拟时钟验证）。