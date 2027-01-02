import { eq, sql } from 'drizzle-orm'
import { books, createDb, enrichmentJobs, userBooks } from '@bookbound/db'
import { buildAversion, chooseStock, lovedSubjects, type BookCandidate } from '@bookbound/shared'
import { searchOpenLibrary } from '@bookbound/shared/catalog'
import { loadEnv } from '@bookbound/shared/env'
import { resolveMode } from '@bookbound/shared/llm'
import { enrichBook } from '@bookbound/worker/enrich'
import { readerTaste } from './bridges/service'
import { upsertBook } from './import/service'

// Finds and tags well-read new books on the subjects of the books a reader loved, so bridges have more to choose
// from without a live search. Each book takes one tagging request and four embeddings from the daily allowance
// (1,000 embeddings on Gemini's free tier). Stops at a rate limit that waiting does not clear; running it again
// carries on with books not yet in the catalog.
//
// pnpm db:stock [--limit 100] [--dry-run]

loadEnv(import.meta.url)

const args = process.argv.slice(2)
const limit = Number(args[args.indexOf('--limit') + 1]) || 100
const dryRun = args.includes('--dry-run')
const SUBJECTS = 90
const PER_SUBJECT = 100
// About 15 books a minute keeps under 100 embeddings a minute.
const PAUSE_MS = Number(process.env.STOCK_PAUSE_MS ?? 4_000)

if (!dryRun && resolveMode() === 'fixture') {
  console.error('No model is configured. Set LLM_PROVIDER with its key.')
  process.exit(1)
}

const { db, client } = createDb()
// The account with the most ratings has the most to go by.
const [reader] = await db
  .select({ userId: userBooks.userId, rated: sql<number>`count(*)::int` })
  .from(userBooks)
  .where(sql`${userBooks.rating} > 0`)
  .groupBy(userBooks.userId)
  .orderBy(sql`count(*) desc`, userBooks.userId)
  .limit(1)
if (!reader) {
  console.log('No rated books yet, so there is nothing to go by.')
  process.exit(0)
}

const library = await db
  .select({ title: books.title, authors: books.authors, openLibraryKey: books.openLibraryKey, subjects: books.subjects, year: books.year, rating: userBooks.rating })
  .from(userBooks)
  .innerJoin(books, eq(books.id, userBooks.bookId))
  .where(eq(userBooks.userId, reader.userId))
const rated = library.filter((book) => (book.rating ?? 0) > 0).map((book) => ({ subjects: book.subjects, year: book.year, loved: (book.rating ?? 0) >= 4 }))
const subjects = lovedSubjects(rated, SUBJECTS)
console.log(`${subjects.length} subjects from ${reader.rated} ratings`)

const found: { subject: string; books: BookCandidate[] }[] = []
for (let start = 0; start < subjects.length; start += 4) {
  found.push(
    ...(await Promise.all(
      subjects.slice(start, start + 4).map(async (subject) => {
        const hits = await searchOpenLibrary({ subject, language: 'eng', sort: 'readinglog', limit: PER_SUBJECT }).catch(() => [])
        return { subject, books: hits.filter((book) => book.language === 'eng') }
      }),
    )),
  )
}
const catalog = await db.select({ title: books.title, authors: books.authors, openLibraryKey: books.openLibraryKey }).from(books)
const taste = await readerTaste(db, reader.userId)
const chosen = chooseStock(found, {
  rated,
  // Books already in the catalog are tagged or queued, whoever added them.
  owned: [...library, ...catalog],
  limit,
  aversion: buildAversion(taste.signals, taste.reasons),
})
console.log(`${chosen.length} new books chosen from ${found.reduce((sum, item) => sum + item.books.length, 0)} results`)
if (dryRun) {
  for (const book of chosen) console.log(`${book.title} / ${book.authors[0]} (${book.readers} readers, ${book.ratingAverage?.toFixed(1) ?? 'unrated'})`)
  await client.end()
  process.exit(0)
}

let tagged = 0
for (const [index, candidate] of chosen.entries()) {
  const bookId = await upsertBook(db, candidate)
  const jobId = crypto.randomUUID()
  await db.insert(enrichmentJobs).values({ id: jobId, bookId, status: 'running', attempts: 1, startedAt: new Date() })
  try {
    if ((await enrichBook(db, bookId)) === 'tagged') tagged += 1
    await db.update(enrichmentJobs).set({ status: 'done', finishedAt: new Date() }).where(eq(enrichmentJobs.id, jobId))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Tagging failed.'
    await db.update(enrichmentJobs).set({ status: 'failed', finishedAt: new Date(), error: message }).where(eq(enrichmentJobs.id, jobId))
    console.error(`${candidate.title} failed: ${message.slice(0, 200)}`)
    if (message.includes('429')) {
      console.error('The daily allowance looks used up. Run this again tomorrow to carry on.')
      break
    }
  }
  if ((index + 1) % 10 === 0) console.log(`${index + 1} of ${chosen.length}, ${tagged} tagged`)
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
}
console.log(`Done: ${tagged} new books tagged.`)
await client.end()
