/**
 * Build the browser half of dsh-trigger.
 *
 * The Harness client module system expects a script that registers a CJS
 * closure factory with `window.__ModuleLoader__`; React and the JSX runtime are
 * resolved from the shell's platform module table, everything else is bundled.
 *
 * esbuild is a build-time dependency only and is intentionally NOT in
 * package.json (the Host never needs it at runtime). Resolution order:
 *   1. `import('esbuild')` (a local install, if one exists);
 *   2. `$DSH_TRIGGER_ESBUILD_DIR` (esbuild package dir, or a node_modules dir
 *      that contains `esbuild/`);
 *   3. the archived build tools at the path below (esbuild 0.28.2).
 *
 * The archive fallback is host-specific: this repository was originally built
 * on a machine without a local `node_modules`, so the only esbuild available
 * was the one archived with the old checkout. Keep it as the last resort for
 * reproducibility there, but a portable setup should install esbuild locally
 * (`npm i -D esbuild`) or point `DSH_TRIGGER_ESBUILD_DIR` at it. If none
 * resolve, the script fails with an explicit hint instead of silently emitting
 * an empty/stale bundle.
 */

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ARCHIVE_ESBUILD_DIR =
  '<ESBUILD_DIR>'

/**
 * @param {string} directory
 * @returns {Promise<{ build: Function } | null>}
 */
async function importEsbuildAt(directory) {
  const candidates = [
    join(directory, 'lib', 'main.js'),
    join(directory, 'esbuild', 'lib', 'main.js'),
  ]
  for (const candidate of candidates) {
    try {
      const namespace = await import(pathToFileURL(candidate).href)
      const esbuild = namespace?.build !== undefined ? namespace : namespace?.default
      if (esbuild !== null && typeof esbuild?.build === 'function') return esbuild
    } catch {
      // Try the next candidate / fallback source.
    }
  }
  return null
}

/**
 * @returns {Promise<{ build: Function }>}
 */
async function loadEsbuild() {
  try {
    const namespace = await import('esbuild')
    const esbuild = namespace?.build !== undefined ? namespace : namespace?.default
    if (typeof esbuild?.build === 'function') return esbuild
  } catch {
    // Not installed in this repository; fall through to the archive.
  }

  const override = process.env.DSH_TRIGGER_ESBUILD_DIR
  for (const directory of [override, ARCHIVE_ESBUILD_DIR]) {
    if (typeof directory !== 'string' || directory === '') continue
    const esbuild = await importEsbuildAt(directory)
    if (esbuild !== null) return esbuild
  }

  throw new Error(
    'esbuild is not available for build:client.\n'
    + 'Fix one of:\n'
    + '  - install it locally:            npm i -D esbuild\n'
    + '  - point at an esbuild package:   DSH_TRIGGER_ESBUILD_DIR=/path/to/node_modules/esbuild npm run build:client\n'
    + '  - point at a node_modules dir:   DSH_TRIGGER_ESBUILD_DIR=/path/to/node_modules npm run build:client\n'
    + `  - archived fallback on this host: ${ARCHIVE_ESBUILD_DIR}`,
  )
}

const esbuild = await loadEsbuild()

mkdirSync('lib', { recursive: true })

const banner = [
  "window.__ModuleLoader__.load({ id: 'dsh-trigger', factory: (require) => {",
  'var module = { exports: {} }; var exports = module.exports;',
].join('\n')
const footer = [
  'exports.apply = apply;',
  'exports.inject = inject;',
  'return module.exports; } });',
].join('\n')

await esbuild.build({
  entryPoints: ['src/client/index.jsx'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', 'react-dom'],
  banner: { js: banner },
  footer: { js: footer },
  legalComments: 'none',
  logLevel: 'info',
})
