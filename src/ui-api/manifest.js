/**
 * B20 手写 Typert manifest（P2 §6.2 / D-P2-1）。
 *
 * 不用 `./typert` 包导出自动注册：loader 自动注册要求 strict codec（zod）与完整
 * members/types/documentation；手写 manifest 走 `ctx.typert.register(contribution)`，
 * 接受 `src-json` codec，零运行时依赖、可用纯 JS 单测。
 *
 * `model.events` 必须为空：宿主 forwarded-event allowlist 硬编码，插件无法注册自定义
 * forwarded event，变更通知改用 revision 轮询（P2 §1.6 / D-P2-3）。
 */

import {
  REMOTE_NAMESPACE,
  REMOTE_PACKAGE,
  REMOTE_SERVICE_EXPORT,
  SERVICE_MEMBERS,
  buildInvocations,
  srcJsonCodec,
} from './remote-spec.js'

/** 手写 manifest（冻结；registry 只读）。 */
export const TYPERT_MANIFEST = Object.freeze({
  package: REMOTE_PACKAGE,
  face: 'host',
  schemas: Object.freeze([]),
  model: Object.freeze({
    services: Object.freeze([
      Object.freeze({
        key: REMOTE_NAMESPACE,
        exportName: REMOTE_SERVICE_EXPORT,
        description:
          'dsh-trigger-task 的任务/记录/变量/池/安全读写服务（浏览器端通过 ctx.remote.trigger 调用）',
        summary: 'dsh-trigger-task Host Remote（任务管理与汇总看板）',
        tags: Object.freeze([]),
        members: SERVICE_MEMBERS,
      }),
    ]),
    events: Object.freeze([]),
    objects: Object.freeze([]),
  }),
  invocations: Object.freeze(buildInvocations(srcJsonCodec)),
})
