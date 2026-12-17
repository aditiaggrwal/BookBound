import { createDb } from '@bookbound/db'
import { loadEnv } from '@bookbound/shared/env'

// Puts tagging work back in the queue: every book whose latest job failed, and every book whose latest job
// finished without shared tags (usually because its description was too short at the time).
// Run the worker afterwards to process them. Pass --dry-run to only count.

loadEnv(import.meta.url)

const dryRun = process.argv.includes('--dry-run')
const { client } = createDb()

const latest = client`
  SELECT DISTINCT ON (book_id) id, book_id, status
  FROM enrichment_jobs
  ORDER BY book_id, created_at DESC
`
const targets = await client<{ id: string; reason: string }[]>`
  SELECT j.id, CASE WHEN j.status = 'failed' THEN 'failed' ELSE 'no tags' END AS reason
  FROM (${latest}) j
  WHERE j.status = 'failed'
     OR (j.status = 'done' AND NOT EXISTS (
       SELECT 1 FROM book_tags t WHERE t.book_id = j.book_id AND t.user_id IS NULL
     ))
`
const failed = targets.filter((row) => row.reason === 'failed').length
console.log(`${failed} failed jobs and ${targets.length - failed} finished books without tags`)

if (!dryRun && targets.length > 0) {
  await client`
    UPDATE enrichment_jobs
    SET status = 'pending', attempts = 0, error = NULL, started_at = NULL, finished_at = NULL, created_at = now()
    WHERE id IN ${client(targets.map((row) => row.id))}
  `
  console.log(`Requeued ${targets.length} jobs. Start the worker to tag them.`)
}

await client.end()
