/**
 * dsh-trigger Host 入口（《入口装配设计》§2/§3/§4）。
 *
 * 本文件是仓库唯一 import 宿主包的地方：只负责把 Cordis 服务组装成 wire.js 需要的
 * host 端口，然后交给 `createRuntime`。业务/装配细节都在 wire.js 及其它模块。
 */

import z from '@deepseek-ai/schemastery';
import { dshHomePath } from '@deepseek-ai/dsh-home-paths';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';

import { applyRuntime } from './wire.js';

/** Cordis 插件名。 */
export const name = 'dsh-trigger-task';

/** 缺少任一服务则不挂载（由 Cordis 保证顺序）。 */
export const inject = ['agents', 'sessions', 'tools'];

/** Host 行配置；归一化在 src/entry/config.js。 */
export const Config = z.object({
  enabled: z.boolean().default(true),
  root: z.string().default(''),
  timeZone: z.string().default(''),
  maxRounds: z.number().default(64),
  inboxQueueSize: z.number().default(1000),
  calendarRefresh: z.boolean().default(true),
});

/**
 * 插件挂载：组 host 端口 → createRuntime → 插件卸载时关闭。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {unknown} rawConfig
 * @returns {Promise<void>}
 */
export async function apply(ctx, rawConfig) {
  // 独服务读取：不加入 inject，避免 headless 环境因缺少 typert 而久挂/不挂（P2 §6.5）。
  const typert = typeof ctx.get === 'function' ? ctx.get('typert') : undefined;
  const host = {
    logger: ctx.logger,
    ctx,
    typert: typert
      ? {
          TypertRemoteService,
          RemoteError,
          register: (manifest) => typert.register(manifest),
        }
      : null,
    defaultRoot: dshHomePath('storages', 'dsh-trigger'),
    sessions: ctx.sessions,
    agents: ctx.agents,
    createUserMessage,
    defineTool,
    tools: ctx.tools,
    on: (event, handler) => ctx.on(event, handler),
    emit: (event, payload) => ctx.emit(event, payload),
    provide: typeof ctx.provide === 'function'
      ? (name, value) => ctx.provide(name, value)
      : undefined,
  };

  // ctx.effect 立即执行 body、把返回值当 disposer；把装配放进 applyRuntime 里处理，
  // 避免"effect body 直接调用 close 导致挂载后立刻关闭"以及 await 期间的卸载竞态。
  await applyRuntime(ctx, { host, rawConfig });
}
