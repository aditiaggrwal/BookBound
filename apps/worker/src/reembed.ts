import { and, inArray, isNull, ne } from 'drizzle-orm'
import { bookEmbeddings, bookTags, books, createDb } from '@bookbound/db'
import { TAG_AXES, type TagAxis } from '@bookbound/shared'
import { loadEnv } from '@bookbound/shared/env'
import { embeddingMode, embedTexts } from '@bookbound/shared/llm'
import { embeddingTexts } from './enrichment/tags'

// Rebuilds every book's vectors with the configured embedding model, from the tags and description already stored.
// Books whose vectors already come from that model are skipped, so the script can be stopped and run again.

loadEnv(import.meta.url)

const BOOKS_PER_BATCH = 5
// Gemini's free tier counts every text as a request, about 100 a minute; 20 texts every 15 seconds stays under it.
const PAUSE_MS = Number(process.env.EMBED_PAUSE_MS ?? 15_000)

if (embeddingMode() === 'fixture') {
  console.error('No embedding model is configured. Set LLM_PROVIDER to gemini or openai with its key.')
  process.exit(1)
}

const { db, client } = createDb()
const [probe] = await embedTexts(['probe'])
const model = probe!.model
console.log(`Re-embedding with ${model}`)

const stale = await db
  .selectDistinct({ bookId: bookEmbeddings.bookId })
  .from(bookEmbeddings)
  .where(ne(bookEmbeddings.model, model))
const ids = stale.map((row) => row.bookId)
console.log(`${ids.length} books to re-embed`)

let done = 0
for (let start = 0; start < ids.length; start += BOOKS_PER_BATCH) {
  const chunk = ids.slice(start, start + BOOKS_PER_BATCH)
  const [bookRows, tagRows] = await Promise.all([
    db.select({ id: books.id, description: books.description }).from(books).where(inArray(books.id, chunk)),
    db
      .select({ bookId: bookTags.bookId, axis: bookTags.axis, phrase: bookTags.phrase })
      .from(bookTags)
      .where(and(inArray(bookTags.bookId, chunk), isNull(bookTags.userId))),
  ])
  const jobs = bookRows.flatMap((book) => {
    const phrases: Record<TagAxis, string[]> = { atmosphere: [], style: [], idea: [] }
    for (const tag of tagRows) {
      if (tag.bookId === book.id && (TAG_AXES as readonly string[]).includes(tag.axis)) phrases[tag.axis as TagAxis].push(tag.phrase)
    }
    if (TAG_AXES.some((axis) => phrases[axis].length === 0)) return []
    return embeddingTexts(book.description ?? '', phrases).map((input) => ({ bookId: book.id, ...input }))
  })
  if (jobs.length === 0) continue
  const vectors = await embedTexts(jobs.map((job) => job.text))
  await db.transaction(async (tx) => {
    const touched = [...new Set(jobs.map((job) => job.bookId))]
    await tx.delete(bookEmbeddings).where(inArray(bookEmbeddings.bookId, touched))
    await tx.insert(bookEmbeddings).values(
      jobs.map((job, index) => ({
        id: crypto.randomUUID(),
        bookId: job.bookId,
        axis: job.axis,
        embedding: vectors[index]!.vector,
        model: vectors[index]!.model,
      })),
    )
  })
  done += new Set(jobs.map((job) => job.bookId)).size
  console.log(`${done} of ${ids.length}`)
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
}

await client.end()
console.log('Done.')
