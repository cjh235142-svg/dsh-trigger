/**
 * B13 web 探针：配置字段校验（B03 URL 格式校验）与 B03 `fetchUrl` 调用。
 *
 * 轮询、单飞、epoch、条件求值等公共逻辑在 index.js。
 */

import { StoreError } from '../core/errors.js';
import { TriggerCoreError } from '../trigger-core/errors.js';
import { clampWebMaxBytes } from '../security/limits.js';
import { validateUrl } from '../security/url.js';

/** 本探针声明的触发类型。 */
export const WEB_TRIGGER_TYPE = 'web';

/**
 * @param {string} message
 * @param {unknown} [cause]
 * @returns {TriggerCoreError}
 */
function invalidConfig(message, cause) {
  return new TriggerCoreError('invalid-config', message, cause === undefined ? {} : { cause });
}

/**
 * web 专有字段校验（kind/interval/timeout/condition/once/burst 由 index.js 校验）。
 *
 * `maxBytes` 的具体范围交给 B03 clamp，这里只做类型校验。
 *
 * @param {Record<string, unknown>} config
 * @returns {void}
 */
export function validateWebFields(config) {
  if (typeof config.url !== 'string' || config.url.length === 0) {
    throw invalidConfig('web 探针: url 必须是非空字符串');
  }
  let url;
  try {
    url = validateUrl(config.url);
  } catch (error) {
    throw invalidConfig(
      `web 探针: url 校验失败（${/** @type {Error} */ (error).message}）`,
      error,
    );
  }

  // 注意：这里**不**做静态 SSRF 拒绝（内网主机名/非公网 IP 字面量）。validateConfig
  // 在启动恢复（taskStorage.openScope → prepareTaskConfig）也会运行，拒绝会让历史任务
  // 被静默跳过、变得不可管理；创建期的静态 SSRF 由 B16 的可运行性预检
  // （B03 checkWebUrl → blocked-url）负责，运行期 resolveTarget 仍失败关闭。

  if (config.maxBytes !== undefined) {
    try {
      clampWebMaxBytes(config.maxBytes);
    } catch (error) {
      throw invalidConfig(
        `web 探针: maxBytes 非法（${/** @type {Error} */ (error).message}）`,
        error,
      );
    }
  }
}

/**
 * 创建期可运行性预检：URL 不在 web 白名单 → 返回 issue。
 *
 * 只读（B03 `checkWebUrl` 不发起请求）；返回 null = 当前安全策略下能跑。
 * DNS/SSRF 仍由运行期逐跳校验；注入的 B03 没有预检能力时返回 null。
 *
 * @param {{ checkWebUrl?: Function }} security
 * @param {Record<string, unknown>} config
 * @returns {null | { code: string, message: string, suggestion: string }}
 */
export function checkWebRunnable(security, config) {
  if (typeof security?.checkWebUrl !== 'function') {
    return null;
  }
  const result = security.checkWebUrl({ url: config.url });
  if (result?.ok === true) {
    return null;
  }
  return {
    code: typeof result?.code === 'string' ? result.code : 'not-whitelisted',
    message: typeof result?.message === 'string' ? result.message : 'web 探针当前无法运行',
    suggestion: typeof config.url === 'string' ? config.url.trim() : '',
  };
}

/**
 * 发起一次 web 探针。
 *
 * @param {{ fetchUrl: (request: object) => Promise<object> }} security
 * @param {Record<string, unknown>} config
 * @returns {Promise<object>}
 */
export function executeWebProbe(security, config) {
  /** @type {{ url: string, timeoutMs?: number, maxBytes?: number }} */
  const request = { url: /** @type {string} */ (config.url) };
  if (config.timeoutMs !== undefined) {
    request.timeoutMs = /** @type {number} */ (config.timeoutMs);
  }
  if (config.maxBytes !== undefined) {
    request.maxBytes = /** @type {number} */ (config.maxBytes);
  }
  return security.fetchUrl(request);
}
