# actions：动作与内容池

**用途**：触发并过滤通过后执行的动作链。`actions` 数组会被渲染成**一个** `;` 分隔的表达式程序，按顺序执行；任一步抛错 → 本次记为 `error`，已产生的副作用不提交。

## 五种 kind

| kind | 形状 | 等价表达式 |
|---|---|---|
| `sendPrompt` | `{ "kind":"sendPrompt", "prompt":"正文" }` | `sendPrompt("正文")` |
| `sendEvent` | `{ "kind":"sendEvent", "event":"名" }` | `sendEvent("名")` |
| `sentEventPool` | `{ "kind":"sentEventPool", "pool":"池名", "count":2 }` | `sentEventPool("池名", 2)` |
| `setVar` | `{ "kind":"setVar", "name":"x", "expression":"1" }` | `x = 1` |
| `expression` | `{ "kind":"expression", "source":"…" }` | 原样拼入 |

`kind` 也接受 `type` 作为别名（`kind` 优先）。`expression` 是逃生口：任意多条语句、赋值、特殊函数都能写。

## 动作链的边界（重要）

- 动作链只能做上表 5 种 kind：**不能执行命令、访问网络、发邮件**。需要外部动作时：检测交给 `shell`/`web` 探针，执行交给 `sendPrompt` 唤醒会话 agent（agent 可用 bash/邮件等能力）。
- `sendPrompt` **不会 resume 会话**：目标会话没有活动 agent 时投递失败，只写宿主日志；执行记录仍可能显示 `executed`（`detail.prompts` 是动作产出条数，不代表送达）。投递类任务上线前用 `trigger_record_list` 核对。

## 外部通知（邮件）的标准模式

`web`/`shell` 探针检测变化 → `setVar` 写状态 → `variable`/`event` 触发 → `sendPrompt` 唤醒 agent，由 agent 用 `dsh-mail` 等能力发信。这条链依赖会话在线；离线时该次投递失败（见上）。

## sendPrompt

- 正文放在 `prompt` 字段（旧名 `template` 兼容）；
- `{{ 表达式 }}` 在**投递时渲染一次**，None → 空串；支持 `{{promptPool("池名")}}`、`{{time.date}}` 等；
- `deliveryHint:false` 可关闭 `[TRIGGER DELIVERY]` 围栏（任务级字段）；
- **全局任务不能 sendPrompt**（没有可交付的会话）；目标会话需要还有活动的 Agent。

```jsonc
{ "kind": "sendPrompt", "prompt": "任务 {{taskName}}：{{time.date}} {{time.weekdayName}}，今日第 {{executedToday}} 次" }
```

## sendEvent / 变量 / 池

- `sendEvent`：裸名 = 任务作用域；`global/…` 必须以 `scope:"global"` 建任务并授权；事件名规则见 `trigger_help("event")`；
- `setVar`：值只允许标量，`null` = 删除；本动作内可读回新值（read-your-writes），整轮成功后统一提交并派发 `var:` 事件；
- `sentEventPool`：从事件池随机发 `count` 条（缺省 1）；空池/池不存在返回 0 条，不报错。

## 持久 KV（storeKey / readKey）

与变量独立；需要跨重启保留时显式写：

```text
storeKey("weather.last", 23.5)   // action-only；null = 删除
x = readKey("weather.last", 0)   // filter/action 都可读；缺失返回 default 或 None
```

- key 同变量名规则（无 `-` / `:`）；裸 key = 任务作用域，`global/…`、`<sid>/…` 可跨作用域；
- 每作用域 256 key，key ≤128 字节，字符串值 ≤8 KB；同动作 read-your-writes，整轮提交后下一轮可见。

## 内容池

| kind | 用途 | 消费方式 |
|---|---|---|
| `prompt` | 随机文案 | 模板/动作里 `promptPool("池名")` 抽一条原文 |
| `event` | 随机事件 | 动作 `sentEventPool("池名", count?)` |

- 条目值都是字符串；支持权重（`weight >= 0`，缺省 1）；
- 空池 → `promptPool` 返回 None（模板里渲染为空串）；
- 维护用 `trigger_pool`：`op=list/get/create/delete/entry_set/entry_delete/preview`；`entry_set` **不传 `id`=新增条目、传 `id`=修改条目**；读操作免授权，写需授权。

## 单遍渲染（重要坑）

模板只渲染一次：`"{{promptPool(\"greeting\")}}"` 会把池原文**当纯文本**插入，池文案里的 `{{ }}` 不会二次展开。需要渲染池内容时用：

```jsonc
{ "kind": "expression", "source": "sendPrompt(promptPool(\"greeting\"))" }
```

两者**不等价**，不要混用。

## 创建期校验

- 未知 `kind`、缺必填字段、`sendPrompt` 用于 global 任务、跨作用域写变量、`sentEventPool` 字面量参数非法、模板语法错误 → 创建时直接拒绝；
- 依赖运行时变量参数的问题留到运行期（None/error 语义）。

## 常见坑

- 未初始化的变量参与比较/算术 → None；计数类先 `trigger_var op=set` 初始化；
- `actions` 为空 / 不写：任务会正常触发但没有效果（创建结果里有 `warnings` 提示）；
- 动作顺序影响结果：先 `setVar` 再 `sendPrompt`，模板里才能读到新值。

相关：`expressions`（语法/函数）、`scopes`（变量规则）、`trigger_pool` 工具。
