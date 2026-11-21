/**
 * `time.*` 快照：实现已下沉到 B00 `core/snapshot.js`（B14/B13 共用，避免 B13 依赖 B14）。
 *
 * 这里保留导出以兼容既有 import 路径（B14 executor / 测试）。
 */

export { TIME_SNAPSHOT_FIELDS, resolveTimeSnapshot } from '../core/snapshot.js';
