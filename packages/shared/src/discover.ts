import { normalizeAuthor, normalizeTitle } from './text'
import { NEVER_AT } from './bridge'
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
  /\b(summary|study guide|sparknotes|cliffsnotes|analysis of|workbook|box(ed)? set|boxset|collection set|omnibus|complete (series|works|collection|novels)|books? \d+\s*[-–&]\s*\d+|trilogy set|coloring book|journal|calendar|companion to)\b/i

export type OwnedBook = { title: string; authors: string[]; openLibraryKey: string | null }

export type DiscoveryHit = { candidate: BookCandidate; query: DiscoveryQuery; rank: number }

export type ScoredDiscovery = { candidate: BookCandidate; score: number; queries: string[] }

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

function surname(author: string): string {
  const parts = author.toLowerCase().normalize('NFKD').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)
  return parts[parts.length - 1] ?? ''
}

function sharesSurname(left: string[], right: string[]): boolean {
  const names = new Set(left.map(surname).filter((name) => name.length > 1))
  return right.some((author) => names.has(surname(author)))
}

const titleAuthor = (title: string, authors: string[]) => `${normalizeTitle(title)}|${normalizeAuthor(authors[0] ?? '')}`

// Merges Open Library search hits into one ranked list of books the reader does not own. A book found by several
// searches, near the top of each, and sharing subject headings with the anchor ranks first. Nothing here is
// tagged yet, so this only decides which few are worth tagging. Authors the reader has only disliked sink.
export function rankDiscoveries(
  hits: DiscoveryHit[],
  context: { anchor: { title: string; authors: string[]; subjects: string[]; language: string | null }; owned: OwnedBook[]; limit: number; aversion?: Aversion },
): ScoredDiscovery[] {
  const ownedKeys = new Set(context.owned.map((book) => book.openLibraryKey).filter((key): key is string => Boolean(key)))
  const ownedTitles = new Set(context.owned.map((book) => titleAuthor(book.title, book.authors)))
  const ownedByTitle = new Map<string, string[][]>()
  for (const book of context.owned) {
    const title = normalizeTitle(book.title)
    ownedByTitle.set(title, [...(ownedByTitle.get(title) ?? []), book.authors])
  }
  ownedTitles.add(titleAuthor(context.anchor.title, context.anchor.authors))
  const anchorAuthors = new Set(context.anchor.authors.map(normalizeAuthor))
  const anchorWords = words(specificSubjects(context.anchor.subjects))

  const merged = new Map<string, ScoredDiscovery>()
  for (const hit of hits) {
    const book = hit.candidate
    const key = book.openLibraryKey
    if (!key || book.authors.length === 0) continue
    if (ownedKeys.has(key) || ownedTitles.has(titleAuthor(book.title, book.authors))) continue
    // The same title by an author spelled another way ("J.R.R." or "J. R. R.") is usually the same book.
    if (ownedByTitle.get(normalizeTitle(book.title))?.some((names) => sharesSurname(names, book.authors))) continue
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
    const score = hit.query.weight * found + 0.6 * overlap + (book.coverUrl ? 0.15 : -0.3) + (sameAuthor ? -0.25 : 0) - aversion
    merged.set(key, { candidate: book, score, queries: [hit.query.subject] })
  }
  return [...merged.values()]
    .sort((a, b) => b.score - a.score || a.candidate.title.localeCompare(b.candidate.title))
    .slice(0, context.limit)
}
