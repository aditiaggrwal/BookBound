import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Runs the single-process production server (web app, API and tagging worker). Build first with `pnpm build`.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const result = spawnSync(join(root, 'apps/api/node_modules/.bin/tsx'), ['src/server.ts'], {
  cwd: join(root, 'apps/api'),
  stdio: 'inherit',
})
process.exit(result.status ?? 1)
