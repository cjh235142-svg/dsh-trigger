# 探针与安全

> **一句话**：探针 = 定时替你去执行一条命令或访问一个网址，再按结果判断要不要通知你。
>
> **使用顺序**：先在「安全」页把命令/网址加入白名单 → 再建探针任务。白名单默认是空的，所以第一次创建探针通常会被拒绝并提示要加什么——这是有意设计，不是 bug。

`shell` 与 `web` 两类探针会周期性执行外部动作，因此受**沙箱、白名单、SSRF 防护**三重约束。本文说明配置、条件、失败语义与创建期预检。

## shell 探针

```jsonc
{ "type": "shell", "command": "systemctl is-active nginx", "cwd": "/",
  "intervalMs": 60000, "timeoutMs": 5000,
  "condition": "probe.ok == true", "once": false }
```

### 命令解析（不经过 shell）

- 命令字符串由插件自己解析成 argv：支持单/双引号（引号内空格不分割）；**唯一允许的 shell 元字符是未加引号的 `|`（简单管道）**，其余 `; & > < \` $ ( ) { }` 与换行/控制字符一律拒绝。
- 管道按 `|` 拆成多段 argv，由插件逐段 spawn 并用 stdio 连接，不经过 shell；每一段都必须命中 shell 白名单。没有 glob、重定向、变量展开、命令替换、`&&`、子 shell。
- 每一段的 `argv[0]` 必须命中 **shell 命令白名单**（token 前缀匹配）：白名单项是"该段命令 token 序列的前缀"。

```text
白名单 ["df"]            → df -h ✅   dfx ❌
白名单 ["systemctl is-active"] → systemctl is-active nginx ✅   systemctl status nginx ❌
白名单 ["uptime", "awk '{print $1}'"] → uptime | awk '{print $1}' ✅
白名单 ["uptime"]        → uptime | awk '{print $1}' ❌（第 2 段未命中）
```

### 沙箱执行

- 在 **bwrap** 只读沙箱中执行：`--ro-bind / /`、tmpfs `/tmp`、独立 PID 命名空间、`--die-with-parent`；**不隔离网络**（网络访问边界由命令白名单承担）。
- `cwd` 必须是绝对路径，且**不能在 `/tmp` 下**（沙箱里的 `/tmp` 是空的 tmpfs）；不存在/不是目录会在运行期拒绝。
- 超时杀整个进程组；输出按上限截断但不中断读取。
- 沙箱不可用（宿主未装 bwrap / 权限不足）→ **shell 探针被禁用**（创建启用任务时会被预检拒绝）。
- **Windows 不支持 shell 探针**：Windows 没有 bwrap 只读沙箱，插件不会在无隔离条件下执行命令。创建/启用 shell 探针会被预检拒绝并返回 `invalid-config`（"Windows 不支持 shell 探针…请改用 web 探针"；停用的草稿仍可保存），已存在的 shell 任务在运行期也不会执行；其余触发类型与 `web` 探针不受影响。

### 结果字段（`probe.*`）

| 字段 | 说明 |
|---|---|
| `probe.ok` | `exitCode === 0 && !timedOut` |
| `probe.exitCode` / `probe.signal` | 退出码/信号（可为 None） |
| `probe.stdout` / `probe.stderr` | UTF-8 输出（已截断） |
| `probe.truncated` / `probe.timedOut` | 截断/超时标记 |
| `probe.durationMs` | 本次执行耗时 |
| `probe.kind` | `"shell"` |

## web 探针

```jsonc
{ "type": "web", "url": "https://example.com/health", "intervalMs": 60000,
  "timeoutMs": 5000, "maxBytes": 65536,
  "condition": "probe.status == 200 && contains(probe.body, \"OK\")" }
```

- 只发 **GET**、只允许 `http(s)`；拒绝 userinfo、控制字符、相对 URL。
- **URL 白名单**按 `scheme + host（大小写不敏感）+ 有效端口 + path 边界` 匹配，query/hash 不参与。path 为 `/` 命中该 host 所有路径；`/api` 命中 `/api` 与 `/api/*`，不命中 `/apix`。
- **SSRF 防护**：
  - URL host 是 IP 字面量 → 必须是公网地址（fake-ip 段对字面量不例外）；
  - 主机名解析结果必须全部是公网地址（或全部落在 fake-ip 段 `web.fakeIpCidrs`，默认 `198.18.0.0/15`，用于 fake-ip 透明代理）；
  - 内网主机名（`localhost`、`*.localhost`、`*.local`、`*.internal`、`home.arpa`）直接拒绝；
  - 重定向手动跟随（最多 3 跳），**每一跳**重新做白名单 + SSRF 校验，并把连接固定到已校验 IP（防 DNS rebinding）。
- 响应体按 `maxBytes` 截断（不算失败）；超时算失败。
- `headers` 只保留白名单响应头（content-type/length/location/last-modified）。

### 结果字段（`probe.*`）

| 字段 | 说明 |
|---|---|
| `probe.ok` | 2xx 且未超时 |
| `probe.status` | HTTP 状态码 |
| `probe.body` | 响应体（已截断） |
| `probe.finalUrl` | 跟随重定向后的 URL |
| `probe.truncated` / `probe.timedOut` | 截断/超时标记 |
| `probe.durationMs` | 请求耗时 |
| `probe.kind` | `"web"` |

## 条件（`condition`）

- 可选 filter 表达式；可读 `probe.*`、**上一轮** `lastProbe.*`、`time.*`、`taskId`/`taskName`。
- 缺省条件：shell `probe.ok == true`；web `probe.ok == true`（即 2xx 且未超时）。
- `lastProbe.*` 是同一任务上一轮探针结果，**只存在内存里**：首轮/重启/编辑任务后为空；None 参与比较恒为 None（不命中），因此 `probe.stdout != lastProbe.stdout` 不会在首轮误触发。
- 条件编译失败在创建期报错；运行期若条件异常，日志记录并视为不命中（不停止轮询）。

```jsonc
"condition": "probe.ok == true"
"condition": "contains(probe.stdout, \"UP\") && probe.stdout != lastProbe.stdout"
"condition": "probe.status == 200 && probe.body != lastProbe.body"
```

## `once` 与 `burst`

- `once:true`：命中一次后停止轮询，任务随后被删除（单次任务）。
- `burst`：命中后进入突发窗口，窗口内用更短间隔轮询；每次命中刷新窗口。

```jsonc
"burst": { "intervalMs": 10000, "windowMs": 300000 }   // 命中后 5 分钟内每 10s 一次
```

- 同一任务同时最多一个探针在飞（不重叠）；探针失败/超时后按当前间隔继续下一轮。
- 重启后从"下一个间隔"开始，不补停机期间的轮询；`lastProbe` 清空。

## 创建期可运行性预检

创建**启用状态**的 shell/web 探针时，插件会先做只读预检（不执行命令/不发请求）。以下情况直接拒绝创建/保存，并给出修复指引：

| 原因码 | 场景 | 修复 |
|---|---|---|
| `not-whitelisted` | shell 命令不在命令白名单；web URL 不在 URL 白名单 | 用 `trigger_security op=get` 读当前数组，再 `op=update` **整体替换**加入条目（需用户授权），或在 Web「安全」页编辑 |
| `blocked-url` | web 目标是内网主机名 / 非公网 IP 字面量 | **加白名单也没用**（SSRF 静态拦截），改用公网可访问 URL |
| `sandbox-unavailable` | 宿主 bwrap 沙箱不可用 | 恢复 bwrap（安装/权限）后再建；web 探针不受影响 |
| `unsupported-platform` | 当前平台没有 bwrap 沙箱（Windows） | 平台限制，改白名单也放行不了；请改用 web 探针 |

- 显式 `available:false` 的**草稿不预检**，启用时再检；只改名/停用/改过滤不触发预检。
- **启动恢复不预检**：安全策略事后收窄不会让已有任务消失（运行期仍失败关闭，并记录 `skipped(probe-error)`）。
- 预检只是提前提示，不是安全边界：真正执行仍会走白名单/沙箱/SSRF 的全部检查。

## 白名单与 fake-ip

- 白名单默认**全空 = 全部拒绝**（fail-closed）。
- shell 白名单：命令 token 前缀；web 白名单：scheme/host/port/path 边界。
- `fakeIpCidrs`（Web「安全」页标签为「IP 白名单」）：透明代理的 fake-ip 段，只对 **DNS 解析结果**生效；URL 里直接写 `198.18.x.x` 仍按非公网拒绝。修改后下一跳生效。

## 失败语义

- 探针失败/超时/沙箱错误：不发送触发、按间隔继续；**同一失败连续段**只写一条 `skipped(probe-error)` 执行记录（成功一次后重置），避免刷屏。
- 探针任务命中后默认继续轮询（进入突发窗口）；`once` 时停止并删除任务。
- 运行期越权/配置错误（例如 cwd 不存在）→ 记为 `error` 记录。
