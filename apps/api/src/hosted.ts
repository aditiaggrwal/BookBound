import { Hono } from 'hono'
import type { MiddlewareHandler } from 'hono'
import { waitUntil } from '@vercel/functions'
import { applyMigrations, createDb, type Database } from '@bookbound/db'
import { drainJobs, hasPendingJobs } from '@bookbound/worker/jobs'
import { createApp } from './app'

// The API as a serverless function. There is no long-running worker here, so books are tagged
// after responses go out (waitUntil keeps the function alive for that), and migrations run on cold start.

/** Time one function spends tagging after a response. Keep it under maxDuration in vercel.json. */
const DRAIN_BUDGET_MS = Number(process.env.ENRICH_BUDGET_MS ?? 40_000)
/** How often one warm function looks for waiting books when nothing else is tagging. */
const DRAIN_CHECK_MS = 10_000

const state: { db: Database | null } = { db: null }
let connecting: Promise<Database> | null = null
let draining = false
let lastCheck = 0

function connect(): Promise<Database> {
  if (state.db) return Promise.resolve(state.db)
  connecting ??= (async () => {
    // Migrations take a lock, so they use the direct connection when the host gives one next to a pooled URL.
    const direct = process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim()
    const migrator = createDb(direct, { max: 1 })
    try {
      const applied = await applyMigrations(migrator.client)
      if (applied.length > 0) console.log(`Applied ${applied.join(', ')}`)
    } finally {
      await migrator.client.end({ timeout: 5 })
    }
    const { db } = createDb(process.env.DATABASE_URL, { max: 3 })
    state.db = db
    return db
  })().finally(() => {
    connecting = null
  })
  return connecting
}

function kickTagging(db: Database) {
  const now = Date.now()
  if (draining || now - lastCheck < DRAIN_CHECK_MS) return
  draining = true
  lastCheck = now
  waitUntil(
    (async () => {
      if (await hasPendingJobs(db)) await drainJobs(db, DRAIN_BUDGET_MS)
    })()
      .catch((error) => console.error('Background tagging stopped.', error))
      .finally(() => {
        draining = false
        lastCheck = Date.now()
      }),
  )
}

const withDb: MiddlewareHandler = async (c, next) => {
  let db: Database
  try {
    db = await connect()
  } catch (error) {
    console.error('Database unavailable.', error)
    if (c.req.path === '/api/health') return c.json({ ok: false }, 503)
    return c.json({ message: 'BookBound could not open its database. Try again in a moment.' }, 503)
  }
  await next()
  kickTagging(db)
}

const app = new Hono()
app.use('/api/*', withDb)

// For a cron job or a manual nudge: tag waiting books now. Vercel Cron sends CRON_SECRET as a bearer token.
app.get('/api/enrichment/run', async (c) => {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret || c.req.header('authorization') !== `Bearer ${secret}`) return c.json({ message: 'Not found.' }, 404)
  const db = state.db ?? (await connect())
  draining = true
  try {
    return c.json({ tagged: await drainJobs(db, DRAIN_BUDGET_MS) })
  } finally {
    draining = false
  }
})

app.route('/', createApp(state))

export default app
