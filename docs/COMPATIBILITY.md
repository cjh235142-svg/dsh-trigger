# DSH 版本兼容性

本文记录 **dsh-trigger 插件版本 ↔ DeepSeek Harness（DSH）版本**的兼容关系，以及升级/复验方法。

- 最后核对：**2026-12-16**（0.5.0 全量测试通过；0.3.2 已在 **DSH 0.3.0-rc.1** 实机运行）
- 插件版本：`0.5.0`（npm 包名：`dsh-trigger-task`；入口 id：`dsh-trigger-task`）
- 本文只覆盖 Host 插件；浏览器端 bundle 的入口装饰在 DSH Web 版本变化时可能受影响，见下方"残余风险"。

> ⚠️ **升级顺序是硬性要求：先把 dsh-trigger 升级到 ≥0.3.2，再升级 DSH。**
> 0.3.1 及更早版本在 DSH 0.3.0 上会在启动/会话卸载时**误删所有会话级触发器任务**
> （`sessions/<id>/`；`global` 任务不受影响），且不会自动恢复——升级前请备份 `~/.dsh/storages/dsh-trigger/`。

## 兼容矩阵

| DSH 版本 | 状态 | 说明 |
|---|---|---|
| `0.2.2-rc.1` | ✅ **已验证**（开发基线） | 插件开发基线；全量测试 1984/1984。旧版自动清理逻辑在此线上未出问题，但升级到 0.3.0 前仍须先升级插件 |
| `0.2.2-rc.5` | ✅ 预期兼容（未单独实机跑） | 同 0.2.2 线：`node >=24.9.0`；宿主依赖（cordis ~4.1.0 / schemastery ~3.19.0）与 rc.1 同大版本。升级后重跑 `npm run link-host-deps` + 重载插件即可 |
| `0.3.0-rc.1` | ✅ **生产已验证（2026-12-14）**，插件必须 ≥0.3.2 | `engines.dsh` = `>=0.2.2-rc.1 <0.4.0`；0.5.0 全量测试 **2172/2172**、`npm run check` 通过；已在 `dsh-web`（0.3.0-rc.1）实机运行。**插件 0.3.1 及更早会清理会话任务，升级前务必先升级插件并备份** |
| `0.2.3-alpha.4` | ⚠️ **插件 API 层兼容**，整机升级有前置条件 | 见下方"0.2.3-alpha 检查结果"；需 Node ≥24.22.3，未做 alpha 下浏览器 UI E2E |
| 其他 `0.2.x`（0.2.0/0.2.1） | ❓ 未验证 | 未测试；按 0.2.2 线的宿主 API 推测大概率可用，使用前请自行跑测试/冒烟 |
| 旧插件时代（dsh-trigger 0.6.2） | ❌ 数据不兼容 | 0.1.0 是重写版：旧 `~/.dsh/storages/trigger.json` 不迁移；旧版 skill/工具形态也不同 |

> 插件的 `engines.node` 是 `>=24.9.0`；DSH 自身的 Node 要求随版本变化（0.2.3-alpha 为 `^24.22.3 || >=26.13.1`）。

## 0.2.3-alpha 检查结果（2026-12-07）

**方法**：在 scratch 中安装 alpha 的 6 个宿主包（`schemastery@3.20.0-alpha.3`、`cordis@4.2.0-alpha.3`、`dsh-tools/dsh-llm/dsh-home-paths/dsh-typert-protocol@0.2.3-alpha.4`），临时把本仓库 `node_modules/@deepseek-ai/*` 指向 alpha 后：

- `import('./src/entry/index.js')` 成功（`name/inject/Config/apply` 正常）；
- 全量测试 **1999/1999 通过**（0.2.2 时点）
- 用 alpha 的 `defineTool` 实际校验当时的 9 个工具定义：**9/9 被接受**（0.2.0 新增 `trigger_simulate`，未单独在 alpha 上复验）；
- 测试后软链已恢复，运行中的 dsh-web 未受影响。

**契约核对（alpha 中仍保持）**：

| 契约 | 结论 |
|---|---|
| `cordis` Context `get/on/emit/effect/logger`、`Service` | 兼容（4.2.0-alpha.3） |
| 服务键 `agents` / `sessions` / `tools` / `typert` | 不变 |
| `agents.get(id)` → `Agent{.session,.followup()}`、`sessions.list()/flush()` | 不变 |
| `tools.register(definition)`、`defineTool` | 兼容（alpha 只新增可选 `environment/guidance`） |
| `tools/pre-execute` waterfall `(exec, next)`、决策 `allow/ask/deny` | 不变（插件授权层依赖） |
| `dsh-llm.createUserMessage({content, source})` | 不变 |
| `dsh-typert-protocol`：`RemoteError`、`TypertRemoteService`、`register(contribution)`、`TypertContribution` | 兼容；`RemoteError` 基类由 `Error` 改为 `HarnessError`（插件按 `code/isDSHRemoteError` 结构化判断，不受影响） |
| 宿主事件 `session/disposed`、`agent/error`、`session/event`、`tools/pre-execute` | alpha 均存在；`session/event` 为 `(session, event)` 双参数 |
| 插件 manifest `dsh.bundle.patch`、`insert` patch、`dsh.client.platform/inject`、`exports["./client"]`、`__ModuleLoader__` | alpha 仍支持 |
| 客户端服务 `remote/slots/locale/sidebarRight/sidebarRightTabs/uiConversation/sessions/layout/uiWorkspace` | alpha 中均有提供 |
| 插件使用的 slot（`main`、`sidebar.panellist`、`sidebar.right.pane.tab`、`conversation.session.header.utilities`、`sidebar.session.row.*` 等） | alpha 中存在 |

**alpha 升级前置/注意事项**：

1. **Node 必须 ≥24.22.3**（或 26.13+）：alpha 的 `engines` 会拦当前 24.22.2。
2. 升级后必须重跑 `npm run link-host-deps`（link 插件按真实路径解析宿主包）。
3. 插件 `package.json` 声明 `@deepseek-ai/schemastery: ^3.19.0`，alpha 宿主是 `3.20.0-alpha.3`（pre-release 不满足该 range）。link 安装 + link-host-deps 时用的是宿主那份，实测正常；若改为普通 npm 安装，建议同步提升该声明。
4. **残余风险**：未在 alpha 的真实 `dsh web` 中做浏览器 UI E2E（入口装饰/chip/面板），alpha 仍可能继续变更。

## 0.3.0-rc.1 检查结果（2026-12-13）

**背景**：0.3.0 的版本闸门用 `includePrerelease` 语义比较 `engines.dsh`，旧的 `>=0.2.2-rc.1 <0.3.0`
会"意外"放行 `0.3.0-rc.1`，但正式版 `0.3.0` 会被拦；因此 0.3.1 把上界放宽到 `<0.4.0`。

**方法**：在 scratch 里把本仓库 `node_modules/@deepseek-ai/*` 临时指向 `@deepseek-ai/dsh@0.3.0-rc.1`
安装内的宿主包（schemastery 3.20.0 / cordis 4.2.0 / dsh-home-paths·dsh-llm·dsh-tools·dsh-typert-protocol 0.3.0-rc.1），
`import('./src/entry/index.js')` 冒烟后跑全量测试，结束后软链已还原；未改运行中的 dsh-web。

**结论**：`2172/2172` 通过（0 失败 0 跳过）、`npm run check` 通过（0.5.0 新增 KV 工具/页面；0.4.0 新增插件联动：只读 Service、`dsh-trigger.in` 入站、`sendHostEvent` 出站）。0.3.0 删掉的符号一个都没用到：
`defineTool`、`dshHomePath`、`createUserMessage`、`RemoteError`/`TypertRemoteService` 在 0.3.0 根导出仍在；
`ctx.clock`/`ctx.timer`（cordis-plugin-timer 1.3.0）不变；`ctx.tools.register(tool)` 在 0.3.0 已删除第二参数
`options`，本插件只传一个参数（`src/tools/index.js`），无需改动。服务键 `agents`/`sessions`/`tools`/`typert`
与 `tools/pre-execute` 授权瀑布仍在。

**残余风险**：没有在 0.3.0-rc.1 上跑真实 `dsh web` + 浏览器 UI E2E（入口装饰/chip/面板）；
0.3.0 的系统提示按来源增量更新可能影响提示组装顺序（本插件不注册系统提示段，理论上不受影响）。

## 操作系统兼容（Windows）

`0.1.2` 起存储层做了 Windows 适配（见 [Windows 适配设计与限制](backend/Windows适配设计.md)）：

| 平台 | 存储 / 任务 / 定时与事件触发 / 变量 / 池 / 运行记录 / Web UI | `shell` 探针 | `web` 探针 |
|---|---|---|---|
| Linux（bwrap 可用） | ✅ | ✅（只读沙箱 + 白名单） | ✅ |
| Linux（bwrap 缺失） | ✅ | ❌ 失败关闭（提示恢复 bwrap） | ✅ |
| **Windows 10/11** | ✅（NTFS，需 Node ≥24.9） | ❌ **不支持**：没有 bwrap 沙箱，创建/启用时预检返回 `invalid-config` 并提示改用 web 探针（停用草稿可保存）；运行期也不会执行 | ✅ |
| macOS | ⚠️ 未验证（无 bwrap，预计 shell 探针同样不可用） | ❌ 预计失败关闭 | ✅ 预期可用 |

Windows 上的行为差异：

- **权限位**：`0700/0600` 在 Windows 无意义，文件继承用户配置目录 ACL（`%USERPROFILE%\.dsh\storages\dsh-trigger`），插件不额外做 ACL；
- **持久性**：Windows 不支持目录 `fsync`，rename 后崩溃可能丢目录项（Linux 上会 fsync 目录）；单文件内容完整性保留，不会读到半截文件；
- **瞬时占用**：杀毒/索引器占用文件时，rename/unlink/rm 会有限重试（3 次，25/50ms 退避），仍失败才报 `storage-error`；
- **测试**：Windows checkout 的 CRLF 会让 help 文档体积多算约 790 字符，0.3.5 起在 `loadTopic` 读入时统一归一化为 LF，单篇/总量预算跨平台一致（用 CRLF checkout 模拟 `npm test` 验证）。Linux 全量 **2172/2172**；Windows 实机历史基线为 0.1.3 的 1967 用例 / **0 fail / 16 skip**（15 个 chmod 故障注入 + 1 个依赖 POSIX 错误码的目录 fsync 用例条件跳过）。Linux 上可用 `DSH_TEST_PLATFORM=win32 TZ=Asia/Shanghai npm test` 模拟平台分支。

## 升级 / 复验步骤

```bash
# 0) 先升级插件到最新版（≥0.3.2）——顺序不能反，否则 0.3.0 升级会清理会话任务！
#    - npm 安装：dsh plugin --profile web add dsh-trigger-task@latest（或 GUI 插件页升级）
#    - link 安装：git pull && npm run link-host-deps，然后重载插件
# 1) 备份触发器数据：cp -a ~/.dsh/storages/dsh-trigger ~/scratch/dsh-trigger-backup-<date>
# 2) 升级 DSH（按官方方式；Node 版本需满足目标 DSH 的 engines）
# 3) 重新链接宿主依赖（DSH 升级/重装后必做）
cd <path-to-dsh-trigger>
npm run link-host-deps

# 4) 静态检查 + 全量测试
npm run check
npm test

# 5) 重载插件（GUI 插件开关关/开；或重启 dsh-web），然后冒烟：
#    - 全局触发器页能打开、列表/记录/变量/池/安全各 tab 正常
#    - trigger_get 能列任务、trigger_create 能建普通任务
#    - 创建一个未在白名单的 shell 探针应被拒绝并提示配置白名单
```

**升级后快速排查**：

- 插件激活失败（GUI 提示 `1 entry did not activate`）：先确认 `node_modules/@deepseek-ai/*` 软链存在且指向当前 DSH 安装；在仓库里执行
  `node --input-type=module -e "await import('./src/entry/index.js')"` 看具体缺哪个包。
- 工具/UI 不出现：看 dsh-web 日志里 `dsh-trigger` 相关错误；确认 profile 的 `bundles` 含 `dsh-trigger`、依赖是 `link:`。
- 客户端改动需 `npm run build:client` 并刷新浏览器；仅 Host 代码改动重载插件即可。

## 版本策略

- 插件不硬编码 DSH 版本号，而是**能力检测 + 兼容退化**：例如注入的 `security` 缺少预检方法时退化为不预检；宿主缺少 typert 时跳过 Remote 装配。
- 宿主依赖不写进 `dependencies`（仅 `schemastery` 作为 Config schema 依赖），其余通过 `link-host-deps` 复用 DSH 安装内的同一份包，避免双实例。
- 每次 DSH 升级后按上面的复验步骤跑一遍，并把结论更新到本文件的兼容矩阵。
