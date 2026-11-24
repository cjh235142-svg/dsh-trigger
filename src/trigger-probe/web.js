/**
 * B13 web 探针：配置字段校验（B03 URL 格式校验）与 B03 `fetchUrl` 调用。
 *
 * 轮询、单飞、epoch、条件求值等公共逻辑在 index.js。
 */

import { StoreError } from '../core/errors.js';
import { TriggerCoreError } from '../trigger-core/errors.js';
import { isFakeIp, isPublicAddress, normalizeIpLiteral } from '../security/ip.js';
import { clampWebMaxBytes } from '../security/limits.js';
import { DEFAULT_FAKE_IP_CIDRS } from '../security/policy.js';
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

  // 创建期快速失败：字面量 IP 指向内网/回环/链路本地时直接拒绝（E2E D-03）。
  // 运行期 fetchUrl 仍会对 DNS 解析结果逐跳做完整的 SSRF 校验（安全边界不变）；
  // fake-ip 代理段（默认 198.18.0.0/15）按策略保留，供 fake-ip 网关使用。
  const literalIp = normalizeIpLiteral(url.hostname);
  if (
    literalIp !== null
    && !isPublicAddress(literalIp)
    && !isFakeIp(literalIp, DEFAULT_FAKE_IP_CIDRS)
  ) {
    throw invalidConfig(`web 探针: 不允许内网/回环字面量地址（${literalIp}）`);
  }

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
