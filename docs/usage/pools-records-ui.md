# 内容池、执行记录与 Web 界面

> **一句话**：这篇讲"随机文案池"、"每次触发的执行记录"（排错先看它）和 Web 界面各页面怎么用。
>
> **新手先看**：执行记录里的四种结果（已执行/跳过/延迟/出错）能解释"为什么我的任务没发消息"。

## 内容池（pools）

两种池，都用 `kind` 区分：

| kind | 用途 | 消费方式 |
|---|---|---|
| `prompt` | 随机文案 | 模板/动作里 `promptPool("池名")` 抽一条原文 |
| `event` | 随机事件 | 动作 `sentEventPool("池名", count?)` 随机发事件 |

- 条目值都是字符串；支持**权重**（`weight >= 0`，缺省 1）控制出现概率。
- 空池/池不存在：不是错误——`promptPool` 返回 None、`sentEventPool` 返回 None/0 条。
- 典型用法：

```jsonc
// 每 2 小时随机发一句池文案（池名 "nudges"）
{ "trigger": { "type": "periodic", "intervalMs": 7200000,
               "random": { "kind": "uniform", "minMs": 5400000, "maxMs": 9000000 } },
  "actions": [{ "kind": "sendPrompt", "prompt": "{{promptPool(\"nudges\")}}" }] }

// 随机发 2 个事件
{ "trigger": { "type": "periodic", "intervalMs": 600000 },
  "actions": [{ "kind": "sentEventPool", "pool": "signals", "count": 2 }] }
```

- **单遍渲染提醒**：模板里的 `promptPool` 只把池原文插入一次；池文案里若含 `{{ }}` 不会二次展开。需要渲染池内容时用 `sendPrompt(promptPool("池名"))`（见 [表达式](expressions.md)）。
- 工具：`trigger_pool op=list/get/create/delete/entry_set/entry_delete/preview`；查看免授权，写操作需用户授权。`entry_set` 不传 `id` = 新建，传 `id` = 更新。
- Web「池」tab 支持双类型、池与条目 CRUD、加权预览。

## 执行记录

每个任务每次触发都会写一条执行记录（保留 **30 天**；任务状态保留 7 天）。

字段：

```json
{
  "v": 1,
  "pluginVersion": "0.2.1",
  "time": 1763730000000,
  "taskId": "…",
  "result": "executed",
  "simulated": true,
  "detail": {
    "round": 1,
    "taskName": "示例任务",
    "triggerType": "periodic",
    "trigger": { "kind": "task", "taskId": "…", "eventName": null,
                 "triggerUtcTime": 1763730000000, "isDelayWake": false },
    "events": ["global/a"],
    "changes": [],
    "prompts": 1,
    "promptPreviews": ["投递正文预览（≤5 条 × 200 字符）"]
  }
}
```

| `result` | 含义 |
|---|---|
| `executed` | 通过过滤并执行了动作（没有动作也算执行） |
| `skipped` | 被跳过：filter 不通过、次数限额、任务停用、探针失败等 |
| `delayed` | 任务配了 `delayMs`，已排延时唤醒（之后会再过滤一次） |
| `error` | 执行中报错（动作越权、类型错误、投递失败等） |

常见 `skipped` 原因在 `detail` 里：`filter`、`limit-daily`、`limit-total`、`unavailable`、`probe-error`（含 `error.code/message`）。

- **探针失败去重**：同一失败连续段只写一条 `skipped(probe-error)`，成功一次后重置，避免刷屏。
- `detail.taskName` 是触发时的任务名快照（任务删除后记录仍能显示名字）；`detail.triggerType` 是触发类型（at/after/periodic/cron/event/variable/keyword/shell/web）。
- 事件链中派生任务的 `detail.trigger` 记录它自己命中的事件（`kind:"event"` + `eventName`），不是根任务。
- **模拟运行来源**：`trigger_simulate` 写的记录顶层有 `simulated: true`（真实记录没有该字段），`detail` 里另有 `simulationId`/`simulationAt`/`simulationRoot`；0.2.0 的旧模拟记录只有 `detail.simulated`，读取侧兼容。

查询：`trigger_record_list`（可按 `taskId`、`result`、`simulated` 来源、`from`/`to` 时间范围过滤并分页；`scope` 省略=当前会话）。Web「记录」tab 的列表行对模拟记录显示「模拟」徽标，筛选栏有「来源：全部/仅真实/仅模拟」。

**排错优先看记录**：

```jsonc
{ "taskId": "…", "result": "skipped", "limit": 20 }   // 为什么没执行
{ "result": "error", "from": 1763720000000 }          // 最近报错
```

## Web 界面

### 全局管理页

侧栏底部的 dsh-trigger 图标 → 全局页（固定全局作用域，无 scope 切换），8 个 tab：

| tab | 内容 |
|---|---|
| 日历汇总（默认） | 月/周日历、选中日触发器清单、Delay/探针/后续时间触发器摘要；新建任务入口 |
| 触发器列表 | 列表/筛选/排序/搜索；新建/编辑（原地弹窗）；启停、立即运行、删除；一次性任务显示「已过期」 |
| 记录 | 执行记录列表/筛选/分页/详情 JSON；从任务弹窗「触发记录」进入时按该任务过滤 |
| 变量 | session/global 合并视图；内联编辑 boolean/number/string/null；新建/删除 |
| 键值 | global KV 列表（key/类型/值/更新时间）；新建/编辑弹窗、删除确认；值只显示预览，长文本折叠 |
| 会话 | 列出有启用中触发器的会话（会话名、启用数/任务总数、下次触发）；已归档会话不显示；点击一行打开该会话的触发器页面 |
| 池 | prompt/event 双类型；池与条目 CRUD、加权预览 |
| 安全 | shell 命令白名单、web URL 白名单、IP 白名单（fake-ip 段）；保存需确认；显示 bwrap 沙箱状态 |

### 会话面板

会话头部 ⏱ chip / 输入框左侧日历图标 → 右侧边栏会话面板，5 个页内页面：日历汇总、触发器列表、变量、键值、执行记录。键值页合并本会话与 global（global 行只读标记）。面板内打开/创建的任务归属该会话；全局页与会话面板互斥。

### 刷新策略（重要）

页面**不自动刷新**：

- 首次进入页面、UI 内写操作成功、点手动刷新按钮时才重新取数；
- 模型工具调用、后台任务执行等外部变化不会自动反映到页面，需要手动刷新；
- 浏览器刷新后入口装饰（chip/行标记/悬浮卡）由插件启动时读取一次数据。

### 确认语义

删除任务、池写、安全白名单写、跨会话/global 修改等操作会弹确认框；这只是 UX 提示，宿主侧授权规则才是安全边界。

### 入口装饰

- 侧栏/会话行标记与 ⏱ chip：显示任务数/下次触发（可点击打开会话面板）；
- 触发投递的消息在 Turn 尾部显示 `⏱ 触发器 · 任务名 · 时间`；
- 设置页有只读运行信息（版本、沙箱状态等）。

## 常见排错清单

| 现象 | 排查 |
|---|---|
| 任务不触发 | `trigger_get` 看 `available`、`nextAt`、`triggerType`；记录里看是否有 `skipped(filter/limit)`；`at` 是否已过期（一次性任务触发后会自删） |
| 事件/变量触发不生效 | 事件名作用域是否匹配（裸名=任务作用域）；变量触发只认动作链 `setVar`，手动 `trigger_var set` 不触发 |
| 探针一直不命中 | 白名单/沙箱/SSRF 是否通过；`condition` 是否引用了不存在的字段（None）；`lastProbe` 首轮为空；看 `skipped(probe-error)` |
| 创建探针被拒 | 按错误信息处理：`not-whitelisted` 配白名单；`blocked-url` 换公网 URL；`sandbox-unavailable` 恢复 bwrap |
| 收不到提示词 | 全局任务不能 `sendPrompt`；目标会话是否还有活动 Agent（会话未激活会 `not-found`）；看记录 `error`/`prompts` |
| 记录里没有内容 | 任务未触发（看 nextAt）、记录保留 30 天是否已过期、查询 scope 是否选对 |
| 页面数据不更新 | 设计如此：手动刷新/重进页面 |
| 变量重启后没了 | 变量是内存态；重启 dsh 丢失（任务状态/记录才持久化） |
