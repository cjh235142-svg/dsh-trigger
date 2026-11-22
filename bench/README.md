# dsh-trigger bench / stress

可重复运行的**基准性能**、**随机压力**与**失败注入健壮性**测试。以 B08 inbox 消息队列为分界分别压两侧：

- **入队侧（生产者）**：`createInbox` 的吞吐、有界背压、关闭竞态、随机消息 fuzz；
- **消费侧（消费者）**：真实 B09/B14/B15/B16 的分发图、生命周期命令流、delay 槽；
- **健壮性**：非法规格 fuzz、存储失败注入、timer/DST/clamp/关闭语义、分发中并发命令。

全部测试只写 `os.tmpdir()` 下的临时目录，结束即删除；不读写 `~/.dsh`，不改已安装 profile。

## 用法

```bash
# 默认规模（stress < 5s，bench < 30s）
npm run stress
npm run bench

# 放大工作量
npm run stress -- --scale=2
npm run bench  -- --scale=2

# 固定种子（默认 20260101）
npm run stress -- --seed=12345

# 机器可读 JSON（注意：npm 自身会打印脚本横幅，纯 JSON 请直接调用 node）
node bench/bench.mjs --json
node bench/bench.mjs --scale=2 --json

# 快速冒烟
node bench/stress.mjs --scale=0.1
```

`--scale` 是线性工作量倍率：`2` 约两倍操作量（inbox 消息数、命令数、分发次数、表达式求值次数），不是时间倍率。

## 文件

```text
bench/
  lib/helpers.mjs   假时钟 / 假 timer / 内存 B04/B05/B06 / 真实 B09/B14/B15/B16 装配 /
                    种子随机数 / 临时目录 / 计时 / 内存 / 表格 / 断言计数
  bench.mjs         基准：warmup + 多轮取最优，表格或 --json
  stress.mjs        随机压力 + 健壮性；任一断言失败 exit 1
  README.md         本文件
```

`package.json` 新增（`test` / `check` 不变）：

```json
"bench": "node bench/bench.mjs",
"stress": "node bench/stress.mjs"
```

## stress 覆盖与不变式

### A. 入队侧（生产者，默认 20,000 条）

| suite | 内容 | 断言要点 |
|---|---|---|
| A1 吞吐 | `maxQueueSize=0`，同步 / async handler 各 post N 条后 `flush()` | 全部处理、吞吐为正 |
| A2 有界背压 | `maxQueueSize=1000` 连续 post 5000 条 | 1000 成功 / 4000 `queue-full`；排空后可继续 post |
| A3 关闭竞态 | 随机时机 `close()`，期间持续 post，含 handler 随机抛错 | 无 unhandledRejection；close 后 post 抛 `closed`；close 幂等；已接受消息全部 drain |
| A4 随机消息 fuzz | 合法/非法 opt、缺字段、超长字段、BigInt/Symbol/Date/NaN 混投；种子随机 | 非法形状同步抛 `invalid-message`；handler 抛错被隔离；`cb` 恰好一次；FIFO 序号不乱 |

### B. 消费侧（消费者）

- **B1 分发图**：真实 B09/B14/B15 + 内存 B04/B05/B06 + 假 timer；事件链 + 变量变更 + 随机额外监听者。
  每次分发断言：每个任务最多执行一次、每种事件最多反查/分发一次、变量变更事件正确、`stats` 计数一致、`rounds` 符合根事件解析轮 + 链长。
- **B2 生命周期命令流**：真实 B16 + B09 + B04/B05（临时目录）+ 假 B10/假 dispatcher，默认 2000 次随机 create/update/delete/var.set。
  断言：version 单调 +1；磁盘任务与 B09 内存一致（结束时用全新 store 重开 scope 校验）；delay 单例冲突 `invalid-input`、删除后释放；失败命令零残留；不存在任务 `not-found`。
- **B3 delay 槽压力**：假 timer 上大量 insert/fire/cancel；在途重复触发不重复插槽；任务版本变化后旧唤醒返回 `version-mismatch` 且不执行；一次性任务收尾触发 `deleteTask`；结束后无残留槽。

### C. 健壮性（失败注入）

| suite | 内容 | 断言要点 |
|---|---|---|
| C1 非法规格 fuzz | 种子随机 TaskSpec / TaskConfig / 命令消息 | 稳定错误码（StoreError；编译期按设计为 ExpressionError）；失败命令 B04/B09/B10 零残留 |
| C2 存储失败注入 | 随机注入 `setState` / `append` / `updateVars` / `deleteTask` reject | 分发 fail-open：任务仍执行、日志记录、不抛；`updateVars` 失败时不派生变量事件；执行数可解释 |
| C3 timer/DST/clamp/关闭 | 回调抛错、onError 抛错、非法 at、DST spring-forward、at/after/periodic/delay clamp、关闭后调用 | 行为符合文档且不崩溃 |
| C4 分发中并发命令 | 用 gate 卡住 `sendPrompt`，分发进行中 post create/var.set | inbox 串行：命令不提前执行、不分交错；放行后按序生效，状态/记录只增加一次 |

## 最近一次结果

环境：

```text
node v24.22.2 | linux x64 | 20 cores | Intel(R) Xeon(R) CPU E5-2618L v4 @ 2.20GHz | tz=UTC
seed=20260101
```

### `npm run stress`（scale=1）

```text
[ok] A1 inbox 吞吐                      6 assertions  52.4 ms
[ok] A2 有界背压                    8005 assertions  26.7 ms
[ok] A3 关闭竞态                    6957 assertions  24.1 ms
[ok] A4 随机消息 fuzz               1537 assertions   7.8 ms
[ok] B1 分发图                      5923 assertions 141.0 ms
[ok] B2 生命周期命令流               8542 assertions 2086.7 ms
[ok] B3 delay 槽压力                2205 assertions 196.6 ms
[ok] C1 非法规格 fuzz                136 assertions  26.1 ms
[ok] C2 存储失败注入                 258 assertions  42.9 ms
[ok] C3 timer/DST/clamp/关闭        37 assertions  11.0 ms
[ok] C4 分发中并发命令                15 assertions  15.2 ms
SUMMARY PASS | 11 suites | 33621 assertions | 零残留检查 63 | 2.6s
```

压力侧指标：inbox sync 20k = **783,184 ops/s**、async 20k = **770,931 ops/s**（head 索引修复后；修复前约 55k/121k）、分发图 52,580 tasks/s、B16 命令流 963 ops/s。

`--scale=2`：同样全绿，67,383 assertions / 零残留 103。

### `npm run bench`（scale=1，warmup 后取 4 轮最优）

| benchmark | ops | time (ms) | rate (ops/s) | notes |
|---|---:|---:|---:|---|
| inbox.post → flush（同步 handler） | 20,000 | 11.16 | 1,792,080 | head 索引出队（修复前 ~55,620） |
| inbox.post → flush（async handler） | 20,000 | 14.14 | 1,414,560 | （修复前 ~120,909） |
| 分发：简单 filter+action ×500 | 500 | 6.24 | 80,113 | 每任务 filter+sendEvent |
| 分发：事件链 ×50 | 50 | 1.19 | 42,029 | 50 轮事件链 |
| B16 task.create | 300 | 754.13 | 397.81 | 真实 B04/B05 临时目录 |
| B16 task.update | 300 | 1717.24 | 174.70 | |
| B16 task.delete | 300 | 349.51 | 858.36 | |
| B16 var.set | 1,000 | 5.59 | 178,845 | 无落盘 |
| B05 setState + flush | 2,000 | 278.05 | 7,193 | 按天 JSONL append |
| B06 append + flush | 2,000 | 264.84 | 7,552 | 按天 JSONL append |
| B09 findTaskByEvent（100 任务） | 5,000 | 9.60 | 520,898 | 事件索引命中 1 个任务 |
| B09 findTaskByEvent（1000 任务） | 5,000 | 5.65 | 884,944 | 查询成本主要不在任务总数 |
| B14 filter 求值 | 100,000 | 191.27 | 522,827 | `contains && time.hour && len` |
| B14 action 求值（含 sendEvent） | 50,000 | 98.31 | 508,603 | `sendEvent` + 赋值 |

内存（进程 RSS）：69.0 MiB → 254.2 MiB（delta +185.2 MiB，含 1200+ 任务与 4 轮 inbox 大队列；未强制 GC）。

`--scale=2`（趋势，总耗时约 83s，仅用于观察退化）：

| benchmark | scale=1 | scale=2 | 趋势 |
|---|---:|---:|---|
| inbox 同步 20k/40k | 1.79M/s | 1.86M/s | 头指针出队，吞吐不随队列深度下降 |
| inbox async 20k/40k | 1.41M/s | 1.76M/s | 同上 |
| B16 create 300/600 | 398/s | 228/s | 任务越多整文件重写越慢（设计如此） |
| B16 update 300/600 | 175/s | 90/s | 同上 |
| 简单分发 500/1000 | 80.1k/s | 74.9k/s | 基本线性 |
| 事件链 50/100 | 42.0k/s | 56.0k/s | 固定开销被摊薄 |

## 已知问题 / 观察

### 已修复：inbox `Array.shift()` 使大突发队列退化为二次复杂度

- 位置：`src/inbox/index.js` 的 pump 出队。
- 现象（修复前）：2k 突发 ≈1.6 ms；20k ≈340–430 ms；40k ≈1.4–1.8 s（约 46k → 22k msgs/s）。
- 修复：`#queue` 用 **头指针 `#head`** 出队，排空后整体清空归零（O(1) 出队）；补 `test/inbox` 的 5k 大队列 FIFO 用例。
- 修复后：同步 20k = **1.79M msgs/s**、async 20k = **1.41M msgs/s**；`--scale=2` 40k 突发吞吐不再随深度减半。

### P2（性能/扩展性）：B04 每次命令整文件重写，B16 命令吞吐随任务数下降

- 位置：`src/config-store/index.js:376`（`writeFileAtomic` 整份 `tasks.json` 重写）。
- 复现：`node bench/bench.mjs --scale=2`，看 B16 create/update 行；scale 2 时 create 232/s、update 91/s（scale 1 为 388/s、180/s）。
- 预期：设计上就是“原子整文件重写 + 单写者队列”，不是正确性 bug；但任务数百~上千后单条写命令成本随任务数线性增长，属于已知扩展性上限。

### P2（契约不一致，文档已允许）：B16 非法表达式抛 `ExpressionError` 而非 `StoreError`

- 位置：`src/lifecycle/commands.js:158-166`（`prepareTaskConfig` 直接 `expressionEngine.compile`，未包 `StoreError`）。
- 复现：`node bench/stress.mjs` 的 C1 统计 `StoreError=54 ExpressionError=7`；例如
  `lifecycle.handleCommand({kind:'task.create', sessionId:'s', spec:{trigger:{type:'event',events:[]}, actions:[{kind:'expression',source:'('}]}})`。
- 预期（本次任务书原文）：随机非法规格“全部以稳定 StoreError code 失败”。
- 实际：`name='ExpressionError'`, `code='parse-error'`, 且**零残留**。设计文档《生命周期设计》§10 明确写“过滤/动作编译失败原样传播（ExpressionError）”，因此这是测试口径与设计的差异；B18 工具层需要同时处理两类错误码。
- 建议：若希望命令层错误码统一，在 B16 的 `prepareTaskConfig` 捕获表达式错误并包成 `StoreError('invalid-input'|'expression-error', {cause})`；否则在工具契约里显式声明两种错误族。

### 说明（非问题）：根事件分发的 `rounds` 比链长多 1

`executeTask({rootEvent})` 第一轮用于把根事件反查成候选任务，链长 K 的任务图 `rounds = K + 1`。B1 已按此断言，避免把正常语义误判为 off-by-one。

## 未覆盖项

- 真实 DSH 宿主：`ctx.logger` callable 形态、`ctx.effect` 卸载、`session/disposed` 清理、真实 `SessionDelivery`（`followup` + `flush`）——这些在 `test/entry/*` 覆盖，本套 bench 不加载宿主。
- B03 security / B13 shell/web 探针：真实子进程、网络、白名单；本套只覆盖 timer/DST/clamp 与 B15/B16 路径。
- B07 pool-store、B17 authorizer、B18 工具 schema：不在本次压测范围。
- 多进程 / 多实例并发写同一 storage root：设计明确不支持。
- 真正跨天（午夜）长跑：B05/B06 的跨天与保留清理由 `test/state-store`、`test/run-store` 覆盖；本套使用固定假时钟。
- GC / 堆精确占用：只报告 RSS，不启用 `--expose-gc`。
