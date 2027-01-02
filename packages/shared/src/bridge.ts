import type { Appeal, Aversion, DismissReason } from './taste'
import type { TagAxis } from './types'

export const BRIDGE_AXES: TagAxis[] = ['atmosphere', 'style', 'idea']
export const BRIDGE_STATUSES = ['waiting', 'viewed', 'saved', 'crossed', 'dismissed'] as const
export type BridgeStatus = (typeof BRIDGE_STATUSES)[number]

// A kept bridge is crossed once the book it leads to has been read. This follows the shelf rather than being
// stored, so it holds however the book was marked read, and undoes itself if the book goes back on a shelf.
export function bridgeStatus(stored: BridgeStatus, targetShelf: string | null | undefined): BridgeStatus {
  return stored === 'saved' && targetShelf === 'read' ? 'crossed' : stored
}

export const DEFAULT_SURPRISE = 0.5
export const MAX_EXPLANATION_WORDS = 60
const MAX_CONNECTIONS = 3
// A pair of phrases counts as shared once they have this much word overlap (Jaccard over content words).
const SHARED_OVERLAP = 0.34
// The same, when words are weighed by how telling they are: lower, because most words then count for little.
const TELLING_OVERLAP = 0.25
// Without a shared phrase, an axis this close in embedding space still counts as a real connection. Only used
// when there are no closeness scales to read a similarity against.
const STRONG_COSINE = 0.6
// With scales, two books are a solid match when they are this far from an ordinary pair toward the closest ones.
const SOLID_CLOSENESS = 0.6
// How a book is written says less about whether it suits a reader than how it feels or what it is about.
const STYLE_FACTOR = 0.8
// Likeness as a whole matters most when the dial asks for the familiar, and not at all when it asks for the strange.
const COMBINED_WEIGHT = 0.6
// How much closer a book in the anchor's own land must be to win over the best one elsewhere.
const HOME_MARGIN = 0.05
// At or past this aversion a book is offered only when nothing else connects. One turned-down bridge, or several, never
// reaches it alone; a book rated 2 stars or lower does when nothing the reader liked is as close.
export const AVOID_AT = 0.5
// An aversion this strong is the reader asking not to see an author, so the book is never offered.
export const NEVER_AT = 1
export const AVERSION_PENALTY = 0.25
// How much a book like ones the reader rated highly gains, and one like those they rated under their average loses.
export const APPEAL_WEIGHT = 0.5

export type BridgeTag = {
  axis: string
  phrase: string
  confidence: number
  evidence: string
  usable: boolean
}

export type BridgeVectors = Partial<Record<TagAxis | 'combined', number[]>>

export type BridgeBook = {
  id: string
  title: string
  authors: string[]
  coverUrl: string | null
  thin: boolean
  landId: string | null
  tags: BridgeTag[]
  vectors: BridgeVectors
  // Vectors from different embedding models are not comparable, so a pair across models scores on phrases alone.
  vectorModel?: string | null
}

export type BridgeConnection = {
  axis: TagAxis
  anchorPhrase: string
  anchorEvidence: string
  targetPhrase: string
  targetEvidence: string
  shared: boolean
  strength: number
}

export type RankedCandidate = {
  book: BridgeBook
  axis: TagAxis
  score: number
  axisScores: Record<TagAxis, number>
  connections: BridgeConnection[]
  looser: boolean
  // Close to books the reader rated low, with nothing they liked as near.
  avoid: boolean
  // Already suggested from several other books.
  worn: boolean
}

export type BridgeEnd = {
  bookId: string
  title: string
  authors: string[]
  coverUrl: string | null
  land: string | null
  landId: string | null
  // True when the book is not on any of the reader's lands yet and landId is only the land it leans toward.
  toward: boolean
  rating: number | null
}

// How the book a bridge starts from is introduced. Readers can start from any book, not only ones they loved.
export function anchorLabel(rating: number | null): string {
  if (rating !== null && rating >= 5) return 'Your five-star'
  return rating !== null && rating >= 4 ? 'A book you loved' : 'Where you started'
}

// A single book for the book panel on the map.
export type BookDetail = {
  id: string
  title: string
  authors: string[]
  year: number | null
  description: string | null
  coverUrl: string | null
  shelf: string | null
  rating: number | null
  dateRead: string | null
  land: { name: string; toward: boolean } | null
  moods: { atmosphere: string[]; style: string[]; idea: string[] }
}

export type BridgeView = {
  id: string
  status: BridgeStatus
  // Why the reader turned it down, when they said.
  reason: DismissReason | null
  axis: TagAxis
  looser: boolean
  explanation: string
  explanationSource: 'model' | 'template'
  anchor: BridgeEnd
  // shelf and dateRead are the reader's own, when the book is in their library.
  target: BridgeEnd & { onShelf: boolean; shelf: string | null; dateRead: string | null }
  connections: BridgeConnection[]
  createdAt: string
}

const STOP = new Set([
  'a', 'an', 'and', 'as', 'at', 'be', 'been', 'being', 'by', 'for', 'from', 'how', 'in', 'into', 'is', 'it', 'its',
  'of', 'on', 'or', 'that', 'the', 'this', 'to', 'what', 'who', 'with',
])

function words(phrase: string): Set<string> {
  return new Set(
    phrase
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/[\s-]+/)
      .filter((word) => word.length > 1 && !STOP.has(word)),
  )
}

export function phraseOverlap(left: string, right: string): number {
  const a = words(left)
  const b = words(right)
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const word of a) if (b.has(word)) shared += 1
  return shared / (a.size + b.size - shared)
}

export function cosine(left: number[] | undefined, right: number[] | undefined): number {
  return vectorCosine(left, right)
}

function vectorCosine(left: number[] | undefined, right: number[] | undefined): number {
  if (!left || !right || left.length === 0 || left.length !== right.length) return 0
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let index = 0; index < left.length; index += 1) {
    const l = left[index] ?? 0
    const r = right[index] ?? 0
    dot += l * r
    leftNorm += l * l
    rightNorm += r * r
  }
  if (leftNorm === 0 || rightNorm === 0) return 0
  return dot / Math.sqrt(leftNorm * rightNorm)
}

export function usableTags(book: Pick<BridgeBook, 'tags'>, axis?: TagAxis): BridgeTag[] {
  return book.tags
    .filter((tag) => tag.usable && (!axis || tag.axis === axis))
    .sort((a, b) => b.confidence - a.confidence || a.phrase.localeCompare(b.phrase))
}

// How much a phrase says about a book: 1 for a rare phrase, lower for one that many books carry.
export type PhraseWeight = (phrase: string) => number

// How telling a single word of a tag is: near 0 for one on most books ("narrative"), 1 for a rare one.
export type WordWeight = (word: string) => number

export function wordRarity(phrasesByBook: Iterable<Iterable<string>>): WordWeight {
  const counts = new Map<string, number>()
  let total = 0
  for (const phrases of phrasesByBook) {
    total += 1
    const seen = new Set<string>()
    for (const phrase of phrases) for (const word of words(phrase)) seen.add(word)
    for (const word of seen) counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  // With only a few books, how often a word turns up says nothing yet.
  if (total < MIN_BOOKS_TO_COMPARE) return () => 1
  return (word) => Math.max(0.02, Math.min(1, Math.log(total / (counts.get(word) ?? 1)) / Math.log(total / 3)))
}

export const MIN_BOOKS_TO_COMPARE = 50

// Word overlap where each word counts by how telling it is, scaled by the most telling word the two share. Two
// books that are both "first person perspective" have little in common.
export function tellingOverlap(left: string, right: string, weight: WordWeight): number {
  const a = words(left)
  const b = words(right)
  let shared = 0
  let all = 0
  let best = 0
  for (const word of new Set([...a, ...b])) {
    const value = weight(word)
    all += value
    if (!a.has(word) || !b.has(word)) continue
    shared += value
    best = Math.max(best, value)
  }
  return all > 0 ? (shared / all) * best : 0
}

// What similarity means for one embedding model. Some models call any two books 0.8 alike, so a similarity is
// read against how alike books usually are (0) and how alike the closest ones are (1).
export type ClosenessScale = { usual: number; close: number }
export type ClosenessScales = Partial<Record<TagAxis | 'combined', ClosenessScale>>

export function relativeCloseness(similarity: number, scale: ClosenessScale | undefined): number {
  if (!scale || scale.close <= scale.usual) return similarity
  return Math.min(1.2, Math.max(0, (similarity - scale.usual) / (scale.close - scale.usual)))
}

export type Measures = { weight?: PhraseWeight; words?: WordWeight; scales?: ClosenessScales }

export function commonnessWeight(bookCounts: Map<string, number>, totalBooks: number): PhraseWeight {
  return (phrase) => {
    if (totalBooks <= 0) return 1
    const share = (bookCounts.get(phrase) ?? 0) / totalBooks
    return 1 - Math.min(0.7, share * 4)
  }
}

function bestPair(anchor: BridgeBook, target: BridgeBook, axis: TagAxis, measures: Measures): BridgeConnection | null {
  const weight = measures.weight ?? (() => 1)
  let best: BridgeConnection | null = null
  for (const left of usableTags(anchor, axis)) {
    for (const right of usableTags(target, axis)) {
      const overlap = measures.words
        ? tellingOverlap(left.phrase, right.phrase, measures.words)
        : left.phrase === right.phrase
          ? 1
          : phraseOverlap(left.phrase, right.phrase)
      // Weighing each word already accounts for how common the phrase is.
      const specificity = measures.words ? 1 : Math.min(weight(left.phrase), weight(right.phrase))
      const strength = overlap * specificity + (left.confidence * right.confidence) / 100
      if (best && strength <= best.strength) continue
      best = {
        axis,
        anchorPhrase: left.phrase,
        anchorEvidence: left.evidence,
        targetPhrase: right.phrase,
        targetEvidence: right.evidence,
        shared: overlap >= (measures.words ? TELLING_OVERLAP : SHARED_OVERLAP),
        strength,
      }
    }
  }
  return best
}

export function scoreCandidate(
  anchor: BridgeBook,
  target: BridgeBook,
  surprise = DEFAULT_SURPRISE,
  measures: Measures = {},
): RankedCandidate | null {
  if (target.thin || target.id === anchor.id) return null
  const sameSpace = (anchor.vectorModel ?? null) === (target.vectorModel ?? null)
  const cosine = (left: number[] | undefined, right: number[] | undefined) => (sameSpace ? vectorCosine(left, right) : 0)
  const scales = (sameSpace && measures.scales) || {}
  const pairs = BRIDGE_AXES.map((axis) => bestPair(anchor, target, axis, measures))
  const axisScores = {} as Record<TagAxis, number>
  BRIDGE_AXES.forEach((axis, index) => {
    const vector = relativeCloseness(cosine(anchor.vectors[axis], target.vectors[axis]), scales[axis])
    const phrase = Math.min(1, pairs[index]?.strength ?? 0)
    axisScores[axis] = (0.6 * vector + 0.4 * phrase) * (axis === 'style' ? STYLE_FACTOR : 1)
  })
  const values = BRIDGE_AXES.map((axis) => axisScores[axis])
  if (values.every((value) => value <= 0)) return null
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const peak = Math.max(...values)
  const dial = Math.min(1, Math.max(0, surprise))
  // Familiar (0) rewards books that match on every axis inside the anchor's land.
  // Strange (1) rewards one strong axis that leads into a different land.
  const sameLand = anchor.landId !== null && anchor.landId === target.landId
  const landNudge = (sameLand ? 0.5 - dial : dial - 0.5) * 0.1
  const combined = relativeCloseness(cosine(anchor.vectors.combined, target.vectors.combined), scales.combined)
  const score = (1 - dial) * mean + dial * peak + landNudge + COMBINED_WEIGHT * (1 - dial) * combined
  const axis = BRIDGE_AXES.reduce((best, current) => (axisScores[current] > axisScores[best] ? current : best), BRIDGE_AXES[0])

  const ranked = pairs
    .filter((pair): pair is BridgeConnection => pair !== null)
    .sort((a, b) => Number(b.shared) - Number(a.shared) || b.strength - a.strength)
  const shared = ranked.filter((pair) => pair.shared).slice(0, MAX_CONNECTIONS)
  // With scales, the books as a whole must be close: one shared phrase between unlike books is a looser link.
  const looser = scales.combined
    ? combined < SOLID_CLOSENESS
    : shared.length === 0 && cosine(anchor.vectors[axis], target.vectors[axis]) < STRONG_COSINE
  const fallback = ranked.find((pair) => pair.axis === axis) ?? ranked[0]
  const connections = shared.length > 0 ? shared : fallback ? [fallback] : []
  if (connections.length === 0) return null
  return { book: target, axis: connections[0]?.shared ? connections[0].axis : axis, score, axisScores, connections, looser, avoid: false, worn: false }
}

// How much each earlier suggestion of the same book, from a different starting book, takes off its score.
export const REPEAT_PENALTY = 0.06
// After this many, it gives way to any solid match that has been suggested less, and new books are looked for.
export const MAX_REPEATS = 3

// 0 for a solid match, 1 for a looser link or a book suggested often already, 2 for a book like ones the reader disliked. Lower is offered first.
export function candidateTier(candidate: Pick<RankedCandidate, 'looser' | 'avoid' | 'worn'>): number {
  return candidate.avoid ? 2 : candidate.looser || candidate.worn ? 1 : 0
}

export function rankCandidates(
  anchor: BridgeBook,
  candidates: BridgeBook[],
  options: Measures & { surprise?: number; exclude?: Iterable<string>; aversion?: Aversion; appeal?: Appeal; suggested?: Map<string, number> } = {},
): RankedCandidate[] {
  const excluded = new Set(options.exclude ?? [])
  return candidates
    .filter((candidate) => !excluded.has(candidate.id))
    .map((candidate) => scoreCandidate(anchor, candidate, options.surprise, options))
    .filter((candidate): candidate is RankedCandidate => candidate !== null)
    .flatMap((candidate) => {
      const aversion = options.aversion?.(candidate.book) ?? 0
      if (aversion >= NEVER_AT) return []
      const appeal = options.appeal?.(candidate.book) ?? 0
      const repeats = options.suggested?.get(candidate.book.id) ?? 0
      const score = candidate.score - AVERSION_PENALTY * aversion + APPEAL_WEIGHT * appeal - REPEAT_PENALTY * repeats
      return { ...candidate, score, avoid: aversion >= AVOID_AT, worn: repeats >= MAX_REPEATS }
    })
    .sort((a, b) => candidateTier(a) - candidateTier(b) || b.score - a.score || a.book.title.localeCompare(b.book.title))
}

// A bridge should lead somewhere: a solid match on a different land wins over one at home that is about as close.
// The anchor's own land is used when its best match is clearly closer, when nothing elsewhere connects except
// loosely, or when the dial asks for the familiar (below the default). Above the default it always leads away.
export function pickBridge(anchor: BridgeBook, ranked: RankedCandidate[], surprise = DEFAULT_SURPRISE): RankedCandidate | null {
  const first = ranked[0] ?? null
  if (surprise < DEFAULT_SURPRISE || anchor.landId === null) return first
  const away = ranked.find((candidate) => candidateTier(candidate) === 0 && candidate.book.landId !== anchor.landId)
  if (!first || !away) return first
  return surprise <= DEFAULT_SURPRISE && first.score - away.score > HOME_MARGIN ? first : away
}

const AXIS_LABEL: Record<TagAxis, string> = { atmosphere: 'atmosphere', style: 'style', idea: 'idea' }

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

// A difference is a high-confidence atmosphere or idea tag on the target that the anchor has nothing like.
export function bridgeDifference(anchor: BridgeBook, target: BridgeBook, connections: BridgeConnection[]): { anchorPhrase: string; targetPhrase: string } | null {
  const cited = new Set(connections.flatMap((connection) => [connection.anchorPhrase, connection.targetPhrase]))
  for (const axis of ['atmosphere', 'idea'] as const) {
    const mine = usableTags(anchor, axis)
    const theirs = usableTags(target, axis).find(
      (tag) => !cited.has(tag.phrase) && mine.every((own) => phraseOverlap(own.phrase, tag.phrase) === 0),
    )
    const own = mine.find((tag) => !cited.has(tag.phrase))
    if (theirs && own) return { anchorPhrase: own.phrase, targetPhrase: theirs.phrase }
  }
  return null
}

export function templateExplanation(anchor: BridgeBook, target: BridgeBook, connections: BridgeConnection[], looser: boolean): { text: string; cited: string[] } {
  const [first, second] = connections
  if (!first) return { text: '', cited: [] }
  const cited: string[] = []
  const quote = (connection: BridgeConnection) => {
    cited.push(connection.anchorPhrase)
    if (connection.targetPhrase === connection.anchorPhrase) return `“${connection.anchorPhrase}”`
    cited.push(connection.targetPhrase)
    return `“${connection.anchorPhrase}” and “${connection.targetPhrase}”`
  }
  const parts: string[] = []
  if (looser) {
    cited.push(first.anchorPhrase, first.targetPhrase)
    parts.push(`A looser link. On ${AXIS_LABEL[first.axis]}, ${anchor.title} is “${first.anchorPhrase}” and ${target.title} is “${first.targetPhrase}”.`)
  } else {
    parts.push(`${anchor.title} and ${target.title} meet on ${AXIS_LABEL[first.axis]}: ${quote(first)}.`)
  }
  if (second && !looser) parts.push(`They also share ${AXIS_LABEL[second.axis]}: ${quote(second)}.`)
  const difference = bridgeDifference(anchor, target, connections)
  if (difference) {
    const sentence = `Where ${anchor.title} is “${difference.anchorPhrase}”, ${target.title} is “${difference.targetPhrase}”.`
    if (countWords([...parts, sentence].join(' ')) <= MAX_EXPLANATION_WORDS) {
      parts.push(sentence)
      cited.push(difference.anchorPhrase, difference.targetPhrase)
    }
  }
  return { text: parts.join(' '), cited }
}

const PRAISE = /\b(you'?ll love|you will love|masterpiece|must[- ]read|unforgettable|stunning|brilliant|perfect (?:for you|pick|match)|best book|life[- ]changing|beloved)\b/i

export type ExplanationCheck = { ok: true } | { ok: false; reason: string }

// The automated quality check from the PRD (6.3, 6.3.1): every cited tag must be stored on one of the two books,
// at least one must be a connection between them, and the text must stay short and free of unsupported praise.
export function checkExplanation(
  text: string,
  cited: string[],
  anchor: Pick<BridgeBook, 'tags'>,
  target: Pick<BridgeBook, 'tags'>,
  connections: BridgeConnection[],
): ExplanationCheck {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false, reason: 'The explanation is empty.' }
  if (countWords(trimmed) > MAX_EXPLANATION_WORDS) return { ok: false, reason: `The explanation is longer than ${MAX_EXPLANATION_WORDS} words.` }
  if (PRAISE.test(trimmed)) return { ok: false, reason: 'The explanation uses unsupported praise.' }
  if (cited.length === 0) return { ok: false, reason: 'The explanation cites no tags.' }
  const stored = new Set([...usableTags(anchor), ...usableTags(target)].map((tag) => tag.phrase.toLowerCase()))
  const lowered = trimmed.toLowerCase()
  for (const phrase of cited) {
    if (!stored.has(phrase.toLowerCase())) return { ok: false, reason: `“${phrase}” is not a stored tag on either book.` }
    if (!lowered.includes(phrase.toLowerCase())) return { ok: false, reason: `“${phrase}” is cited but not in the text.` }
  }
  const linked = new Set(connections.flatMap((connection) => [connection.anchorPhrase.toLowerCase(), connection.targetPhrase.toLowerCase()]))
  if (!cited.some((phrase) => linked.has(phrase.toLowerCase()))) {
    return { ok: false, reason: 'The explanation names no connection between the two books.' }
  }
  return { ok: true }
}
