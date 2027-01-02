import { editionsOf } from './editions'
import { normalizeAuthor } from './text'
import { AVOID_AT, NEVER_AT } from './bridge'
import type { Aversion } from './taste'
import type { BookCandidate } from './types'

// Where a bridge looks for the book it leads to: books the reader does not have yet, or their own to-read shelf.
export const BRIDGE_SOURCES = ['discover', 'shelf'] as const
export type BridgeSource = (typeof BRIDGE_SOURCES)[number]
export const DEFAULT_BRIDGE_SOURCE: BridgeSource = 'discover'

export function isBridgeSource(value: unknown): value is BridgeSource {
  return typeof value === 'string' && (BRIDGE_SOURCES as readonly string[]).includes(value)
}

// Subject headings that describe nearly every book, or the record rather than the book.
const GENERIC_SUBJECT =
  /^(fiction|fiction in english|general|novel|novels|literature|literary|english literature|american literature|large type books|in library|accessible book|protected daisy|lending library|open library staff picks|reading level.*|juvenile.*|award.*|.*\bawards?\b.*|.*best ?sellers?.*|series:.*|.*,\s*general|fiction,\s*general|english fiction|american fiction|nyt:.*|new york times.*|translations into .*|textual criticism|history and criticism|criticism and interpretation|readers|book club.*|ebooks?|audiobooks?)$/i

export function specificSubjects(subjects: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of subjects) {
    const subject = raw.replace(/\s+/g, ' ').trim()
    const key = subject.toLowerCase()
    if (subject.length < 3 || subject.length > 60 || GENERIC_SUBJECT.test(subject) || seen.has(key)) continue
    if (/\d{3,}/.test(subject)) continue
    seen.add(key)
    out.push(subject)
  }
  return out
}

export type DiscoveryQuery = { subject: string; weight: number }

// Subject searches for Open Library. Headings drawn from the anchor's strongest tags lead; the anchor's own
// specific subject headings follow at a lower weight, and stand alone when no model is available.
export function discoveryQueries(tagSubjects: string[], anchorSubjects: string[], max = 6): DiscoveryQuery[] {
  const out: DiscoveryQuery[] = []
  const seen = new Set<string>()
  const add = (subject: string, weight: number) => {
    const key = subject.toLowerCase()
    if (seen.has(key) || out.length >= max) return
    seen.add(key)
    out.push({ subject, weight })
  }
  for (const subject of specificSubjects(tagSubjects).slice(0, 4)) add(subject, 1)
  for (const subject of specificSubjects(anchorSubjects).slice(0, 3)) add(subject, 0.7)
  return out
}

// Turns a model's answer into subject headings: short strings, no titles or names it was told not to give.
export function parseTagSubjects(raw: unknown): string[] {
  const list = raw && typeof raw === 'object' && 'subjects' in raw ? (raw as { subjects?: unknown }).subjects : raw
  if (!Array.isArray(list)) return []
  return specificSubjects(
    list
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.replace(/["“”]/g, '').trim())
      .filter((item) => item.split(/\s+/).length <= 4),
  ).slice(0, 4)
}

// Omnibus editions, summaries and study aids are not books to suggest.
const NOT_A_BOOK =
  /\b(summary|study guide|sparknotes|cliffsnotes|analysis of|workbook|box(ed)? set|boxset|collection set|omnibus|complete (series|works|collection|novels)|books? \d+\s*[-–&]\s*\d+|trilogy set|coloring book|journal|calendar|companion to|original [a-z]+-language work)\b/i

export type OwnedBook = { title: string; authors: string[]; openLibraryKey: string | null }

export type DiscoveryHit = { candidate: BookCandidate; query: DiscoveryQuery; rank: number }

export type ScoredDiscovery = { candidate: BookCandidate; score: number; queries: string[] }

// What Open Library's readers make of a book, from about -0.3 to 0.6. Records hardly anyone has shelved are mostly
// obscure or half-filled. Ratings count once there are a few of them.
export function readerStanding(book: Pick<BookCandidate, 'readers' | 'ratingAverage' | 'ratingCount'>): number {
  // Books from elsewhere carry no reader counts, which says nothing about them.
  if (book.readers === undefined) return 0
  const known = Math.min(1, Math.log10(1 + book.readers) / 2.3)
  const count = book.ratingCount ?? 0
  const liked = book.ratingAverage && count > 0 ? ((book.ratingAverage - 3.8) * count) / (count + 10) : 0
  return 0.6 * known - 0.2 + Math.max(-0.2, Math.min(0.2, 0.4 * liked))
}

// Subject headings that mark out the books a reader loved, strongest first: on several of them, and more often than
// on the rest of what they rated. Headings on a large share of their books say too little to search by.
export function lovedSubjects(rated: { subjects: string[]; loved: boolean }[], max: number): string[] {
  const seen = new Map<string, { name: string; loved: number; total: number }>()
  for (const book of rated) {
    for (const subject of specificSubjects(book.subjects)) {
      const key = subject.toLowerCase()
      const entry = seen.get(key) ?? { name: subject, loved: 0, total: 0 }
      entry.total += 1
      if (book.loved) entry.loved += 1
      seen.set(key, entry)
    }
  }
  const usual = rated.filter((book) => book.loved).length / Math.max(1, rated.length)
  return [...seen.values()]
    .filter((entry) => entry.loved >= 3 && entry.total <= Math.max(10, rated.length * 0.12) && entry.loved / entry.total >= usual)
    .sort((a, b) => b.loved - a.loved || b.loved / b.total - a.loved / a.total || a.name.localeCompare(b.name))
    .slice(0, max)
    .map((entry) => entry.name)
}

const PER_AUTHOR = 2
const MIN_READERS = 20
// Kinds of book a reader either reads or does not, whatever the subject.
const KINDS = [/\b(juvenile|children'?s|picture books?|toy and movable|readers \(elementary\)|young adult)\b/i, /\b(comics?|comic books|graphic novels?|manga|cartoons)\b/i, /\b(textbooks?|study and teaching|examinations)\b/i, /\b(erotic\w*|bdsm|dark romance)\b/i]
const RARE_KIND = 0.1
const RARE_ERA = 0.03
const LATER_VOLUME = /#\s*([2-9]|\d{2,})\b|\b(book|volume|vol\.?|part) ([2-9]|\d{2,}|two|three|four|five)\b/i
const ERAS = [1950, 1990, 2010]
const eraOf = (year: number) => ERAS.filter((start) => year >= start).length

export type RatedShelf = { subjects: string[]; year: number | null; loved: boolean }[]

// Chooses new books to tag ahead of time. Books found under several of the reader's subjects, from the years they
// mostly read, and well thought of come first. Subjects take turns, so a popular one does not fill the list, and no
// author gets more than two books.
export function chooseStock(
  found: { subject: string; books: BookCandidate[] }[],
  context: { rated: RatedShelf; owned: OwnedBook[]; limit: number; aversion?: Aversion },
): BookCandidate[] {
  const ownedKeys = new Set(context.owned.map((book) => book.openLibraryKey))
  const alreadyHas = editionsOf(context.owned)
  const is = (kind: RegExp) => (book: { subjects: string[] }) => book.subjects.some((subject) => kind.test(subject))
  const unread = KINDS.filter((kind) => context.rated.filter(is(kind)).length < context.rated.length * RARE_KIND)
  const eras = [0, 0, 0, 0]
  for (const book of context.rated) if (book.year !== null) eras[eraOf(book.year)]! += 1
  const mostRead = Math.max(1, ...eras)
  // Years the reader hardly touches are left out: a few classics among hundreds of recent books is not a habit.
  const dated = eras.reduce((sum, count) => sum + count, 0)
  const readsEra = (year: number | null) => year === null || dated === 0 || eras[eraOf(year)]! >= dated * RARE_ERA
  const foundUnder = new Map<string, number>()
  for (const { books } of found) for (const book of books) if (book.openLibraryKey) foundUnder.set(book.openLibraryKey, (foundUnder.get(book.openLibraryKey) ?? 0) + 1)
  const score = (book: BookCandidate) =>
    Math.min(1, ((foundUnder.get(book.openLibraryKey ?? '') ?? 1) - 1) / 4) + (book.year === null ? 0 : 0.6 * (eras[eraOf(book.year)]! / mostRead)) + readerStanding(book)

  const queues = found.map(({ books }) =>
    books
      .filter((book) => {
        const key = book.openLibraryKey
        if (!key || ownedKeys.has(key) || alreadyHas(book) || book.authors.length === 0 || (book.readers ?? 0) < MIN_READERS) return false
        // Titles in another script belong to records filed under the original language.
        if (NOT_A_BOOK.test(book.title) || LATER_VOLUME.test(book.title) || /[^\u0000-\u024f\u2000-\u206f]/.test(book.title)) return false
        return readsEra(book.year) && !unread.some((kind) => is(kind)(book)) && (context.aversion?.(book) ?? 0) < AVOID_AT
      })
      .map((book) => ({ book, score: score(book) }))
      .sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title)),
  )
  const chosen: BookCandidate[] = []
  const taken = new Set<string>()
  const byAuthor = new Map<string, number>()
  for (let progress = true; progress && chosen.length < context.limit; ) {
    progress = false
    for (const queue of queues) {
      if (chosen.length >= context.limit) break
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { book } = next
        const author = normalizeAuthor(book.authors[0] ?? '')
        if (taken.has(book.openLibraryKey!) || (byAuthor.get(author) ?? 0) >= PER_AUTHOR || editionsOf(chosen)(book)) continue
        chosen.push(book)
        taken.add(book.openLibraryKey!)
        byAuthor.set(author, (byAuthor.get(author) ?? 0) + 1)
        progress = true
        break
      }
    }
  }
  return chosen
}

function words(values: string[]): Set<string> {
  return new Set(
    values
      .join(' ')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 3),
  )
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const word of left) if (right.has(word)) shared += 1
  return shared / (left.size + right.size - shared)
}

// Merges Open Library search hits into one ranked list of books the reader does not own. A book found by several
// searches, near the top of each, and sharing subject headings with the anchor ranks first. Nothing here is
// tagged yet, so this only decides which few are worth tagging. Authors the reader has only disliked sink.
export function rankDiscoveries(
  hits: DiscoveryHit[],
  context: { anchor: { title: string; authors: string[]; subjects: string[]; language: string | null }; owned: OwnedBook[]; limit: number; aversion?: Aversion },
): ScoredDiscovery[] {
  const ownedKeys = new Set(context.owned.map((book) => book.openLibraryKey).filter((key): key is string => Boolean(key)))
  const alreadyHas = editionsOf([...context.owned, context.anchor])
  const anchorAuthors = new Set(context.anchor.authors.map(normalizeAuthor))
  const anchorWords = words(specificSubjects(context.anchor.subjects))

  const merged = new Map<string, ScoredDiscovery>()
  for (const hit of hits) {
    const book = hit.candidate
    const key = book.openLibraryKey
    if (!key || book.authors.length === 0) continue
    if (ownedKeys.has(key) || alreadyHas(book)) continue
    if (NOT_A_BOOK.test(book.title)) continue
    if (context.anchor.language && book.language && book.language !== context.anchor.language) continue
    const aversion = context.aversion?.(book) ?? 0
    if (aversion >= NEVER_AT) continue
    const found = 1 - Math.min(hit.rank, 40) / 80
    const existing = merged.get(key)
    if (existing) {
      existing.score += hit.query.weight * found
      if (!existing.queries.includes(hit.query.subject)) existing.queries.push(hit.query.subject)
      continue
    }
    const overlap = jaccard(words(specificSubjects(book.subjects)), anchorWords)
    const sameAuthor = book.authors.some((author) => anchorAuthors.has(normalizeAuthor(author)))
    const score = hit.query.weight * found + 0.6 * overlap + (book.coverUrl ? 0.15 : -0.3) + readerStanding(book) + (sameAuthor ? -0.25 : 0) - aversion
    merged.set(key, { candidate: book, score, queries: [hit.query.subject] })
  }
  return [...merged.values()]
    .sort((a, b) => b.score - a.score || a.candidate.title.localeCompare(b.candidate.title))
    .slice(0, context.limit)
}
