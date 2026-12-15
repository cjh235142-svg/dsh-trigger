# 触发器类型

> **一句话**：触发器决定任务"什么时候执行"。不确定用哪种？——固定时间用 `at`/`cron`，隔一段时间用 `periodic`，过一会儿用 `after`，事情发生用 `event`，变量变了用 `variable`，用户/agent 提到某个词用 `keyword`，盯命令/网址用 `shell`/`web` 探针。
>
> **使用者可以只看"什么时候用"和示例**；字段细节和边界情况留给需要精确配置时查。

一条任务由 `trigger`（必填）+ 可选过滤/延时/动作/限额组成。本文按触发方式说明字段、语义与限制；探针的安全细节见 [探针与安全](probes-security.md)。

## 任务级字段

| 字段 | 说明 |
|---|---|
| `trigger` | 必填，判别结构 `{ type, ... }`，见下 |
| `name` | 显示名（可省） |
| `available` | 是否启用，缺省 `true`。停用任务不排期；显式 `available:false` 创建不跑探针预检，启用时再检 |
| `events` | 额外监听的事件名数组（任意触发类型的任务都可以被事件触发，见 [event](#event)） |
| `filter` | 过滤表达式源码（只读），顶层严格为 `true` 才通过；缺省不过滤 |
| `actions` | 动作数组（`sendPrompt`/`sendEvent`/`sentEventPool`/`setVar`/`expression`），按顺序执行 |
| `delayMs` | 触发且过滤通过后再等多久执行；到点会**再过滤一次**；clamp 1s ~ 24h |
| `maxPerDay` / `maxTotal` | 每日/累计执行次数上限（正整数）；只拦本次执行，不删任务 |
| `deliveryHint` | 投递提示词时是否加 `[TRIGGER DELIVERY]` 围栏，缺省 `true` |

**通用语义**

- 触发器配置是**严格 allowlist**：不认识的字段直接拒绝（`invalid-config`）。
- 一次性触发（`at`/`after`/`once` 探针）触发后任务自动删除；若配了 `delayMs`，收尾延后到延时唤醒消息。
- 停机/重启：`at` 过期不补发；`after` 从重启时刻重新计时；`cron`/`periodic` 从下一个未来点开始；在途 `delayMs` 唤醒丢弃。
- 一次分发内每种事件最多分发一次、每个任务最多执行一次；链式事件分发有轮次上限（配置 `maxRounds`，默认 64）。
- 时区：`at`/`cron` 用本地 wall-clock；默认宿主时区，可在插件配置 `timeZone` 指定 IANA 时区。

## `at`

```jsonc
{ "type": "at", "at": "2026-12-08T09:00:00" }        // 本地绝对时间（秒级）
{ "type": "at", "at": "2026-12-08 09:00" }           // 空格分隔、秒可省
{ "type": "at", "at": "2026-12-08" }                 // 省略时间 = 00:00:00
{ "type": "at", "at": "18:00" }                      // 只给时间 = 下一个可行时间点
{ "type": "at", "at": "2026-12-08T09:00:00+08:00" }  // 带时区后缀（Z / ±HH[:MM]）
{ "type": "at", "at": 1797000000 }                   // unix 秒时间戳
{ "type": "at", "relative": "30m" }                  // 相对现在 30 分钟
{ "type": "at", "relative": 1800 }                   // 数字默认单位是秒
```

- `at` 是绝对时间：支持 `YYYY-MM-DD`、`YYYY-MM-DDTHH[:MM[:SS]]`、空格分隔、`Z`/`±HH[:MM]` 时区后缀、unix **秒**时间戳；省略时间字段按 0；只给时间（`18:00`）按“下一个可行时间点”算（今天已过则明天）；时区后缀省略时用运行时本地时区。
- `relative` 是相对时间：数字默认**秒**；字符串支持 `ms/s/m/h/d/w`，可组合（`1h30m`、`2h 15m`）；精度向上取整到秒。
- `relativeMs` 是旧字段（毫秒），仍兼容，新代码建议用 `relative`。
- `at` / `relative` / `relativeMs` **三选一**；解析后统一存成 canonical 本地时间 `YYYY-MM-DDTHH:mm:ss`（秒级，无毫秒精度）。
- 单次触发；DST 跳变中不存在的本地时间会被拒绝/跳过，重复时间只取较早的一次。

## `after`

```jsonc
{ "type": "after", "delayMs": 1800000 }
```

- 单次触发；`delayMs` clamp **1s ~ 365 天**。
- **设计定位**：`after`/`trigger_delay` 是给 **agent 自己**的异步等待原语（self-wake），用来替代 shell 里 `sleep` 长等——长 sleep 会先撞工具超时并转后台，醒来后上下文已经接不上；延迟任务到点会以一条消息把 agent 叫回会话继续。
- **单等待槽**：每个会话最多一条 `after` 任务（含用 `trigger_create` 建的；故意限制，避免等待任务堆积）；第二次创建会被拒绝并给出现有 `taskId`。需要多条相对定时用 `at` + `relative`（不受限制）。
- 相对语义：重启后重新计时。
- 界面里这个触发方式显示为「**稍后继续**」（英文界面 Wait）；任务列表/记录里的"等待时长"就是这里的 `delayMs`。

## `periodic`

```jsonc
{ "type": "periodic", "intervalMs": 3600000 }
{ "type": "periodic", "intervalMs": 7200000,
  "random": { "kind": "uniform", "minMs": 5400000, "maxMs": 9000000 } }
```

| 字段 | 说明 |
|---|---|
| `intervalMs` | 正整数，clamp **1s ~ 24h**，缺省 60s |
| `jitterMs` | 在间隔上叠加 `uniform(-jitterMs, +jitterMs)`，需 `0 <= jitterMs <= intervalMs` |
| `random` | 随机分布替代固定间隔：`{kind:"uniform",minMs,maxMs}` / `{kind:"normal",meanMs,stddevMs}` / `{kind:"exponential",meanMs}` |

- 每次重新排期时按分布重新采样（`random` 存在时 `intervalMs` 只作兜底）；采样结果非有限/非正时回退 `intervalMs`。
- 同时给 `random` 和 `jitterMs`：先采样再叠加抖动。
- 非单次；重启后从现在重新起算，不补停机期间的点。
- 旧版独立的 `random` 触发类型已删除（历史任务读取时自动迁移为 `periodic` + `random` 分布）。

## `cron`

```jsonc
{ "type": "cron", "expression": "0 9 * * MON-FRI" }   // 也可写 0 9 * * 1-5
```

- 5 字段：`分 时 日 月 周`；支持 `*`、数字、范围 `a-b`、列表 `a,b`、步长 `*/n`、`a-b/n`；周 0/7 = 周日。
- **不支持**秒字段、`@reboot`、`?`、`L`、`W`、`#`。
- 日/周同时受限时按 **OR** 匹配（`*` 才算未限定；`*/n`、`a,b` 都算受限）。
- 单次=false；搜索上限 4 年；停机期间错过的点不补；DST 不存在的时间跳过。

## `event`

```jsonc
{ "type": "event", "events": ["mail.received"] }              // 裸名 = 任务所在作用域
{ "type": "event", "events": ["global/weather", "sys/build.failed"] }
```

- 事件名：裸名 = 任务作用域（会话任务 → `<sid>/x`，全局任务 → `global/x`）；也接受 `global/…`、`<sid>/…`、`sys/…` 显式跨作用域。
- 空数组合法 = 永不触发（可先建占位任务）。
- 监听支持**点分层次前缀**：监听 `global/weather` 会收到 `global/weather.rain`。
- 内置系统事件（会话级）：宿主 `session/disposed` → `<sid>/session.stopped`；`agent/error` → `<sid>/agent.error`。
- 任意类型的任务都可以通过任务级 `events` 字段监听事件（不限于 `type:"event"`）。
- 事件只做反查分发，没有定时槽；`nextAt` 恒为 `null`。

### 插件间事件

其他 Host 插件通过固定控制事件向 dsh-trigger 发事件：

```js
ctx.emit('dsh-trigger.in', {
  name: 'deploy.done',
  data: { ok: true },
})
```

任务监听 `dsh-trigger.in/deploy.done`（点分前缀仍可用：监听 `dsh-trigger.in/deploy` 会收到 `.done`）。`data` 的顶层标量会变成只读变量 `event.*`，完整数据在 `event.json`。

任务动作表达式可用 `sendHostEvent("deploy.done", data?)` 向外部插件发 `dsh-trigger.out/deploy.done`；不调用就不会发，dsh-trigger 不订阅 `dsh-trigger.out/*`，不会回灌。

## `variable`

```jsonc
{ "type": "variable", "name": "buildDone" }
```

- 监听**本任务作用域**的 `var:<name>` 变量变更事件；等价于在 `events` 里写 `var:<name>`（裸名，作用域按任务）。
- **触发条件**：只由任务动作链里的 `setVar` 产生（删除变量 `setVar(null)` 同样产生事件）。手动 `trigger_var set` 或 Web 变量页改值**不会触发**。
- 跨作用域监听变量请用显式 `event`：`{ "type":"event", "events":["global/var:buildDone"] }`。
- 变量名规则见 [作用域与变量](scopes-variables.md)。

## `keyword`

```jsonc
{ "type": "keyword", "keywords": ["部署完成", "DEPLOY_OK"] }
{ "type": "keyword", "keywords": ["deploy complete"], "source": "assistant",
  "caseSensitive": true }
```

| 字段 | 说明 |
|---|---|
| `keywords` | 必填，1–32 个字面关键词；单个 ≤128 字符；首尾空白会被去掉 |
| `source` | `user` / `assistant` / `both`，缺省 `both` |
| `caseSensitive` | 缺省 `false`，即大小写不敏感 |
| `cooldownTurns` | 可选冷却轮数：留空 = 直到下一条真实用户消息；`0` = 不冷却；`N` = 跳过当前 turn 剩余与后续 N 个 turn |

- 只匹配**正文** `text` 块：不匹配 `reasoning`（思考）、工具参数、工具结果、system/developer 消息。
- 用户消息只认真实用户输入（`source.kind="user"`）；触发器自己投递的 `[TRIGGER DELIVERY]`、运行期上下文、日程消息都不算。
- 冷却留空时：同一任务在一次真实用户输入后最多触发一次；触发后到下一条用户消息前 agent 正文不再触发，避免复述关键词自激。
- 纯 trigger 驱动的角色扮演没有真实用户输入，建议设 `cooldownTurns: 0`（每轮都可触发）或 `N`（按轮数控制节奏）；真实用户消息会立即清零冷却。
- 如果角色扮演完全由 keyword 自己驱动，用 `0`；`N>0` 会跳过冷却期内的回复，没有其它 turn 来源时链会停下。
- `session/event` 是提交后通知：用户消息在进入 step 时、agent 消息在 step 提交时；不是逐 token。
- 只支持会话任务；全局任务不能创建 `keyword`。不支持正则（避免 ReDoS）；需要事件监听请用 `event`。
- `nextAt` 恒为 `null`；模拟可用 `trigger_simulate` 的 `params.text` 验证匹配。

## `shell` / `web`（探针）

```jsonc
{ "type": "shell", "command": "systemctl is-active nginx", "cwd": "/",
  "intervalMs": 60000, "timeoutMs": 5000,
  "condition": "probe.ok == true", "once": false,
  "burst": { "intervalMs": 10000, "windowMs": 300000 } }

{ "type": "web", "url": "https://example.com/health",
  "intervalMs": 60000, "timeoutMs": 5000, "maxBytes": 65536,
  "condition": "probe.status == 200 && contains(probe.body, \"OK\")" }
```

| 字段 | shell | web | 说明 |
|---|---|---|---|
| `command` | ✓ | — | 命令字符串（不经 shell；受命令白名单约束） |
| `cwd` | ✓ | — | 绝对路径；不能在 `/tmp` 下；沙箱内执行 |
| `url` | — | ✓ | 仅 http(s)，需公网可达且命中 web 白名单 |
| `intervalMs` | ✓ | ✓ | 轮询间隔，clamp **1s ~ 24h**，缺省 60s |
| `timeoutMs` | ✓ | ✓ | 单次执行超时（B03 clamp） |
| `maxBytes` | — | ✓ | 响应体上限（超出截断，不算失败） |
| `condition` | ✓ | ✓ | 命中条件（filter 表达式，可读 `probe.*`/`lastProbe.*`/`time.*`） |
| `once` | ✓ | ✓ | 命中一次后停止轮询并删除任务，缺省 `false` |
| `burst` | ✓ | ✓ | 命中后进入更短间隔的突发窗口（`intervalMs`/`windowMs`） |

- **管道**（shell）：只支持 `|`，例如 `uptime | awk '{print $1}'`；由插件按段 spawn 连接（不经过 shell），**每一段都必须命中 shell 白名单（token 前缀）**；不支持重定向、`&&`、`$()`、变量展开、子 shell。
- 默认 condition：shell `exitCode === 0 && !timedOut`；web `2xx && !timedOut`。
- 轮询不重叠（同一任务同时最多一个探针在飞）；探针失败/超时只记录并继续下一轮。
- **创建期可运行性预检**（启用状态）：命令不在白名单、bwrap 沙箱不可用、web URL 被静态 SSRF 拦截 → 直接拒绝创建并提示修复方式；`available:false` 草稿不预检。
- 详细字段、条件与安全模型见 [探针与安全](probes-security.md)。
