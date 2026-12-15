# expressions：过滤 / 条件 / 动作表达式

**用途**：同一套**自制过程式表达式**用于三处：任务的 `filter`、探针的 `condition`（只读），以及 `actions`（可赋值、可调特殊函数）。**不是 JavaScript**：没有对象/数组、没有方法调用/链式求值、不支持 `obj.method()` 与 `[i]` 下标。

## 值模型

- 只有标量：`null`、boolean、number（有限数）、string；没有对象/数组字面量；
- 变量不存在/`undefined`/空引用 → **None**；
- 字符串单/双引号，支持 `\"`、`\\`、`\n`、`\uXXXX` 等转义；
- 变量名首字符字母/下划线，其余 `[0-9A-Za-z._]`，区分大小写；`time.*`、`probe.*` 是带点变量名；

## 运算符（优先级从低到高）

| 级别 | 运算符 | 说明 |
|---|---|---|
| 1 | `\|\|` | 逻辑或（短路） |
| 2 | `&&` | 逻辑与（短路） |
| 3–5 | `\|` `^` `&` | 按位或/异或/与 |
| 6 | `==` `!=` | 相等（类型严格） |
| 7 | `<` `<=` `>` `>=` | 数值比较 |
| 8 | `+` `-` | 加/减 |
| 9 | `*` `/` `%` | 乘/除/取模 |
| 前缀 | `!` `-` `~` | 非/负/按位取反 |
| 最低 | `cond ? a : b` | 三元：仅 `true` 走 `a`，其余走 `b`；短路、右结合 |

- `+`/`-`/`*`/`/`/`%` **只接受数字**：`+` 不做字符串拼接（拼接用模板或 `string()`）；`/`、`%` 是浮点语义，除零/模零返回 None；
- `match` 默认返回整个匹配（group 0），要捕获组传第 3 个参数；

## None 规则（最容易踩坑）

- 任一操作数/参数为 None → 整个表达式（非赋值节点）结果 None；函数遇到 None 参数直接返回 None（例外：`isNone`、`default`）；
- `None == None`、`None != "x"`、`!None` → None；
- `false && None` → `false`；`true || None` → `true`；`None || true` → None；
- filter/condition 顶层结果**必须严格为 `true`** 才通过（None/false/其它类型都不通过）；
- **判空必须用 `isNone(x)`**：`x == null` / `x != null` 永远不成立；
- 模板里表达式结果为 None → 渲染为空串。

## 可读变量

| 来源 | 名字 |
|---|---|
| 探针触发 | `probe.*`、`lastProbe.*`（字段见 `trigger_help("shell")` / `"web"`） |
| 任务字段 | `taskId`、`sessionId`、`taskName`、`triggerEvent`（事件触发时为完整事件名） |
| 任务状态 | `executedToday`、`executedTotal`、`lastActionTime` |
| 变量 | 裸名（任务作用域）、`global/x`、`<sid>/x`；读顺序见 `trigger_help("scopes")` |
| 时间快照 | `time.year/month/day/hour/minute/second/weekday/date/weekdayName/timestamp/slot/isWorkTime/isWorkday/isHoliday/holiday/holidayKnown`（`weekday` 1=周一…7=周日；`slot` 如 `work_morning`、`night`） |

### time.* 的时区与语义

- 全部按**插件时区**（配置 `timeZone`，缺省=宿主时区；容器里通常是 UTC）。`cron`/`at` 与 `time.*` 用同一时区。
- `time.timestamp` 是**毫秒**；`time.date` 是 `YYYY-MM-DD`。
- `isWorkday`：中国法定工作日（**含调休上班的周末，排除法定节假日**）；`isHoliday`/`holiday` 对应法定节假日，`holidayKnown=false` 表示该年份数据缺失。
- `isWorkTime`：仅表示 `slot` 属于 `work_morning`（08:30–12:00）或 `work_afternoon`（13:30–17:30）——**不是任意时间窗**；要 9:00–18:00 请直接用 `time.hour` 判断。
- 节假日数据覆盖 2024–2027（holiday-cn，可远程刷新）。

## 函数签名

`name(参数: 类型) -> 返回类型`；`[, x: T]` 表示可选参数；`...` 表示可变参数。参数为 None 时一般直接返回 None（`isNone`/`default` 例外）。

<!-- SIGNATURES -->

## 常用写法

```text
toNumber(probe.stdout) > 4
part(after(probe.stdout, "load average:"), ",", 0)
matches(probe.body, "error|fail")
isNone(probe.stderr) ? "无错误输出" : trim(probe.stderr)
default(global.mode, "normal") == "fast"
count = (isNone(count) ? 0 : count) + 1
```

## filter / condition 模式

- 必须是**单个表达式**，顶层严格 `true`；只读：不能赋值、不能 `sendPrompt`/`sendEvent`/`sentEventPool`/`storeKey`；`readKey` 例外；
- 创建任务时就编译并做静态校验：语法错误、未知函数、方法/链式调用、参数个数、字面量参数类型不匹配都会在创建期报错；
- 运行期不通过时记录 `skipped(filter)`，`detail.filterValue` 为 `false`（明确不通过）或 `null`（结果为 None）。

## action 模式

- 由 `;` 分隔的多条语句按顺序执行，最后一条的值为整体结果；
- 赋值：`name = expression`（写变量，规则见 `trigger_help("scopes")`）；
- 特殊函数：`sendPrompt(template)`、`sendEvent(name)`、`sentEventPool(name[, count])`、`storeKey(key, value)`（仅 action）；
- `readKey(key, default?)` filter/action 都可用；KV 与变量独立，见 `trigger_help("actions")`；
- 普通函数都可调用；`promptPool(name)` 在 filter/condition/action/模板中均可用（纯函数）。

## 常见错误

| 现象 | 原因 |
|---|---|
| `unknown-function` | 函数名拼错，或用了不支持的 JS 方法 |
| `method-call-not-supported` | 写了 `x.split(",")` 之类链式调用 |
| `invalid-arguments` | 参数个数不对 |
| `argument-type` | 字面量参数类型不匹配（如 `contains(1, "x")`） |
| `function-mode-denied` | filter 里用了 `sendPrompt` / `storeKey` 等 action 专用函数 |
| 条件永远不命中 | None 传染 / `x == null` 写法 / `lastProbe` 首轮为空 |

相关：`actions`（动作与模板）、`shell`/`web`（condition 用法）、`scopes`（变量与读顺序）。
