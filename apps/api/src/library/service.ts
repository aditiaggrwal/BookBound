import { and, eq, inArray, isNull } from 'drizzle-orm'
import { bookTags, books, enqueueEnrichment, landBooks, userBooks } from '@bookbound/db'
import type { Database } from '@bookbound/db'
import { coerceCandidate, datesProblem, isPlaceholderPhrase, isRating, isShelf, parseLibraryPatch, type ExportBook, type Shelf } from '@bookbound/shared'
import { HttpError } from '../http'
import { upsertBook } from '../import/service'

const today = () => new Date().toISOString().slice(0, 10)

async function ownEntry(db: Database, userId: string, userBookId: string) {
  const [entry] = await db
    .select()
    .from(userBooks)
    .where(and(eq(userBooks.id, userBookId), eq(userBooks.userId, userId)))
    .limit(1)
  if (!entry) throw new HttpError('That book is not in your library.', 404)
  return entry
}

/** Changes the shelf, rating or dates of one book in the reader's library. */
export async function updateLibraryBook(db: Database, userId: string, userBookId: string, body: unknown) {
  const parsed = parseLibraryPatch(body)
  if (!parsed.ok) throw new HttpError(parsed.message, 400)
  const { patch } = parsed
  const entry = await ownEntry(db, userId, userBookId)
  const next = {
    shelf: patch.shelf ?? entry.shelf,
    rating: patch.rating === undefined ? entry.rating : patch.rating,
    dateStarted: patch.dateStarted === undefined ? entry.dateStarted : patch.dateStarted,
    dateRead: patch.dateRead === undefined ? entry.dateRead : patch.dateRead,
  }
  const problem = datesProblem(next.dateStarted, next.dateRead)
  if (problem) throw new HttpError(problem, 400)
  await db
    .update(userBooks)
    .set({ ...next, ratingChangedInApp: patch.rating !== undefined ? true : entry.ratingChangedInApp })
    .where(eq(userBooks.id, entry.id))
  return { userBookId: entry.id, ...next }
}

/**
 * Records that the reader has read a book, with a rating and a finish date when they give them. The book can be one
 * that was only suggested to them, so it joins their library if it is not there yet. Fields left out stay as they are.
 */
export async function markBookRead(db: Database, userId: string, bookId: string, body: unknown) {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const parsed = parseLibraryPatch({
    shelf: 'read',
    ...('rating' in input ? { rating: input.rating } : {}),
    ...('dateRead' in input ? { dateRead: input.dateRead } : {}),
  })
  if (!parsed.ok) throw new HttpError(parsed.message, 400)
  const { rating, dateRead } = parsed.patch
  const [book] = await db.select({ id: books.id }).from(books).where(eq(books.id, bookId)).limit(1)
  if (!book) throw new HttpError('That book could not be found.', 404)
  const find = () =>
    db
      .select()
      .from(userBooks)
      .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
      .limit(1)
  let [entry] = await find()
  if (!entry) {
    await db
      .insert(userBooks)
      .values({ id: crypto.randomUUID(), userId, bookId, shelf: 'read', rating: null, dateRead: null, dateAdded: today(), source: 'app', reviewText: null })
      .onConflictDoNothing()
    await enqueueEnrichment(db, bookId)
    ;[entry] = await find()
  }
  if (!entry) throw new Error('The book was not saved.')
  const next = { shelf: 'read' as const, rating: rating === undefined ? entry.rating : rating, dateRead: dateRead === undefined ? entry.dateRead : dateRead }
  const problem = datesProblem(entry.dateStarted, next.dateRead)
  if (problem) throw new HttpError(problem, 400)
  await db
    .update(userBooks)
    // A later import keeps a rating that was changed here.
    .set({ ...next, ratingChangedInApp: entry.ratingChangedInApp || next.rating !== entry.rating })
    .where(eq(userBooks.id, entry.id))
  return { bookId, ...next }
}

/** Takes a book off the reader's shelves. The book stays in the shared catalog, with its tags. */
export async function removeLibraryBook(db: Database, userId: string, userBookId: string) {
  const entry = await ownEntry(db, userId, userBookId)
  await db.delete(landBooks).where(and(eq(landBooks.userId, userId), eq(landBooks.bookId, entry.bookId)))
  await db.delete(userBooks).where(eq(userBooks.id, entry.id))
}

export type AddBookResult = { bookId: string; userBookId: string; added: boolean }

/** Adds a book the reader found in search to a shelf. A book already in their library is left as it is. */
export async function addLibraryBook(db: Database, userId: string, body: unknown): Promise<AddBookResult> {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const candidate = coerceCandidate(input.candidate)
  if (!candidate) throw new HttpError('Choose a book from the search results.', 400)
  if (input.shelf !== undefined && !isShelf(input.shelf)) throw new HttpError('Choose a shelf.', 400)
  const shelf: Shelf = isShelf(input.shelf) ? input.shelf : 'to-read'
  if (input.rating !== undefined && input.rating !== null && !isRating(input.rating)) {
    throw new HttpError('Choose a rating from half a star to 5 stars.', 400)
  }
  const rating = isRating(input.rating) ? input.rating : null
  const parsed = parseLibraryPatch({ shelf, dateStarted: input.dateStarted ?? null, dateRead: input.dateRead ?? null })
  if (!parsed.ok) throw new HttpError(parsed.message, 400)
  const dateStarted = parsed.patch.dateStarted ?? null
  const dateRead = parsed.patch.dateRead ?? null
  const problem = datesProblem(dateStarted, dateRead)
  if (problem) throw new HttpError(problem, 400)

  const bookId = await upsertBook(db, candidate)
  const [existing] = await db
    .select({ id: userBooks.id })
    .from(userBooks)
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
    .limit(1)
  if (existing) return { bookId, userBookId: existing.id, added: false }

  const id = crypto.randomUUID()
  await db
    .insert(userBooks)
    .values({ id, userId, bookId, shelf, rating, dateStarted, dateRead, dateAdded: today(), source: 'app', reviewText: null, ratingChangedInApp: rating !== null })
    .onConflictDoNothing()
  const [row] = await db
    .select({ id: userBooks.id })
    .from(userBooks)
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
    .limit(1)
  await enqueueEnrichment(db, bookId)
  return { bookId, userBookId: row?.id ?? id, added: row?.id === id }
}

/** Every book on the reader's shelves, with what they recorded about it and its mood tags. */
export async function exportLibrary(db: Database, userId: string): Promise<ExportBook[]> {
  const entries = await db.select().from(userBooks).where(eq(userBooks.userId, userId))
  if (entries.length === 0) return []
  const ids = entries.map((entry) => entry.bookId)
  const [bookRows, tagRows] = await Promise.all([
    db.select().from(books).where(inArray(books.id, ids)),
    db
      .select({ bookId: bookTags.bookId, phrase: bookTags.phrase, confidence: bookTags.confidence })
      .from(bookTags)
      .where(and(inArray(bookTags.bookId, ids), isNull(bookTags.userId), eq(bookTags.usable, true))),
  ])
  const byId = new Map(bookRows.map((book) => [book.id, book]))
  const moods = new Map<string, string[]>()
  for (const tag of [...tagRows].sort((a, b) => b.confidence - a.confidence)) {
    if (isPlaceholderPhrase(tag.phrase)) continue
    const list = moods.get(tag.bookId) ?? []
    if (!list.includes(tag.phrase)) list.push(tag.phrase)
    moods.set(tag.bookId, list)
  }
  return entries
    .flatMap((entry) => {
      const book = byId.get(entry.bookId)
      if (!book) return []
      return [
        {
          title: book.title,
          authors: book.authors,
          isbn10: book.isbn10,
          isbn13: book.isbn13,
          year: book.year,
          shelf: entry.shelf,
          rating: entry.rating,
          dateStarted: entry.dateStarted,
          dateRead: entry.dateRead,
          dateAdded: entry.dateAdded,
          review: entry.reviewText,
          moods: moods.get(book.id) ?? [],
        },
      ]
    })
    .sort((a, b) => (b.dateAdded ?? '').localeCompare(a.dateAdded ?? '') || a.title.localeCompare(b.title))
}
