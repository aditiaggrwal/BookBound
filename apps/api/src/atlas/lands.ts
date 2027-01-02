import { createHash } from 'node:crypto'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { atlases, bookEmbeddings, bookTags, landBooks, lands, userBooks } from '@bookbound/db'
import type { Database } from '@bookbound/db'
import { buildAtlas, isPlaceholderName, isPlaceholderPhrase, landByWords, landWordProfiles, moodVector, UNKNOWN_NAME, updateAtlas, type Biome, type LandBook, type StoredLand } from '@bookbound/shared'

export type SyncedLand = StoredLand & { readCount: number; unreadCount: number }

export type Atlas = {
  lands: SyncedLand[]
  changes: string[]
  // Books in the library that have no vectors yet, so they are not on any land.
  charting: number
  // Each placed-or-placeable book's mood vector and whether it has been read.
  books: LandBook[]
}

type Library = { books: LandBook[]; model: string | null; charting: number }

const MODEL_COVERAGE = 0.9

// The reader's read and to-read books with the vector they are clustered by. Only one embedding model is used at a
// time: whichever most of the library has, preferring a real model over the local fixture.
async function loadLibrary(db: Database, userId: string): Promise<Library> {
  const shelves = await db
    .select({ bookId: userBooks.bookId, shelf: userBooks.shelf })
    .from(userBooks)
    .where(eq(userBooks.userId, userId))
  const read = new Map<string, boolean>()
  for (const entry of shelves) {
    if (entry.shelf === 'read') read.set(entry.bookId, true)
    else if (entry.shelf === 'to-read' && !read.has(entry.bookId)) read.set(entry.bookId, false)
  }
  const ids = [...read.keys()]
  if (ids.length === 0) return { books: [], model: null, charting: 0 }
  const [vectorRows, tagRows] = await Promise.all([
    db
      .select({ bookId: bookEmbeddings.bookId, axis: bookEmbeddings.axis, model: bookEmbeddings.model, embedding: bookEmbeddings.embedding })
      .from(bookEmbeddings)
      .where(and(inArray(bookEmbeddings.bookId, ids), inArray(bookEmbeddings.axis, ['atmosphere', 'idea']))),
    db
      .select({ bookId: bookTags.bookId, axis: bookTags.axis, phrase: bookTags.phrase, usable: bookTags.usable })
      .from(bookTags)
      .where(and(inArray(bookTags.bookId, ids), isNull(bookTags.userId))),
  ])
  const perModel = new Map<string, Set<string>>()
  for (const row of vectorRows) {
    const set = perModel.get(row.model) ?? new Set()
    set.add(row.bookId)
    perModel.set(row.model, set)
  }
  // A model takes over only once it covers nearly the whole library, so a half-finished re-embed never builds
  // lands from a fraction of the books (stable lands would then keep that shape).
  const widest = Math.max(0, ...[...perModel.values()].map((set) => set.size))
  const model =
    [...perModel.entries()]
      .filter(([, set]) => set.size >= widest * MODEL_COVERAGE)
      .sort((a, b) => Number(a[0] === 'fixture-hash') - Number(b[0] === 'fixture-hash') || b[1].size - a[1].size)[0]?.[0] ?? null
  const vectors = new Map<string, { atmosphere?: number[]; idea?: number[] }>()
  for (const row of vectorRows) {
    if (row.model !== model) continue
    const entry = vectors.get(row.bookId) ?? {}
    entry[row.axis as 'atmosphere' | 'idea'] = row.embedding
    vectors.set(row.bookId, entry)
  }
  const tags = new Map<string, LandBook['tags']>()
  for (const tag of tagRows) {
    const list = tags.get(tag.bookId) ?? []
    list.push({ axis: tag.axis, phrase: tag.phrase, usable: tag.usable })
    tags.set(tag.bookId, list)
  }
  const books: LandBook[] = []
  for (const id of ids) {
    const entry = vectors.get(id)
    const vector = moodVector(entry?.atmosphere, entry?.idea)
    if (!vector) continue
    books.push({ id, read: read.get(id)!, vector, tags: tags.get(id) ?? [] })
  }
  return { books, model, charting: ids.length - books.length }
}

function signatureOf(library: Library): string {
  const hash = createHash('sha1')
  hash.update(library.model ?? '')
  for (const book of [...library.books].sort((a, b) => a.id.localeCompare(b.id))) hash.update(`|${book.id}:${book.read ? 1 : 0}`)
  return hash.digest('hex')
}

async function loadStored(db: Pick<Database, 'select'>, userId: string): Promise<StoredLand[]> {
  const [landRows, memberRows] = await Promise.all([
    db.select().from(lands).where(eq(lands.userId, userId)),
    db.select({ landId: landBooks.landId, bookId: landBooks.bookId }).from(landBooks).where(eq(landBooks.userId, userId)),
  ])
  const members = new Map<string, string[]>()
  for (const row of memberRows) {
    const list = members.get(row.landId) ?? []
    list.push(row.bookId)
    members.set(row.landId, list)
  }
  return landRows
    .map((land) => ({
      id: land.id,
      kind: land.kind === 'unknown' ? ('unknown' as const) : ('land' as const),
      name: land.name,
      biome: land.biome as Biome,
      x: land.x,
      y: land.y,
      nameOverridden: land.nameOverridden,
      positionOverridden: land.positionOverridden,
      bookIds: (members.get(land.id) ?? []).sort(),
      namedBookIds: land.namedBookIds,
    }))
    .sort((a, b) => Number(a.kind === 'unknown') - Number(b.kind === 'unknown') || b.bookIds.length - a.bookIds.length || a.id.localeCompare(b.id))
}

function withCounts(stored: StoredLand[], library: Library): SyncedLand[] {
  const read = new Map(library.books.map((book) => [book.id, book.read]))
  return stored.map((land) => ({
    ...land,
    readCount: land.bookIds.filter((id) => read.get(id) === true).length,
    unreadCount: land.bookIds.filter((id) => read.get(id) === false).length,
  }))
}

// Maps saved by an older version are brought up to date even when the library has not changed: a land still
// carrying a placeholder name ("Land 9") is renamed, and several Unknown groups become the one Unknown.
function outdated(stored: StoredLand[]): boolean {
  return stored.some((land) => (land.kind === 'unknown' ? land.name !== UNKNOWN_NAME : !land.nameOverridden && isPlaceholderName(land.name)))
}

// Brings the reader's stored lands up to date with their library and returns them.
// Nothing is recomputed when the library and its vectors are unchanged since the last sync.
export async function syncLands(db: Database, userId: string): Promise<Atlas> {
  const library = await loadLibrary(db, userId)
  const signature = signatureOf(library)
  const [current] = await db.select().from(atlases).where(eq(atlases.userId, userId))
  if (current?.signature === signature) {
    const stored = await loadStored(db, userId)
    if (!outdated(stored)) return { lands: withCounts(stored, library), changes: current.changes, charting: library.charting, books: library.books }
  }
  return db.transaction(async (tx) => {
    // One sync per reader at a time; a second caller waits, then finds the work done.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`atlas:${userId}`}))`)
    const [again] = await tx.select().from(atlases).where(eq(atlases.userId, userId))
    if (again?.signature === signature && !outdated(await loadStored(tx, userId))) {
      return { lands: withCounts(await loadStored(tx, userId), library), changes: again.changes, charting: library.charting, books: library.books }
    }
    const stored = await loadStored(tx, userId)
    const fresh = stored.length === 0 || !again || again.embeddingModel !== (library.model ?? '')
    const plan = fresh ? buildAtlas(library.books) : updateAtlas(stored, library.books)

    const keep = new Set<string>()
    const saved: StoredLand[] = []
    for (const land of plan.lands) {
      const values = {
        kind: land.kind,
        name: land.name,
        biome: land.biome,
        x: land.x,
        y: land.y,
        nameOverridden: land.nameOverridden,
        positionOverridden: land.positionOverridden,
        namedBookIds: land.namedBookIds,
      }
      let id = fresh ? null : land.id
      if (id && stored.some((old) => old.id === id)) {
        await tx.update(lands).set({ ...values, updatedAt: new Date() }).where(eq(lands.id, id))
      } else {
        id = crypto.randomUUID()
        await tx.insert(lands).values({ id, userId, ...values })
      }
      keep.add(id)
      saved.push({ id, ...values, bookIds: land.bookIds.slice().sort() })
    }
    await tx.delete(landBooks).where(eq(landBooks.userId, userId))
    const gone = stored.filter((land) => !keep.has(land.id)).map((land) => land.id)
    if (gone.length > 0) await tx.delete(lands).where(inArray(lands.id, gone))
    const memberRows = saved.flatMap((land) => land.bookIds.map((bookId) => ({ userId, bookId, landId: land.id })))
    for (let start = 0; start < memberRows.length; start += 1000) await tx.insert(landBooks).values(memberRows.slice(start, start + 1000))

    // A first map has no history to report; a rebuilt one (new embedding model) says so instead of listing every land.
    const changes = fresh
      ? stored.length > 0
        ? ['Your map was redrawn from fresh tagging, so lands may have new names and places.']
        : []
      : plan.changes.length > 0
        ? plan.changes
        : (again?.changes ?? [])
    await tx
      .insert(atlases)
      .values({ userId, signature, embeddingModel: library.model ?? '', changes })
      .onConflictDoUpdate({
        target: atlases.userId,
        set: { signature, embeddingModel: library.model ?? '', changes, updatedAt: new Date() },
      })
    return { lands: withCounts(saved, library), changes, charting: library.charting, books: library.books }
  })
}

// The land each of these books sits on for this reader, if any.
export async function landsOf(db: Database, userId: string, bookIds: string[]): Promise<Map<string, { id: string; name: string }>> {
  if (bookIds.length === 0) return new Map()
  const rows = await db
    .select({ bookId: landBooks.bookId, id: lands.id, name: lands.name })
    .from(landBooks)
    .innerJoin(lands, eq(lands.id, landBooks.landId))
    .where(and(eq(landBooks.userId, userId), inArray(landBooks.bookId, bookIds)))
  return new Map(rows.map((row) => [row.bookId, { id: row.id, name: row.name }]))
}

// For books not on any of the reader's lands: the land most of their nearest neighbours sit on, by atmosphere
// vector within the same embedding model. A book with no comparable vectors (mid re-embed, or untagged
// neighbours) is placed by its mood words instead, so every bridge has a land at both ends.
export async function nearestLandsFor(db: Database, userId: string, bookIds: string[]): Promise<Map<string, { id: string; name: string }>> {
  const out = new Map<string, { id: string; name: string }>()
  if (bookIds.length === 0) return out
  const targets = await db
    .select({ bookId: bookEmbeddings.bookId, model: bookEmbeddings.model, embedding: bookEmbeddings.embedding })
    .from(bookEmbeddings)
    .where(and(inArray(bookEmbeddings.bookId, bookIds), eq(bookEmbeddings.axis, 'atmosphere')))
  for (const target of targets) {
    const rows = await db
      .select({ id: lands.id, name: lands.name })
      .from(landBooks)
      .innerJoin(lands, eq(lands.id, landBooks.landId))
      .innerJoin(
        bookEmbeddings,
        and(eq(bookEmbeddings.bookId, landBooks.bookId), eq(bookEmbeddings.axis, 'atmosphere'), eq(bookEmbeddings.model, target.model)),
      )
      .where(and(eq(landBooks.userId, userId), eq(lands.kind, 'land')))
      .orderBy(sql`${bookEmbeddings.embedding} <=> ${JSON.stringify(target.embedding)}::vector`)
      .limit(7)
    const votes = new Map<string, { land: { id: string; name: string }; count: number }>()
    for (const row of rows) {
      const vote = votes.get(row.id) ?? { land: row, count: 0 }
      vote.count += 1
      votes.set(row.id, vote)
    }
    const best = [...votes.values()].sort((a, b) => b.count - a.count)[0]
    if (best) out.set(target.bookId, best.land)
  }

  const unplaced = bookIds.filter((id) => !out.has(id))
  if (unplaced.length === 0) return out
  const members = await db
    .select({ bookId: landBooks.bookId, landId: lands.id, name: lands.name })
    .from(landBooks)
    .innerJoin(lands, eq(lands.id, landBooks.landId))
    .where(and(eq(landBooks.userId, userId), eq(lands.kind, 'land')))
  if (members.length === 0) return out
  const tagRows = await db
    .select({ bookId: bookTags.bookId, axis: bookTags.axis, phrase: bookTags.phrase, usable: bookTags.usable })
    .from(bookTags)
    .where(
      and(
        inArray(bookTags.bookId, [...new Set([...members.map((row) => row.bookId), ...unplaced])]),
        isNull(bookTags.userId),
        inArray(bookTags.axis, ['atmosphere', 'idea']),
      ),
    )
  const tagsOf = new Map<string, LandBook['tags']>()
  for (const tag of tagRows) {
    if (!tag.usable || isPlaceholderPhrase(tag.phrase)) continue
    const list = tagsOf.get(tag.bookId) ?? []
    list.push({ axis: tag.axis, phrase: tag.phrase, usable: true })
    tagsOf.set(tag.bookId, list)
  }
  const asBook = (id: string): LandBook => ({ id, read: true, vector: [], tags: tagsOf.get(id) ?? [] })
  const landNames = new Map(members.map((row) => [row.landId, row.name]))
  const groups = [...landNames.keys()].map((id) => ({ id, books: members.filter((row) => row.landId === id).map((row) => asBook(row.bookId)) }))
  const profiles = landWordProfiles(groups, members.map((row) => asBook(row.bookId)))
  for (const id of unplaced) {
    const landId = landByWords(asBook(id), profiles)
    if (landId) out.set(id, { id: landId, name: landNames.get(landId)! })
  }
  return out
}
