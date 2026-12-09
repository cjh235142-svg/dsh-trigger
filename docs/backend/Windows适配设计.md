# Windows 适配设计（存储 / 路径 / 测试）

状态：**已实施**（插件 `0.1.3`，Linux 全量测试 1967/1967；Windows 语义模拟 1951 pass / 0 fail / 16 skip）。
依据：`npm test` 在 Windows 上的输出（版本 0.1.1：1946 个用例，1867 pass / 79 fail）。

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
- **R2 mode 断言**（实际 7 处、4 个文件）：改用 `assertMode`，Windows 上跳过；
- **R3 chmod 故障注入**（实际 15 个用例）：`posixOnly(t, 'chmod 在 Windows 不产生不可读写')`；同时在 `test/core/atomic.test.mjs` 增加 **Windows/注入型**用例，用 `options.fs` 注入 `fsync → EPERM`、`rename → EPERM 一次后成功`、`rename 恒失败`，覆盖容忍与重试逻辑（这些用例在两平台都跑）；
- **R4 时区**：`localAt()` 改为用**本地 getter**（`getFullYear/getHours`…）拼本地时间，不再混用 UTC 字段；测试进程统一 `TZ=UTC`（Node 在 Windows 同样生效），CI 两个平台都设 `TZ=UTC`；
- **R5 bwrap 集成**：`test/security/helpers.mjs` 提供 `createSecurity` 包装，测试默认注入 `platform: 'linux'`（bwrap 语义），Windows 分支用显式 `platform: 'win32'` 覆盖；新增 Windows 用例断言 `getSandboxStatus() === 'unsupported-platform'`、不 spawn、`checkShellCommand` 返回平台原因、`runShell` 拒绝执行。

### 5.7 calendar 刷新的部分失败语义

现状：`fetchYear()` 先 `writeFileAtomic(缓存)` 再更新内存 `years`；缓存写失败会抛给 `refreshInternal()` 的 catch，只记 warn，内存不更新（Windows 上因 R1 必现）。

设计：把"更新内存"放在"写缓存"之前（或把缓存写包进独立 try/catch），保证**抓取成功但缓存落盘失败**时，用户仍能用上新数据，下次刷新再补缓存。副作用：缓存文件可能落后于内存，可接受（缓存本来就是可重建的派生数据）。

测试：注入 `fs` 让缓存写失败，断言 `getYears()` 已更新且 logger 有 warn。

### 5.8 产品侧 Windows 行为

- `security` 自检：`process.platform === 'win32'` 时直接返回 `'unavailable'`，日志说明"Windows 不支持 bwrap shell 沙箱"，不再 `spawn('bwrap')` 产生 `ENOENT`；
- shell 探针创建：沿用现有创建期预检 → `invalid-config`，错误信息带平台原因与配置入口；
- web 探针、时间/事件/变量触发、全部 store、UI 均与 Linux 一致；
- `docs/COMPATIBILITY.md` 增加 Windows 行：功能 = 存储/触发器/UI 全支持，shell 探针 = 不支持（fail-closed），插件版本 0.1.2。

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
- Windows：`npm test` 全绿（0.1.3 为 1967 个用例，16 个显式 skip，原因在输出中可见）；`npm run check` 通过；
- Linux：同上，不出现新的 skip；
- 两平台产物可互相读取：Windows 写出的 `tasks.json`/`pools/*.json`/`security.json` 在 Linux 上 open 成功，反之亦然（格式未变，CI 交叉样本用例待补）。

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

## 9. 实现记录（0.1.2）

**落地的代码**

| 模块 | 内容 |
|---|---|
| `src/core/platform.js`（新增） | `isTransientFsError` / `isUnsupportedDirectorySync` / `syncDirectory`（容忍并记忆化）/ `renameWithRetry` / `removeWithRetry` / `unlinkWithRetry`；常量 `DEFAULT_RETRY_ATTEMPTS=3`、`DEFAULT_RETRY_DELAY_MS=25` |
| `src/core/atomic.js` | 改用 platform 原语；新增 `options.fs` 测试注入；失败清理 temp 走 `removeWithRetry` |
| `src/core/calendar-sync.js` | 先更新内存再写缓存；缓存写失败只 `warn`；新增 `options.fsImpl` 注入 |
| `src/config-store/index.js` | 隔离 rename → `renameWithRetry`；删除会话目录 → `removeWithRetry` |
| `src/pool-store/index.js`、`src/security/policy.js` | 隔离 rename → `renameWithRetry` |
| `src/state-store/replay.js`、`src/run-store/retention.js` | 过期清理 unlink → `unlinkWithRetry`（缺失视为成功） |
| `src/core/paths.js` | 新增 `MAX_ENCODED_SESSION_ID_LENGTH=200` 与 `assertSessionIdStorable`（只用于输入边界，`encodeSessionId` 不变） |
| `src/tools/scope.js`、`src/ui-api/errors.js` | 解析 `scope` / `sessionId` 时调用 `assertSessionIdStorable`，超长返回 `invalid-input` |
| `src/security/index.js` | 新增 `platform` 选项（默认 `process.platform`）；Windows 直接返回 `unsupported-platform`、不 spawn bwrap；`checkShellCommand`/`runShell` 给出平台原因 |
| `src/trigger-probe/shell.js`、`src/trigger-probe/index.js` | 配置校验层（B13）保持平台中立；Windows 的拒绝放在创建期预检（B16 `checkRunnable`），由 `security` 的 `unsupported-platform` 判定，文案指向 web 探针 |

**与设计的偏差**

1. 目录 fsync 容忍名单在 EPERM/EINVAL/ENOTSUP/EBADF/EACCES/EISDIR 之外加了 `EOPNOTSUPP`、`ENOSYS`；判定用错误码集合而不是平台字符串。
2. 会话目录命名**没有**加前缀/迁移：按 §5.5 的验证（保留设备名不可达）只加了不变量测试；长名上限放在输入层，`encodeSessionId` 保持宽松，旧目录仍可读。
3. mode 断言实际 7 处（4 个文件），chmod 故障注入实际 15 个用例——设计阶段按失败日志粗估为 3/8。
4. 测试里新增 `DSH_TEST_PLATFORM=win32` 开关（`test/helpers/platform.mjs`），用于在 Linux 上模拟 Windows 的 skip/mode 语义；`TZ=UTC` 留给 CI workflow，本地通过把 `localAt()` 改成"本地字段拼本地时间"消除时区依赖。
5. `security` 的 `platform` 选项是设计外新增的测试注入点；测试统一用 `test/security/helpers.mjs` 的 `createSecurity` 包装注入 `platform: 'linux'`，所以 bwrap 相关用例在 Windows 上也能跑（spawn 用 mock）。
6. Windows 上 shell 探针由**创建期预检**拒绝（与 Linux 上沙箱不可用同一路径）：B13 配置校验保持平台中立，停用的 shell 草稿仍可保存；`sandboxStatus` 增加 `unsupported-platform`，与"bwrap 缺失"区分。首版把拒绝放进了 `validateConfig`，导致 Windows 上 58 个探针单测失败，已回退到预检层。
7. `calendar` 的缓存写失败从"静默丢刷新"改成"内存已更新 + warn"。

**验证结果（2026-12-08）**

- Linux：`npm test` **1967/1967**，`npm run check` 通过；
- 模拟 Windows 语义：`DSH_TEST_PLATFORM=win32 TZ=Asia/Shanghai npm test` → **1951 pass / 0 fail / 16 skipped**（15 个 chmod 故障注入用例 + 1 个依赖 POSIX 错误码的目录 fsync 用例；mode 断言是函数内条件跳过，不计入 skip）；
- **用户 Windows 实机复跑（2026-12-09，0.1.3）**：1967 用例，**0 fail / 16 skip**，与模拟结果一致。

---

## 10. Windows 限制（用户可见）

| 限制 | 说明 | 影响 |
|---|---|---|
| **shell 探针不可用** | Windows 没有 bwrap 只读沙箱；插件拒绝在无隔离条件下执行命令 | 创建/启用 shell 探针时预检返回 `invalid-config`，文案提示改用 web 探针（停用的草稿可保存）；已存在的 shell 任务运行期也不会执行（失败关闭） |
| 文件权限位 | `0700/0600` 在 Windows 无意义，文件继承用户目录 ACL | 不做额外 ACL；机密性依赖 `%USERPROFILE%` 的既有权限配置 |
| 崩溃一致性 | 无目录 fsync，rename 的目录项在崩溃时可能未落盘 | 不会读到半截文件；极端断电场景下可能回退到上一版完整文件 |
| 瞬时文件锁 | 杀毒/索引器占用文件时 rename/unlink/rm 重试 3 次（25/50ms 退避） | 仍失败才报 `storage-error`，错误保留原始 cause |
| 超长 sessionId | 编码成目录名后 >200 字符 | 工具/Remote 输入返回 `invalid-input`（新增限制；正常 host sessionId 远小于此） |
| 大小写不敏感 | 两个 sessionId 若编码后仅大小写不同会撞同一目录 | 概率极低，列为未定义行为，不做特殊处理 |
| 网络盘 / 同步盘 | SMB、OneDrive 同步目录未验证 | 可能出现 rename/锁异常；不在支持范围内 |

---

## 附：本设计与现有文档的关系

- 覆盖 `存储模块设计.md`（B04）、`池存储设计.md`（B07）、`入口装配设计.md`（B00）中与平台相关的实现约束；
- 与 `docs/COMPATIBILITY.md` 的 DSH 版本矩阵互补：那份写"DSH 版本兼容"，本设计写"操作系统兼容"；
- COMPATIBILITY 里已记录 npm 包/入口 id 改名（`dsh-trigger-task`），Windows 支持矩阵按本设计补充。

---

## 附二：Windows 上 shell 探针的其余卡点（沙箱之外）

bwrap 缺失只是第一层。逐项核过执行链路后，Windows 上要让 shell 探针可用，还有以下卡点（按"何时卡住"排序）：

| # | 卡点 | 证据 | 影响 | 修法 | 量级 |
|---|---|---|---|---|---|
| 1 | **创建期 cwd 校验硬编码 POSIX** | `src/trigger-probe/shell.js`：`config.cwd.startsWith('/')` 否则 `invalid-config`；`src/security/index.js:resolveCwd` 默认 `'/'`、并有 `/tmp` 规则 | 只要任务写了 `cwd: "C:\\..."`，**创建期就被拒**，与沙箱无关 | 平台化：`path.isAbsolute`；`/tmp` 规则仅 POSIX 生效；默认 cwd 改为进程工作目录或显式必填 | 小 |
| 2 | **白名单匹配大小写敏感** | `matchCommand` 逐 token `token === commandTokens[index]`（实测 `PING.EXE` 不匹配白名单 `ping.exe`） | Windows 命令名/路径大小写不敏感，用户白名单会"看起来配了却跑不了" | 平台化比较：win32 上 case-fold；可选 `.exe` 归一 | 小 |
| 3 | **命令查找与扩展名** | `spawn(argv[0])` 不经 shell；Windows 的 `CreateProcess` 只自动补 `.exe`，`.cmd/.bat/.com`（`npm`、批处理）必须经 `cmd.exe`；`dir`/`echo` 等是内建命令没有 exe | 白名单写 `npm`、`dir` 直接 spawn 失败 | 明确"只支持 .exe"并给报错；或受限 `cmd /c`（会让"不经过 shell"的安全前提失效，需重审） | 中 |
| 4 | **最小环境不适用于 Windows** | `minimalEnv()` 固定 `PATH=/usr/local/bin:/usr/bin:/bin`、`HOME=/tmp`、`LANG`；无 `SystemRoot/WINDIR/PATHEXT/TEMP/USERPROFILE` | 原生执行时命令找不到、部分系统工具起不来 | 为 win32 提供独立最小 env（SystemRoot、System32、PATHEXT…），仍不继承用户变量 | 中 |
| 5 | **超时无法杀进程树** | `executeSandboxed` 超时用 `process.kill(-pid,'SIGKILL')`（POSIX 进程组）；Windows 无负 pid/进程组语义，`detached` 只是建新进程组，`child.kill()` 只杀直接子进程 | 超时后孙进程残留；bwrap 的 `--die-with-parent` 兜底在 Windows 不存在 | Job Object（需 native/FFI）或 `taskkill /T /F`（引入进程调用，要纳入白名单/审计） | 大 |
| 6 | **输出编码** | `ShellResult.stdout/stderr` 固定 `Buffer.toString('utf8')`；Windows 控制台程序多为 OEM 代码页（中文系统 cp936） | 探针 condition 里的 stdout 正则/包含判断失效，运行记录乱码 | 按代码页解码（或要求显式 `chcp 65001`/PowerShell 设置 `[Console]::OutputEncoding`），文档写明限制 | 中 |
| 7 | **控制字符策略限制表达力** | `parseCommand` 拒绝未加引号的 `` ; & \| > < ` $ ( ) { } ``；PowerShell 的 `$env:`、`(Get-Item …)` 等写法会被拒 | 能跑的命令面比 Linux 更窄；嵌套引号场景（`cmd /c` 包一层）更容易踩 | 保持现状（安全优先），文档给出"加引号"写法；不为 Windows 放宽 | 小 |
| 8 | **沙箱状态机只有两态** | `security` 只返回 `'bwrap'` / `'unavailable'`；错误文案不分"平台不支持"与"bwrap 缺失" | UI/创建期错误提示不准确（"沙箱不可用" 在 Windows 是常态而非故障） | 状态枚举扩为 `bwrap | unavailable | unsupported-platform`，文案分开 | 小 |
| 9 | **安全承诺变化** | 现有文档承诺"只读根 + tmpfs + 独立 pid + 不隔离网络"；Windows 原生执行 = **无任何隔离**，且继承用户全部权限 | 产品语义/授权模型变化：是否要求显式开关、是否每次执行都要确认、默认是否关闭 | 产品决策 + 复用现有 ask/deny 授权规则，安全文档与 UI 文案同步改 | 中（决策成本高） |
| 10 | **测试与 CI** | shell 安全用例绑定 bwrap 参数、最小环境、`process.kill(-pid)` 语义 | Windows 上无法跑真实沙箱；现有用例只能全跳过，等于没有执行器测试 | 先抽 `Executor` 接口（bwrap / native），mock 执行器做语义测试；真实 Windows 执行另测 | 中 |

**排序结论**：最先卡住的是 **#1（创建期 cwd）和 #2（白名单大小写）**——它们发生在创建/预检阶段，还没走到"没有 bwrap"这一步；#3/#4/#6 决定"能跑什么、跑出来对不对"；#5/#9 是需要立项重写执行器与安全语义的部分。

**建议路径**（若 Windows shell 探针是刚需）：
1. 先做 #1/#2/#8（小改动，让 Windows 上"创建 → 预检 → 拒绝/放行"的语义正确且可解释）；
2. 再做 **执行器抽象**（`bwrap | native` 两实现），native 侧补 #3/#4/#5/#6；
3. #9 作为产品开关（默认关闭 + 显式知情），文档明确"Windows native 模式无沙箱隔离"；
4. 否则维持现状：Windows 上 shell 探针**失败关闭**，只做 #8 的文案修正。
