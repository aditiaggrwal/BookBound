import { eq, sql } from 'drizzle-orm'
import { enrichmentJobs, type Database } from '@bookbound/db'
import { resolveMode } from '@bookbound/shared/llm'
import { enrichBook } from './enrichment/enrich'

/** A job left 'running' this long was dropped by a stopped worker or a timed-out function, so it is claimed again. */
const STALE_RUNNING = '10 minutes'

export type ClaimedJob = { id: string; book_id: string; attempts: number }

export type JobOutcome =
  | { kind: 'idle' }
  | { kind: 'done'; bookId: string }
  | { kind: 'rate-limited'; bookId: string; message: string }
  | { kind: 'failed'; bookId: string; message: string; retry: boolean }

export async function claimJob(db: Database): Promise<ClaimedJob | null> {
  const rows = await db.execute<ClaimedJob>(sql`
    UPDATE enrichment_jobs
    SET status = 'running', started_at = now(), attempts = attempts + 1
    WHERE id = (
      SELECT id FROM enrichment_jobs
      WHERE status = 'pending'
        OR (status = 'running' AND started_at < now() - ${STALE_RUNNING}::interval)
      ORDER BY created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id, book_id, attempts
  `)
  return rows[0] ?? null
}

export async function hasPendingJobs(db: Database): Promise<boolean> {
  const rows = await db.execute<{ found: number }>(sql`
    SELECT 1 AS found FROM enrichment_jobs
    WHERE status = 'pending'
      OR (status = 'running' AND started_at < now() - ${STALE_RUNNING}::interval)
    LIMIT 1
  `)
  return rows.length > 0
}

/** Claim the oldest waiting job, tag the book, and record how it went. */
export async function runNextJob(db: Database): Promise<JobOutcome> {
  const job = await claimJob(db)
  if (!job) return { kind: 'idle' }
  try {
    await enrichBook(db, job.book_id)
    await db
      .update(enrichmentJobs)
      .set({ status: 'done', finishedAt: new Date(), error: null })
      .where(eq(enrichmentJobs.id, job.id))
    return { kind: 'done', bookId: job.book_id }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Tagging failed.'
    if (message.includes('returned 429')) {
      await db
        .update(enrichmentJobs)
        .set({ status: 'pending', attempts: 0, error: message, finishedAt: null })
        .where(eq(enrichmentJobs.id, job.id))
      return { kind: 'rate-limited', bookId: job.book_id, message }
    }
    const retry = job.attempts < 3
    await db
      .update(enrichmentJobs)
      .set({
        status: retry ? 'pending' : 'failed',
        error: message,
        finishedAt: retry ? null : new Date(),
      })
      .where(eq(enrichmentJobs.id, job.id))
    return { kind: 'failed', bookId: job.book_id, message, retry }
  }
}

/** Pause between books so the free Gemini tier is not hit too fast. */
export function pauseAfterBook(): number {
  return resolveMode() === 'gemini' ? 2000 : 0
}

/**
 * Work through waiting jobs until none are left, a model rate limit is hit, or the time budget runs out.
 * Serverless hosts call this after a response is sent, since they have no long-running worker.
 */
export async function drainJobs(db: Database, budgetMs: number): Promise<number> {
  const deadline = Date.now() + budgetMs
  let finished = 0
  while (Date.now() < deadline) {
    const outcome = await runNextJob(db)
    if (outcome.kind === 'idle' || outcome.kind === 'rate-limited') break
    if (outcome.kind === 'done') {
      finished += 1
      console.log(`Tagged book ${outcome.bookId}`)
    } else {
      console.error(`Tagging ${outcome.bookId} failed: ${outcome.message}`)
    }
    const pause = pauseAfterBook()
    if (pause > 0) await sleep(pause)
  }
  return finished
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
