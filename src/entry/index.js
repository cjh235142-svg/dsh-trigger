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

import { createRuntime } from './wire.js';

/** Cordis 插件名。 */
export const name = 'dsh-trigger';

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
  const host = {
    logger: ctx.logger,
    defaultRoot: dshHomePath('storages', 'dsh-trigger'),
    sessions: ctx.sessions,
    agents: ctx.agents,
    createUserMessage,
    defineTool,
    tools: ctx.tools,
    on: (event, handler) => ctx.on(event, handler),
  };

  const runtime = await createRuntime({ host, rawConfig });
  if (!runtime.enabled) {
    return;
  }
  ctx.effect(() => runtime.close());
}
