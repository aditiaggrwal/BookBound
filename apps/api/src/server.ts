import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { applyMigrations, createDb, type Database } from '@bookbound/db'
import { loadEnv } from '@bookbound/shared/env'
import { pauseAfterBook, runNextJob, sleep } from '@bookbound/worker/jobs'
import { createApp } from './app'

// One process for hosts that run a long-lived Node server: serves the built web app from public/,
// the API, and the tagging worker. Run `pnpm build` first, then `pnpm start`.

loadEnv(import.meta.url)

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const webDir = join(root, 'public')
const state: { db: Database | null } = { db: null }
const app = new Hono()

app.route('/', createApp(state))
app.use('/*', serveStatic({ root: webDir }))
app.get('*', async (c) => {
  if (c.req.path.startsWith('/api/')) return c.json({ message: 'Not found.' }, 404)
  try {
    return c.html(await readFile(join(webDir, 'index.html'), 'utf8'))
  } catch {
    return c.text('The web app is not built yet. Run pnpm build first.', 503)
  }
})

const port = Number(process.env.PORT ?? process.env.API_PORT ?? 8787)
serve({ fetch: app.fetch, port }, () => console.log(`BookBound listening on ${port}`))

let stopped = false
process.on('SIGINT', () => {
  stopped = true
  process.exit(0)
})
process.on('SIGTERM', () => {
  stopped = true
  process.exit(0)
})

const db = await connect()
await tagForever(db)

async function connect(): Promise<Database> {
  for (;;) {
    try {
      const direct = process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim()
      const migrator = createDb(direct, { max: 1 })
      try {
        await applyMigrations(migrator.client)
      } finally {
        await migrator.client.end({ timeout: 5 })
      }
      const { db } = createDb()
      state.db = db
      console.log('Connected to Postgres')
      return db
    } catch (error) {
      console.error(`Waiting for Postgres. ${error instanceof Error ? error.message : 'unknown error'}`)
      await sleep(2000)
    }
  }
}

async function tagForever(db: Database) {
  let limitStreak = 0
  while (!stopped) {
    const outcome = await runNextJob(db).catch((error: unknown) => {
      console.error('Tagging loop error.', error)
      return { kind: 'idle' } as const
    })
    if (outcome.kind === 'idle') {
      await sleep(1500)
    } else if (outcome.kind === 'rate-limited') {
      limitStreak += 1
      await sleep(Math.min(limitStreak, 15) * 60_000)
    } else {
      limitStreak = 0
      if (outcome.kind === 'failed') console.error(`Tagging ${outcome.bookId} failed: ${outcome.message}`)
      await sleep(outcome.kind === 'done' ? pauseAfterBook() : 2000)
    }
  }
}
