import { sql } from 'drizzle-orm'
import { createDb } from '@bookbound/db'
import { loadEnv } from '@bookbound/shared/env'
import { embeddingMode, resolveMode } from '@bookbound/shared/llm'
import { pauseAfterBook, runNextJob, sleep } from './jobs'

loadEnv(import.meta.url)

let stopped = false
process.on('SIGINT', () => {
  stopped = true
})
process.on('SIGTERM', () => {
  stopped = true
})

console.log(`Enrichment worker starting in ${resolveMode()} mode`)
if (resolveMode() === 'gemini') console.log(`Tagging with ${process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite'}`)
if (embeddingMode() === 'fixture' && resolveMode() !== 'fixture') {
  console.log('Embeddings are using the local fixture because no embedding key is set.')
}

const connection = await waitForDb()
let limitStreak = 0

while (!stopped) {
  const outcome = await runNextJob(connection.db)
  if (outcome.kind === 'idle') {
    await sleep(1500)
    continue
  }
  if (outcome.kind === 'rate-limited') {
    limitStreak += 1
    const pause = Math.min(limitStreak, 15) * 60_000
    console.error(`Gemini rate limit reached. Pausing ${Math.round(pause / 1000)}s before the next book.`)
    await sleep(pause)
    continue
  }
  limitStreak = 0
  if (outcome.kind === 'done') {
    console.log(`Tagged book ${outcome.bookId}`)
    const pause = pauseAfterBook()
    if (pause > 0) await sleep(pause)
  } else {
    console.error(`Tagging ${outcome.bookId} failed: ${outcome.message}`)
    await sleep(outcome.retry ? 2000 : 500)
  }
}

await connection.client.end()

async function waitForDb() {
  for (;;) {
    let conn: ReturnType<typeof createDb> | null = null
    try {
      conn = createDb()
      await conn.db.execute(sql`select 1`)
      console.log('Worker connected to Postgres')
      return conn
    } catch (error) {
      if (conn) await conn.client.end({ timeout: 1 }).catch(() => undefined)
      const message = error instanceof Error ? error.message : 'unknown error'
      console.error(`Waiting for Postgres. ${message}`)
      await sleep(2000)
    }
  }
}
