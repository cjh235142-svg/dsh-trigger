/**
 * B03 web 探针：只 GET、只 http(s)、白名单 + SSRF、连接固定、手动重定向。
 *
 * 设计文档 §4：
 * - 每一跳都重新做 URL 校验、白名单匹配与 DNS/SSRF 检查；
 * - 校验通过后用自定义 lookup 把连接固定到已校验地址（优先 IPv4），避免 DNS rebinding；
 * - 手动跟随最多 3 跳；超时 destroy 请求；响应体超限截断但不算失败。
 */

import net from 'node:net';
import { isIP } from 'node:net';

import { SecurityError } from './errors.js';
import { isFakeIp, isPublicAddress, normalizeIpLiteral } from './ip.js';
import { matchesWebWhitelist, validateUrl } from './url.js';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 3;
const ALLOWED_RESPONSE_HEADERS = new Set([
  'content-type',
  'content-length',
  'location',
  'last-modified',
]);

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {SecurityError}
 */
function blockedUrl(message, options) {
  return new SecurityError('blocked-url', message, options);
}

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {SecurityError}
 */
function httpError(message, options) {
  return new SecurityError('http-error', message, options);
}

function timeoutError() {
  return new SecurityError('timeout', 'web 请求超时');
}

/**
 * @param {string} hostname
 * @returns {string}
 */
function stripBrackets(hostname) {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

/**
 * @param {string} hostname
 * @returns {string}
 */
function normalizeDnsHostname(hostname) {
  let host = hostname.toLowerCase();
  if (host.endsWith('.')) {
    host = host.slice(0, -1);
  }
  return host;
}

/**
 * @param {string} host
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
 * @param {string} hostname
 * @param {Function} dnsImpl
 * @returns {Promise<{ address: string, family: 4 | 6 }[]>}
 */
function lookupAll(hostname, dnsImpl) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, addresses) => {
      if (settled) {
        return;
      }
      settled = true;
      if (error) {
        reject(error);
      } else {
        resolve(addresses);
      }
    };
    try {
      const maybe = dnsImpl(hostname, { all: true, verbatim: true }, (error, addresses) => {
        finish(error, addresses);
      });
      if (maybe && typeof maybe.then === 'function') {
        maybe.then(
          (addresses) => finish(null, addresses),
          (error) => finish(error),
        );
      }
    } catch (error) {
      finish(error);
    }
  }).then(
    (addresses) => {
      if (!Array.isArray(addresses)) {
        throw blockedUrl(`DNS 解析结果非法: ${hostname}`);
      }
      return addresses.map((entry) => {
        const address = typeof entry === 'string' ? entry : entry?.address;
        if (typeof address !== 'string' || address.length === 0) {
          throw blockedUrl(`DNS 解析结果包含非法地址: ${hostname}`);
        }
        const family = isIP(address.split('%')[0]);
        if (family !== 4 && family !== 6) {
          throw blockedUrl(`DNS 解析结果包含非法地址: ${hostname}`);
        }
        return { address, family };
      });
    },
    (error) => {
      if (error instanceof SecurityError) {
        throw error;
      }
      throw blockedUrl(`DNS 解析失败: ${hostname}`, { cause: error });
    },
  );
}

/**
 * 解析并校验目标地址；全部地址必须公网（或全部落在 fake-ip 段）。
 *
 * @param {URL} url
 * @param {Function} dnsImpl
 * @param {ReadonlyArray<{ family: 4 | 6, prefix: number, bytes: Uint8Array }>} fakeCidrs
 * @returns {Promise<{ address: string, family: 4 | 6 }[]>}
 */
async function resolveTarget(url, dnsImpl, fakeCidrs) {
  const literal = normalizeIpLiteral(url.hostname);
  if (literal) {
    // IP 字面量没有"解析结果"，不接受 fake-ip 例外，必须本身是公网地址。
    if (!isPublicAddress(literal)) {
      throw blockedUrl(`禁止访问非公网 IP 字面量: ${literal}`);
    }
    const family = isIP(literal.split('%')[0]);
    return [{ address: literal, family: family === 6 ? 6 : 4 }];
  }

  const host = normalizeDnsHostname(stripBrackets(url.hostname));
  if (isBlockedHostname(host)) {
    throw blockedUrl(`禁止访问内网主机名: ${host}`);
  }

  const addresses = await lookupAll(host, dnsImpl);
  if (addresses.length === 0) {
    throw blockedUrl(`DNS 未解析到任何地址: ${host}`);
  }

  const allFakeIp = addresses.every((entry) => isFakeIp(entry.address, fakeCidrs));
  if (allFakeIp) {
    return addresses;
  }
  if (addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw blockedUrl(`目标解析到非公网地址: ${host}`);
  }
  return addresses;
}

/**
 * @param {Record<string, unknown> | undefined} headers
 * @returns {Record<string, string>}
 */
function filterHeaders(headers) {
  /** @type {Record<string, string>} */
  const filtered = {};
  if (!headers || typeof headers !== 'object') {
    return filtered;
  }
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (!ALLOWED_RESPONSE_HEADERS.has(lower) || value === undefined) {
      continue;
    }
    filtered[lower] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return filtered;
}

/**
 * @param {string} host
 * @returns {boolean}
 */
function isIpLiteral(host) {
  return net.isIP(host) !== 0;
}

/**
 * @param {URL} url
 * @param {{ address: string, family: 4 | 6 }[]} addresses
 */
function buildRequestOptions(url, addresses) {
  const chosen = addresses.find((entry) => entry.family === 4) ?? addresses[0];
  const hostname = normalizeDnsHostname(stripBrackets(url.hostname));

  /**
   * @param {string} requestedHost
   * @param {object | Function} lookupOptions
   * @param {Function} [callback]
   */
  const lookup = (requestedHost, lookupOptions, callback) => {
    let options = lookupOptions;
    let done = callback;
    if (typeof options === 'function') {
      done = /** @type {Function} */ (options);
      options = {};
    }
    if (options && /** @type {{ all?: boolean }} */ (options).all) {
      done(
        null,
        addresses.map((entry) => ({ address: entry.address, family: entry.family })),
      );
      return;
    }
    done(null, chosen.address, chosen.family);
  };

  /** @type {Record<string, unknown>} */
  const requestOptions = {
    protocol: url.protocol,
    hostname,
    path: `${url.pathname}${url.search}`,
    method: 'GET',
    headers: { accept: '*/*' },
    lookup,
  };
  if (url.port !== '') {
    requestOptions.port = url.port;
  }
  if (url.protocol === 'https:' && !isIpLiteral(hostname)) {
    // RFC 6066：SNI 不应是 IP 字面量；IP 直连时交给证书链的主机名校验决定。
    requestOptions.servername = hostname;
  }
  return requestOptions;
}

/**
 * 执行一次 web GET（含重定向、超时、大小限制）。
 *
 * @param {{
 *   url: string,
 *   timeoutMs: number,
 *   maxBytes: number,
 *   snapshot: { webEntries: ReadonlyArray<object>, fakeCidrs: ReadonlyArray<object> },
 *   clock: import('../contracts/index.js').Clock,
 *   dnsImpl: Function,
 *   requestImpl: Function,
 * }} options
 * @returns {Promise<import('../contracts/index.js').WebResult>}
 */
export async function performFetch(options) {
  const { url, timeoutMs, maxBytes, snapshot, clock, dnsImpl, requestImpl } = options;
  const startedAt = clock.now();

  let stopped = false;
  /** @type {any} */
  let currentRequest = null;
  /** @type {Function} */
  let rejectTimeout = () => {};

  const timeoutPromise = new Promise((_, reject) => {
    rejectTimeout = reject;
  });
  const timer = clock.setTimeout(() => {
    if (stopped) {
      return;
    }
    stopped = true;
    const error = timeoutError();
    if (currentRequest) {
      try {
        currentRequest.destroy(error);
      } catch {
        // 已经结束。
      }
    }
    rejectTimeout(error);
  }, timeoutMs);

  /**
   * @param {URL} target
   * @param {{ address: string, family: 4 | 6 }[]} addresses
   * @returns {Promise<{ status: number, headers: Record<string, string>, body: string, truncated: boolean }>}
   */
  function requestOnce(target, addresses) {
    return new Promise((resolve, reject) => {
      if (stopped) {
        reject(timeoutError());
        return;
      }
      let finished = false;
      const succeed = (value) => {
        if (finished) {
          return;
        }
        finished = true;
        resolve(value);
      };
      const fail = (error) => {
        if (finished) {
          return;
        }
        finished = true;
        reject(error);
      };

      let request;
      const onResponse = (response) => {
        const status = typeof response.statusCode === 'number' ? response.statusCode : 0;
        const headers = filterHeaders(response.headers);
        const chunks = [];
        let bytes = 0;
        let truncated = false;
        let done = false;

        const complete = (isTruncated) => {
          if (done) {
            return;
          }
          done = true;
          succeed({
            status,
            headers,
            body: Buffer.concat(chunks).toString('utf8'),
            truncated: isTruncated,
          });
        };

        response.on('data', (chunk) => {
          if (done) {
            return;
          }
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          const room = maxBytes - bytes;
          if (room > 0) {
            chunks.push(room >= buffer.length ? buffer : buffer.subarray(0, room));
          }
          bytes += buffer.length;
          if (bytes > maxBytes) {
            truncated = true;
            complete(true);
            try {
              response.destroy();
            } catch {
              // 已经结束。
            }
          }
        });
        response.on('end', () => {
          complete(truncated);
        });
        response.on('error', (error) => {
          if (done) {
            return;
          }
          done = true;
          fail(stopped ? timeoutError() : httpError('读取响应失败', { cause: error }));
        });
      };

      try {
        request = requestImpl(buildRequestOptions(target, addresses), onResponse);
      } catch (error) {
        fail(httpError('HTTP 请求失败', { cause: error }));
        return;
      }
      currentRequest = request;
      request.on('error', (error) => {
        fail(stopped ? timeoutError() : httpError('HTTP 请求失败', { cause: error }));
      });
      request.end();
    });
  }

  async function execute() {
    let current = validateUrl(url);
    let redirects = 0;

    for (;;) {
      if (stopped) {
        throw timeoutError();
      }
      if (!matchesWebWhitelist(current, snapshot.webEntries)) {
        throw blockedUrl(`URL 不在 web 白名单内: ${current.origin}${current.pathname}`);
      }

      const addresses = await resolveTarget(current, dnsImpl, snapshot.fakeCidrs);
      if (stopped) {
        throw timeoutError();
      }

      const response = await requestOnce(current, addresses);

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.location;
        if (typeof location !== 'string' || location.length === 0) {
          throw httpError('重定向响应缺少 Location');
        }
        if (redirects >= MAX_REDIRECTS) {
          throw httpError('重定向超过 3 跳');
        }
        redirects += 1;
        let nextUrl;
        try {
          nextUrl = new URL(location, current).href;
        } catch (error) {
          throw httpError('重定向 Location 非法', { cause: error });
        }
        try {
          current = validateUrl(nextUrl);
        } catch (error) {
          throw httpError('重定向目标不是合法 http(s) URL', { cause: error });
        }
        continue;
      }

      return {
        ok: response.status >= 200 && response.status < 300,
        status: response.status,
        headers: response.headers,
        body: response.body,
        truncated: response.truncated,
        durationMs: Math.max(0, clock.now() - startedAt),
        finalUrl: current.href,
      };
    }
  }

  const work = execute();
  // 超时先到时 work 可能仍在 DNS 中；给 race 之外的 rejection 一个归属，避免 unhandled。
  work.catch(() => {});

  try {
    return await Promise.race([work, timeoutPromise]);
  } finally {
    clock.clearTimeout(timer);
  }
}
