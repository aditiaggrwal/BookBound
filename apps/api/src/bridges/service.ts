import { and, desc, eq, inArray, isNull, ne, notInArray, sql } from 'drizzle-orm'
import { bookEmbeddings, bookTags, books, bridges, userBooks, users } from '@bookbound/db'
import type { Database } from '@bookbound/db'
import {
  bridgeStatus,
  buildAppeal,
  buildAversion,
  candidateTier,
  commonnessWeight,
  MIN_BOOKS_TO_COMPARE,
  wordRarity,
  type ClosenessScales,
  type WordWeight,
  DEFAULT_SURPRISE,
  editionsOf,
  isPlaceholderPhrase,
  pickBridge,
  type PhraseWeight,
  type Steering,
  type TasteSignal,
  type TurnedDownFor,
  type DismissReason,
  NOT_NOW_DAYS,
  LOW_RATING,
  tasteValue,
  rankCandidates,
  type BridgeBook,
  type BridgeSource,
  type BridgeStatus,
  DEFAULT_BRIDGE_SOURCE,
  isBridgeSource,
  type BridgeVectors,
  type BridgeView,
  type TagAxis,
} from '@bookbound/shared'
import { HttpError } from '../http'
import { explainBridge } from './explain'
import { discoverBooks } from './discover'
import { landsOf, nearestLandsFor, syncLands } from '../atlas/lands'

const CATALOG_CANDIDATES = 60
// Below this many solid matches among known books, a bridge searches Open Library for more.
const MIN_SOLID_CANDIDATES = 3
const ANCHOR_MIN_RATING = 4
// Bridges in these states have done their job; their targets are not offered again.
const SETTLED: BridgeStatus[] = ['saved', 'crossed', 'dismissed']

type LoadedBook = BridgeBook & { description: string | null; landName: string | null }

// Lands are the reader's stored lands, so a book from the wider catalog has none.
async function loadBooks(db: Database, userId: string, ids: string[]): Promise<Map<string, LoadedBook>> {
  const out = new Map<string, LoadedBook>()
  if (ids.length === 0) return out
  const [bookRows, tagRows, vectorRows] = await Promise.all([
    db.select().from(books).where(inArray(books.id, ids)),
    db
      .select()
      .from(bookTags)
      .where(and(inArray(bookTags.bookId, ids), isNull(bookTags.userId))),
    db.select().from(bookEmbeddings).where(inArray(bookEmbeddings.bookId, ids)),
  ])
  const landOf = await landsOf(db, userId, ids)
  const tags = new Map<string, LoadedBook['tags']>()
  for (const tag of tagRows) {
    const list = tags.get(tag.bookId) ?? []
    // Placeholder phrases left by fixture tagging are not real tags, so they are never cited.
    const usable = tag.usable && !isPlaceholderPhrase(tag.phrase)
    list.push({ axis: tag.axis, phrase: tag.phrase, confidence: tag.confidence, evidence: tag.evidence, usable })
    tags.set(tag.bookId, list)
  }
  const vectors = new Map<string, BridgeVectors>()
  const modelOf = new Map<string, string>()
  for (const row of vectorRows) {
    modelOf.set(row.bookId, row.model)
    const entry = vectors.get(row.bookId) ?? {}
    entry[row.axis as TagAxis | 'combined'] = row.embedding
    vectors.set(row.bookId, entry)
  }
  for (const book of bookRows) {
    const bookTagsFor = tags.get(book.id) ?? []
    const land = landOf.get(book.id)
    out.set(book.id, {
      id: book.id,
      title: book.title,
      authors: book.authors,
      coverUrl: book.coverUrl,
      description: book.description,
      thin: book.thin,
      landId: land?.id ?? null,
      landName: land?.name ?? null,
      tags: bookTagsFor,
      vectors: vectors.get(book.id) ?? {},
      vectorModel: modelOf.get(book.id) ?? null,
    })
  }
  return out
}

const WEIGHT_TTL_MS = 10 * 60 * 1000
let weightCache: { at: number; weight: PhraseWeight } | null = null

// Shared tags are weighed by how rare they are across every tagged book, so a phrase on a sixth of the catalog
// does not beat a specific one.
async function phraseWeight(db: Database): Promise<PhraseWeight> {
  if (weightCache && Date.now() - weightCache.at < WEIGHT_TTL_MS) return weightCache.weight
  const rows = await db
    .select({ phrase: bookTags.phrase, books: sql<number>`count(distinct ${bookTags.bookId})::int` })
    .from(bookTags)
    .where(and(isNull(bookTags.userId), eq(bookTags.usable, true)))
    .groupBy(bookTags.phrase)
  const [total] = await db
    .select({ books: sql<number>`count(distinct ${bookTags.bookId})::int` })
    .from(bookTags)
    .where(isNull(bookTags.userId))
  const weight = commonnessWeight(new Map(rows.map((row) => [row.phrase, row.books])), total?.books ?? 0)
  weightCache = { at: Date.now(), weight }
  return weight
}

let wordCache: { at: number; words: WordWeight } | null = null

async function wordWeight(db: Database): Promise<WordWeight> {
  if (wordCache && Date.now() - wordCache.at < WEIGHT_TTL_MS) return wordCache.words
  const rows = await db
    .select({ phrases: sql<string[]>`array_agg(distinct ${bookTags.phrase})` })
    .from(bookTags)
    .where(and(isNull(bookTags.userId), eq(bookTags.usable, true)))
    .groupBy(bookTags.bookId)
  const words = wordRarity(rows.map((row) => row.phrases.filter((phrase) => !isPlaceholderPhrase(phrase))))
  wordCache = { at: Date.now(), words }
  return words
}

const SCALE_SAMPLE = 200
const scaleCache = new Map<string, { at: number; scales: ClosenessScales | undefined }>()

// How alike books usually are, and how alike the closest ones are, for one embedding model. Measured over every
// pair in a fixed sample of the catalog. Undefined while there are too few books to tell.
async function closenessScales(db: Database, model: string | null | undefined): Promise<ClosenessScales | undefined> {
  if (!model) return undefined
  const cached = scaleCache.get(model)
  if (cached && Date.now() - cached.at < WEIGHT_TTL_MS) return cached.scales
  const rows = await db.execute<{ axis: string; usual: number; close: number; books: number }>(sql`
    with sample as (
      select axis, embedding, row_number() over (partition by axis order by md5(book_id)) as n
      from book_embeddings where model = ${model}
    )
    select a.axis,
      percentile_cont(0.5) within group (order by 1 - (a.embedding <=> b.embedding))::float8 as usual,
      percentile_cont(0.999) within group (order by 1 - (a.embedding <=> b.embedding))::float8 as close,
      max(b.n)::int as books
    from sample a join sample b on a.axis = b.axis and a.n < b.n
    where b.n <= ${SCALE_SAMPLE}
    group by a.axis`)
  const measured = rows.filter((row) => row.books >= MIN_BOOKS_TO_COMPARE)
  const scales = measured.length > 0 ? (Object.fromEntries(measured.map((row) => [row.axis, { usual: row.usual, close: row.close }])) as ClosenessScales) : undefined
  scaleCache.set(model, { at: Date.now(), scales })
  return scales
}

function ready(book: LoadedBook | undefined): book is LoadedBook {
  return Boolean(book && !book.thin && book.vectors.combined && book.tags.some((tag) => tag.usable))
}

// For each book, how many other starting books have already led the reader to it. The same book asked about twice
// counts once, so asking again can give the same answer.
async function suggestedFromOthers(db: Database, userId: string, anchorId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ bookId: bridges.targetBookId, times: sql<number>`count(distinct ${bridges.anchorBookId})::int` })
    .from(bridges)
    .where(and(eq(bridges.userId, userId), ne(bridges.anchorBookId, anchorId)))
    .groupBy(bridges.targetBookId)
  return new Map(rows.map((row) => [row.bookId, row.times]))
}

type Taste = { signals: TasteSignal[]; reasons: TurnedDownFor }

// Every book the reader has an opinion on: the ones they rated, and the ones they turned down on a bridge.
export async function readerTaste(db: Database, userId: string): Promise<Taste> {
  const [rated, turnedDown] = await Promise.all([
    db.select({ bookId: userBooks.bookId, rating: userBooks.rating }).from(userBooks).where(and(eq(userBooks.userId, userId), sql`${userBooks.rating} > 0`)),
    turnedDownBooks(db, userId),
  ])
  const reasons: TurnedDownFor = { slow: 0, dark: 0, authors: [] }
  const values = new Map<string, number>()
  for (const entry of rated) values.set(entry.bookId, tasteValue(entry.rating, false) ?? 0)
  for (const row of turnedDown) {
    // Once a book has been read and rated, the rating says more than the bridge did.
    if (values.has(row.bookId)) continue
    const value = tasteValue(null, true, row.reason)
    if (value !== null) values.set(row.bookId, value)
    if (row.reason === 'slow' || row.reason === 'dark') reasons[row.reason] += 1
    if (row.reason === 'author') reasons.authors.push(row.authors)
  }
  if (values.size === 0) return { signals: [], reasons }
  const ratings = new Map(rated.map((entry) => [entry.bookId, entry.rating ?? undefined]))
  const rows = await db
    .select({ id: books.id, authors: books.authors, vector: bookEmbeddings.embedding, model: bookEmbeddings.model })
    .from(books)
    .leftJoin(bookEmbeddings, and(eq(bookEmbeddings.bookId, books.id), eq(bookEmbeddings.axis, 'combined')))
    .where(inArray(books.id, [...values.keys()]))
  const signals = rows.map((row) => ({ value: values.get(row.id) ?? 0, rating: ratings.get(row.id), authors: row.authors, vector: row.vector ?? undefined, vectorModel: row.model }))
  return { signals, reasons }
}

// One row per book: the latest time it was turned down is the one that counts.
async function turnedDownBooks(db: Database, userId: string) {
  return db
    .selectDistinctOn([bridges.targetBookId], { bookId: bridges.targetBookId, reason: bridges.dismissReason, authors: books.authors })
    .from(bridges)
    .innerJoin(books, eq(books.id, bridges.targetBookId))
    .where(and(eq(bridges.userId, userId), eq(bridges.status, 'dismissed')))
    .orderBy(bridges.targetBookId, desc(bridges.updatedAt))
}

// How many books bridges are steering away from, for the reader to see.
export async function bridgeSteering(db: Database, userId: string): Promise<Steering> {
  const [rated, turnedDown] = await Promise.all([
    db.select({ bookId: userBooks.bookId, rating: userBooks.rating }).from(userBooks).where(and(eq(userBooks.userId, userId), sql`${userBooks.rating} > 0`)),
    turnedDownBooks(db, userId),
  ])
  const ratedIds = new Set(rated.map((entry) => entry.bookId))
  return {
    lowRated: rated.filter((entry) => (entry.rating ?? 0) <= LOW_RATING).length,
    turnedDown: turnedDown.filter((row) => row.reason !== 'not-now' && !ratedIds.has(row.bookId)).length,
  }
}

export async function bridgeAnchors(db: Database, userId: string) {
  const rows = await db
    .select({ bookId: userBooks.bookId, rating: userBooks.rating, title: books.title, authors: books.authors, coverUrl: books.coverUrl })
    .from(userBooks)
    .innerJoin(books, eq(books.id, userBooks.bookId))
    .where(and(eq(userBooks.userId, userId), eq(userBooks.shelf, 'read'), sql`${userBooks.rating} >= ${ANCHOR_MIN_RATING}`))
  const loaded = await loadBooks(db, userId, rows.map((row) => row.bookId))
  return rows
    .filter((row) => ready(loaded.get(row.bookId)))
    .map((row) => ({ bookId: row.bookId, title: row.title, authors: row.authors, coverUrl: row.coverUrl, rating: row.rating }))
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title))
}

export type GenerateOptions = {
  // Any book the reader asks about, whatever its shelf or rating. Leave out to start from one they loved.
  anchorBookId?: string
  // Leave out to use the reader's saved choice.
  source?: BridgeSource
  skip?: string[]
  surprise?: number
  status?: 'waiting' | 'viewed'
}

export type GenerateResult = { bridge: BridgeView } | { bridge: null; message: string }

export async function generateBridge(db: Database, userId: string, options: GenerateOptions = {}): Promise<GenerateResult> {
  const surprise = options.surprise ?? DEFAULT_SURPRISE
  // Lands must be current so the familiar-or-strange nudge compares the reader's real lands.
  await syncLands(db, userId)
  const library = await db.select().from(userBooks).where(eq(userBooks.userId, userId))
  const anchors = library.filter((entry) => entry.shelf === 'read' && (entry.rating ?? 0) >= ANCHOR_MIN_RATING)

  const anchorBooks = await loadBooks(db, userId, anchors.map((entry) => entry.bookId))
  let anchorId = options.anchorBookId
  if (!anchorId) {
    const usable = anchors.filter((entry) => ready(anchorBooks.get(entry.bookId)))
    const fives = usable.filter((entry) => (entry.rating ?? 0) >= 5)
    const pool = fives.length > 0 ? fives : usable
    if (pool.length === 0) return { bridge: null, message: 'Rate a book you have read 4 or 5 stars, and a bridge can start from it.' }
    anchorId = pool[Math.floor(Math.random() * pool.length)]!.bookId
  }
  const anchor = anchorBooks.get(anchorId) ?? (await loadBooks(db, userId, [anchorId])).get(anchorId)
  if (!anchor) throw new HttpError('That book could not be found.', 404)
  if (!ready(anchor)) {
    return { bridge: null, message: 'That book is still being tagged, or has too little published text to start a bridge.' }
  }

  const settled = await db
    .select({ targetBookId: bridges.targetBookId })
    .from(bridges)
    .where(
      and(
        eq(bridges.userId, userId),
        inArray(bridges.status, SETTLED),
        // "Not right now" wears off, and the book can be suggested again.
        sql`not (${bridges.status} = 'dismissed' and ${bridges.dismissReason} is not distinct from 'not-now' and ${bridges.updatedAt} < now() - make_interval(days => ${NOT_NOW_DAYS}))`,
      ),
    )
  const exclude = new Set([anchor.id, ...(options.skip ?? []), ...settled.map((row) => row.targetBookId)])
  // Another edition of a book is the same book to a reader, so records are compared by title and author too.
  const named = new Map((await titlesOf(db, [...new Set([...exclude, ...library.map((entry) => entry.bookId)])])).map((book) => [book.id, book]))
  const editions = (ids: Iterable<string>) => editionsOf([...ids].flatMap((id) => named.get(id) ?? []))
  const weight = await phraseWeight(db)
  const measures = { weight, words: await wordWeight(db), scales: await closenessScales(db, anchor.vectorModel) }
  const taste = await readerTaste(db, userId)
  const aversion = buildAversion(taste.signals, taste.reasons, [...anchorBooks.values()])
  const appeal = buildAppeal(taste.signals)
  const suggested = await suggestedFromOthers(db, userId, anchor.id)
  const source = options.source ?? (await bridgeSource(db, userId))

  const fromShelf = () => {
    const shelfExclude = new Set(exclude)
    for (const entry of library) if (entry.shelf !== 'to-read') shelfExclude.add(entry.bookId)
    const shelfIds = library.filter((entry) => entry.shelf === 'to-read' && !shelfExclude.has(entry.bookId)).map((entry) => entry.bookId)
    const taken = editions(shelfExclude)
    return loadBooks(db, userId, shelfIds).then((loaded) => ({
      pool: [...loaded.values()].filter(ready).filter((book) => !taken(book)),
      exclude: shelfExclude,
    }))
  }

  // Books nobody on this account owns: the nearest tagged books in the catalog, topped up from Open Library
  // when too few of them connect.
  const beyondLibrary = async () => {
    const libraryIds = library.map((entry) => entry.bookId)
    const beyond = new Set([...exclude, ...libraryIds])
    const taken = editions(beyond)
    const nearest = await db
      .select({ bookId: bookEmbeddings.bookId })
      .from(bookEmbeddings)
      .where(and(eq(bookEmbeddings.axis, 'combined'), eq(bookEmbeddings.model, anchor.vectorModel ?? ''), libraryIds.length > 0 ? notInArray(bookEmbeddings.bookId, libraryIds) : undefined))
      .orderBy(sql`${bookEmbeddings.embedding} <=> ${JSON.stringify(anchor.vectors.combined)}::vector`)
      .limit(CATALOG_CANDIDATES)
    let pool = [...(await loadBooks(db, userId, nearest.map((row) => row.bookId))).values()].filter(ready).filter((book) => !taken(book))
    const solid = rankCandidates(anchor, pool, { surprise, exclude: beyond, ...measures, aversion, appeal, suggested }).filter((candidate) => candidateTier(candidate) === 0)
    if (source === 'discover' && solid.length < MIN_SOLID_CANDIDATES) {
      const found = await discoverBooks(db, userId, anchor, { weight, exclude: beyond, aversion })
      const fresh = found.ready.filter((id) => !pool.some((book) => book.id === id))
      pool = [...pool, ...[...(await loadBooks(db, userId, fresh)).values()].filter(ready).filter((book) => !taken(book))]
    }
    return { pool, exclude: beyond }
  }

  // Each source falls back on the other, so a reader always gets a bridge when any book connects.
  const order = source === 'shelf' ? [fromShelf, beyondLibrary] : [beyondLibrary, fromShelf]
  // The shelf, when chosen, wins with any link. A looser link to a new book, or a new
  // book like ones the reader disliked, gives way to a better one on the shelf.
  let best: ReturnType<typeof pickBridge> = null
  for (const gather of order) {
    const { pool, exclude: excluded } = await gather()
    if (pool.length === 0) continue
    const pick = pickBridge(anchor, rankCandidates(anchor, pool, { surprise, exclude: excluded, ...measures, aversion, appeal, suggested }), surprise)
    if (pick && (!best || candidateTier(pick) < candidateTier(best))) best = pick
    if (best && (candidateTier(best) === 0 || source === 'shelf')) break
  }
  if (!best) {
    return {
      bridge: null,
      message:
        source === 'shelf'
          ? `No book on your to-read shelf or beyond your library connects to ${anchor.title} yet. Try another anchor.`
          : `No new book connects to ${anchor.title} yet, and nothing on your to-read shelf does either. Try again in a minute, or pick another anchor.`,
    }
  }
  const target = best.book as LoadedBook

  const explanation = await cachedExplanation(db, anchor.id, target.id)
  const written = explanation ?? (await explainBridge({ anchor, target, connections: best.connections, looser: best.looser }))
  const status = options.status ?? 'viewed'
  const now = new Date()
  const values = {
    axis: best.axis,
    phrases: best.connections,
    surprise,
    looser: best.looser,
    explanation: written.text,
    explanationSource: written.source,
    anchorLand: anchor.landName,
    targetLand: target.landName,
    anchorLandId: anchor.landId,
    targetLandId: target.landId,
    updatedAt: now,
  }
  const [row] = await db
    .insert(bridges)
    .values({ id: crypto.randomUUID(), userId, anchorBookId: anchor.id, targetBookId: target.id, status, createdAt: now, ...values })
    .onConflictDoUpdate({
      target: [bridges.userId, bridges.anchorBookId, bridges.targetBookId],
      // A dismissed pair only comes round again once "not right now" has worn off, so it starts afresh.
      set: { ...values, dismissReason: null, status: sql`case when ${bridges.status} in ('waiting', 'viewed', 'dismissed') then ${status} else ${bridges.status} end` },
    })
    .returning()
  if (!row) throw new Error('The bridge was not saved.')
  // Only one bridge waits at a time. Overlapping requests (two tabs, quick clicks) each make one, so the
  // newest wins and the rest move to history.
  if (row.status === 'waiting') {
    await db
      .update(bridges)
      .set({ status: 'viewed', updatedAt: now })
      .where(and(eq(bridges.userId, userId), eq(bridges.status, 'waiting'), ne(bridges.id, row.id)))
  }
  return { bridge: await toView(db, userId, row) }
}

async function titlesOf(db: Database, ids: string[]) {
  if (ids.length === 0) return []
  return db.select({ id: books.id, title: books.title, authors: books.authors }).from(books).where(inArray(books.id, ids))
}

// Whether a bridge leads to its own starting book, or to one the reader already has, in any edition. A book on the
// to-read shelf is a fair place to lead, unless another edition of it has been read or started.
async function leadsNowhereNew(db: Database, userId: string, row: BridgeRow): Promise<boolean> {
  const library = await db
    .select({ id: books.id, title: books.title, authors: books.authors, shelf: userBooks.shelf })
    .from(userBooks)
    .innerJoin(books, eq(books.id, userBooks.bookId))
    .where(eq(userBooks.userId, userId))
  const ends = await titlesOf(db, [row.anchorBookId, row.targetBookId])
  const target = ends.find((book) => book.id === row.targetBookId)
  if (!target) return true
  const onShelf = library.some((book) => book.id === target.id && book.shelf === 'to-read')
  const had = onShelf ? library.filter((book) => book.shelf !== 'to-read') : library
  return editionsOf([...ends.filter((book) => book.id !== target.id), ...had])(target)
}

// Explanations do not mention the reader, so one written by the model for this pair is reused for everyone.
async function cachedExplanation(db: Database, anchorId: string, targetId: string) {
  const [row] = await db
    .select({ text: bridges.explanation })
    .from(bridges)
    .where(and(eq(bridges.anchorBookId, anchorId), eq(bridges.targetBookId, targetId), eq(bridges.explanationSource, 'model')))
    .limit(1)
  return row ? { text: row.text, source: 'model' as const } : null
}

type BridgeRow = typeof bridges.$inferSelect

async function toView(db: Database, userId: string, row: BridgeRow): Promise<BridgeView> {
  const views = await toViews(db, userId, [row])
  const view = views[0]
  if (!view) throw new HttpError('That bridge is gone.', 404)
  return view
}

async function toViews(db: Database, userId: string, rows: BridgeRow[]): Promise<BridgeView[]> {
  const ids = [...new Set(rows.flatMap((row) => [row.anchorBookId, row.targetBookId]))]
  if (ids.length === 0) return []
  const [bookRows, shelfRows] = await Promise.all([
    db.select({ id: books.id, title: books.title, authors: books.authors, coverUrl: books.coverUrl }).from(books).where(inArray(books.id, ids)),
    db
      .select({ bookId: userBooks.bookId, rating: userBooks.rating, shelf: userBooks.shelf, dateRead: userBooks.dateRead })
      .from(userBooks)
      .where(and(eq(userBooks.userId, userId), inArray(userBooks.bookId, ids))),
  ])
  const byId = new Map(bookRows.map((book) => [book.id, book]))
  const shelf = new Map(shelfRows.map((entry) => [entry.bookId, entry]))
  // Lands come from the reader's current map, so renames and rebuilds show up; a book off the map gets the land
  // it leans toward.
  const onMap = await landsOf(db, userId, ids)
  const toward = await nearestLandsFor(db, userId, ids.filter((id) => !onMap.has(id)))
  const landFor = (bookId: string, _stored: string | null) => {
    const own = onMap.get(bookId)
    if (own) return { land: own.name, landId: own.id, toward: false }
    const near = toward.get(bookId)
    if (near) return { land: near.name, landId: near.id, toward: true }
    return { land: null, landId: null, toward: false }
  }
  return rows.flatMap((row) => {
    const anchor = byId.get(row.anchorBookId)
    const target = byId.get(row.targetBookId)
    if (!anchor || !target) return []
    return [
      {
        id: row.id,
        status: bridgeStatus(row.status as BridgeStatus, shelf.get(target.id)?.shelf),
        reason: row.status === 'dismissed' ? row.dismissReason : null,
        axis: row.axis as TagAxis,
        looser: row.looser,
        explanation: row.explanation,
        explanationSource: row.explanationSource as 'model' | 'template',
        connections: row.phrases,
        createdAt: row.createdAt.toISOString(),
        anchor: {
          bookId: anchor.id,
          title: anchor.title,
          authors: anchor.authors,
          coverUrl: anchor.coverUrl,
          ...landFor(anchor.id, row.anchorLand),
          rating: shelf.get(anchor.id)?.rating ?? null,
        },
        target: {
          bookId: target.id,
          title: target.title,
          authors: target.authors,
          coverUrl: target.coverUrl,
          ...landFor(target.id, row.targetLand),
          rating: shelf.get(target.id)?.rating ?? null,
          onShelf: shelf.get(target.id)?.shelf === 'to-read',
          shelf: shelf.get(target.id)?.shelf ?? null,
          dateRead: shelf.get(target.id)?.dateRead ?? null,
        },
      },
    ]
  })
}

async function ownBridge(db: Database, userId: string, id: string): Promise<BridgeRow> {
  const [row] = await db
    .select()
    .from(bridges)
    .where(and(eq(bridges.id, id), eq(bridges.userId, userId)))
    .limit(1)
  if (!row) throw new HttpError('That bridge is not on your map.', 404)
  return row
}

async function setStatus(db: Database, row: BridgeRow, status: BridgeStatus): Promise<BridgeRow> {
  const [updated] = await db.update(bridges).set({ status, updatedAt: new Date() }).where(eq(bridges.id, row.id)).returning()
  return updated ?? row
}

export async function openBridge(db: Database, userId: string, id: string): Promise<BridgeView> {
  let row = await ownBridge(db, userId, id)
  if (row.status === 'waiting') row = await setStatus(db, row, 'viewed')
  return toView(db, userId, row)
}

export async function waitingBridge(db: Database, userId: string): Promise<GenerateResult> {
  const [row] = await db
    .select()
    .from(bridges)
    .where(and(eq(bridges.userId, userId), eq(bridges.status, 'waiting')))
    .orderBy(desc(bridges.createdAt))
    .limit(1)
  if (row) {
    if (!(await leadsNowhereNew(db, userId, row))) return { bridge: await toView(db, userId, row) }
    // The reader has this book by now, or had it all along as another edition.
    await setStatus(db, row, 'viewed')
  }
  return generateBridge(db, userId, { status: 'waiting' })
}

// Sets this bridge aside (it stays in history as viewed) and lines up a different one in its place.
export async function nextBridge(db: Database, userId: string, id: string): Promise<GenerateResult> {
  const row = await ownBridge(db, userId, id)
  if (row.status === 'waiting') await setStatus(db, row, 'viewed')
  const waiting = await db
    .select({ targetBookId: bridges.targetBookId })
    .from(bridges)
    .where(and(eq(bridges.userId, userId), eq(bridges.status, 'viewed')))
    .orderBy(desc(bridges.updatedAt))
    .limit(20)
  return generateBridge(db, userId, { status: 'waiting', skip: waiting.map((item) => item.targetBookId) })
}

export async function saveBridge(db: Database, userId: string, id: string): Promise<BridgeView> {
  let row = await ownBridge(db, userId, id)
  if (row.status === 'crossed') return toView(db, userId, row)
  const [entry] = await db
    .select()
    .from(userBooks)
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, row.targetBookId)))
    .limit(1)
  if (!entry) {
    await db.insert(userBooks).values({
      id: crypto.randomUUID(),
      userId,
      bookId: row.targetBookId,
      shelf: 'to-read',
      rating: null,
      dateRead: null,
      dateAdded: new Date().toISOString().slice(0, 10),
      source: 'app',
      reviewText: null,
    })
  }
  row = await setStatus(db, row, 'saved')
  return toView(db, userId, row)
}

// Turns a bridge down. The reason is optional, and can be added, changed or cleared afterwards.
export async function dismissBridge(db: Database, userId: string, id: string, reason: DismissReason | null = null): Promise<BridgeView> {
  const row = await ownBridge(db, userId, id)
  if (row.status === 'crossed') throw new HttpError('You have already read this one.', 400)
  const [updated] = await db
    .update(bridges)
    .set({ status: 'dismissed', dismissReason: reason, updatedAt: new Date() })
    .where(eq(bridges.id, row.id))
    .returning()
  return toView(db, userId, updated ?? row)
}

// Removes a bridge from the reader's map and history. The book itself stays on their shelf; only the
// waiting bridge can't be removed this way (picking a new one replaces it).
export async function removeBridge(db: Database, userId: string, id: string): Promise<void> {
  const row = await ownBridge(db, userId, id)
  if (row.status === 'waiting') throw new HttpError('Pick a new bridge to replace this one instead.', 400)
  await db.delete(bridges).where(and(eq(bridges.id, row.id), eq(bridges.userId, userId)))
}

export async function listBridges(db: Database, userId: string, anchorBookId?: string): Promise<BridgeView[]> {
  const rows = await db
    .select()
    .from(bridges)
    .where(and(eq(bridges.userId, userId), anchorBookId ? eq(bridges.anchorBookId, anchorBookId) : undefined))
    .orderBy(desc(bridges.updatedAt))
    .limit(200)
  return toViews(db, userId, rows.filter((row) => row.status !== 'waiting'))
}

// Every bridge the reader kept and has not crossed yet, newest first. These are the ones the map holds.
export async function keptBridges(db: Database, userId: string): Promise<BridgeView[]> {
  const rows = await db
    .select()
    .from(bridges)
    .where(and(eq(bridges.userId, userId), eq(bridges.status, 'saved')))
    .orderBy(desc(bridges.updatedAt))
  return (await toViews(db, userId, rows)).filter((bridge) => bridge.status === 'saved')
}

// Where bridges look for the book they lead to: past the reader's library (the default) or their to-read shelf.
export async function bridgeSource(db: Database, userId: string): Promise<BridgeSource> {
  const [row] = await db.select({ settings: users.settings }).from(users).where(eq(users.id, userId)).limit(1)
  const saved = row?.settings?.bridgeSource
  return isBridgeSource(saved) ? saved : DEFAULT_BRIDGE_SOURCE
}

export async function setBridgeSource(db: Database, userId: string, source: BridgeSource): Promise<BridgeSource> {
  await db
    .update(users)
    .set({ settings: sql`coalesce(${users.settings}, '{}'::jsonb) || ${JSON.stringify({ bridgeSource: source })}::jsonb` })
    .where(eq(users.id, userId))
  return source
}
