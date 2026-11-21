/**
 * B00 JSONL 追加与容错读取。
 *
 * 用于任务状态、执行记录这类“按行追加、允许坏行”的文件。
 */

import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

/**
 * 追加一行 JSON。
 *
 * @param {string} filename
 * @param {unknown} value
 * @param {{ mode?: number, ensureDir?: boolean }} [options]
 * @returns {Promise<void>}
 */
export async function appendJsonLine(filename, value, options = {}) {
  const line = JSON.stringify(value);
  if (typeof line !== 'string') {
    throw new TypeError('appendJsonLine: value is not JSON-serializable');
  }

  if (options.ensureDir !== false) {
    await fs.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
  }

  await fs.appendFile(filename, `${line}\n`, { mode: options.mode ?? 0o600 });
}

/**
 * 逐行读取 JSONL，坏行跳过。
 *
 * @param {string} filename
 * @param {{ maxLineLength?: number, onInvalid?: (info: { lineNumber: number, line: string, reason: string, error?: unknown }) => void }} [options]
 * @returns {AsyncGenerator<unknown>}
 */
export async function* readJsonLines(filename, options = {}) {
  const maxLineLength = options.maxLineLength ?? 1024 * 1024;

  try {
    await fs.stat(filename);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }

  const stream = createReadStream(filename, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });

  let lineNumber = 0;
  try {
    for await (const line of lines) {
      lineNumber += 1;
      if (line.trim() === '') {
        continue;
      }
      if (line.length > maxLineLength) {
        options.onInvalid?.({
          lineNumber,
          line,
          reason: 'line-too-long',
        });
        continue;
      }
      try {
        yield JSON.parse(line);
      } catch (error) {
        options.onInvalid?.({
          lineNumber,
          line,
          reason: 'invalid-json',
          error,
        });
      }
    }
  } finally {
    lines.close();
    stream.destroy();
  }
}
