# periodic：固定 / 随机间隔

**用途**：每隔一段时间触发一次；间隔从创建时刻起算，不按整点对齐。要按日历（每天 9 点、工作日）用 `cron`。

## 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `intervalMs` | 是 | 间隔毫秒，clamp **1s ~ 24h**，缺省 60s |
| `jitterMs` | 否 | 在间隔上叠加 uniform(-jitterMs, +jitterMs)，需 `0 <= jitterMs <= intervalMs` |
| `random` | 否 | 随机分布替代固定间隔，见下 |

`random` 的三种形状：

- `{ "kind": "uniform", "minMs": 5400000, "maxMs": 9000000 }`
- `{ "kind": "normal", "meanMs": 7200000, "stddevMs": 1800000 }`
- `{ "kind": "exponential", "meanMs": 7200000 }`

## 示例

```jsonc
// 每小时
{ "trigger": { "type": "periodic", "intervalMs": 3600000 },
  "actions": [{ "kind": "sendPrompt", "prompt": "整点检查" }] }

// 1.5~2.5 小时随机
{ "trigger": { "type": "periodic",
               "random": { "kind": "uniform", "minMs": 5400000, "maxMs": 9000000 } } }
```

## 语义与边界

- 每次重新排期时重新采样；`random` 存在时 `intervalMs` 只作兜底；
- 同时给 `random` 和 `jitterMs`：先按分布采样，再叠加抖动；
- 采样结果非有限/非正时回退到 `intervalMs`；
- 非一次性：重启后从现在重新起算，不补停机期间错过的点；
- 与 `cron` 不同，不保证整点对齐。

## 常见坑

- `intervalMs` 与 `random` 不要写反（`intervalMs` 仍是必填字段，即使有 `random`）；
- 想"每天 9 点"却用 periodic：重启/漂移会让时间偏移，应改用 `cron`；
- 任务不会自动删除（除非配了 `maxTotal`）。

相关：`cron`（日历重复）、`at`（一次性）、`trigger_help("simulate")`、`trigger_help("records")`（限额跳过的排查）。