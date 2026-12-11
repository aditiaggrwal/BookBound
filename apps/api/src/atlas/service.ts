import { and, eq, inArray, isNull } from 'drizzle-orm'
import { bookTags, books, userBooks } from '@bookbound/db'
import type { Database } from '@bookbound/db'
import { borderLinks, centroidOf, isPlaceholderPhrase, nearestLand, type LandLink, type LinkBook, type MapMember } from '@bookbound/shared'
import { syncLands } from './lands'

const LINK_BOOKS = 12

export async function readMap(db: Database, userId: string) {
  const library = await db
    .select({ bookId: userBooks.bookId, shelf: userBooks.shelf })
    .from(userBooks)
    .where(eq(userBooks.userId, userId))
  const readIds = new Set(library.filter((entry) => entry.shelf === 'read').map((entry) => entry.bookId))
  const unreadCount = library.filter((entry) => entry.shelf === 'to-read').length
  const empty = { libraryCount: 0, unreadCount, placedCount: 0, charting: 0, changes: [], lands: [], unknown: [], forming: [], links: [] }
  if (readIds.size === 0) return empty

  const atlas = await syncLands(db, userId)
  const placed = new Set(atlas.lands.flatMap((land) => land.bookIds))
  const forming = atlas.books.filter((book) => book.read && !placed.has(book.id)).map((book) => book.id)
  const ids = [...new Set([...placed, ...forming])]
  const [bookRows, tagRows] = ids.length
    ? await Promise.all([
        db
          .select({ id: books.id, title: books.title, authors: books.authors, coverUrl: books.coverUrl })
          .from(books)
          .where(inArray(books.id, ids)),
        db
          .select({ bookId: bookTags.bookId, phrase: bookTags.phrase, confidence: bookTags.confidence, usable: bookTags.usable })
          .from(bookTags)
          .where(and(inArray(bookTags.bookId, ids), isNull(bookTags.userId), eq(bookTags.axis, 'atmosphere'))),
      ])
    : [[], []]
  // Each book is shown with its strongest real atmosphere phrase.
  const phraseOf = new Map<string, { phrase: string; confidence: number }>()
  for (const tag of tagRows) {
    if (!tag.usable || isPlaceholderPhrase(tag.phrase)) continue
    const current = phraseOf.get(tag.bookId)
    if (!current || tag.confidence > current.confidence) phraseOf.set(tag.bookId, { phrase: tag.phrase, confidence: tag.confidence })
  }
  const details = new Map(bookRows.map((book) => [book.id, book]))
  const member = (id: string): MapMember | null => {
    const book = details.get(id)
    if (!book) return null
    return { bookId: id, title: book.title, authors: book.authors, coverUrl: book.coverUrl, phrase: phraseOf.get(id)?.phrase ?? '' }
  }
  const members = (bookIds: string[], read: boolean) =>
    bookIds
      .filter((id) => readIds.has(id) === read)
      .map(member)
      .filter((item): item is MapMember => item !== null)
      .sort((a, b) => a.title.localeCompare(b.title))
  const linkBook = (id: string): LinkBook | null => {
    const item = member(id)
    return item ? { ...item, unread: !readIds.has(id) } : null
  }

  const vectors = new Map(atlas.books.map((book) => [book.id, book.vector]))
  const withCentroid = atlas.lands.map((land) => ({ ...land, centroid: centroidOf(land.bookIds.flatMap((id) => (vectors.has(id) ? [vectors.get(id)!] : []))) }))
  const lit = withCentroid.filter((land) => land.kind === 'land')
  const mist = withCentroid.filter((land) => land.kind === 'unknown')
  const nameOf = new Map(withCentroid.map((land) => [land.id, land.name]))

  const links: LandLink[] = borderLinks(lit, vectors).map((border) => {
    const shown = border.bookIds.map(linkBook).filter((item): item is LinkBook => item !== null)
    return {
      id: `${border.fromId}:${border.toId}`,
      fromLandId: border.fromId,
      fromLand: nameOf.get(border.fromId)!,
      toLandId: border.toId,
      toLand: nameOf.get(border.toId)!,
      unknown: false,
      bookCount: shown.length,
      books: shown.slice(0, LINK_BOOKS),
    }
  })
  const unknown = mist.map((land) => {
    const nearId = nearestLand(land.centroid, lit)
    const shown = land.bookIds.map(linkBook).filter((item): item is LinkBook => item !== null).sort((a, b) => a.title.localeCompare(b.title))
    if (nearId) {
      links.push({
        id: `unknown:${nearId}:${land.id}`,
        fromLandId: nearId,
        fromLand: nameOf.get(nearId)!,
        toLandId: land.id,
        toLand: land.name,
        unknown: true,
        bookCount: shown.length,
        books: shown.slice(0, LINK_BOOKS),
      })
    }
    return { id: land.id, name: land.name, biome: land.biome, x: land.x, y: land.y, nearId, bookCount: land.bookIds.length }
  })

  return {
    libraryCount: readIds.size,
    unreadCount,
    placedCount: lit.reduce((sum, land) => sum + land.readCount, 0),
    charting: atlas.charting,
    changes: atlas.changes,
    lands: lit.map((land) => ({
      id: land.id,
      name: land.name,
      biome: land.biome,
      x: land.x,
      y: land.y,
      books: members(land.bookIds, true),
      unread: members(land.bookIds, false),
    })),
    unknown,
    forming: forming.map(member).filter((item): item is MapMember => item !== null),
    links,
  }
}
