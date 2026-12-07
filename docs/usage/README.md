# 使用文档

本目录是 **dsh-trigger 的使用手册**（面向使用者/agent），与 `docs/backend/`、`docs/frontend/` 的设计文档区分：

- 设计文档回答"为什么这样实现"；本目录回答"**怎么用、坑在哪**"。
- 接口以当前代码为准；版本兼容性见 [`../COMPATIBILITY.md`](../COMPATIBILITY.md)。

## 目录

| 文档 | 内容 |
|---|---|
| [触发器类型](triggers.md) | at / after / periodic / cron / event / variable / shell / web 的字段、语义、限制 |
| [过滤表达式与动作表达式](expressions.md) | 语法、值模型与 None 规则、运算符、内置函数、`time.*`、动作特殊函数、模板 |
| [作用域与变量](scopes-variables.md) | 会话/全局作用域、变量读写规则、变量触发、会话级变量用法 |
| [探针与安全](probes-security.md) | shell/web 探针配置、condition、白名单、沙箱、SSRF、创建期预检 |
| [内容池、执行记录与 Web 界面](pools-records-ui.md) | prompt/event 池、执行记录字段与排错、管理页/会话面板 |
| [工具参考](tools-reference.md) | 9 个 `trigger_*` 工具的参数、授权、返回 |

## 5 分钟上手

前提：插件已安装并启用；shell/web 探针需要先配安全白名单（见 [探针与安全](probes-security.md)）。

```jsonc
// 1) 30 分钟后提醒我（会话级单例）
{ "delayMs": 1800000, "prompt": "30 分钟到了，继续。" }            // trigger_delay

// 2) 每天 9:00（仅工作日）发一条提示词
{
  "trigger": { "type": "cron", "expression": "0 9 * * MON-FRI" },
  "actions": [{ "kind": "sendPrompt", "template": "今天是 {{time.date}}，早会。" }]
}                                                                  // trigger_create

// 3) 每 60 秒检查服务，恢复时通知一次并停止
{
  "trigger": {
    "type": "shell",
    "command": "systemctl is-active my.service",
    "intervalMs": 60000,
    "condition": "probe.ok == true",
    "once": true
  },
  "actions": [{ "kind": "sendPrompt", "template": "my.service 已恢复" }]
}                                                                  // 需要 "systemctl is-active" 在 shell 白名单内
```

## 核心概念

- **任务（task）** = 触发器 + 可选过滤表达式 + 可选延时 + 动作 + 次数限额。
- **触发器**决定"什么时候执行"；**过滤表达式**决定"这次要不要执行"；**动作**决定"做什么"。
- **作用域**决定任务/变量属于哪个会话；跨会话/全局操作需要用户授权。
- **变量**是任务可读写的小型键值状态；**内容池**用来随机取文案/事件。
- **执行记录**记录每次触发的结果与原因，排错先看它。

## 常用工具

| 工具 | 做什么 |
|---|---|
| `trigger_create` | 建任务（时间/事件/变量/探针触发） |
| `trigger_delay` | 会话级一次性延迟唤醒 |
| `trigger_update` / `trigger_delete` / `trigger_get` | 改 / 删 / 查任务 |
| `trigger_record_list` | 查执行记录 |
| `trigger_var` | 变量 get/list/set |
| `trigger_pool` | 内容池与条目管理、加权预览 |
| `trigger_security` | 查看/修改 shell/web 白名单、fake-ip 段 |

参数细节见 [工具参考](tools-reference.md)。

## 常见问题（FAQ）

- **创建探针被拒**：先看错误信息——`not-whitelisted` 去配白名单；`blocked-url` 是内网/回环目标，白名单也放行不了；`sandbox-unavailable` 是宿主 bwrap 不可用。
- **任务没触发**：`trigger_get` 看任务是否启用、下次触发时间；`trigger_record_list` 看是否 `skipped`（filter/limit/版本）。
- **变量触发不生效**：手动 `trigger_var set`/UI 写变量**不会**触发 `variable` 触发器；变量事件只产生于任务动作链内的 `setVar`。
- **Web 页面数据不更新**：设计上不自动刷新，手动刷新或重新进入页面。
