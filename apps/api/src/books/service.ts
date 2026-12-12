import { and, desc, eq, isNull } from 'drizzle-orm'
import { bookTags, books, userBooks } from '@bookbound/db'
import type { Database } from '@bookbound/db'
import { isPlaceholderPhrase, type BookDetail } from '@bookbound/shared'
import { HttpError } from '../http'
import { landsOf, nearestLandsFor } from '../atlas/lands'

const PHRASES_PER_AXIS = 3

// One book as the reader sees it: what it is, where it sits on their map, and how it reads.
export async function bookDetail(db: Database, userId: string, bookId: string): Promise<BookDetail> {
  const [book] = await db.select().from(books).where(eq(books.id, bookId)).limit(1)
  if (!book) throw new HttpError('That book could not be found.', 404)
  const [entry] = await db
    .select({ shelf: userBooks.shelf, rating: userBooks.rating, dateRead: userBooks.dateRead })
    .from(userBooks)
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
    .limit(1)

  let land: BookDetail['land'] = null
  const placed = (await landsOf(db, userId, [bookId])).get(bookId)
  if (placed) land = { name: placed.name, toward: false }
  else {
    const near = (await nearestLandsFor(db, userId, [bookId])).get(bookId)
    if (near) land = { name: near.name, toward: true }
  }

  const tags = await db
    .select({ axis: bookTags.axis, phrase: bookTags.phrase })
    .from(bookTags)
    .where(and(eq(bookTags.bookId, bookId), isNull(bookTags.userId), eq(bookTags.usable, true)))
    .orderBy(desc(bookTags.confidence))
  const moods: BookDetail['moods'] = { atmosphere: [], style: [], idea: [] }
  for (const tag of tags) {
    const list = moods[tag.axis as keyof BookDetail['moods']]
    if (!list || list.length >= PHRASES_PER_AXIS || isPlaceholderPhrase(tag.phrase) || list.includes(tag.phrase)) continue
    list.push(tag.phrase)
  }

  return {
    id: book.id,
    title: book.title,
    authors: book.authors as string[],
    year: book.year,
    description: book.description,
    coverUrl: book.coverUrl,
    shelf: entry?.shelf ?? null,
    rating: entry?.rating ?? null,
    dateRead: entry?.dateRead ?? null,
    land,
    moods,
  }
}
