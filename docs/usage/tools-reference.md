# 工具参考（11 个 `trigger_*`）

> **一句话**：这是给 agent 或高级用户的工具参数速查；普通用户在 Web 界面点选即可，不需要直接调用工具。

插件向宿主 `tools` 服务注册 11 个工具，参数原文以 `src/tools/definitions.js` 为准；本文是速查。

## 通用约定

- **scope**：省略 = 当前会话；`"global"` = 全局；其他字符串 = 指定会话 id。跨作用域读/写需要用户授权。
- **返回**：成功返回 `{ ok: true, ... }`；失败抛错（`invalid-input` / `invalid-config` / `not-found` / `conflict` / `forbidden` / `storage-error` / `internal-error`），错误信息可直接给用户看。
- **写操作**统一经 inbox 命令通道执行，与后台分发互斥。
- 时长参数（`delayMs`/`intervalMs`/`timeoutMs` 等）单位**毫秒**；`at` 用本地时间字符串或 unix 秒；`relative` 数字=秒。

## 工具表

### `trigger_create`

创建一个任务。参数：`trigger`（必填）、`scope?`、`name?`、`events?`、`filter?`、`actions?`、`delayMs?`、`maxPerDay?`、`maxTotal?`、`available?`、`deliveryHint?`。

- `trigger` 结构见 [触发器类型](triggers.md)；触发器对象字段名是 `type`，各类型字段：
  - `at`：`at` / `relative` / `relativeMs` 三选一；`at` 支持日期/时间可选段、空格分隔、`Z`/±HH:MM 时区后缀、unix 秒时间戳，省略日期=下一个可行时间点；`relative` 数字默认秒、字符串支持 `ms/s/m/h/d/w`（可组合）；`relativeMs` 为旧字段（毫秒）。解析后统一存 canonical 本地时间；一次性，触发后任务自动删除。报错会带当前本地时间。
  - `after`：`delayMs`；会话级单等待槽，与 `trigger_delay` 共享。
  - `periodic`：`intervalMs` 必填（创建时刻起算），可加 `jitterMs` 或 `random` 分布。
  - `cron`：`expression`，5 段（分 时 日 月 周；周 0/7=周日、1=周一；支持 `*`、数字、范围、列表、步长）。
  - `shell`：`command`（直接执行程序+参数，**不经 shell**；支持简单管道 `|`（每段都要命中白名单），不支持重定向/`&&`/`$()`/变量展开/子 shell）、`intervalMs?`、`cwd?`、`timeoutMs?`、`condition?`、`once?`、`burst?`。
  - `web`：`url`、`intervalMs?`、`timeoutMs?`、`maxBytes?`、`condition?`、`once?`。
  - `event`：`events`（监听名只写这里；裸名=当前任务作用域，跨作用域写 `global/<name>` 或 `<sessionId>/<name>`；名字只能用字母/数字/下划线/点，不能含 `-`）。
  - `variable`：`name`（变量名；变更后的新值在 filter/动作里用变量名读取）。
  - `keyword`：`keywords`（1–32 个字面关键词）、`source?`（`user`/`assistant`/`both`，缺省 `both`）、`caseSensitive?`；只匹配用户/agent 正文的 `text` 块，不匹配 `reasoning`；只支持会话任务。
- `condition` 是探针条件表达式（省略时等价 `probe.ok == true`），可用 `probe.*`/`lastProbe.*`（`ok/stdout/stderr/exitCode/status/body/finalUrl` 等）与 `time.*`。
- `filter` 是插件自带的简易**过程式**表达式（不是 JS/无面向对象）：`&& || !`、比较、算术、括号、三元 `cond ? a : b`；内置函数含 `len/lower/upper/trim/contains/startsWith/endsWith/number/string/isNone/abs/min/max/substring/part/count/before/after/between/toNumber/match/replace/isNumber/isString/isBoolean/default`；**不支持 `obj.method()` 方法调用/链式求值、数组下标 `[i]`、模板字符串**。创建期会静态检查语法、未知函数、参数个数与字面量参数类型；编译错误带位置、源码指针与函数提示。
- `actions` 每项用 `kind` 区分：`sendPrompt`（必填 `prompt`；旧名 `template` 兼容）、`sendEvent`（必填 `event`；会话任务只能发本会话事件，发 `global/` 需全局任务并授权）、`sentEventPool`（必填 `pool`，可选 `count`）、`setVar`（必填 `name` + `expression`）、`expression`（必填 `source`）。非法的 `kind`/缺字段会返回带“可用 kind + 正确形状 + 收到的键”的 `invalid-input`。
- `maxPerDay`/`maxTotal` 只统计真正执行动作的 `executed`，`skipped`/`delayed` 不占额度。
- 变量不存在时表达式读到 None，None 参与运算/比较仍得 None（不自动当 0）；计数类赋值先 `trigger_var set` 初始化。
- 创建/更新返回的 `actionConfig` 是渲染后的表达式源码（`days = days + 1; sendEvent("x"); sendPrompt("y")`），不是 JSON 数组。
- `deliveryHint` 缺省 `true`（模型收到围栏 + 正文）；要正文逐字一致设为 `false`。
- 创建**启用状态**的 shell/web 探针会先做可运行性预检；`available:false` 草稿不预检。
- 全局任务不能 `sendPrompt`。
- 返回 `{ ok:true, task, triggerConfig, deliveryHint, resolvedTriggerEvents?, nextAt, nextAtLocal, warnings? }`：`resolvedTriggerEvents` 是展开后的完整事件名，`nextAt` 为下一次排期，`warnings` 在任务没有 actions 时提示不会产生效果。
- 动作数组每项的类型字段是 `kind`，同时也接受 `type` 作为别名；其他字段不变。

```jsonc
{ "trigger": { "type": "cron", "expression": "0 9 * * 1-5" },
  "actions": [{ "kind": "sendPrompt", "prompt": "早会：{{time.date}}" }] }
```

### `trigger_delay`

会话级一次性延迟唤醒（`after` + `sendPrompt`）。参数：`delayMs`（必填）、`prompt?`、`name?`、`filter?`。

- **设计定位**：给 **agent 自己**的异步等待原语——需要等一段时间再继续（构建/下载/审批/稍后复查）时用它，**替代 shell `sleep` 长等**（长 sleep 会撞工具超时、转后台，醒来上下文接不上）。
- 排期 clamp 1 秒 ~ 365 天；**每个会话最多一条** `after` 任务（单等待槽，第二次创建会被拒绝并给出现有 `taskId`）。
- 触发后任务自动删除；重启后重新计时。
- 返回 `{ ok:true, task, fireAtHint }`；`task.taskId` 可用 `trigger_get`/`trigger_record_list` 查。

### `trigger_update`

修改任务（全量替换语义：内部读取当前任务 → 用 `patch` 覆盖 → 重建完整 spec 提交）。参数：`taskId`（必填）、`patch`（必填，至少一个字段）、`scope?`。

- `patch` 可改：`available`/`name`/`events`/`filter`/`actions`/`delayMs`/`maxPerDay`/`maxTotal`/`deliveryHint`/`trigger`（`trigger` 需给该类型的完整配置；`actions` 字段规则同 `trigger_create`，`sendPrompt` 正文用 `prompt`（旧名 `template` 兼容））。
- 探针任务在 **shell 命令 / web URL 变化**或**从停用改启用**时重新预检；只改名/停用/改过滤不预检。
- 修改后 `version+1`，在途触发会被丢弃。
- 返回 `{ ok:true, task }`。

### `trigger_delete`

删除任务。参数：`taskId`（必填，字符串或字符串数组）、`scope?`。

- 单值：返回 `{ ok:true, taskId, deleted:true }`；任务不存在 → `not-found`。
- 数组：**批量**（同一 scope，最多 50，重复 id 去重），逐个删除且不因缺失中断；返回 `{ ok:true, deleted:[...], missing:[...], failed:[{taskId,message}] }`。
- 一次性任务触发后通常自动删除，无需手动清理。

### `trigger_get`

查询任务。参数：`taskId?`（字符串或字符串数组）、`scope?`、`availableOnly?`、`triggerType?`、`limit?`（默认 50，范围 1~200）、`offset?`。

- 省略 `taskId`：列表（按 taskId 排序；可按是否启用、触发类型过滤；每条带 `actionConfig` 摘要与 `nextAt`/`nextAtLocal`）。
- 单值 `taskId`：详情（触发方式与配置、过滤/动作表达式原文、启停状态、版本号、`state` 执行计数、`nextAt`/`nextAtLocal` 下次触发时间）。`nextAt:null` 表示当前没有排期（事件/变量型、一次性已触发、或任务停用）。
- 数组 `taskId`：**批量详情**（同一 scope，最多 50，去重保序）；返回 `{ ok:true, items:[…], missing:[…] }`，缺失 id 不报错。
- 返回 `{ ok:true, items, total, hasMore }` / `{ ok:true, task }` / 批量结构；单值详情不存在 → `not-found`。

### `trigger_record_list`

查询执行记录（新→旧）。参数：`taskId?`、`result?`（`executed`/`skipped`/`delayed`/`error`）、`simulated?`（`true` 只看模拟运行记录，`false` 只看真实记录，省略=全部）、`from?`/`to?`（毫秒时间戳）、`limit?`/`offset?`、`scope?`。返回 `{ ok:true, records, hasMore }`；每条记录顶层带 `simulated`（模拟记录为 `true`，真实记录没有该字段）。字段与排查方法见 [执行记录](pools-records-ui.md#执行记录)。

### `trigger_var`

变量二级菜单。参数：`op`（必填：`get`/`list`/`set`）、`name?`、`value?`、`taskId?`、`includeGlobal?`、`scope?`。

- `get`：读单个（不存在 `value:null`）。
- `list`：列可见变量（名字带作用域前缀）；缺省合并 global（需授权），`includeGlobal:false` 只列当前会话（免授权）。
- `set`：写变量（`name`+`value` 必填；`value:null` 删除）；值只允许标量。手动 `set` 不会触发 variable 触发器；验证变量型任务用 `trigger_simulate` 的 `variable` 参数。返回形状：`get`/`list` 给裸名 + `fullName`，`set` 给实际写入的完整名（`name` 即 `fullName`）。
- 手动 `set` **不会**触发 `variable` 触发器（变量事件只在任务动作链内产生）。

### `trigger_kv`

显式键值持久化（跨重启保留，与变量独立）。参数：`op`（必填：`list`/`get`/`set`）、`key?`、`value?`、`prefix?`、`includeGlobal?`、`scope?`。

- `get`：按“会话 → global”回退读完整值，返回 `{ key, fullKey, value }`；未命中 `value:null`。
- `list`：列可见 key，返回 `{ key, fullKey, scope, updatedAt, type, preview, truncated }`；**字符串只给 200 字符预览**，完整值用 `get`；缺省合并 global（需授权），`includeGlobal:false` 只列当前会话。
- `set`：写入（`key`+`value` 必填；`value:null` 删除）；只允许标量、key ≤128 字节、字符串值 ≤8 KB；写操作不触发任何触发器事件。
- 页面：全局页「键值」tab（global）与会话面板「键值」页（本会话 + global 只读行）。

### `trigger_pool`

内容池二级菜单。参数：`op`（必填：`list`/`get`/`create`/`delete`/`entry_set`/`entry_delete`/`preview`）、`kind`（必填：`prompt`/`event`）、`name?`、`id?`、`value?`、`weight?`、`count?`。

- `entry_set`：不传 `id` 新建，传 `id` 更新；`weight` 缺省 1。
- `preview`：试抽（`count` 缺省 1，范围 1~100）。
- 查看（list/get/preview）免授权；写操作需要用户授权。

### `trigger_simulate`

模拟一次任务触发（dry-run）。参数：`taskId`（必填）、`scope?`、`now?`、`probe?`、`lastProbe?`、`vars?`、`event?`、`variable?`、`state?`、`variables?`、`maxRounds?`、`maxDelayWakes?`、`maxVirtualMs?`、`includeRecords?`。

- 假设“该任务的触发器现在命中”，按真实链路跑 filter/次数限制/动作/链式触发；**不执行命令、不投递提示词、不写真实状态与变量、不排真实定时器、不删任务**。
- 只把执行记录写进运行记录：记录**顶层带 `simulated: true`**，`detail` 里另有 `simulationId`/`simulationAt`；`trigger_record_list` 可按 `simulated` 筛选，GUI 记录页显示「模拟」徽标。
- 根任务可以是停用的；由它的动作产生的事件/变量会继续触发**其它已激活**任务。
- 探针类用 `probe` 给原始结果（shell: `{ok,exitCode,stdout,...}`；web: `{ok,status,body,...}`），内部照常求值探针条件；`vars` 可再覆盖 `probe.*`。
- 变量型任务用 `variable: {name, value}` 模拟变更；该值会注入 filter/动作的求值上下文（用变量名读新值）。
- 执行期间占用 inbox 消费者，真实触发排队等待（与真实触发一致）。
- 返回链路摘要：`fired / skippedReason / stats / tasks / prompts / events / changes / wouldDeleteTasks / truncated / warnings / records`。`stats.errors > 0` 时看 `records[].detail.error` 的 `code/message`（如表达式求值失败）。

### `trigger_security`

安全白名单。参数：`op`（必填：`get`/`update`/`add`/`remove`）、`field?`（`shellWhitelist`/`webWhitelist`/`fakeIpCidrs`）、`entry?`、`patch?`。

- `get`：读 `shellWhitelist`/`webWhitelist`/`fakeIpCidrs`。
- `add` / `remove`：**单条增删**（`field` + `entry`），幂等——加已存在/删不存在返回 `changed:false`，不写策略；成功返回更新后的三个数组 + `changed:true`。
- `update`：**整体替换**提供的数组（未提供的字段保持不变），适合批量修改/重排；合法性与形状由安全模块校验。
- `get` 免授权；`update`/`add`/`remove` 需要用户授权。创建/修改探针遇到白名单错误时，优先 `add` 单条加入；需要整体调整时 `get` → `update`。

### `trigger_help`

按主题取使用手册（只读、免授权）。参数：`topic`（必填）。

- 主题：`at` / `after` / `periodic` / `cron` / `event` / `variable` / `shell` / `web` / `expressions` / `actions` / `simulate` / `scopes` / `records` / `all`；
- 返回 `{ ok:true, topic, content }`，`content` 为 markdown 正文；未知主题报 `invalid-input` 并列出合法值；
- 正文随插件发布（`src/tools/help/*.md`），按需读取、不占常驻上下文；`expressions` 的函数签名由代码签名表渲染，避免漂移。

## 错误码

| code | 含义 |
|---|---|
| `invalid-input` | 参数/作用域/越权写/第二次 delay 等 |
| `invalid-config` | 触发器配置非法；或探针不可运行（白名单/沙箱/静态 SSRF） |
| `not-found` | 任务不存在或不属于该 scope |
| `conflict` | 版本/状态冲突（如运行中的变更） |
| `forbidden` | 没有权限或功能不可用 |
| `storage-error` | 磁盘读写失败 |
| `internal-error` | 内部错误（预检自身异常等），可重试或反馈 |

## 与内置 `schedule_*` 的区别

- `schedule_*` 只能"到点给会话发一条提示词"。
- `trigger_*` 支持 9 种触发方式（`at/after/periodic/cron/event/variable/keyword/shell/web`）、过滤、动作链、变量、内容池、执行记录与 Web 管理页。
- 定时提醒两种都能做；需要事件/变量/探针触发或动作链时用 `trigger_create`。
