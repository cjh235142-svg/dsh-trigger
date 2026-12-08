/**
 * B13 shell 探针：配置字段校验（B03 纯解析）与 B03 `runShell` 调用。
 *
 * 只负责"怎么校验 shell 字段 / 怎么发起一次 shell 探针"；
 * 轮询、单飞、epoch、条件求值等公共逻辑在 index.js。
 */

import { StoreError } from '../core/errors.js';
import { TriggerCoreError } from '../trigger-core/errors.js';
import { parseCommand } from '../security/shell.js';

/** 本探针声明的触发类型。 */
export const SHELL_TRIGGER_TYPE = 'shell';

/**
 * @param {string} message
 * @param {unknown} [cause]
 * @returns {TriggerCoreError}
 */
function invalidConfig(message, cause) {
  return new TriggerCoreError('invalid-config', message, cause === undefined ? {} : { cause });
}

/**
 * shell 专有字段校验（kind/interval/timeout/condition/once/burst 由 index.js 校验）。
 *
 * @param {Record<string, unknown>} config
 * @param {{ platform?: string }} [options] 仅供测试注入平台
 * @returns {void}
 */
export function validateShellFields(config, options = {}) {
  const platform = options.platform ?? process.platform;
  if (platform === 'win32') {
    throw invalidConfig('Windows 不支持 shell 探针（没有 bwrap 沙箱，无法隔离执行），请改用 web 探针');
  }
  if (typeof config.command !== 'string' || config.command.length === 0) {
    throw invalidConfig('shell 探针: command 必须是非空字符串');
  }
  try {
    parseCommand(config.command);
  } catch (error) {
    throw invalidConfig(
      `shell 探针: command 解析失败（${/** @type {Error} */ (error).message}）`,
      error,
    );
  }

  if (config.cwd !== undefined) {
    if (typeof config.cwd !== 'string' || config.cwd.length === 0) {
      throw invalidConfig('shell 探针: cwd 必须是非空字符串');
    }
    if (!config.cwd.startsWith('/')) {
      throw invalidConfig('shell 探针: cwd 必须是绝对路径');
    }
    // 与 B03 一致：沙箱把 /tmp 挂成空 tmpfs，宿主 /tmp 下的目录在沙箱内不可见。
    if (config.cwd === '/tmp' || config.cwd.startsWith('/tmp/')) {
      throw invalidConfig('shell 探针: cwd 不能在 /tmp 下');
    }
  }
}

/**
 * 创建期可运行性预检：命令不在 shell 白名单 / 沙箱不可用 → 返回 issue。
 *
 * 只读（B03 `checkShellCommand` 不执行命令）；返回 null = 当前安全策略下能跑。
 * 注入的 B03 没有预检能力（旧替身/单测桩）时返回 null，交给运行期失败关闭。
 *
 * @param {{ checkShellCommand?: Function }} security
 * @param {Record<string, unknown>} config
 * @returns {null | { code: string, message: string, suggestion: string }}
 */
export function checkShellRunnable(security, config) {
  if (typeof security?.checkShellCommand !== 'function') {
    return null;
  }
  const result = security.checkShellCommand({ command: config.command });
  if (result?.ok === true) {
    return null;
  }
  return {
    code: typeof result?.code === 'string' ? result.code : 'not-whitelisted',
    message: typeof result?.message === 'string' ? result.message : 'shell 探针当前无法运行',
    suggestion: typeof config.command === 'string' ? config.command.trim() : '',
    sandboxUnavailable: result?.sandboxUnavailable === true,
  };
}

/**
 * 发起一次 shell 探针。
 *
 * 可选字段只在配置里出现时才放进 request，避免把 undefined 传给 B03。
 *
 * @param {{ runShell: (request: object) => Promise<object> }} security
 * @param {Record<string, unknown>} config
 * @returns {Promise<object>}
 */
export function executeShellProbe(security, config) {
  /** @type {{ command: string, cwd?: string, timeoutMs?: number }} */
  const request = { command: /** @type {string} */ (config.command) };
  if (config.cwd !== undefined) {
    request.cwd = /** @type {string} */ (config.cwd);
  }
  if (config.timeoutMs !== undefined) {
    request.timeoutMs = /** @type {number} */ (config.timeoutMs);
  }
  return security.runShell(request);
}
