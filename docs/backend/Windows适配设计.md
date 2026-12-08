# Windows 适配设计（存储 / 路径 / 测试）

状态：设计草案，待评审后实施。
依据：`npm test` 在 Windows 上的输出（1946 个用例：1867 pass / 79 fail，版本 0.1.1）。

---

## 1. 目标与范围

**一句话**：让 dsh-trigger 在 Windows（NTFS，Node ≥ 24.9）上完成与 Linux 相同的存储读写、并发串行、重启恢复和失败语义；shell 探针保持"不可用即失败关闭"；测试套件在两个平台上都能给出有意义的绿。

**范围**：
- 存储写盘原语（`writeFileAtomic`）、JSONL 追加、目录删除与重试；
- 平台能力差异（目录 fsync、POSIX mode、瞬时文件锁）；
- 会话目录命名在 Windows 文件名规则下的安全性；
- 测试夹具与故障注入在两个平台上的可移植性；
- `COMPATIBILITY.md` 增加 Windows 支持矩阵、CI 增加 Windows 矩阵。

**显式未定义（不在本设计内）**：
- Windows 上的 shell 沙箱实现（bwrap 替代品，如 Job Object / AppContainer）；
- 网络盘（SMB / OneDrive 同步目录）上的并发与 rename 语义；
- 跨进程文件锁（当前单进程单写者模型不变）；
- Windows 原生 ACL 精细化（依赖用户配置目录的既有 ACL）。

---

## 2. 证据：Windows 失败归因

79 个失败按日志归类如下（部分为级联，修复 R1 后需复测确认）：

| 类别 | 数量 | 典型用例 | 根因 |
|---|---|---|---|
| R1 目录 fsync `EPERM` | 64（含 64 条 `EPERM: fsync`，全部在 `atomic.js:49 syncDirectory`） | config-store / pool-store / security / state-store 的几乎所有写入用例 | Windows 上 `fsync(目录句柄)` 返回 `EPERM`；`syncDirectory` 只容忍 `EINVAL/ENOTSUP/EBADF` |
| R2 POSIX mode 断言 | 3 | `config-store-scope:40`（0700）、`jsonl.test:31`（0600）、pool-store 文件格式用例 | Windows 忽略 `chmod/mkdir mode`，`stat().mode` 恒为 `0o666` |
| R3 chmod 故障注入 | 8 | "rename 失败 → storage-error"、"tasks.json 不可读"、"删除失败只 log" | Windows 下 `chmod 0500/0400` 不产生不可写/不可读，用例期望的 rejection 不出现 |
| R4 测试夹具时区 | 1 | `startup.test.mjs:175`（`hasTask('future')`） | `localAt()` 用 UTC 字段拼"本地时间"字符串；Windows 机器 `TZ=Asia/Shanghai` 时 `T0+10min` 落成过去时刻 |
| R5 bwrap 集成用例 | 1 | preflight 集成（白名单内 shell 探针可创建） | Windows 无 `bwrap`，沙箱自检失败 → 失败关闭，用例期望成功 |
| R1 级联（错误被吞/队列表象） | 2+ | calendar-sync 刷新后内存未更新（`null !== '春节'`）、B03 flush 队列为空 | `fetchYear()` 先写缓存再更新内存；写缓存抛 EPERM 被 `refreshInternal` 的 catch 吞掉 → 内存不更新 |

R1 是唯一的"产品级阻断"：一次目录 fsync 失败会让所有 store 的写盘 reject，测试里表现为"几乎整个存储层红"。
R2/R3/R4/R5 是测试与平台语义问题，不影响产品逻辑，但必须处理，否则 Windows 上无法用测试验收。

---

## 3. 需求层（Windows 上必须成立的行为）

| 编号 | 行为 |
|---|---|
| N1 | 所有 store 的 create/update/delete 能落盘；读到的永远是完整旧版或完整新版，不出现半截文件 |
| N2 | 写失败返回 `storage-error`（保留 cause），内存与磁盘停在旧版本，后续写可恢复 |
| N3 | 重启后能读回上次成功写入的数据；格式版本不变，Windows 写出的文件在 Linux 上可读，反之亦然 |
| N4 | POSIX 0700/0600 在 Windows 无等价物：不得因此报错；机密性依赖用户配置目录 ACL（文档说明，不作为代码保证） |
| N5 | Windows 无目录 fsync：崩溃一致性允许弱于 Linux（rename 的目录项可能未落盘），但**单文件内容完整性 + 文件级 fsync 保留**；该差异必须写进文档 |
| N6 | 瞬时文件锁（杀毒、索引器、Defender 扫描新文件）导致的 `EPERM/EBUSY/EACCES` 按有限重试处理，不直接报错 |
| N7 | 平台差异集中在一处判定，不用 `if (process.platform === 'win32')` 散落到各 store；WSL / SMB / 其他文件系统缺失同一能力时行为一致 |
| N8 | Windows 上 shell 探针不可用，但必须显式失败关闭并给出平台原因（不是 `spawn ENOENT` 噪音）；web 探针、定时/事件/变量触发不受影响 |
| N9 | Windows 上 `npm test` 全绿；跳过项必须显式 `skip` 并写明原因；Linux 结果不退化 |
| N10 | 非权威数据的副作用失败不得阻断权威数据更新：calendar 刷新时缓存写失败只 `warn`，内存中的节假日数据照常更新（当前实现先写缓存再更新内存，Windows 上会因此丢掉一次刷新） |

---

## 4. 架构层

### 4.1 分层与依赖方向

```
stores (config/pool/state/run/security/calendar)
        │  只用写盘原语，不判平台
        ▼
core/atomic.js   core/jsonl.js
        │
        ▼
core/platform.js（叶子：能力探测 + 容忍/重试策略）
```

- `platform.js` 不 import 任何 store，也不 import `node:fs/promises` 之外的宿主包；
- store 代码只做"把裸 `fs` 变更换成 `platform.js` 的具名原语"这一种机械替换（`writeFileAtomic` / `appendJsonLine` / `renameWithRetry` / `removeRecursive` / `unlinkWithRetry`），**不写平台判断**；
- 平台差异只在 `platform.js` 与 `atomic.js` 的容忍/重试策略里表达。

### 4.2 能力模型（而不是平台字符串）

`core/platform.js` 导出：

```js
export const caps = Object.freeze({
  posixModes: process.platform !== 'win32', // 仅用于测试断言/文档，不用于写盘
  dirFsync: null,                            // 'supported' | 'unsupported' | null（懒探测）
  transientCodes: Object.freeze(['EPERM', 'EBUSY', 'EACCES', 'EAGAIN']),
})

export function isTransientFsError(error): boolean
export async function syncDirectory(dir, fsImpl = fs): Promise<void>  // 容忍"不支持"错误码
export async function removeRecursive(dir, fsImpl = fs): Promise<void> // rm + maxRetries
export async function renameWithRetry(from, to, fsImpl = fs): Promise<void>
```

- "不支持目录 fsync"的判定 = 错误码容忍，**不是** `platform === 'win32'`：WSL 的某些挂载、SMB、FAT/exFAT 也会返回 `EINVAL/ENOTSUP`；
- 首次遇到"不支持"后把 `caps.dirFsync = 'unsupported'` 记忆化，避免每次写盘都白跑一次失败调用（仍保留首次探测，成本一次）。

### 4.3 写盘时序（不变的部分与降级的部分）

```
temp 写入 → 文件 fsync → rename(temp → target) → 目录 fsync（Windows: no-op）
```

- 读者可见的原子性由 `rename` 保证，Windows 上**不变**；
- 目录 fsync 在 Windows 上不可实现 → 显式降级为 no-op，并把"崩溃时 rename 可能未持久化"写进 N5 文档；
- 并发/单写者模型不变：每个 store 的写队列仍串行，平台层不引入并发。

### 4.4 契约变化（只增不改）

- `writeFileAtomic(filename, content, options)` 增加可选 `options.fs`（默认 `node:fs/promises`），**仅供测试注入**；store 不传；
- `syncDirectory` / `renameWithRetry` / `removeRecursive` 为 `core/platform.js` 新增导出，属于 B00 内部契约；
- 失败语义不变：原语抛原始错误，store 层继续包 `storage-error`。

---

## 5. 详细设计

### 5.1 `core/atomic.js`

1. 容忍名单扩为：`EINVAL`、`ENOTSUP`、`EOPNOTSUPP`、`EBADF`、`EPERM`、`EACCES`、`EISDIR`、`ENOSYS`。
   - `EPERM` 是本次 Windows 实测返回码；`EACCES` 用于某些安全软件；`EISDIR` 用于个别文件系统；
   - **不加 `ENOENT`**：目录不存在说明调用方有问题，应暴露。
2. 首次容忍后记忆化 `caps.dirFsync = 'unsupported'`（仅对默认 fs 生效；测试注入 `options.fs` 时不写全局状态，避免用例互相影响）。
3. `rename` 走 `renameWithRetry`：最多 3 次，退避 25ms → 50ms，仅对 `transientCodes` 重试；仍失败抛原错误。
4. 失败清理 temp 用 `fs.rm(temp, { force: true, maxRetries: 3, retryDelay: 50 })`。

### 5.2 `core/jsonl.js`

- 保持 `appendFile`（Windows 语义正确；`mode` 参数被忽略但不报错）；
- 明确"运行记录允许丢尾部"（非权威数据），不追加 fsync，避免每次记录都付同步 I/O；
- 文件 mode 断言仅在 POSIX 平台检查（见 5.6）。

### 5.3 `state-store` 的目录删除

- 走 `removeRecursive(dir)`（实现见 5.4：`fs.rm` + `maxRetries: 3` / `retryDelay: 50`）；
- 删除失败仍只 `warn`、不阻塞 open（现有行为），并在 Windows 上覆盖"文件被短暂占用 → 重试后成功"的用例。

### 5.4 其余 fs 变更点（重试清单）

除 `writeFileAtomic` 外，源码里还有 5 处直接的文件系统变更，Windows 上同样会被"文件被占用"（EPERM/EBUSY）影响，统一收口到 `platform.js`：

| 调用点 | 操作 | 场景 | 处理 |
|---|---|---|---|
| `src/config-store/index.js:288` | `fs.rename` | 损坏配置隔离为 `.corrupt-*` | `renameWithRetry` |
| `src/pool-store/index.js:404` | `fs.rename` | 损坏池文件隔离 | `renameWithRetry` |
| `src/security/policy.js:328` | `fs.rename` | 损坏策略隔离 | `renameWithRetry` |
| `src/config-store/index.js:632` | `fs.rm(recursive)` | `deleteSession` 删会话目录 | `removeRecursive`（maxRetries 3） |
| `src/state-store/replay.js:161` / `src/run-store/retention.js:75` | `fs.unlink` | 过期记录清理 | `unlinkWithRetry`（失败仍只 `warn`，不阻塞） |

原则：**任何"失败只降级"的清理操作都要有重试**；**任何"失败即错误"的写操作**（隔离、原子写）重试后仍失败要保留原始 cause。

### 5.5 会话目录命名的 Windows 文件名安全

现状：`sessions/<base64url(sessionId)>`。担心的三个 Windows 文件名风险，逐一核过：

| 风险 | 结论 | 处理 |
|---|---|---|
| 保留设备名（`CON`/`NUL`/`AUX`/`PRN`/`COM1`…） | **不可达**：目录名是"合法 UTF-8 字符串的 base64url"。3 字符名（2 字节）只可能来自 `0xC2–0xDF` 开头的 UTF-8 双字节序列，首字符落在 `w x y z 0 1 2 3`；4 字符名（3 字节）只可能来自 `0xE0–0xEF` 开头的三字节序列，首字符落在 `4 5 6 7`。保留名以 `C/P/A/N/L` 开头，overlap 为空（实测穷举 1–3 字节输入确认）。 | 不加转义、不做迁移；**加一条单测锁定该不变量**：`encodeSessionId` 的输出永不等于保留名 |
| 大小写不敏感 | 两个不同 sessionId 的编码可能仅大小写不同（概率极低） | 列为未定义；`decodeSessionId` 要求"重新编码完全一致"，不为它改编码格式 |
| 长名 255 限制 | 编码后长度 ≈ 4/3 × UTF-8 字节数；超过 255 的目录名在 Windows 与 Linux 都会失败 | 在**输入边界**（`trigger_*` 工具/Remote 的 sessionId 校验）拒绝编码后 > 200 字符的 sessionId，返回 `invalid-input`；`encodeSessionId` 本身不抛长度错，保证旧目录仍可读 |

**结论**：目录命名**不需要改格式、不需要迁移、不需要 dual-read**。这比"统一加前缀"便宜得多，也避免回滚时旧版本看不到新目录。

### 5.6 测试可移植性

新增 `test/helpers/platform.mjs`：

```js
export const isWindows = process.platform === 'win32'
export function posixOnly(t, why) { if (isWindows) t.skip(`需要 POSIX 语义：${why}`) }
export function assertMode(actual, expected, message) { if (!isWindows) assert.equal(actual & 0o777, expected, message) }
```

逐类处理：
- **R2 mode 断言**（3 处）：改用 `assertMode`，Windows 上跳过；
- **R3 chmod 故障注入**（8 处）：`posixOnly(t, 'chmod 在 Windows 不产生不可读写')`；同时在 `test/core/atomic.test.mjs` 增加 **Windows/注入型**用例，用 `options.fs` 注入 `fsync → EPERM`、`rename → EPERM 一次后成功`、`rename 恒失败`，覆盖容忍与重试逻辑（这些用例在两平台都跑）；
- **R4 时区**：`localAt()` 改为用**本地 getter**（`getFullYear/getHours`…）拼本地时间，不再混用 UTC 字段；测试进程统一 `TZ=UTC`（Node 在 Windows 同样生效），CI 两个平台都设 `TZ=UTC`；
- **R5 bwrap 集成**：真实 B03+沙箱的用例 `posixOnly`；新增 Windows 用例：`createSecurity()` → `getSandboxStatus() === 'unavailable'`，`trigger_create` 创建 shell 探针返回 `invalid-config` 且错误文案含"Windows/沙箱不可用"；web 探针创建仍成功。

### 5.7 calendar 刷新的部分失败语义

现状：`fetchYear()` 先 `writeFileAtomic(缓存)` 再更新内存 `years`；缓存写失败会抛给 `refreshInternal()` 的 catch，只记 warn，内存不更新（Windows 上因 R1 必现）。

设计：把"更新内存"放在"写缓存"之前（或把缓存写包进独立 try/catch），保证**抓取成功但缓存落盘失败**时，用户仍能用上新数据，下次刷新再补缓存。副作用：缓存文件可能落后于内存，可接受（缓存本来就是可重建的派生数据）。

测试：注入 `fs` 让缓存写失败，断言 `getYears()` 已更新且 logger 有 warn。

### 5.8 产品侧 Windows 行为

- `security` 自检：`process.platform === 'win32'` 时直接返回 `'unavailable'`，日志说明"Windows 不支持 bwrap shell 沙箱"，不再 `spawn('bwrap')` 产生 `ENOENT`；
- shell 探针创建：沿用现有创建期预检 → `invalid-config`，错误信息带平台原因与配置入口；
- web 探针、时间/事件/变量触发、全部 store、UI 均与 Linux 一致；
- `docs/COMPATIBILITY.md` 增加 Windows 行：功能 = 存储/触发器/UI 全支持，shell 探针 = 不支持（fail-closed），已验证版本 0.1.1（Windows 11 + Node 24）。

### 5.9 CI（可选但建议）

`.github/workflows/test.yml`：矩阵 `ubuntu-latest` / `windows-latest`，Node 24，`env: TZ: UTC`，跑 `npm test` 与 `npm run check`。
Windows runner 上不跑需要 bwrap 的用例（已由 `posixOnly` 跳过）。

---

## 6. 实现顺序（自底向上，按批次）

| 批次 | 内容 | 写范围 | 退出标准 |
|---|---|---|---|
| B1 | `core/platform.js` + `test/core/platform.test.mjs` | `src/core/platform.js`, `test/core/` | 两平台单测绿 |
| B2 | `atomic.js` 改造（容忍 + rename 重试 + 注入点）+ `test/core/atomic.test.mjs` | `src/core/atomic.js`, `test/core/atomic.test.mjs` | 注入型 Windows 用例绿；Linux 全绿 |
| B3 | `jsonl.js`/`state-store` 的 rm 重试与调用点；calendar 刷新「先更新内存、缓存失败只 warn」 | `src/core/jsonl.js`, `src/state-store/index.js`, `src/core/calendar-sync.js` | 存储写盘用例在 Linux 全绿；Windows 手动验证 |
| B4 | 「编码永不等于保留名」不变量测试；sessionId 长度上限放到工具层输入校验 | `src/tools/`, `src/ui-api/`, `test/core/paths.test.mjs`, `test/tools/` | 不变量用例绿；超长 sessionId 返回 invalid-input；既有路径用例不改 |
| B5 | 测试平台化：helper、mode 断言、chmod 用例 skip、`localAt`、TZ | `test/helpers/`, `test/config-store/`, `test/pool-store/`, `test/core/`, `test/security/` | Windows 上 `npm test` 全绿（skip 带原因） |
| B6 | security 自检 Windows 分支 + bwrap 用例门控 + 新 Windows 用例 | `src/security/index.js`, `test/lifecycle/`, `test/security/` | Windows 失败关闭用例绿 |
| B7 | 文档 + CI 矩阵 | `docs/COMPATIBILITY.md`, `.github/workflows/test.yml` | Windows runner 绿（需仓库权限） |

B1→B2 是解除 Windows 阻断的最小闭环；B5 之后 Windows 才能拿测试验收；B7 完成才算交付。

---

## 7. 验收

**自动化**
- Windows：`npm test` 1946 全绿（skip 数量与原因在输出中可见）；`npm run check` 通过；`npm run build:client` 通过；
- Linux：同上，不出现新的 skip；
- 两平台产物可互相读取：Windows 写出的 `tasks.json`/`pools/*.json`/`security.json` 在 Linux 上 open 成功，反之亦然（CI 里加一条交叉样本用例）。

**手工（Windows 11 + Node 24）**
1. 干净 profile：`dsh plugin --profile win-test add dsh-trigger-task`，启动后插件页可见；
2. 建 at 任务 1 分钟后触发；建 periodic、event、web 探针任务各一个；
3. 重启 dsh-web：任务、运行记录、变量、池均恢复；
4. shell 探针任务：创建时被拒，错误信息说明平台不支持；
5. 会话名含中文/特殊字符：目录能建、重启能列出、删除成功；
6. 删除任务后 `%USERPROFILE%\.dsh\storages\dsh-trigger\sessions\s-*` 目录消失，无残留临时文件（`.tmp-*`）。

---

## 8. 风险与开放问题

| 项 | 说明 | 处理 |
|---|---|---|
| 崩溃一致性弱于 Linux | 无目录 fsync，rename 的目录项可能未持久化 | 文档化（N5）；文件内容 fsync 保留，不会读到半截文件 |
| 保留设备名 | 已验证当前编码不会产生保留名；若未来改编码格式（如换成 base32/hex）需重跑不变量测试 | 由单测锁死 |
| 杀毒/索引器锁 | Defender 实时扫描可能短暂锁住新文件 | rename 重试（3 次）已覆盖；仍失败正常报 `storage-error` |
| 长路径 > 260 | Node 普遍自动加 `\\?\`，但需实测 | 验收第 5 条加入长 sessionId；超 200 编码字符直接拒绝 |
| 大小写不敏感碰撞 | 两个 sessionId 编码后仅大小写不同 | 概率极低，列为未定义；不为此改编码格式 |
| 是否要 Windows shell 沙箱 | 当前设计为"不支持 + 失败关闭" | 待产品决策；若要做，另开设计（Job Object / AppContainer），不影响本设计 |

---

## 附：本设计与现有文档的关系

- 覆盖 `存储模块设计.md`（B04）、`池存储设计.md`（B07）、`入口装配设计.md`（B00）中与平台相关的实现约束；
- 与 `docs/COMPATIBILITY.md` 的 DSH 版本矩阵互补：那份写"DSH 版本兼容"，本设计写"操作系统兼容"；
- COMPATIBILITY 里已记录 npm 包/入口 id 改名（`dsh-trigger-task`），Windows 支持矩阵按本设计补充。
