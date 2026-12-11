# event：事件触发

**用途**：监听事件，事件发生时执行任务。适合"等某个事件/通知/其他任务的结果"。

## 字段

| 字段 | 位置 | 说明 |
|---|---|---|
| `trigger.events` | `type:"event"` 时必填 | 要监听的事件名数组 |
| `events` | 任务顶层（任意 type 可用） | 额外监听；与定时/探针触发并存 |

## 事件名规则

- **裸名** = 任务所在作用域：会话任务 = `<sid>/x`，全局任务 = `global/x`；
- 显式跨作用域：`global/…`、`<sid>/…`、`sys/…`；
- **点分层次前缀**：监听 `global/weather` 会收到 `global/weather.rain`；
- 字符限制：字母/数字/下划线/点，首字符为字母或下划线，**不能含 `-`**；
- 变量变更事件写作 `var:<变量名>`（想监听变量用 `variable` 触发器更直接）。

内置系统事件（会话级）：`<sid>/session.stopped`（宿主 `session/disposed`）、`<sid>/agent.error`（`agent/error`）。

## 示例

```jsonc
// 等全局天气事件（含子事件 weather.rain）
{ "trigger": { "type": "event", "events": ["global/weather"] },
  "actions": [{ "kind": "sendPrompt", "prompt": "天气变了：{{triggerEvent}}" }] }
```

## 语义与边界

- 事件触发没有定时槽：`nextAt` 恒为 `null`，`trigger_get` 里看不到"下次时间"；
- 一次分发内：每种事件最多分发一次、每个任务最多执行一次；
- 链式分发有轮次上限 `maxRounds`（默认 64，插件配置）；
- `events: []` 合法 = 永不触发（可先建占位任务）。

## 常见坑

- 事件名拼错**不会报错**，只是静默不触发；用执行记录的 `detail.trigger`/`triggerEvent` 确认实际命中的事件名；
- 跨作用域监听需要授权；会话任务默认只收到本会话事件；
- 需求里的 `deploy-done` 必须写成 `deploy_done`（不能含 `-`）。

相关：`variable`（变量变更触发）、`scopes`（作用域与命名）、`simulate`（模拟 event 命中）。