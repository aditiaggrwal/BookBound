import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import { bookTags, books, enrichmentJobs, userBooks } from '@bookbound/db'
import type { Database } from '@bookbound/db'
import {
  discoveryQueries,
  parseTagSubjects,
  rankDiscoveries,
  usableTags,
  type Aversion,
  type BridgeBook,
  type DiscoveryHit,
  type PhraseWeight,
} from '@bookbound/shared'
import { searchOpenLibrary } from '@bookbound/shared/catalog'
import { completeJson, resolveMode } from '@bookbound/shared/llm'
import { enrichBook } from '@bookbound/worker/enrich'
import { extractJson } from '@bookbound/worker/tags'
import { upsertBook } from '../import/service'
import { withDeadline } from './deadline'

const SEARCH_LIMIT = 20
const SHORTLIST = 12
// Tagging costs a model call and an embedding each, so only the few most promising finds are tagged per search.
const TAG_PER_SEARCH = 3
// The whole search, tagging included, keeps to this. Tagging that is not done by then joins the next bridge.
const DISCOVERY_BUDGET_MS = 10_000
const SUBJECTS_BUDGET_MS = 4_000
const SEARCH_BUDGET_MS = 4_000
const STRONGEST_TAGS = 6

export const SUBJECTS_PROMPT = `You help BookBound search the Open Library catalog for books that feel like one a reader loved.
You are given that book's strongest tags: how it feels (atmosphere), how it is written (style) and what it is about (idea).
Return JSON only: {"subjects":["", ""]}
subjects: 3 or 4 Open Library subject headings, 1 to 3 words each, such as "Magic realism", "Gothic fiction", "Grief", "Circus", "Islands".
Pick headings that other books with the same atmosphere and ideas would be filed under, not headings for this book's plot details.
Never name a book, a series or an author. Avoid headings so broad that most novels carry them, such as "Fiction" or "Literature".`

const SUBJECTS_SCHEMA = {
  type: 'object',
  properties: { subjects: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4 } },
  required: ['subjects'],
}

type Anchor = BridgeBook & { description: string | null }

// The anchor's most telling tags: confident, and rare across the catalog. Atmosphere and idea lead, since
// they say most about what a reader came for.
export function strongestTags(anchor: Pick<BridgeBook, 'tags'>, weight: PhraseWeight, count = STRONGEST_TAGS) {
  const order = { atmosphere: 0, idea: 1, style: 2 } as Record<string, number>
  return usableTags(anchor)
    .map((tag) => ({ tag, strength: tag.confidence * weight(tag.phrase) }))
    .sort((a, b) => b.strength - a.strength || (order[a.tag.axis] ?? 3) - (order[b.tag.axis] ?? 3))
    .slice(0, count)
    .map((entry) => entry.tag)
}

const subjectCache = new Map<string, string[]>()

// Asks the model which Open Library subject headings the anchor's strongest tags point to. Without a model,
// or if it is slow, the search uses the anchor's own subject headings alone.
async function tagSubjects(anchor: Anchor, weight: PhraseWeight): Promise<string[]> {
  if (resolveMode() === 'fixture') return []
  const cached = subjectCache.get(anchor.id)
  if (cached) return cached
  const tags = strongestTags(anchor, weight)
  if (tags.length === 0) return []
  const user = `Title: ${anchor.title}\nAuthors: ${anchor.authors.join(', ')}\nStrongest tags:\n${tags.map((tag) => `- ${tag.axis}: ${tag.phrase}`).join('\n')}`
  const ask = completeJson(SUBJECTS_PROMPT, user, { schema: SUBJECTS_SCHEMA, timeoutMs: SUBJECTS_BUDGET_MS })
    .then((text) => parseTagSubjects(extractJson(text)))
    .catch((error: unknown) => {
      console.error(`Subject headings for ${anchor.id} failed: ${error instanceof Error ? error.message : error}`)
      return [] as string[]
    })
  const subjects = await withDeadline(ask, SUBJECTS_BUDGET_MS, [])
  if (subjects.length > 0) {
    if (subjectCache.size > 500) subjectCache.delete(subjectCache.keys().next().value ?? '')
    subjectCache.set(anchor.id, subjects)
  }
  return subjects
}

const tagging = new Map<string, Promise<'tagged' | 'skipped' | 'failed'>>()

// Tags one found book now, outside the worker's queue. The job row is marked running so the worker leaves it
// alone, and done (or failed) afterwards so it is never tagged twice.
function tagNow(db: Database, bookId: string): Promise<'tagged' | 'skipped' | 'failed'> {
  const running = tagging.get(bookId)
  if (running) return running
  const work = (async () => {
    const jobId = crypto.randomUUID()
    await db.insert(enrichmentJobs).values({ id: jobId, bookId, status: 'running', attempts: 1, startedAt: new Date() })
    try {
      const outcome = await enrichBook(db, bookId)
      await db.update(enrichmentJobs).set({ status: 'done', finishedAt: new Date(), error: null }).where(eq(enrichmentJobs.id, jobId))
      return outcome
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Tagging failed.'
      console.error(`Tagging found book ${bookId} failed: ${message}`)
      await db.update(enrichmentJobs).set({ status: 'failed', finishedAt: new Date(), error: message }).where(eq(enrichmentJobs.id, jobId))
      return 'failed' as const
    }
  })().finally(() => tagging.delete(bookId))
  tagging.set(bookId, work)
  return work
}

async function bookState(db: Database, bookId: string): Promise<'tagged' | 'queued' | 'new'> {
  const [tag] = await db.select({ id: bookTags.id }).from(bookTags).where(and(eq(bookTags.bookId, bookId), isNull(bookTags.userId))).limit(1)
  if (tag) return 'tagged'
  const [job] = await db.select({ id: enrichmentJobs.id }).from(enrichmentJobs).where(and(eq(enrichmentJobs.bookId, bookId), ne(enrichmentJobs.status, 'failed'))).limit(1)
  return job ? 'queued' : 'new'
}

export type Discovery = { ready: string[]; searched: number; tagging: number }

// Looks past the reader's library: searches Open Library by subject headings drawn from the anchor's strongest
// tags (and the anchor's own headings), keeps books the reader does not own, and tags the most promising few so
// the bridge engine can rank them like any other book. Returns the ids that are tagged and ready now. Tagging
// that outlasts the time budget carries on, and those books join the pool for the next bridge.
export async function discoverBooks(
  db: Database,
  userId: string,
  anchor: Anchor,
  options: { weight: PhraseWeight; exclude: Set<string>; aversion?: Aversion; budgetMs?: number },
): Promise<Discovery> {
  const deadline = Date.now() + (options.budgetMs ?? DISCOVERY_BUDGET_MS)
  const [anchorRow] = await db.select({ subjects: books.subjects, language: books.language }).from(books).where(eq(books.id, anchor.id)).limit(1)
  const subjects = await tagSubjects(anchor, options.weight)
  const queries = discoveryQueries(subjects, anchorRow?.subjects ?? [])
  if (queries.length === 0) return { ready: [], searched: 0, tagging: 0 }

  // A slow or failed search is left out, and the rest still count.
  const results = await Promise.all(
    queries.map((query) => withDeadline(searchOpenLibrary({ subject: query.subject, limit: SEARCH_LIMIT }).catch(() => []), SEARCH_BUDGET_MS, [])),
  )
  const hits: DiscoveryHit[] = queries.flatMap((query, index) => (results[index] ?? []).map((candidate, rank) => ({ candidate, query, rank })))
  const owned = await db
    .select({ id: books.id, title: books.title, authors: books.authors, openLibraryKey: books.openLibraryKey })
    .from(userBooks)
    .innerJoin(books, eq(books.id, userBooks.bookId))
    .where(eq(userBooks.userId, userId))
  const ownedIds = new Set(owned.map((book) => book.id))
  const shortlist = rankDiscoveries(hits, {
    anchor: { title: anchor.title, authors: anchor.authors, subjects: anchorRow?.subjects ?? [], language: anchorRow?.language ?? null },
    owned,
    limit: SHORTLIST,
    aversion: options.aversion,
  })

  // Some finds are in the catalog already (another reader's book, or found for an earlier bridge).
  const keys = shortlist.map((item) => item.candidate.openLibraryKey).filter((key): key is string => Boolean(key))
  const known = keys.length > 0 ? await db.select({ id: books.id, key: books.openLibraryKey, thin: books.thin }).from(books).where(inArray(books.openLibraryKey, keys)) : []
  const knownIds = known.map((row) => row.id)
  const [taggedRows, jobRows] = knownIds.length > 0
    ? await Promise.all([
        db.selectDistinct({ bookId: bookTags.bookId }).from(bookTags).where(and(inArray(bookTags.bookId, knownIds), isNull(bookTags.userId))),
        db.selectDistinct({ bookId: enrichmentJobs.bookId }).from(enrichmentJobs).where(and(inArray(enrichmentJobs.bookId, knownIds), ne(enrichmentJobs.status, 'failed'))),
      ])
    : [[], []]
  const tagged = new Set(taggedRows.map((row) => row.bookId))
  const queued = new Set(jobRows.map((row) => row.bookId))
  const byKey = new Map(known.map((row) => [row.key, row]))

  const ready: string[] = []
  const toTag: string[] = []
  for (const item of shortlist) {
    const row = item.candidate.openLibraryKey ? byKey.get(item.candidate.openLibraryKey) : undefined
    if (row) {
      if (row.thin || ownedIds.has(row.id) || options.exclude.has(row.id)) continue
      if (tagged.has(row.id)) ready.push(row.id)
      else if (!queued.has(row.id) && toTag.length < TAG_PER_SEARCH) toTag.push(row.id)
      continue
    }
    if (toTag.length >= TAG_PER_SEARCH) continue
    const id = await upsertBook(db, { ...item.candidate, source: 'open-library' })
    // An ISBN can match another edition already in the catalog, even one the reader owns.
    if (ownedIds.has(id) || options.exclude.has(id) || ready.includes(id) || toTag.includes(id)) continue
    const state = await bookState(db, id)
    if (state === 'tagged') ready.push(id)
    else if (state === 'new') toTag.push(id)
  }

  // Each book has until the same deadline, so one slow book does not hold back the ones that are done.
  const left = Math.max(0, deadline - Date.now())
  const outcomes = await Promise.all(toTag.map((id) => withDeadline(tagNow(db, id), left, 'late' as const)))
  toTag.forEach((id, index) => {
    if (outcomes[index] === 'tagged') ready.push(id)
  })
  console.log(
    `Discovery for ${anchor.title}: ${queries.map((query) => query.subject).join(', ')}; ${hits.length} results, ${shortlist.length} shortlisted, ${toTag.length} tagging, ${ready.length} ready`,
  )
  return { ready, searched: queries.length, tagging: toTag.length }
}
