import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Bundles the hosted API (apps/api/src/hosted.ts) into one ESM file for the Vercel function in api/index.ts.
// The SQL migrations are inlined, so the function never reads packages/db/sql from disk.

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const esbuild = createRequire(join(root, 'apps/api/package.json'))('esbuild')

const sqlDir = join(root, 'packages/db/sql')
const migrations = readdirSync(sqlDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => ({ name, sql: readFileSync(join(sqlDir, name), 'utf8') }))

await esbuild.build({
  absWorkingDir: root,
  entryPoints: [join(root, 'apps/api/src/hosted.ts')],
  outfile: join(root, 'api/app.bundle.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  logLevel: 'warning',
  define: { __BOOKBOUND_MIGRATIONS__: JSON.stringify(migrations) },
  // Some dependencies are CommonJS and call require() for Node built-ins.
  banner: {
    js: "import { createRequire as __bookboundRequire } from 'node:module'; const require = __bookboundRequire(import.meta.url);",
  },
})

console.log(`bundle-api: wrote api/app.bundle.mjs with ${migrations.length} migrations`)
