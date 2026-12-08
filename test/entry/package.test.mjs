/**
 * B19 §9：打包元数据（Host 行可被 Loader 发现）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const PACKAGE_URL = new URL('../../package.json', import.meta.url)
const PATCH_URL = new URL('../../cordis.patch.yml', import.meta.url)

/** @returns {Promise<any>} */
async function readPackage() {
  return JSON.parse(await readFile(PACKAGE_URL, 'utf8'))
}

test('§9: main/exports/dsh.bundle 指向 entry 与 patch', async () => {
  const pkg = await readPackage()
  assert.equal(pkg.main, './src/entry/index.js')
  assert.equal(pkg.exports['.'], './src/entry/index.js')
  assert.equal(pkg.exports['./package.json'], './package.json')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.manifestVersion, 1)
})

test('§9: files 覆盖 src 与 cordis.patch.yml', async () => {
  const pkg = await readPackage()
  assert.ok(pkg.files.includes('src/'))
  assert.ok(pkg.files.includes('cordis.patch.yml'))
})

test('§9: dependencies 只声明 schemastery（宿主包由 profile 提供）', async () => {
  const pkg = await readPackage()
  assert.deepEqual(Object.keys(pkg.dependencies), ['@deepseek-ai/schemastery'])
  assert.equal(pkg.dependencies['@deepseek-ai/schemastery'], '^3.19.0')
})

test('§9: cordis.patch.yml 插入 dsh-trigger-task Host 行', async () => {
  const patch = await readFile(PATCH_URL, 'utf8')
  assert.match(patch, /^-\s*insert:/m)
  assert.match(patch, /id:\s*dsh-trigger-task/)
  assert.match(patch, /name:\s*'dsh-trigger-task'/)
  assert.match(patch, /config:\s*\{\}/)
})

test('§9: npm 发布元数据（名称/公开访问/兼容范围/宿主 peer）', async () => {
  const pkg = await readPackage()
  assert.equal(pkg.name, 'dsh-trigger-task')
  assert.equal(pkg.private, undefined)
  assert.deepEqual(pkg.publishConfig, { access: 'public' })
  assert.equal(pkg.engines.dsh, '>=0.2.2-rc.1 <0.3.0')
  for (const name of [
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-home-paths',
    '@deepseek-ai/dsh-llm',
    '@deepseek-ai/dsh-tools',
    '@deepseek-ai/dsh-typert-protocol',
  ]) {
    assert.ok(pkg.peerDependencies && pkg.peerDependencies[name], name)
  }
})

test('§9: npm scripts 覆盖 entry 测试与语法检查', async () => {
  const pkg = await readPackage()
  assert.match(pkg.scripts.test, /test\/entry\/\*\.test\.mjs/)
  for (const file of ['version', 'config', 'delivery', 'host-bridge', 'wire', 'index']) {
    assert.match(pkg.scripts.check, new RegExp(`src/entry/${file}\\.js`))
  }
})
