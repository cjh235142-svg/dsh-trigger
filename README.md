# dsh-trigger

> 中文 | [English](README.en.md)

DeepSeek Harness（DSH）的**任务式触发器** Host 插件：在后台按时间、事件、变量或探针条件执行动作 —— 给会话发提示词（提醒/唤醒）、发事件、写变量、从内容池随机抽文案，并提供过滤表达式、任务级延时、执行次数限额、执行记录与 Web 管理页。

> "发提示词（提醒）"的投递目标是**任务所属会话**：会话里的 agent 会收到一条 user 消息并当作新输入处理，用户在 Web 聊天界面也能看到；它不是邮箱/手机/系统推送（需要外部通知请配合邮件/Talk 桥或让动作调用相应工具）。

当前版本 **0.5.0**（重写版）。与旧 0.6.2 不兼容：旧 `~/.dsh/storages/trigger.json` 不会被迁移。

> 内置的 `schedule_*` 只能"到点给会话发一条提示词"。本项目是完整的后台自动化引擎：多种触发方式 + 过滤 + 动作链 + 变量/池 + 探针。

## 它解决什么问题

- 每天 9:00 提醒/汇总；工作日早会提示。
- 每 5 分钟检查一个命令输出或一个 URL，命中条件时通知我，并可自动停止。
- 等某个事件到达、或某个变量变成期望值后继续处理。
- 每 2 小时随机从一组文案里抽一句发出来。

## 核心概念

一条**任务** = 触发器（`trigger`）+ 可选过滤表达式（`filter`）+ 可选任务级延时（`delayMs`）+ 动作数组（`actions`）+ 次数限额（`maxPerDay` / `maxTotal`）。

| 触发类型 | 说明 |
|---|---|
| `at` | 一次性：绝对时间 `at`（日期/时间可省、支持时区后缀/unix 秒）或相对时间 `relative`（默认秒，支持单位） |
| `after` | 一次性，相对延迟；每个会话最多一条（`trigger_delay` 就是它） |
| `periodic` | 固定间隔，可带随机分布（uniform / normal / exponential） |
| `cron` | 5 字段 cron（本地时区，不支持秒） |
| `event` | 监听事件名（裸名=任务会话作用域，可显式跨作用域） |
| `variable` | 监听变量变化（只在任务动作链写入时触发） |
| `keyword` | 用户或 agent 的**正文**出现字面关键词时触发；不匹配思考（reasoning），只支持会话任务；可配 `cooldownTurns` 冷却轮数 |
| `shell` | 轮询 shell 命令（bwrap 只读沙箱 + 命令白名单；**Windows 不支持**，见下） |
| `web` | 轮询 http(s) URL（公网 GET + URL 白名单 + SSRF 防护） |

动作按顺序执行：`sendPrompt`（发提示词，全局任务不支持）、`sendEvent`、`sentEventPool`（随机发事件）、`setVar`（写变量）、`expression`（自定义表达式）；表达式还可调用 `sendHostEvent` 显式发宿主事件给其他插件。

其它：
- **作用域**：当前会话 / `global` / 指定会话 id；跨作用域读写需要用户授权。
- **变量**：任务可在 `filter`/条件里读、在动作里写，用于计数、开关、保存最近结果等小状态。
- **持久 KV**：变量仍是内存态；需要跨重启保留时显式 `storeKey(key, value)` / `readKey(key, default?)`，与变量表独立；模型用 `trigger_kv` 查看/维护，Web「键值」页支持列表/新建/编辑/删除（含最后写入时间）。
- **内容池**：提示词池（模板里 `promptPool("池名")` 抽取）与事件池，支持权重。
- **执行记录**：每次触发是否执行/跳过/延迟及原因、错误、投递正文；记录保留 30 天，任务状态保留 7 天。
- **插件联动**：其他 Host 插件用 `ctx.emit('dsh-trigger.in', { name, data })` 发事件；任务用 `sendHostEvent(name, data?)` 发 `dsh-trigger.out/<name>`；只读 Service `ctx.dshTrigger` 提供变量/KV 查询。详见 [插件联动接口设计](docs/backend/插件联动接口设计.md)。

## 探针与安全模型

- **shell 探针**：命令不经过 shell，由插件解析成 argv；只允许白名单内命令（token 前缀匹配）；在 bwrap 只读沙箱中执行（tmpfs /tmp、独立 pid、超时杀进程组）。沙箱不可用时 shell 探针被禁用。**Windows 没有 bwrap 沙箱，shell 探针在创建/启用时被预检拒绝（失败关闭），请改用 web 探针**；其余功能（存储、定时/事件/变量触发、Web UI）在 Windows 上可用。
- **web 探针**：只发 GET、只允许 http(s)；要求公网目标，内网主机名/非公网 IP 字面量直接拒绝；URL 白名单按 scheme/host/port/path 匹配；运行期逐跳校验 DNS/SSRF，重定向手动跟随。
- **白名单默认全空 = 全部拒绝**（fail-closed），需要通过 Web「安全」页或 `trigger_security` 工具配置。
- **创建期可运行性预检**：创建（启用状态的）shell/web 探针时，命令不在白名单、沙箱不可用、目标 URL 永远被 SSRF 拦截等"注定跑不起来"的情况会直接拒绝，并说明要改哪个白名单、怎么改。`available:false` 的停用草稿不预检，启用时再校验。
- **启动恢复不预检**：安全策略事后收窄不会让已有任务消失或变得不可管理；运行期仍失败关闭并记录 `skipped(probe-error)`。

## 安装与启用

**npm 包名：`dsh-trigger-task`**（项目名 dsh-trigger；Cordis 入口 id 也是 `dsh-trigger-task`，用于避开 npm 上已存在的 `dsh-trigger` 包/入口）。要求 DSH `>=0.2.2-rc.1 <0.4.0`、Node.js `>=24.9.0`。

> ⚠️ **升级 DSH 之前，先把 dsh-trigger 更新到 0.3.2 或更新版本。**
> 0.3.1 及更早版本在 DSH 0.3.0 上会把宿主"当前已装载的会话"当成全部会话，在启动和会话卸载时
> **自动清理掉所有会话级触发器任务**（`sessions/<id>/` 整个目录；`global` 任务不受影响），且不会自动恢复。
> 顺序必须是「先升级插件，再升级 DSH」；如果 DSH 已经升级，请先升级插件再继续使用，
> 并从升级前的备份恢复 `~/.dsh/storages/dsh-trigger/`。详见 [版本兼容性](docs/COMPATIBILITY.md)。

### 从 npm 安装（推荐）

```bash
dsh plugin --profile web add dsh-trigger-task
```

或在 GUI「插件」页搜索 `dsh-trigger-task` 安装，然后启用。存储目录仍是 `~/.dsh/storages/dsh-trigger/`（与包名无关）。

### 从源码 link 安装（开发）

通过 profile 的 `package.json` 安装：

```jsonc
// ~/.dsh/profiles/web/package.json
{
  "dsh": { "profile": { "bundles": [/* ... */, "dsh-trigger-task"] } },
  "dependencies": { "dsh-trigger-task": "link:/path/to/dsh-trigger" }
}
```

首次安装、或 DSH 升级/重装后（link 安装按真实路径解析宿主包，仓库没有 `node_modules` 时会报 `ERR_MODULE_NOT_FOUND`）：

```bash
npm run link-host-deps   # 把宿主包软链到本仓库 node_modules/@deepseek-ai/
```

然后到 GUI「插件」页启用 `dsh-trigger-task`。

- 只改 Host 代码（`src/**`，不含 `src/client/**`）：重载插件（GUI 插件开关关/开）或重启 dsh-web 后生效。
- 改 Web 客户端（`src/client/**`）：先 `npm run build:client` 重建产物 `lib/client.js`，再刷新浏览器。
- 配置项（Cordis `Config`）：`enabled`、`root`（存储根，默认 `~/.dsh/storages/dsh-trigger`）、`timeZone`（默认宿主时区）、`maxRounds`（事件链轮次上限）、`inboxQueueSize`、`calendarRefresh`。

存储位置：`~/.dsh/storages/dsh-trigger/`（各作用域任务配置、按天状态/执行记录、池、安全策略、节假日缓存）。

## 使用

### 模型工具（11 个）

| 工具 | 用途 |
|---|---|
| `trigger_create` | 创建任务（时间/事件/变量/关键词/探针触发） |
| `trigger_delay` | 会话级一次性延迟唤醒（每会话最多一条；给 agent 自用的异步等待，替代 shell `sleep`） |
| `trigger_update` | 修改任务（全量替换语义，只传要改的字段） |
| `trigger_delete` | 删除任务（`taskId` 可传数组批量删除，同一作用域） |
| `trigger_get` | 查任务列表/详情（含下次触发时间、运行状态；`taskId` 可传数组批量查） |
| `trigger_record_list` | 查执行记录（排错首选；可按 `simulated` 区分模拟/真实来源） |
| `trigger_var` | 变量 get / list / set |
| `trigger_pool` | 内容池与条目的增删改查、加权预览 |
| `trigger_security` | 查看/修改 shell 命令白名单、web URL 白名单、fake-ip 代理段（支持单条 add/remove 与整体替换） |
| `trigger_help` | 按主题取使用手册（14 个主题 + `all`）；不占常驻上下文，写配置不确定时按需查阅 |
| `trigger_simulate` | 模拟一次任务触发（dry-run）：不执行命令、不投递/不写状态，只写标记为模拟的记录（顶层 `simulated:true`，记录页显示「模拟」徽标） |

示例：

```jsonc
// 30 分钟后提醒我继续
{ "delayMs": 1800000, "prompt": "30 分钟到了，继续。" }        // trigger_delay

// 每天 9:00（仅工作日）提醒
{
  "trigger": { "type": "cron", "expression": "0 9 * * MON-FRI" },
  "actions": [{ "kind": "sendPrompt", "prompt": "早会：{{time.date}} {{time.weekdayName}}" }]
}                                                              // trigger_create

// 每 60 秒检查服务，恢复时通知一次并停止
{
  "trigger": { "type": "shell", "command": "systemctl is-active my.service",
               "intervalMs": 60000, "condition": "probe.ok == true", "once": true },
  "actions": [{ "kind": "sendPrompt", "prompt": "my.service 已恢复" }]
}

// 等事件/变量变化
{ "trigger": { "type": "event", "events": ["mail.received"] } }
{ "trigger": { "type": "variable", "name": "mood" }, "filter": "mood == \"calm\"" }

// 用户或 agent 说出关键词（正文，不含思考）
{ "trigger": { "type": "keyword", "keywords": ["部署完成", "DEPLOY_OK"],
               "source": "both" },
  "actions": [{ "kind": "sendPrompt", "prompt": "检测到部署完成，继续下一步。" }] }

// 每 2 小时随机抽一条提示词池文案
{
  "trigger": { "type": "periodic", "intervalMs": 7200000,
               "random": { "kind": "uniform", "minMs": 5400000, "maxMs": 9000000 } },
  "actions": [{ "kind": "sendPrompt", "prompt": "{{promptPool(\"nudges\")}}" }]
}
```

### Web 界面

- **全局页**（侧栏 dsh-trigger 图标）：日历汇总、触发器列表、执行记录、变量、会话（有启用中触发器的会话，已归档的不显示；点击进入该会话的触发器页）、池、安全（白名单）。
- **会话面板**（会话头部 ⏱ chip / 输入框左侧日历图标）：该会话的日历汇总、触发器列表、变量、执行记录。
- 新建/编辑为原地弹窗；删除、池写、安全白名单写、跨会话/global 修改需要确认。
- 页面**不自动刷新**：首次进入、UI 内写操作成功、或手动点刷新时重新取数；模型工具/后台执行产生的变化需要手动刷新。

## 架构

### 总览：插件在 DSH 中的位置

`entry`（`src/entry/`）负责把以下模块装配成 Cordis 插件：工具体注册到宿主 `tools` 服务，会话投递走注入的 `agents/sessions`，Web 界面通过 Remote API 暴露。

```mermaid
flowchart LR
  subgraph HOST["DeepSeek Harness 宿主进程"]
    AGENTS["agents / sessions<br/>会话与消息投递"]
    TOOLS["tools service"]
    WEBUI["Web GUI / Remote"]
  end

  subgraph PLUGIN["dsh-trigger Host 插件"]
    TOOLAPI["工具层<br/>11 个 trigger_*"]
    UIAPI["Remote API<br/>全局页 / 会话面板"]
    INBOX["inbox<br/>全局串行 FIFO"]
    LIFECYCLE["lifecycle<br/>命令管线 / 启动恢复"]
    TRIGGERS["触发器<br/>at / after / periodic / cron<br/>event / variable / shell / web"]
    TIMER["定时器<br/>trigger / delay 槽"]
    SECURITY["安全<br/>bwrap 沙箱 / 命令与 URL 白名单 / SSRF"]
    DISPATCH["分发引擎<br/>filter → delay → actions → record"]
    EXEC["动作执行<br/>sendPrompt / sendEvent / setVar / pool"]
    STORES["存储层<br/>config / state / run / pool"]
  end

  subgraph DISK["~/.dsh/storages/dsh-trigger/"]
    DATA[("tasks / state / runs / pools")]
    POLICY[("security.json / calendar 缓存")]
  end

  AGENTS --> TOOLAPI
  WEBUI --> UIAPI
  TOOLAPI --> INBOX
  UIAPI --> INBOX
  UIAPI --> STORES
  INBOX -->|"command：创建 / 修改 / 删除 / 变量"| LIFECYCLE
  INBOX -->|"trigger：定时 / 事件 / 探针 / 延时唤醒"| DISPATCH
  LIFECYCLE --> STORES
  LIFECYCLE --> TRIGGERS
  TRIGGERS --> TIMER
  TRIGGERS -->|"shell / web 探针"| SECURITY
  TRIGGERS -->|"sendTrigger"| INBOX
  DISPATCH --> TIMER
  DISPATCH --> EXEC
  EXEC -->|"sendPrompt 投递"| AGENTS
  EXEC -->|"sendEvent 派生事件"| INBOX
  EXEC --> STORES
  STORES --> DATA
  SECURITY --> POLICY
```

### 一次触发的执行链路

```mermaid
sequenceDiagram
  autonumber
  participant T as 触发器
  participant I as inbox
  participant D as 分发引擎
  participant E as 动作执行
  participant S as 存储
  participant H as 宿主会话

  T->>I: post({opt:"trigger", taskId, vars})
  I->>D: handleTrigger（串行，单条执行）
  D->>S: 读任务 / 变量 / 状态，校验 taskVersion
  alt filter 不通过
    D->>S: 记录 skipped（含原因）
  else 通过
    opt 任务配置了 delayMs
      D->>D: 延时后复查一次 filter
    end
    D->>E: 依次执行 actions
    E->>H: sendPrompt → 会话收到 ⏱ 触发器消息
    E->>I: sendEvent → 派生事件（再次分发，有轮次上限）
    E->>S: 写变量 / 写 executed 记录
  end
```

**要点**：所有触发信号（定时器、事件、探针命中、延时唤醒）都汇入 `inbox` 的 `trigger` 通道，由分发引擎串行处理；所有写操作（工具、Web UI）都走 `inbox` 的 `command` 通道，与分发互斥，避免并发改写。探针在 `security` 中执行（shell 走 bwrap 沙箱、web 走公网 GET），并通过 `security.json` 的白名单收口。

## 仓库结构

```text
src/
  entry/          宿主入口（Cordis 插件、装配、配置、投递）
  core/           基础：时钟、错误、路径、JSON、原子写、快照
  contracts/      跨模块契约（常量、消息/接口 typedef）
  timer/          定时器（最小堆 + 双槽 + 护栏）
  expression/     过滤/动作表达式引擎（tokenizer/parser/evaluator/template）
  task-model/     任务模型与配置 envelope
  config-store/ state-store/ run-store/   任务配置、按天状态、执行记录存储
  trigger-core/   触发器管理器与公共调度 helper
  trigger-time/   时间类触发器（at/after/periodic/cron）
  trigger-event/  事件/变量触发器
  trigger-keyword/ 会话正文关键词触发器
  trigger-probe/  shell/web 探针触发器（轮询、条件、归一化）
  security/       bwrap 沙箱、命令/URL 白名单、SSRF、策略存储
  dispatch/       分发引擎（过滤→延时→动作→记录）
  action-exec/    动作执行（表达式求值、变量写入、投递）
  lifecycle/      创建/修改/删除命令管线、启动恢复、会话清理
  inbox/          串行消息队列
  tools/          11 个 trigger_* 模型工具、帮助正文与授权规则
  ui-api/         Web 端 Remote API（全局页/会话面板数据）
  client/         Web 客户端（React，构建产物 lib/client.js）
docs/             后端/前端详细设计文档
test/             单元/集成测试（node:test）
scripts/          构建客户端、宿主依赖软链、冒烟脚本
bench/            基准/压力测试
```

## 开发与测试

要求 Node.js >= 24.9.0。

```bash
npm test             # 全量测试（node:test，离线：不跑真实命令/网络）
npm run check        # 全部源文件 node --check 语法检查
npm run build:client # 重建 Web 客户端产物 lib/client.js
npm run link-host-deps
npm run bench        # 基准
npm run stress       # 压力
```

测试采用内存 fake 与注入桩（假 spawn/dns/http、假时钟、假定时器），不依赖外部服务。

## 已知限制

- 探针的 DNS 解析结果与重定向逐跳只能在运行期校验（创建期无法预知）；`cwd` 是否存在、目录与否也在运行期检查。
- cron 只支持 5 字段（不支持秒/`@reboot`/`?`/`L W #`）。
- 停机期间错过的一次性触发不补发；`after` 任务重启后按配置相对延迟重新计时。
- 每个会话最多一条 `after` 任务；全局任务不能发提示词。
- Web 页面不自动刷新（见上）。
- 旧 0.6.2 数据不迁移。

## 协作与免责声明

本项目由**作者与 DeepSeek V4.1 Flash 协同创作**：

- **作者**：负责整体需求与架构设计（功能取舍、模块划分、行为约定、验收）。
- **DeepSeek V4.1 Flash**：编写全部代码（Host 侧与 Web 客户端），并按设计补充测试与文档。
- **未经过人工逐行代码审计**。测试通过不等于安全审计；涉及 shell 执行、URL 访问、白名单/沙箱等安全敏感能力，请自行评估并做独立审计后再用于生产环境。
- 本项目按 MIT 许可"按原样"提供，不附带任何明示或暗示的担保；使用风险由使用者自行承担。

## 文档与许可

- **使用手册**：[docs/usage/](https://github.com/cjh235142-svg/dsh-trigger/blob/main/docs/usage/README.md) —— 用户视角的快速上手、常见场景教程、术语表，以及触发器类型、过滤/动作表达式、作用域与会话级变量、探针与安全、内容池/执行记录/Web 界面、工具速查。
- **版本兼容性**：[docs/COMPATIBILITY.md](https://github.com/cjh235142-svg/dsh-trigger/blob/main/docs/COMPATIBILITY.md) —— 插件版本 ↔ DSH 版本兼容矩阵、升级与复验步骤。
- 后端设计：`docs/backend/`；前端设计：`docs/frontend/`；测试与实施记录：`notes/`（本地工作笔记，不入库）。
- License：MIT（见 `package.json`）。
