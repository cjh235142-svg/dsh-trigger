# dsh-trigger 文档索引

`dsh-trigger` 是 DeepSeek Harness 的会话级任务式触发器插件（Cordis Host 插件）。文档按**后端**与**前端**分离：

## 后端（`backend/`）

需求、架构与各模块设计（B00–B22：core/contracts、表达式、定时器、安全、存储、inbox、key-store、任务模型、触发器、动作执行、分发、生命周期、授权、工具、入口）。

- 总纲：`backend/trigger插件需求与架构设计.md`
- 实现顺序与进度：`backend/实现顺序.md`（§7 模块进度、§8 运行验证与压测、§9 前端阶段入口）
- 跨模块契约：`backend/` 下各《…设计》文档；接口以 `src/contracts/index.js` 为准
- P1（前端阶段的 Host 基础）：`backend/P1-宿主查询与事件详细设计.md`
- P2（B20 Host Remote）：`backend/P2-B20-Remote详细设计.md`
- 上游依赖问题记录：`backend/上游依赖问题-DSH压缩边界.md`（宿主 compaction 区间劈开 Turn；非本插件代码）

阅读顺序（新同学/新会话）：总纲 → 实现顺序 §1–§5 → 生命周期/工具层/入口装配 → 其余模块。

## 前端（`frontend/`）

B20 Remote + Web 客户端框架、页面拆分、槽位、接口接入点与批次。

- 前后端接口契约（P3–P8 唯一依据）：`frontend/前后端接口契约.md`
- 框架与决策：`frontend/前端设计.md`
- 批次、进度与恢复入口：`frontend/前端实现顺序.md`
- 各批详细设计：`frontend/P3-客户端骨架与看板-详细设计.md` → `P4-任务模块详细设计.md` → `P5-记录模块详细设计.md` → `P6-变量池安全模块详细设计.md` → `P7-入口装饰与设置页详细设计.md` → `P8-收尾与验收详细设计.md`
- 验收：`frontend/P8-收尾与验收详细设计.md` §5（回归/构建 SHA/冒烟/人工待验收清单）；可重复冒烟 `node scripts/smoke-browser.mjs`（需归档 jsdom/React/esbuild，缺失时 SKIP）
- P9（全局/会话分离重构，已实现）：`frontend/P9-全局与会话分离重构详细设计.md`（**上下文恢复先读 §14 当前实现清单**；与 P3–P8 冲突处以 P9 为准）

## 使用文档（`usage/`）

面向使用者/agent 的操作手册（怎么用、坑在哪）：

- 索引与 10 分钟上手（用户视角）：`usage/README.md`
- 常见场景教程（照着配）：`usage/scenarios.md`
- 术语表（人话版）：`usage/glossary.md`
- 触发器类型：`usage/triggers.md`
- 过滤表达式与动作表达式：`usage/expressions.md`
- 作用域与变量（含会话级变量）：`usage/scopes-variables.md`
- 探针与安全（shell/web、白名单、SSRF、创建期预检）：`usage/probes-security.md`
- 内容池、执行记录与 Web 界面：`usage/pools-records-ui.md`
- 9 个工具速查：`usage/tools-reference.md`

## 版本兼容性

- `COMPATIBILITY.md`：插件版本 ↔ DSH 版本兼容矩阵、升级/复验步骤、alpha 版本检查结果。

## 约定

- 文档与代码行为必须一致；实现偏差写回对应设计文档（"偏差记录"小节）。
- 代码注释用《文档名.md》引用文档；文件名不含路径，移动目录不影响引用。
- 需求/架构类决策先进文档，再进代码；测试锁定局部边界。
