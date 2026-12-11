# web：URL 探针

**用途**：周期性 GET 一个网址，按状态码/正文判断是否触发（健康检查、页面上新、接口返回变化）。

## 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `url` | 是 | 仅 http(s)；需公网可达且命中 web 白名单 |
| `intervalMs` | 否 | 轮询间隔，clamp 1s~24h，缺省 60000 |
| `timeoutMs` | 否 | 单次请求超时 |
| `maxBytes` | 否 | 响应体上限（超出截断，不算失败） |
| `condition` | 否 | 命中条件，缺省 `probe.ok == true`（2xx 且未超时） |
| `once` | 否 | 命中一次后停止并删除任务 |
| `burst` | 否 | 命中后进入更短间隔窗口：`{ "intervalMs": 10000, "windowMs": 300000 }` |

## 最小示例

```jsonc
{
  "trigger": { "type": "web", "url": "https://example.com/health",
               "intervalMs": 60000, "timeoutMs": 5000 },
  "actions": [{ "kind": "sendPrompt", "prompt": "健康检查失败：{{probe.status}}" }]
}
```

## URL 白名单

- 按 `scheme + host（大小写不敏感）+ 有效端口 + path 边界` 匹配；query/hash 不参与；
- path 为 `/` 命中该 host 所有路径；`/api` 命中 `/api` 与 `/api/*`，不命中 `/apix`；
- 查看/修改：`trigger_security`（`op=add` 加单条、`op=get` 读、`op=update` 整体替换；写需授权）；默认全空 = 全部拒绝。

## SSRF 防护

- 只发 **GET**、只允许 `http(s)`；拒绝 userinfo、控制字符、相对 URL；
- URL host 是 IP 字面量 → 必须是公网地址；
- 主机名解析结果必须**全部**是公网地址（或全部落在 fake-ip 段 `web.fakeIpCidrs`，默认 `198.18.0.0/15`）；
- 内网主机名（`localhost`、`*.localhost`、`*.local`、`*.internal`、`home.arpa`）直接拒绝；
- 重定向手动跟随（最多 3 跳），**每一跳**重新做白名单 + SSRF 校验，并把连接固定到已校验 IP（防 DNS rebinding）；
- `fakeIpCidrs` 只对 DNS 解析结果生效；URL 里直接写 `198.18.x.x` 仍按非公网拒绝。

## `probe.*` 结果字段

| 字段 | 说明 |
|---|---|
| `probe.ok` | 2xx 且未超时 |
| `probe.status` | HTTP 状态码 |
| `probe.body` | 响应体（已截断） |
| `probe.finalUrl` | 跟随重定向后的 URL |
| `probe.truncated` / `probe.timedOut` | 截断/超时 |
| `probe.durationMs` / `probe.kind` | 耗时 / `"web"` |

## condition（表达式速记）

- 可读 `probe.*`、上一轮 `lastProbe.*`、`time.*`；默认 2xx 且未超时；
- 常用函数：`contains`、`matches`、`toNumber`、`isNone`；**判空用 `isNone(body)`**，`body == null` 永远不成立；
- 完整语法见 `trigger_help("expressions")`。

```jsonc
"condition": "probe.status == 200 && contains(probe.body, \"OK\")"
"condition": "probe.ok == true && probe.body != lastProbe.body"
```

## 语义与边界

- 轮询不重叠；失败/超时只记录并继续下一轮；同一失败连续段只写一条 `skipped(probe-error)`；
- 重启后从下一间隔开始；`lastProbe` 清空；
- 创建/启用/修改间隔后，**第一轮在 `intervalMs` 之后执行**（不会立即请求）；想马上验证用 `trigger_simulate` 或临时调小间隔。
- 创建启用中的探针会预检：`not-whitelisted`（加 URL 白名单）、`blocked-url`（内网/私网地址，**加白名单也没用**，改用公网 URL）。

## 常见坑

- 把内网地址（`http://127.0.0.1`、`http://nas.local`）写进 url → 直接被 SSRF 拦截；
- 响应体太大被截断：调大 `maxBytes`，截断本身不算失败；
- 只支持 GET：需要 POST/鉴权接口请用 shell 探针（curl）。

相关：`shell`（命令探针）、`expressions`（条件详情）、`records`（`probe-error` 排错）。