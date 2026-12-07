/**
 * B03 web URL 校验与白名单匹配（设计文档 §4.1/§4.2）。
 *
 * 只允许绝对 http(s) URL；拒绝 userinfo、控制字符、空 authority。
 * 白名单按 scheme + host（大小写不敏感）+ 有效端口 + path 边界匹配，query/hash 不参与。
 */

import { SecurityError } from './errors.js';
import { isPublicAddress, normalizeIpLiteral } from './ip.js';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {SecurityError}
 */
function invalidInput(message, options) {
  return new SecurityError('invalid-input', message, options);
}

/**
 * 校验并返回绝对 http(s) URL。
 *
 * @param {unknown} raw
 * @returns {URL}
 */
export function validateUrl(raw) {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw invalidInput('URL 必须是非空字符串');
  }
  if (raw !== raw.trim()) {
    throw invalidInput('URL 不允许首尾空白');
  }
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      throw invalidInput('URL 不允许控制字符');
    }
  }

  // URL 构造器会把 "http:///x" 宽松解释成 "http://x/"；这里显式要求 scheme://authority。
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(raw);
  if (!schemeMatch) {
    throw invalidInput('URL 必须是绝对 URL（scheme://host/...）');
  }
  const authority = raw.slice(schemeMatch[0].length).split(/[/?#]/, 1)[0];
  if (authority === '') {
    throw invalidInput('URL 缺少 host');
  }
  if (authority.includes('@')) {
    throw invalidInput('URL 不允许 userinfo');
  }

  let url;
  try {
    url = new URL(raw);
  } catch (error) {
    throw invalidInput(`URL 解析失败: ${/** @type {Error} */ (error).message}`, { cause: error });
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw invalidInput(`只允许 http/https URL，实际 ${url.protocol}`);
  }
  if (url.username !== '' || url.password !== '') {
    throw invalidInput('URL 不允许 userinfo');
  }
  if (url.hostname === '') {
    throw invalidInput('URL 缺少 host');
  }
  return url;
}

/**
 * 归一化 host：小写、去 IPv6 方括号、去末尾点。
 *
 * @param {string} hostname
 * @returns {string}
 */
export function normalizeHost(hostname) {
  let host = hostname.toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  if (host.endsWith('.')) {
    host = host.slice(0, -1);
  }
  return host;
}

/**
 * 内网主机名黑名单：这些名字语义上指向内网，运行期 `resolveTarget` 在 DNS 之前
 * 就快速拒绝（`src/security/web.js`）。
 *
 * @param {string} host 已归一化的 host
 * @returns {boolean}
 */
function isBlockedHostname(host) {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'home.arpa' ||
    host.endsWith('.home.arpa')
  );
}

/**
 * 静态主机判定（不需要 DNS）：内网主机名 / 非公网 IP 字面量 → 拒绝原因。
 *
 * 运行期 `resolveTarget` 与创建期只读预检 `checkWebUrl`/`validateWebFields`
 * 共用同一判定：这类目标"无论如何都跑不通"，应尽早拒绝（白名单也放行不了）。
 * IP 字面量不接受 fake-ip 例外（fake-ip 只对 DNS 解析结果生效）。
 *
 * @param {string} hostname URL 的 hostname（可含 IPv6 方括号）
 * @returns {string | null} null = 静态层面可访问
 */
export function staticHostBlockReason(hostname) {
  const literal = normalizeIpLiteral(hostname);
  if (literal !== null) {
    return isPublicAddress(literal) ? null : `禁止访问非公网 IP 字面量: ${literal}`;
  }
  const host = normalizeHost(hostname);
  return isBlockedHostname(host) ? `禁止访问内网主机名: ${host}` : null;
}

/**
 * 把白名单字符串编译成可比较的结构（加载/更新时做一次）。
 *
 * @param {unknown} entries
 * @returns {ReadonlyArray<{ scheme: string, host: string, port: string, path: string }>}
 */
export function compileWebWhitelist(entries) {
  if (!Array.isArray(entries)) {
    throw invalidInput('web 白名单必须是数组');
  }
  const compiled = entries.map((entry) => {
    if (typeof entry !== 'string' || entry.length === 0) {
      throw invalidInput('web 白名单项必须是非空字符串');
    }
    const url = validateUrl(entry);
    return Object.freeze({
      scheme: url.protocol,
      host: normalizeHost(url.hostname),
      port: url.port,
      path: url.pathname,
    });
  });
  return Object.freeze(compiled);
}

/**
 * 匹配已编译白名单。
 *
 * - 白名单 path 为 '/'（无 path）→ 命中 host 下所有 path；
 * - 以 '/' 结尾 → 目标 path 以它开头；
 * - 否则 → 相等，或以 `path + '/'` 开头（/v1 不命中 /v10）。
 *
 * @param {URL} url
 * @param {ReadonlyArray<{ scheme: string, host: string, port: string, path: string }>} compiled
 * @returns {boolean}
 */
export function matchesWebWhitelist(url, compiled) {
  if (!Array.isArray(compiled) || compiled.length === 0) {
    return false;
  }
  const scheme = url.protocol;
  const host = normalizeHost(url.hostname);
  const port = url.port;
  const targetPath = url.pathname;

  for (const entry of compiled) {
    if (entry.scheme !== scheme || entry.host !== host || entry.port !== port) {
      continue;
    }
    if (entry.path === '' || entry.path === '/') {
      return true;
    }
    if (entry.path.endsWith('/')) {
      if (targetPath.startsWith(entry.path)) {
        return true;
      }
      continue;
    }
    if (targetPath === entry.path || targetPath.startsWith(`${entry.path}/`)) {
      return true;
    }
  }
  return false;
}
