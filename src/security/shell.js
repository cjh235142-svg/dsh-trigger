/**
 * B03 shell 探针：命令解析（不经过 shell）、token 前缀白名单、bwrap 执行。
 *
 * 设计文档 §3：
 * - 命令字符串由本模块解析成 argv，引号内空格不分割；未加引号的 shell 控制字符直接拒绝；
 * - 白名单项用同一解析器转成 token 数组，匹配规则是"白名单 token 数组是命令 token 数组的前缀"；
 * - 沙箱只读根 + tmpfs /tmp + 独立 pid + die-with-parent，**不隔离网络**；
 * - 超时杀整个进程组，输出按上限截断后继续读到进程结束。
 */

import { SecurityError } from './errors.js';

/** bwrap 内可见的 PATH（也用于宿主侧 bwrap 进程的最小环境）。 */
export const SANDBOX_PATH = '/usr/local/bin:/usr/bin:/bin';
export const SANDBOX_HOME = '/tmp';

const SHELL_CONTROL_CHARS = new Set([';', '&', '|', '>', '<', '`', '$', '(', ')', '{', '}']);

/**
 * @param {string} message
 * @param {{ cause?: unknown }} [options]
 * @returns {SecurityError}
 */
function invalidInput(message, options) {
  return new SecurityError('invalid-input', message, options);
}

/**
 * 把命令字符串解析成 argv。
 *
 * 支持单/双引号（引号内空格、控制字符按字面量保留），不支持转义扩展；
 * 未加引号的 `; & | > < \` $ ( ) { }` 与换行/回车一律 invalid-input。
 *
 * @param {unknown} command
 * @returns {string[]}
 */
export function parseCommand(command) {
  if (typeof command !== 'string' || command.length === 0) {
    throw invalidInput('命令必须是非空字符串');
  }

  /** @type {string[]} */
  const tokens = [];
  let current = '';
  let tokenStarted = false;
  /** @type {'single' | 'double' | null} */
  let quote = null;

  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    const code = command.charCodeAt(index);

    if (code === 0x00) {
      throw invalidInput('命令不允许 NUL 字符');
    }

    if (quote === 'single') {
      if (char === "'") {
        quote = null;
      } else {
        current += char;
        tokenStarted = true;
      }
      continue;
    }
    if (quote === 'double') {
      if (char === '"') {
        quote = null;
      } else {
        current += char;
        tokenStarted = true;
      }
      continue;
    }

    if (char === ' ' || char === '\t') {
      if (tokenStarted) {
        tokens.push(current);
        current = '';
        tokenStarted = false;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char === "'" ? 'single' : 'double';
      tokenStarted = true;
      continue;
    }
    if (SHELL_CONTROL_CHARS.has(char)) {
      throw invalidInput(`shell 探针不支持 shell 语法（发现 ${char}）`);
    }
    if (code < 0x20 || code === 0x7f || char === '\n' || char === '\r') {
      throw invalidInput('shell 探针不支持换行/控制字符');
    }

    current += char;
    tokenStarted = true;
  }

  if (quote !== null) {
    throw invalidInput('命令包含未闭合的引号');
  }
  if (tokenStarted) {
    tokens.push(current);
  }
  if (tokens.length === 0 || tokens[0] === '') {
    throw invalidInput('命令解析后 argv 为空');
  }
  return tokens;
}

/**
 * 白名单项 → token 数组（加载/更新时做一次）。
 *
 * @param {unknown} entries
 * @returns {ReadonlyArray<ReadonlyArray<string>>}
 */
export function parseShellWhitelist(entries) {
  if (!Array.isArray(entries)) {
    throw invalidInput('shell 白名单必须是数组');
  }
  const parsed = entries.map((entry) => {
    if (typeof entry !== 'string' || entry.length === 0) {
      throw invalidInput('shell 白名单项必须是非空字符串');
    }
    return Object.freeze(parseCommand(entry));
  });
  return Object.freeze(parsed);
}

/**
 * 白名单 token 数组是否为命令 token 数组的前缀。
 *
 * @param {readonly string[]} commandTokens
 * @param {ReadonlyArray<readonly string[]>} whitelistTokenLists
 * @returns {boolean}
 */
export function matchCommand(commandTokens, whitelistTokenLists) {
  if (!Array.isArray(commandTokens) || !Array.isArray(whitelistTokenLists)) {
    return false;
  }
  return whitelistTokenLists.some(
    (entry) =>
      Array.isArray(entry) &&
      entry.length > 0 &&
      entry.length <= commandTokens.length &&
      entry.every((token, index) => token === commandTokens[index]),
  );
}

/**
 * 最小子进程环境：只含 PATH/HOME（以及宿主存在时的 LANG）。
 *
 * @param {string | undefined} [lang]
 * @returns {{ PATH: string, HOME: string, LANG?: string }}
 */
export function minimalEnv(lang = process.env.LANG) {
  /** @type {{ PATH: string, HOME: string, LANG?: string }} */
  const env = { PATH: SANDBOX_PATH, HOME: SANDBOX_HOME };
  if (typeof lang === 'string' && lang.length > 0) {
    env.LANG = lang;
  }
  return env;
}

/**
 * bwrap 参数（故意不包含 `--unshare-net`）。
 *
 * @param {{ argv: readonly string[], cwd: string, lang?: string }} options
 * @returns {string[]}
 */
export function buildBwrapArgs({ argv, cwd, lang }) {
  const args = [
    '--ro-bind',
    '/',
    '/',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--tmpfs',
    '/tmp',
    '--unshare-pid',
    '--die-with-parent',
    '--chdir',
    cwd,
    '--setenv',
    'PATH',
    SANDBOX_PATH,
    '--setenv',
    'HOME',
    SANDBOX_HOME,
  ];
  if (typeof lang === 'string' && lang.length > 0) {
    args.push('--setenv', 'LANG', lang);
  }
  args.push('--', ...argv);
  return args;
}

/**
 * 在 bwrap 沙箱里执行 argv。
 *
 * @param {{
 *   spawnImpl: Function,
 *   clock: import('../contracts/index.js').Clock,
 *   argv: readonly string[],
 *   cwd: string,
 *   timeoutMs: number,
 *   maxOutputBytes: number,
 *   lang?: string,
 * }} options
 * @returns {Promise<import('../contracts/index.js').ShellResult>}
 */
export function executeSandboxed(options) {
  const { spawnImpl, clock, argv, cwd, timeoutMs, maxOutputBytes, lang } = options;
  const env = minimalEnv(lang);
  const args = buildBwrapArgs({ argv, cwd, lang });
  const startedAt = clock.now();

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl('bwrap', args, {
        detached: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(
        new SecurityError('spawn', `启动沙箱进程失败: ${/** @type {Error} */ (error).message}`, {
          cause: error,
        }),
      );
      return;
    }

    const outChunks = [];
    const errChunks = [];
    let outBytes = 0;
    let errBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;
    /** @type {unknown} */
    let timer;

    /**
     * @param {unknown[]} chunks
     * @param {unknown} chunk
     * @param {number} bytes
     * @returns {number} 新的累计字节数
     */
    const appendLimited = (chunks, chunk, bytes) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const room = maxOutputBytes - bytes;
      if (room > 0) {
        chunks.push(room >= buffer.length ? buffer : buffer.subarray(0, room));
      }
      const nextBytes = bytes + buffer.length;
      if (nextBytes > maxOutputBytes) {
        truncated = true;
      }
      return nextBytes;
    };

    const cleanup = () => {
      if (timer !== undefined) {
        clock.clearTimeout(timer);
        timer = undefined;
      }
    };

    const finish = (exitCode, signal) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      const code = typeof exitCode === 'number' ? exitCode : null;
      resolve({
        ok: code === 0 && !timedOut,
        exitCode: code,
        signal: typeof signal === 'string' ? signal : null,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        truncated,
        timedOut,
        durationMs: Math.max(0, clock.now() - startedAt),
        sandbox: 'bwrap',
      });
    };

    const fail = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(
        new SecurityError('spawn', `沙箱进程执行失败: ${/** @type {Error} */ (error).message}`, {
          cause: error,
        }),
      );
    };

    const killGroup = () => {
      const pid = child.pid;
      if (typeof pid === 'number' && Number.isInteger(pid) && pid > 0) {
        try {
          process.kill(-pid, 'SIGKILL');
          return;
        } catch {
          // 进程组可能已消失/不是组 leader；退回直接 kill 子进程。
        }
      }
      try {
        child.kill?.('SIGKILL');
      } catch {
        // 已经退出。
      }
    };

    child.stdout?.on('data', (chunk) => {
      if (settled) {
        return;
      }
      outBytes = appendLimited(outChunks, chunk, outBytes);
    });
    child.stderr?.on('data', (chunk) => {
      if (settled) {
        return;
      }
      errBytes = appendLimited(errChunks, chunk, errBytes);
    });
    child.on('error', (error) => {
      if (timedOut) {
        // 超时 kill 之后可能伴随 error；真正的结果由 close 给出。
        return;
      }
      fail(error);
    });
    child.on('close', (code, signal) => {
      finish(code, signal);
    });

    timer = clock.setTimeout(() => {
      if (settled) {
        return;
      }
      timedOut = true;
      killGroup();
    }, timeoutMs);
  });
}
