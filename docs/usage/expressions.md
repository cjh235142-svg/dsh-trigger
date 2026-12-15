# 过滤表达式与动作表达式

> **一句话**：条件（过滤表达式）决定"这次要不要执行"，动作表达式决定"做什么"。
>
> **看不懂表达式可以不写**：Web 界面里条件和动作都有「配置过滤器 / 配置动作」的可视化方式（简单的"与/或"比较和动作选择）；复杂需求可以让 agent 写。本文前半部分解释常用写法，后半部分才是语法细节。

dsh-trigger 用同一套**表达式引擎**做三件事：任务的 `filter`（过滤）、探针的 `condition`（条件）、任务的 `actions`（动作）。两者模式不同：**filter/condition 只读**，**action 可以赋值和调用特殊函数**。

## 值模型

- 只允许标量：`null`、`boolean`、`number`（有限数）、`string`；没有对象/数组字面量，也没有数组下标。
- 这是**自制的简易过程式语言**，不是 JavaScript：**不支持方法调用 `x.split(...)`、链式求值、面向对象/原型特性**；所有操作都通过函数调用完成（`part/text/substring/...`）。
- 变量不存在、值为 `undefined`、空 `${}` → **None**（即 `null`）。
- 字符串可用单/双引号，支持常见转义（如 `\"`、`\\`、`\n`、`\uXXXX`）。
- 变量名首字符为字母/下划线，其余可为字母、数字、`_`、`.`；区分大小写。
- 注释：按设计不支持注释语法；需要说明请写在任务名或外部文档里。

## 运算符与优先级

从低到高：

| 优先级 | 运算符 | 说明 |
|---|---|---|
| 1 | `\|\|` | 逻辑或（短路） |
| 2 | `&&` | 逻辑与（短路） |
| 3 | `\|` | 按位或 |
| 4 | `^` | 按位异或 |
| 5 | `&` | 按位与 |
| 6 | `==` `!=` | 相等/不等（类型严格：不同类型不相等） |
| 7 | `<` `<=` `>` `>=` | 数值比较 |
| 8 | `+` `-` | 加/减 |
| 9 | `*` `/` `%` | 乘/除/取模 |
| 前缀 | `!` `-` `~` | 逻辑非/取负/按位取反 |
| 最低 | `cond ? a : b` | 三元：仅 `true` 走 `a`，其余（`false`/None/数字/字符串）走 `b`；短路、右结合 |

- 括号 `()` 可改变优先级；函数调用 `name(...)`。
- 赋值 `=` **只在 action 模式**出现；filter 模式出现 `=` 直接语法错误。
- 没有隐式类型转换（除了 `+` 的数字相加、字符串拼接按类型严格处理；`1 && true` 是类型错误）。
- 除零、非数字参与算术 → 运行期类型错误，本次任务记为 `error`。

## None 规则（重点）

引擎的 None 语义是"传染"的：

| 场景 | 结果 |
|---|---|
| 任一操作数/参数求值为 None | 整个表达式（非赋值节点）结果 None |
| 函数参数为 None | 不调用函数，返回 None |
| `None == None` / `None != "x"` / `!None` | None（filter 最终按 false 处理） |
| `None + 1` | None |
| `false && None` | `false`（右侧短路，不求值） |
| `true \|\| None` | `true`（右侧短路） |
| `None \|\| true` | None（左侧 None 污染，尽管继续求右侧） |
| filter/condition 顶层结果 None | **不通过**（false） |
| 模板中表达式结果 None | 渲染为空串 |

**推论（常见坑）**

- `x != null` / `x == null` **永远不会通过**——比较结果本身是 None。**判空请用 `isNone(x)` / `!isNone(x)`**（见下），或 `len(x) > 0`、`contains(...)`、两个变量比较。
- 变量不存在即 None，所以 `probe.stdout != lastProbe.stdout` 在首轮（`lastProbe.*` 为空）不会误触发。
- `?:` 只求值被选中的分支（短路）：`false ? nope() : "safe"` 不会调用 `nope()`。
- 只有 `&&`/`\|\|`/`?:` 短路；不要依赖其他运算的"提前失败"。

### 判空：`isNone(x)`

因为 None 会"传染"，`x == null` 这类写法永远拿不到 `true`。需要"变量存在吗/有值吗"时用：

```text
isNone(buildStatus)          // 不存在或值为 None → true
!isNone(buildStatus)         // 存在且不是 None → true
isNone(probe.stderr) == false
```

- 允许接收 None 参数的内置函数：`isNone` 和 `default`；其它函数遇到 None 参数仍直接返回 None。
- 注意：`isNone("")` / `isNone(0)` / `isNone(false)` 都是 `false`——空字符串和 0 不是 None。
- `default(x, fallback)`：`x` 为 None 时返回 `fallback`，否则返回 `x`（常用于给缺失变量兜底）。

## 内置函数一览

字符串/数值（括号内为参数；None 参数一般直接返回 None）：

| 函数 | 说明 |
|---|---|
| `len(x)` / `lower(x)` / `upper(x)` / `trim(x)` | 长度、大小写、去首尾空白 |
| `contains(x, part)` / `startsWith(x, p)` / `endsWith(x, p)` | 子串判断 |
| `number(x)` | 严格十进制转换（整串必须是数字） |
| `string(x)` | 标量转字符串 |
| `abs(x)` / `min(...)` / `max(...)` | 数值 |
| `substring(x, start[, end])` | 截取；负索引从末尾算 |
| `part(x, sep, index)` | 按分隔符切分取第 N 段；负索引从末尾算 |
| `count(x, sep)` | 分隔符切出的段数 |
| `before(x, sep)` / `after(x, sep)` | 第一个分隔符前/后；找不到返回 None |
| `between(x, start, end)` | 取两段之间；找不到返回 None |
| `toNumber(x)` | 提取**第一个**十进制数（`load average: 5.12` → 5.12；多个数字只取第一个） |
| `match(x, pattern[, group])` | 返回第一个正则匹配/捕获组（字符串）；pattern 长度上限 200，非法正则返回 None |
| `matches(x, pattern)` | 是否存在正则匹配（boolean；判“包含某模式”用它，`match` 返回字符串不能当条件） |
| `replace(x, from, to)` | **字面量**替换（非正则） |
| `isNone(x)` / `isNumber(x)` / `isString(x)` / `isBoolean(x)` | 判空/类型谓词 |
| `default(x, fallback)` | None 兜底 |

例：

```text
toNumber(probe.stdout) > 4
part(after(probe.stdout, "load average:"), ",", 0)
match(probe.stdout, "#(\d+)", 1)
isNone(probe.stdout) ? "no output" : trim(probe.stdout)
```

## 过滤表达式（`filter`）

- 必须是**单个表达式**；顶层结果严格为 `true` 才算通过（`false`/None/其它类型都不通过）。
- 只读：不能赋值、不能调用写特殊函数（`sendEvent`/`sendPrompt`/`sentEventPool`/`storeKey`）；`promptPool()` 是纯函数，可用；`readKey(key, default?)` 是唯一允许在 filter 中的特殊函数。
- 可读：任务字段（`taskId`/`sessionId`/`taskName`/`triggerEvent`）、任务状态（`executedToday`/`executedTotal`/`lastActionTime`）、触发期 `vars`（探针的 `probe.*`/`lastProbe.*`）、会话/全局变量、`time.*`。
- 创建任务时就编译并做**静态校验**：语法错误、未知函数、方法/链式调用、参数个数、字面量参数类型不匹配都会在创建期报错；依赖运行时值的类型问题仍交给运行期（None/error 语义）。
- 运行期 filter 不通过时，记录里会带 `detail.reason='filter'` 与 `detail.filterValue`（`false` 表示明确 false，`null` 表示结果 None/缺失）。

```jsonc
"filter": "time.isWorkday == true && time.hour >= 9"
"filter": "probe.ok == true && contains(probe.stdout, \"UP\")"
"filter": "count > 0"                          // 读取会话/全局变量
```

## 动作表达式（`actions`）

动作数组的每一项会被渲染成一段表达式语句，也可直接用 `expression` 写源码。action 模式：

- 由 `;` 分隔的多条语句，按顺序执行；最后一条的值为整体结果。
- **赋值**：`name = expression`（写变量，规则见 [作用域与变量](scopes-variables.md)）。
- **特殊函数**：`sendEvent(name)`、`sendHostEvent(name, data?)`、`sentEventPool(name, count?)`、`sendPrompt(template)`、`storeKey(key, value)`（仅 action）；`readKey(key, default?)` 在 filter/action 都可用。
- 普通函数：内置只读函数 + `promptPool(name)`。
- 创建期校验：赋值目标只读名/跨作用域越权、全局任务的 `sendPrompt`、`sentEventPool` 的字面量参数、字面量模板语法，都会在创建时拒绝；变量参数留到运行期校验。

动作糖（工具/UI 里更常用）：

| 动作糖 | 等价表达式 |
|---|---|
| `{ "kind":"sendPrompt", "prompt":"…" }` | `sendPrompt("…")` |
| `{ "kind":"sendEvent", "event":"x" }` | `sendEvent("x")` |
| `{ "kind":"expression", "source":"sendHostEvent(\"x\", \"{\\\"ok\\\":true}\")" }` | `sendHostEvent("x", '{"ok":true}')` |
| `{ "kind":"sentEventPool", "pool":"p", "count":2 }` | `sentEventPool("p", 2)` |
| `{ "kind":"setVar", "name":"flag", "expression":"1" }` | `flag = 1` |
| `{ "kind":"expression", "source":"…" }` | 原样拼入 |

### 模板与 `{{ }}`

`sendPrompt` 的参数是**模板**：`{{ ... }}` 内的表达式求值后转字符串，None → 空串。

```jsonc
"actions": [{ "kind": "sendPrompt",
  "prompt": "任务 {{taskName}} 触发：{{time.date}} {{time.weekdayName}}，今日已执行 {{executedToday}} 次" }]
```

**单遍渲染**：模板只渲染一次。池内文案含变量时，正确写法是

```jsonc
{ "kind": "sendPrompt", "prompt": "{{promptPool(\"greeting\")}}" }  // 池原文被当作纯文本插入，变量不会二次展开
// 推荐：
{ "kind": "expression", "source": "sendPrompt(promptPool(\"greeting\"))" }
```

后者把池条目原文作为 `sendPrompt` 的模板参数再渲染一次；两种写法**不等价**，不要混用。

## 内置函数

全部是纯函数，错误输入返回 None（不抛错）；调用方注入的同名函数可覆盖。

| 函数 | 行为 |
|---|---|
| `len(s)` | 字符串长度；非字符串 → None |
| `lower(s)` / `upper(s)` / `trim(s)` | 字符串变换 |
| `contains(s, part)` / `startsWith(s, p)` / `endsWith(s, p)` | 子串判断 |
| `number(x)` | 十进制字符串/数字 → 数字；其它 → None |
| `string(x)` | 数字/布尔/字符串 → 字符串 |
| `abs(n)` / `min(...)` / `max(...)` | 数值函数 |
| **`isNone(v)`** | 判空：值为 None / 变量不存在 → `true`，其它标量 → `false`（唯一能接收 None 参数的内置函数） |
| `promptPool(name)` | 从提示词池抽一条原文（filter/action/模板均可用；空池 → None） |

## `time.*`（每次触发的本地时间快照）

| 变量 | 值 |
|---|---|
| `time.year/month/day` | 数字（month 1–12） |
| `time.hour/minute/second` | 数字 |
| `time.weekday` | 1=周一 … 7=周日 |
| `time.date` | `YYYY-MM-DD` |
| `time.weekdayName` | `mon`…`sun`（小写英文） |
| `time.timestamp` | 触发时刻的毫秒时间戳 |
| `time.slot` | 时间段，见下表 |
| `time.isWorkTime` | `slot` 是否 `work_morning`/`work_afternoon` |
| `time.isWorkday` | 是否工作日（含调休上班的周末） |
| `time.isHoliday` | 是否中国法定节假日 |
| `time.holiday` | 节假日名称，非节假日 None |
| `time.holidayKnown` | 该年份节假日数据是否已收录 |

`time.slot` 区间（本地时间，左闭右开）：`sleep` 23:00–07:30、`dawn` 07:30–08:30、`work_morning` 08:30–12:00、`lunch` 12:00–13:30、`work_afternoon` 13:30–17:30、`evening` 17:30–19:00、`dinner` 19:00–20:00、`night` 20:00–23:00。

节假日数据来自社区维护的 holiday-cn（运行时抓取+缓存）；数据缺失年份 `holidayKnown=false`，此时 `isHoliday` 不可靠，建议配合 `isWorkday` 使用。

## 另外可读的触发期变量

- 时间触发/事件触发：`triggerEvent`（事件触发时为完整事件名，否则 None）。
- 探针触发：`probe.*` 与上一轮 `lastProbe.*`（字段见 [探针与安全](probes-security.md)）。
- 任务状态：`executedToday`、`executedTotal`、`lastActionTime`。
- 任务字段：`taskId`、`sessionId`、`taskName`。
- 变量与作用域前缀：见 [作用域与变量](scopes-variables.md)。
