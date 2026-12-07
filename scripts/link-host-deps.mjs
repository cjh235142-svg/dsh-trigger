#!/usr/bin/env node
/**
 * 为 link: 安装的插件补宿主依赖软链（dsh 升级/重装后需要重跑）。
 *
 * 背景：本插件以 `link:` 方式装进 web profile，Node ESM 按**真实路径**
 * （仓库目录）解析裸包名，而仓库没有 node_modules，因此 dsh 的
 * `@deepseek-ai/*` 宿主包必须在仓库 node_modules 下可见。
 * 该目录已被 .gitignore 忽略，不进入版本库。
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 入口/运行时实际 import 的宿主包（src/entry/index.js）。 */
const HOST_PACKAGES = Object.freeze([
  'schemastery',
  'dsh-home-paths',
  'dsh-llm',
  'dsh-tools',
  'dsh-typert-protocol',
  'cordis',
])

const pluginRoot = dirname(dirname(fileURLToPath(import.meta.url)))

/** 全局 node_modules 根目录（npm root -g）。 */
function globalRoot() {
  try {
    return execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch (error) {
    throw new Error(`无法定位全局 node_modules（npm root -g 失败）：${error?.message ?? error}`)
  }
}

const hostScope = join(globalRoot(), '@deepseek-ai/dsh/node_modules/@deepseek-ai')
const targetScope = join(pluginRoot, 'node_modules/@deepseek-ai')
mkdirSync(targetScope, { recursive: true })

let linked = 0
for (const name of HOST_PACKAGES) {
  const source = join(hostScope, name)
  const target = join(targetScope, name)
  rmSync(target, { force: true, recursive: true })
  symlinkSync(source, target, 'dir')
  console.log(`linked @deepseek-ai/${name} -> ${source}`)
  linked += 1
}
console.log(`done: ${linked} host packages linked under ${targetScope}`)
