import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIB = path.join(ROOT, 'lib')
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

const BANNER_META = `/* dsh-skill-review v${PKG.version} | MIT | ${PKG.homepage} */`

fs.rmSync(LIB, { recursive: true, force: true })
fs.mkdirSync(LIB, { recursive: true })

const commonNode = {
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  sourcemap: false,
  logLevel: 'info',
  external: ['node:*', '@deepseek-ai/*'],
  define: {
    __PLUGIN_VERSION__: JSON.stringify(PKG.version),
  },
}

// 1. Host plugin entry
await esbuild.build({
  ...commonNode,
  entryPoints: [path.join(ROOT, 'src/host/index.ts')],
  outfile: path.join(LIB, 'index.js'),
  banner: { js: BANNER_META },
})

// 2. Worker thread decoder (standalone ESM file referenced via import.meta.url)
await esbuild.build({
  ...commonNode,
  entryPoints: [path.join(ROOT, 'src/adapters/dsh/worker-decode.ts')],
  outfile: path.join(LIB, 'worker-decode.js'),
  banner: { js: BANNER_META },
})

// 3. Harness-agnostic Core entry (./core)
await esbuild.build({
  ...commonNode,
  entryPoints: [path.join(ROOT, 'src/core/index.ts')],
  outfile: path.join(LIB, 'core.js'),
  banner: { js: BANNER_META },
})

// 4. Open Skill Telemetry Schema entry (./schema)
await esbuild.build({
  ...commonNode,
  entryPoints: [path.join(ROOT, 'src/schema/telemetry.ts')],
  outfile: path.join(LIB, 'schema.js'),
  banner: { js: BANNER_META },
})

// 5. Standalone CLI (./cli & bin)
await esbuild.build({
  ...commonNode,
  entryPoints: [path.join(ROOT, 'src/cli/index.ts')],
  outfile: path.join(LIB, 'cli.js'),
  banner: { js: `#!/usr/bin/env node\n${BANNER_META}` },
})

// 6. Browser client bundle wrapped for DSH window.__ModuleLoader__
const clientResult = await esbuild.build({
  bundle: true,
  write: false,
  platform: 'browser',
  target: 'es2022',
  format: 'cjs',
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  entryPoints: [path.join(ROOT, 'src/client/index.tsx')],
  external: ['react', '@deepseek-ai/dsh-client-ui-primitives'],
  define: {
    __PLUGIN_VERSION__: JSON.stringify(PKG.version),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  minifySyntax: true,
  logLevel: 'info',
})

const clientBody = clientResult.outputFiles[0].text
const wrappedClient = [
  BANNER_META,
  `window.__ModuleLoader__.load({`,
  `  id: ${JSON.stringify(PKG.name)},`,
  `  factory: (require) => {`,
  `    var module = { exports: {} };`,
  `    var exports = module.exports;`,
  clientBody,
  `    return module.exports;`,
  `  }`,
  `});`,
  ``,
].join('\n')

fs.writeFileSync(path.join(LIB, 'client.js'), wrappedClient, 'utf8')

// 7. Emit TypeScript declarations (.d.ts) for public API surface
const tscJs = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
execFileSync(process.execPath, [tscJs, '-p', path.join(ROOT, 'tsconfig.types.json')], {
  cwd: ROOT,
  stdio: 'inherit',
})

// Rewrite relative `.ts` / `.tsx` specifiers in emitted `.d.ts` files to `.js`
// so external TypeScript consumers never fail with TS5097.
function rewriteDtsSpecifiers(dir) {
  let count = 0
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) {
      count += rewriteDtsSpecifiers(full)
      continue
    }
    if (!ent.name.endsWith('.d.ts')) continue
    const before = fs.readFileSync(full, 'utf8')
    const after = before
      .replace(/(from\s+['"]\.[^'"]+?)\.tsx?(['"])/g, '$1.js$2')
      .replace(/(import\(\s*['"]\.[^'"]+?)\.tsx?(['"]\s*\))/g, '$1.js$2')
    if (after !== before) {
      fs.writeFileSync(full, after, 'utf8')
      count += 1
    }
  }
  return count
}
const rewritten = rewriteDtsSpecifiers(path.join(LIB, 'types'))
console.log(`  normalized .d.ts specifiers in ${rewritten} declaration files`)

const outputs = ['index.js', 'worker-decode.js', 'core.js', 'schema.js', 'cli.js', 'client.js']
for (const file of outputs) {
  const size = fs.statSync(path.join(LIB, file)).size
  console.log(`  built lib/${file} (${(size / 1024).toFixed(1)} KB)`)
}
