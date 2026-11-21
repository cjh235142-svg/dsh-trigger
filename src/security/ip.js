/**
 * B03 IP / CIDR 工具（设计文档 §4.3）。
 *
 * 纯函数，不发起 DNS。把地址分类成"公网 / 非公网"，把 CIDR 编译成可比较的字节前缀，
 * 并处理 IPv4-mapped（::ffff:a.b.c.d）与 NAT64（64:ff9b::/96）里的内嵌 IPv4。
 */

import { isIP } from 'node:net';

/**
 * 严格点分十进制 IPv4 → 4 字节；不合法返回 null。
 *
 * @param {string} text
 * @returns {Uint8Array | null}
 */
export function parseIpv4Bytes(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const parts = text.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const bytes = new Uint8Array(4);
  for (let index = 0; index < 4; index += 1) {
    const part = parts[index];
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const value = Number(part);
    if (value > 255) {
      return null;
    }
    bytes[index] = value;
  }
  return bytes;
}

/**
 * IPv6 文本（可含 `%zone` 与末尾内嵌 IPv4）→ 16 字节；不合法返回 null。
 *
 * @param {string} text
 * @returns {Uint8Array | null}
 */
function parseIpv6Bytes(text) {
  let value = text;
  const zoneIndex = value.indexOf('%');
  if (zoneIndex !== -1) {
    value = value.slice(0, zoneIndex);
  }

  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    if (lastColon === -1) {
      return null;
    }
    const ipv4 = parseIpv4Bytes(value.slice(lastColon + 1));
    if (!ipv4) {
      return null;
    }
    const high = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const low = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = value.split('::');
  if (halves.length > 2) {
    return null;
  }

  /** @type {string[]} */
  let groups;
  if (halves.length === 2) {
    const left = halves[0] === '' ? [] : halves[0].split(':');
    const right = halves[1] === '' ? [] : halves[1].split(':');
    const missing = 8 - left.length - right.length;
    if (missing < 1) {
      return null;
    }
    groups = [...left, ...new Array(missing).fill('0'), ...right];
  } else {
    groups = value === '' ? [] : value.split(':');
    if (groups.length !== 8) {
      return null;
    }
  }

  const bytes = new Uint8Array(16);
  for (let index = 0; index < 8; index += 1) {
    const group = groups[index];
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) {
      return null;
    }
    const word = Number.parseInt(group, 16);
    bytes[index * 2] = (word >> 8) & 0xff;
    bytes[index * 2 + 1] = word & 0xff;
  }
  return bytes;
}

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function formatIpv4(bytes) {
  return `${bytes[0]}.${bytes[1]}.${bytes[2]}.${bytes[3]}`;
}

/**
 * 取 IPv6 地址里内嵌的 IPv4：IPv4-mapped、NAT64、以及已废弃的 IPv4-compatible。
 * 后者的字节布局同样是前 12 字节为 0；一并按内嵌 IPv4 判断更安全。
 *
 * @param {Uint8Array} bytes
 * @returns {string | null}
 */
function embeddedIpv4(bytes) {
  const mapped =
    bytes[10] === 0xff &&
    bytes[11] === 0xff &&
    bytes.subarray(0, 10).every((value) => value === 0);
  if (mapped) {
    return formatIpv4(bytes.subarray(12));
  }

  const nat64 =
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes.subarray(4, 12).every((value) => value === 0);
  if (nat64) {
    return formatIpv4(bytes.subarray(12));
  }

  const compatible = bytes.subarray(0, 12).every((value) => value === 0);
  if (compatible) {
    return formatIpv4(bytes.subarray(12));
  }

  return null;
}

/**
 * 解析一个地址字面量（不含 DNS）。
 *
 * @param {string} address
 * @returns {{ family: 4 | 6, bytes: Uint8Array, ipv4: string | null } | null}
 */
export function parseIp(address) {
  if (typeof address !== 'string') {
    return null;
  }
  let text = address.trim();
  if (text.startsWith('[') && text.endsWith(']')) {
    text = text.slice(1, -1);
  }
  const zoneIndex = text.indexOf('%');
  if (zoneIndex !== -1) {
    text = text.slice(0, zoneIndex);
  }
  if (text === '') {
    return null;
  }

  const family = isIP(text);
  if (family === 4) {
    const bytes = parseIpv4Bytes(text);
    return bytes ? { family: 4, bytes, ipv4: formatIpv4(bytes) } : null;
  }
  if (family === 6) {
    const bytes = parseIpv6Bytes(text);
    return bytes ? { family: 6, bytes, ipv4: embeddedIpv4(bytes) } : null;
  }
  return null;
}

/**
 * 解析 `addr/prefix` 形式的 CIDR；不合法返回 null。
 *
 * @param {unknown} text
 * @returns {{ family: 4 | 6, prefix: number, bytes: Uint8Array, text: string } | null}
 */
export function parseCidr(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const value = text.trim();
  const slash = value.indexOf('/');
  if (slash <= 0 || slash !== value.lastIndexOf('/')) {
    return null;
  }
  const prefixText = value.slice(slash + 1);
  if (!/^\d{1,3}$/.test(prefixText)) {
    return null;
  }
  const prefix = Number(prefixText);
  const parsed = parseIp(value.slice(0, slash));
  if (!parsed) {
    return null;
  }
  const bits = parsed.family === 4 ? 32 : 128;
  if (prefix > bits) {
    return null;
  }
  return Object.freeze({
    family: parsed.family,
    prefix,
    bytes: parsed.bytes,
    text: value,
  });
}

/**
 * @param {Uint8Array} bytes
 * @returns {boolean}
 */
function isPublicIpv4(bytes) {
  const a = bytes[0];
  const b = bytes[1];
  const c = bytes[2];
  if (a === 0) return false; // 0.0.0.0/8
  if (a === 10) return false; // 10.0.0.0/8
  if (a === 127) return false; // 127.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT
  if (a === 169 && b === 254) return false; // 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12
  if (a === 192 && b === 168) return false; // 192.168.0.0/16
  if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return false; // 192.0.2.0/24
  if (a === 198 && (b === 18 || b === 19)) return false; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return false; // 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return false; // 203.0.113.0/24
  if (a >= 224) return false; // 224.0.0.0/4 + 240.0.0.0/4
  return true;
}

/**
 * 地址是否公网可访问（非私有/回环/链路本地/组播/保留段）。
 * 无法解析的地址按"非公网"处理（fail closed）。
 *
 * @param {unknown} address
 * @returns {boolean}
 */
export function isPublicAddress(address) {
  const parsed = parseIp(/** @type {string} */ (address));
  if (!parsed) {
    return false;
  }
  if (parsed.ipv4) {
    const bytes = parseIpv4Bytes(parsed.ipv4);
    return bytes ? isPublicIpv4(bytes) : false;
  }
  if (parsed.family === 4) {
    return isPublicIpv4(parsed.bytes);
  }

  const bytes = parsed.bytes;
  // :: 与 ::1（嵌入式 IPv4 分支已覆盖，这里显式保留语义）。
  if (bytes.every((value) => value === 0)) return false;
  if (bytes.subarray(0, 15).every((value) => value === 0) && bytes[15] === 1) return false;
  if ((bytes[0] & 0xfe) === 0xfc) return false; // fc00::/7
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return false; // fe80::/10
  if (bytes[0] === 0xff) return false; // ff00::/8
  if (bytes[0] === 0x20 && bytes[1] === 0x02) return false; // 2002::/16 6to4（内嵌 IPv4，可被用来绕过）
  if (
    bytes[0] === 0x20 &&
    bytes[1] === 0x01 &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x00
  ) {
    return false; // 2001:0::/32 Teredo（隧道内嵌 IPv4）
  }
  return true;
}

/**
 * @param {Uint8Array} bytes
 * @param {Uint8Array} prefixBytes
 * @param {number} prefix
 * @returns {boolean}
 */
function matchesPrefix(bytes, prefixBytes, prefix) {
  const fullBytes = prefix >> 3;
  for (let index = 0; index < fullBytes; index += 1) {
    if (bytes[index] !== prefixBytes[index]) {
      return false;
    }
  }
  const remainder = prefix & 7;
  if (remainder !== 0) {
    const mask = (0xff << (8 - remainder)) & 0xff;
    if ((bytes[fullBytes] & mask) !== (prefixBytes[fullBytes] & mask)) {
      return false;
    }
  }
  return true;
}

/**
 * 地址是否落在任一 fake-ip CIDR 内。
 *
 * @param {unknown} address
 * @param {ReadonlyArray<string | { family: 4 | 6, prefix: number, bytes: Uint8Array }>} cidrs
 * @returns {boolean}
 */
export function isFakeIp(address, cidrs) {
  const parsed = parseIp(/** @type {string} */ (address));
  if (!parsed || !Array.isArray(cidrs)) {
    return false;
  }
  const ipv4Bytes = parsed.ipv4 ? parseIpv4Bytes(parsed.ipv4) : null;

  for (const entry of cidrs) {
    const cidr = typeof entry === 'string' ? parseCidr(entry) : entry;
    if (!cidr || !(cidr.bytes instanceof Uint8Array)) {
      continue;
    }
    if (cidr.family === 4) {
      if (ipv4Bytes && matchesPrefix(ipv4Bytes, cidr.bytes, cidr.prefix)) {
        return true;
      }
    } else if (
      parsed.family === 6 &&
      matchesPrefix(parsed.bytes, cidr.bytes, cidr.prefix)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 主机名是否是 IP 字面量；返回去掉方括号/zone 的文本，否则 null。
 *
 * @param {unknown} host
 * @returns {string | null}
 */
export function normalizeIpLiteral(host) {
  if (typeof host !== 'string') {
    return null;
  }
  let text = host.trim();
  if (text.startsWith('[') && text.endsWith(']')) {
    text = text.slice(1, -1);
  }
  const zoneIndex = text.indexOf('%');
  if (zoneIndex !== -1) {
    text = text.slice(0, zoneIndex);
  }
  if (text === '' || isIP(text) === 0) {
    return null;
  }
  return text;
}
