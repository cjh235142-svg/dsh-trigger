# keyword：关键词触发

**用途**：用户或 agent 的正文（不含思考）出现字面关键词时触发。只做字面包含，不支持正则。

## 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `keywords` | 是 | 1–32 个关键词，每行一个；单个 ≤128 字符，首尾空白会被去掉 |
| `source` | 否 | `user` / `assistant` / `both`，默认 `both` |
| `caseSensitive` | 否 | 默认 `false`（大小写不敏感） |
| `cooldownTurns` | 否 | 留空 = 直到下一条真实用户消息；`0` = 不冷却；`N` = 跳过当前及后续 N 个 turn |

## 匹配规则

- 只匹配 `user/message` 与 `assistant/message` 的 `text` 块；`reasoning`（思考）、工具参数/结果、system/developer 都不匹配；
- 用户消息只认 `source.kind="user"`；trigger/runtime-context/schedule 不算用户输入；
- 冷却留空：一次真实用户输入后最多触发一次，到下一条用户消息前 agent 正文不再触发；
- `cooldownTurns:0` = 不冷却，适合纯 trigger 驱动的角色扮演；`N` = 跳过当前及后续 N 个 turn；
- 真实用户消息立即清零冷却；
- `session/event` 是提交后通知：用户消息在进入 step 时、agent 消息在 step 提交时；不是逐 token 匹配。

## 示例

```jsonc
{ "trigger": { "type": "keyword", "keywords": ["部署完成", "DEPLOY_OK"],
               "source": "both", "cooldownTurns": 0 },
  "actions": [{ "kind": "sendPrompt", "prompt": "检测到关键词，继续下一步。" }] }
```

## 边界

- 只支持会话任务；全局任务不能创建（没有会话正文）。
- 不支持正则；事件监听请用 `event`。模拟时可用 `params.text` 验证某段文本是否命中。

相关：`event`、`simulate`（`text`）、`actions`。
