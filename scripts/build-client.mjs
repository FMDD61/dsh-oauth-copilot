/** Bundle the browser plugin as a dsh lazy-CJS factory using esbuild. */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const outfile = resolve(root, 'lib/client.js')

const result = await build({
  absWorkingDir: root,
  entryPoints: ['src/client/index.ts'],
  outfile,
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  charset: 'utf8',
  minify: false,
  sourcemap: false,
  metafile: true,
  external: [
    'react',
    'react/jsx-runtime',
    'react-dom',
    '@deepseek-ai/dsh-client-ui-primitives/client',
  ],
})

const bundle = result.outputFiles.find(file => file.path === outfile)
if (bundle === undefined) throw new Error('client bundle was not emitted')
const imports = result.metafile.outputs[Object.keys(result.metafile.outputs)[0]]?.imports ?? []
const allowed = new Set(['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives/client'])
for (const item of imports) {
  if (item.external === true && !allowed.has(item.path)) {
    throw new Error(`client bundle has an unapproved runtime import: ${item.path}`)
  }
}
for (const forbidden of [
  'node:', 'process.env', 'dangerouslySetInnerHTML', 'localStorage', 'sessionStorage', 'document.cookie',
  'access_token', 'refresh_token', '@deepseek-ai/dsh-credentials',
]) {
  if (bundle.text.includes(forbidden)) {
    throw new Error(`client bundle contains forbidden content: ${forbidden}`)
  }
}

const wrapped = [
  'window.__ModuleLoader__.load({',
  `  id: ${JSON.stringify(pkg.name)},`,
  '  factory: (require) => {',
  '    var module = { exports: {} };',
  '    var exports = module.exports;',
  bundle.text.split('\n').map(line => `    ${line}`).join('\n'),
  '    return module.exports;',
  '  },',
  '  meta: () => ({}),',
  '});',
  '',
].join('\n')
await mkdir(dirname(outfile), { recursive: true })
await writeFile(outfile, wrapped, 'utf8')
console.log(`built ${outfile} (${Buffer.byteLength(wrapped)} bytes)`)
