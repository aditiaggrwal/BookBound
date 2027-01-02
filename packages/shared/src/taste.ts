import { cosine, NEVER_AT, type BridgeTag } from './bridge'
import { normalizeAuthor } from './text'

// The quick, optional reasons on "Not for me".
export const DISMISS_REASONS = ['slow', 'dark', 'author', 'not-now'] as const
export type DismissReason = (typeof DISMISS_REASONS)[number]

export function isDismissReason(value: unknown): value is DismissReason {
  return typeof value === 'string' && (DISMISS_REASONS as readonly string[]).includes(value)
}

// "Not right now" is about the moment, not the book, so the book can be suggested again after this long.
export const NOT_NOW_DAYS = 90

// What the reader's low ratings and turned-down bridges say about a book they have not read. Everything here is
// worked out from ratings and bridges as they are now, so changing a rating or removing a bridge undoes it.

export const LOW_RATING = 2.5
// Turning a bridge down says less than rating a finished book low: it may be the wrong moment, or that one book.
const TURNED_DOWN = -0.5
// "Too slow" and "too dark" name what was wrong, so the rest of what the book is like counts for less.
const TURNED_DOWN_FOR_QUALITY = -0.25
const NEIGHBOURS = 8
// Below this many signals' worth of agreement an opinion is held loosely.
const DOUBT = 0.5

const NOT_AN_AUTHOR = new Set(['', 'various', 'authors various', 'anonymous', 'unknown', 'author unknown'])

// From -1 (disliked) to 1 (loved). Three stars says nothing either way.
// rating is set only when the reader rated the book.
export type TasteSignal = { value: number; rating?: number; authors: string[]; vector?: number[]; vectorModel?: string | null }

export type TasteBook = { authors: string[]; vectors?: { combined?: number[] }; tags?: Pick<BridgeTag, 'phrase' | 'usable'>[]; vectorModel?: string | null }

// How far to steer away from a book: 0 not at all, up to 1. Only an author the reader asked not to see reaches
// NEVER_AT, and those books are not offered at all.
export type Aversion = (book: TasteBook) => number

export type Quality = 'slow' | 'dark'

const QUALITY: Record<Quality, { is: RegExp; not: RegExp }> = {
  slow: {
    is: /\b(slow(ly|er|ness)?|slow-?burn(ing)?|unhurried|leisurely|languid|languorous|meandering|plodding|ponderous|meditative|contemplative|glacial)\b/i,
    not: /\b(not|never|without)\b/i,
  },
  dark: {
    is: /\b(dark(er|ness|ly)?|grim(ness|dark)?|bleak(ness)?|brutal(ity)?|harrowing|menac(e|ing)|sinister|macabre|gruesome|gory|violen(t|ce)|disturbing|despair(ing)?|ominous|dread|horror|terror|nightmarish|cruelty|trauma(tic)?|abuse)\b/i,
    not: /\b(not|never|without|humou?r(ous)?|comic|comedy|funny|wit(ty)?|academia)\b/i,
  },
}

// How much a book has of a quality, read from its tags: 0 none, 0.5 for one tag, 1 for two or more.
export function qualityOf(book: Pick<TasteBook, 'tags'>, quality: Quality): number {
  const { is, not } = QUALITY[quality]
  const hits = (book.tags ?? []).filter((tag) => tag.usable && is.test(tag.phrase) && !not.test(tag.phrase)).length
  return Math.min(1, hits / 2)
}

export type TurnedDownFor = { slow: number; dark: number; authors: string[][] }

// "Too dark" from a reader whose favourites are mostly dark is about that one book, so what they love softens it.
function qualityOpinions(reasons: TurnedDownFor, loved: Pick<TasteBook, 'tags'>[]): { quality: Quality; strength: number }[] {
  return (['slow', 'dark'] as const).flatMap((quality) => {
    const times = reasons[quality]
    if (times === 0) return []
    const share = loved.length > 0 ? loved.filter((book) => qualityOf(book, quality) > 0).length / loved.length : 0
    return [{ quality, strength: (times / (times + 1.5)) * (1 - share) }]
  })
}

// A rating always speaks over a turned-down bridge to the same book.
export function tasteValue(rating: number | null | undefined, turnedDown: boolean, reason: DismissReason | null = null): number | null {
  if (rating === null || rating === undefined || rating <= 0) {
    // "Not this author" and "not right now" say nothing about books like this one.
    if (!turnedDown || reason === 'author' || reason === 'not-now') return null
    return reason ? TURNED_DOWN_FOR_QUALITY : TURNED_DOWN
  }
  if (rating <= 1.5) return -1
  if (rating <= 2) return -0.8
  if (rating <= LOW_RATING) return -0.4
  if (rating <= 3) return 0
  if (rating < 4) return 0.4
  return rating < 5 ? 0.8 : 1
}

function leadAuthor(authors: string[]): string | null {
  const name = normalizeAuthor(authors[0] ?? '')
  return NOT_AN_AUTHOR.has(name) ? null : name
}

// Reads a book by the rated books nearest to it, so a disliked book only counts against a mood the reader does
// not also love. Closeness is measured against the reader's average, because embedding models differ in how
// similar they call any two books.
function neighbourOpinion(book: TasteBook, signals: TasteSignal[]): number {
  const vector = book.vectors?.combined
  if (!vector) return 0
  const near = signals
    .filter((signal) => signal.vector && (signal.vectorModel ?? null) === (book.vectorModel ?? null))
    .map((signal) => ({ value: signal.value, closeness: cosine(vector, signal.vector) }))
  if (near.length < 2) return 0
  const mean = near.reduce((sum, item) => sum + item.closeness, 0) / near.length
  near.sort((a, b) => b.closeness - a.closeness)
  const reach = (near[0]?.closeness ?? 0) - mean
  if (reach <= 1e-6) return 0
  let total = 0
  let weights = 0
  for (const item of near.slice(0, NEIGHBOURS)) {
    const weight = Math.max(0, (item.closeness - mean) / reach) ** 4
    total += weight * item.value
    weights += weight
  }
  return total / (weights + DOUBT)
}

// What the reader made of this author's other books.
function authorOpinion(book: TasteBook, byAuthor: Map<string, number[]>): number {
  const author = leadAuthor(book.authors)
  const values = author ? (byAuthor.get(author) ?? []) : []
  return values.reduce((sum, value) => sum + value, 0) / (values.length + DOUBT)
}

function groupByAuthor(signals: TasteSignal[]): Map<string, number[]> {
  const byAuthor = new Map<string, number[]>()
  for (const signal of signals) {
    const author = leadAuthor(signal.authors)
    if (author) byAuthor.set(author, [...(byAuthor.get(author) ?? []), signal.value])
  }
  return byAuthor
}

// How well a book sits with what the reader rated highly: above 0 when the rated books nearest to it, or others by
// its author, were rated above the reader's own average, below 0 when they were rated under it. From -1 to 1.
export type Appeal = (book: TasteBook) => number

// With fewer ratings than this, the average and the nearest books are mostly chance.
export const MIN_RATINGS_FOR_APPEAL = 10

export function buildAppeal(signals: TasteSignal[]): Appeal {
  const rated = signals.filter((signal): signal is TasteSignal & { rating: number } => signal.rating !== undefined)
  if (rated.length < MIN_RATINGS_FOR_APPEAL) return () => 0
  const average = rated.reduce((sum, signal) => sum + signal.rating, 0) / rated.length
  // Most readers rate most books 3 to 5, so a rating is read against their own average, not the middle of the scale.
  const centred = rated.map((signal) => ({ ...signal, value: Math.max(-1, Math.min(1, (signal.rating - average) / 2)) }))
  const byAuthor = groupByAuthor(centred)
  return (book) => {
    const opinions = [authorOpinion(book, byAuthor), neighbourOpinion(book, centred)]
    return Math.max(0, ...opinions) + Math.min(0, ...opinions)
  }
}

const NO_REASONS: TurnedDownFor = { slow: 0, dark: 0, authors: [] }

export function buildAversion(signals: TasteSignal[], reasons: TurnedDownFor = NO_REASONS, loved: Pick<TasteBook, 'tags'>[] = []): Aversion {
  const qualities = qualityOpinions(reasons, loved)
  const never = new Set(reasons.authors.map(leadAuthor).filter((author) => author !== null))
  const disliked = signals.some((signal) => signal.value < 0)
  if (!disliked && qualities.length === 0 && never.size === 0) return () => 0
  const byAuthor = groupByAuthor(signals)
  return (book) => {
    const author = leadAuthor(book.authors)
    if (author && never.has(author)) return NEVER_AT
    const quality = Math.max(0, ...qualities.map((item) => item.strength * qualityOf(book, item.quality)))
    if (!disliked) return quality
    return Math.max(0, quality, -authorOpinion(book, byAuthor), -neighbourOpinion(book, signals))
  }
}

export type Steering = { lowRated: number; turnedDown: number }
