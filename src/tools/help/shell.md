# shell：命令探针

**用途**：周期性执行一条命令，按结果判断是否触发（跑测试、看服务状态、查文件变化）。

## 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `command` | 是 | 命令字符串（不经 shell；受命令白名单约束） |
| `cwd` | 否 | 绝对路径；不能在 `/tmp` 下 |
| `intervalMs` | 否 | 轮询间隔，clamp 1s~24h，缺省 60000 |
| `timeoutMs` | 否 | 单次执行超时（默认由安全模块决定） |
| `condition` | 否 | 命中条件表达式，缺省 `probe.ok == true` |
| `once` | 否 | 命中一次后停止并删除任务，缺省 false |
| `burst` | 否 | 命中后进入更短间隔窗口：`{ "intervalMs": 10000, "windowMs": 300000 }` |

## 最小示例

```jsonc
{
  "trigger": { "type": "shell", "command": "systemctl is-active nginx",
               "intervalMs": 60000, "timeoutMs": 5000 },
  "actions": [{ "kind": "sendPrompt", "prompt": "nginx 挂了" }]
}
```

## 命令解析（不经过 shell）

- 插件自己把命令拆成 argv：支持单/双引号（引号内空格不分割）；
- **唯一允许的 shell 元字符是未加引号的 `|`**（简单管道）；`; & > < $ ( ) { }`、反引号、换行一律拒绝；
- 管道按 `|` 拆段，逐段 spawn、stdio 连接，**每一段都必须命中白名单**；没有 glob、重定向、变量展开、`$()`、`&&`、子 shell。

## 白名单（前置条件）

- 每段的 `argv` 必须命中 shell 命令白名单（token 前缀匹配）：

```text
白名单 ["df"]                    → df -h ✅        dfx ❌
白名单 ["systemctl is-active"]   → systemctl is-active nginx ✅
白名单 ["uptime", "awk '{print $1}'"] → uptime | awk '{print $1}' ✅
```

- 查看/修改：`trigger_security`（`op=add` 加单条、`op=get` 读、`op=update` 整体替换；写需授权）；
- 默认全空 = 全部拒绝（fail-closed）；创建启用中的探针会先预检，命令不在白名单直接拒绝并提示要加的条目。

## 沙箱

- 在 bwrap 只读沙箱中执行：`--ro-bind / /`、`/tmp` 是空 tmpfs、独立 PID 命名空间、随父退出；
- `cwd` 必须绝对路径且不能在 `/tmp` 下（沙箱里 `/tmp` 为空）；
- 超时杀整个进程组；输出按上限截断但不中断读取；
- **Windows 不支持 shell 探针**（没有 bwrap）；web 探针不受影响。

## `probe.*` 结果字段

| 字段 | 说明 |
|---|---|
| `probe.ok` | `exitCode === 0 && !timedOut` |
| `probe.exitCode` / `probe.signal` | 退出码/信号（可为 None） |
| `probe.stdout` / `probe.stderr` | UTF-8 输出（已截断） |
| `probe.truncated` / `probe.timedOut` | 截断/超时 |
| `probe.durationMs` / `probe.kind` | 耗时 / `"shell"` |

## condition（表达式速记）

- 可读 `probe.*`、上一轮 `lastProbe.*`、`time.*`、`taskId`/`taskName`；默认 `probe.ok == true`；
- 运算符 `&& || !`、比较、算术；函数常用 `contains/startsWith/endsWith`、`toNumber`、`matches`、`part/after`、`isNone/default`；
- **判空用 `isNone(x)`**（`x == null` 永远不成立）；`lastProbe` 首轮为空，比较结果 None（不命中）——正好避免首轮误触发；
- 完整语法/函数见 `trigger_help("expressions")`。

```jsonc
"condition": "contains(probe.stdout, \"UP\") && probe.stdout != lastProbe.stdout"
"condition": "toNumber(probe.stdout) > 4"
"condition": "probe.ok == false"                              // 命令失败（含超时）即告警
"condition": "probe.ok == false && probe.timedOut == false"   // 只在明确失败时告警，忽略超时
```

> 默认条件 `probe.ok == true` 适合"等命令成功/服务恢复"；"服务挂了就告警"要显式写 `probe.ok == false`。

## 语义与边界

- 轮询不重叠（同一任务同时最多一个探针在飞）；失败/超时只记录并继续下一轮；
- 同一失败连续段只写一条 `skipped(probe-error)` 记录，成功一次后重置；
- 重启后从下一间隔开始，不补停机期间；`lastProbe` 清空；
- 创建/启用/修改间隔后，**第一轮在 `intervalMs` 之后执行**（不会立即跑）；想马上验证用 `trigger_simulate` 或临时调小间隔。
- 创建启用中的探针会做只读预检：`not-whitelisted`（加白名单）、`blocked-url`、`sandbox-unavailable`、`unsupported-platform`；
- `available:false` 草稿不预检，启用时再检。

## 常见坑

- 命令不在白名单 → 创建被拒：用 `trigger_security op=add` 加单条；
- `cwd` 写了 `/tmp` 或不存在的目录 → 运行期报错；
- 把 shell 语法（重定向、`&&`）写进 command → 直接拒绝；需要组合逻辑用 `condition` 或多次调用。

相关：`web`（URL 探针）、`expressions`（条件详情）、`records`（`probe-error` 排错）。