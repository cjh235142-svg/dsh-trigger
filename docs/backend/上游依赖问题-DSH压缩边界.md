# 上游依赖问题：上下文压缩区间落在 Turn 中间（输入被 shadow、回复保留）

> 状态：已确认（真实会话日志 + 无头浏览器 DOM）；属 **DSH 宿主的 `dsh-compaction-basic`**，
> 不在本插件代码内。记录在此供上游修复/打补丁评估；本插件侧只做执行记录里的提示词预览缓解（见《分发引擎设计》§10）。

## 1. 现象

会话 `session-0e6a4aa3-…`（触发器代码问题审查）：

1. 2026-11-23T05:15:53Z，dsh-trigger 通过 `agent.followup` 投递一条 `user/message`（`seq 16415`，
   `source.kind='trigger'`，`taskId f36e9b79-…`，`taskName "E2E browser task"`，`triggerType after`，
   `firedAt 1795410639571`）；`turn 175` 正常执行，`seq 16416` 为对应 assistant 回复（耗时 13s）。
2. 3.5 小时后（08:45:55Z，`turn 176` 开始前），宿主自动上下文压缩生成
   `compaction/summary`（`seq 16429`）：`shadowedRange { start: 12435, end: 16415 }`，
   `shadowedSeqs` 1193 条，`shadowedTokenCount 607167`。
3. **区间终点 16415 恰好是这条 user/message**，其后的 assistant 回复 `seq 16416` 不在区间内。
4. Chat 端按 `surfaceOp: { op: 'replace', startSeq: 12435, endSeq: 16415 }` 折叠该区间：
   触发器消息（宿主渲染的 `turn-trigger` 折叠卡片）整条消失，替换为
   `compact · Compacted 1193 history items (~607167 tokens)` 行；assistant 回复与
   `⏱ Trigger · E2E browser task` turn-tail chip 仍保留。
   结果就是用户看到的"只有回复、没有输入"。

浏览器实测（Chromium headless，本地 Web GUI）：

- 会话 Chat 中存在 compaction 行；触发器消息的 DOM 节点不存在；回复 + chip 可见。
- 对照：干净会话里同样投递时，Chat 正常出现 `收到执行请求 / Execution requested` 折叠卡片 + 回复 + chip。
- 本会话还出现两条 `compact · The operation was aborted due to timeout` 失败重试（压缩最终第 3 次才成功）。

## 2. 机制（宿主代码）

`@deepseek-ai/dsh-compaction-basic`（`lib/index.js`）：

```js
function selectCompactableRange(session, measurement, retainTokens) {
  // …保留最近 tail：从末尾向前累计 pricedNodes[index].tokens，达到 retainTokens 即停；
  //   只对 assistant tool-call/result 配对做了平衡保护。
  return { start: surfaceNodes[firstIdx], end: surfaceNodes[keepFromIdx - 1] }
}
```

- 区间终点 = 保留 tail 的前一个 surface 节点；**没有"区间终点不能是 user/message"（不能劈开 Turn）的保护**。
- 只要保留 tail 恰好从某条 assistant 回复开始（本例 tail 只有这一条回复），终点就落在它的 user 消息上。
- 非人类输入（触发器/自动化投递）更容易触发：它通常独占一个短 Turn（1 条 user + 1 条 assistant），
  压缩发生在下一个 Turn 之前时，tail 就是那条回复。
- 人类消息同样会中招：任何"最后一个 Turn 只有 1 条回复"的边界都可能重现。

## 3. 建议修复

在 `selectCompactableRange`（或调用侧）增加 Turn 完整性约束，任选其一：

1. **回退边界**：若 `surfaceNodes[keepFromIdx - 1]` 是 `user/message`（任意 source 非 system/developer），
   把 `keepFromIdx` 再往前退一个节点，并保留配对检查；若退到 `firstIdx` 则放弃本次压缩（返回 null）。
2. **纳入回复**：把 `end` 扩到该 user 消息所在 Turn 的 assistant 回复之后（区间 end 变成 16416），
   保证"输入和输出一起被 shadow"。
3. **按 Turn 选界**：区间起止都对齐 Turn 边界（情形 2 的推广；对 tool 配对保护同样适用）。

验证方式（可加进宿主的压缩回归）：

- 压缩事务提交前断言：`shadowedSeqs` 中若包含 `user/message`，则同一 Turn 的 `assistant/message` 也必须在区间内
  （或区间内不存在孤立的 user/message）。
- Chat 侧冒烟：压缩后不应出现"assistant 回复可见、其 Turn 的输入消息被替换"的渲染组合。

## 4. 影响面

- 所有使用 `dsh-compaction-basic` 的会话（压力压缩 / context-overflow 恢复）；不仅触发器消息。
- UI 只是忠实渲染 `surfaceOp=replace` 的折叠语义，因此用户看到的是"消息丢失"，实际日志完整、
  会话搜索/记录仍可查到。
