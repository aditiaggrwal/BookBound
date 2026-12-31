import type { EmbeddingAxis, TagAxis, TagPhrase, TagSets } from '@bookbound/shared'

export const PROMPT_VERSION = 1
export const USABLE_CONFIDENCE = 0.6

export const TAGGING_PROMPT = `You tag books for BookBound. Return JSON only, with this shape:
{"atmosphere":[{"phrase":"","confidence":0.0,"evidence":""}],"style":[],"idea":[]}
Each list has 3 to 6 items.
phrase: 2 to 6 words, lowercase, no punctuation. Not a genre label such as fantasy. Not a plot summary.
atmosphere answers how it feels to be inside the book. Examples: uncanny wonder, cozy melancholy, creeping dread.
style answers how it is written. Examples: field-note voice, spare prose, unreliable narrator.
idea answers what it is really about. Examples: nature unbothered by humans, grief and rebuilding.
confidence is from 0 to 1. Use below 0.6 when the text barely supports the phrase.
evidence is a short quote copied word for word from the description, or one subject heading copied exactly. Every phrase needs it, style phrases too: for style, quote the words in the description that show or describe how the book is written. Do not paraphrase, join or shorten quotes with ellipses. Do not invent evidence.
Do not praise the book. Do not add events that are not in the description.`

const PHRASE_SCHEMA = {
  type: 'object',
  properties: {
    phrase: { type: 'string' },
    confidence: { type: 'number' },
    evidence: { type: 'string' },
  },
  required: ['phrase', 'confidence', 'evidence'],
}
const AXIS_SCHEMA = { type: 'array', items: PHRASE_SCHEMA, minItems: 3, maxItems: 6 }

// The JSON shape the model must return, for providers that enforce a response schema.
export const TAG_SCHEMA = {
  type: 'object',
  properties: { atmosphere: AXIS_SCHEMA, style: AXIS_SCHEMA, idea: AXIS_SCHEMA },
  required: ['atmosphere', 'style', 'idea'],
  propertyOrdering: ['atmosphere', 'style', 'idea'],
}

export class TagValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TagValidationError'
  }
}

const AXES: TagAxis[] = ['atmosphere', 'style', 'idea']

export function extractJson(text: string): unknown {
  const trimmed = text.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  return JSON.parse(fenced?.[1] ?? trimmed)
}

export function parseTagSets(raw: unknown): TagSets {
  if (!raw || typeof raw !== 'object') throw new TagValidationError('Tags must be an object.')
  const record = raw as Record<string, unknown>
  const sets = {} as TagSets
  for (const axis of AXES) {
    const list = record[axis]
    if (!Array.isArray(list)) throw new TagValidationError(`${axis} must be a list.`)
    if (list.length < 3 || list.length > 6) throw new TagValidationError(`${axis} needs 3 to 6 phrases.`)
    sets[axis] = list.map((item, index) => parsePhrase(item, `${axis} ${index + 1}`))
  }
  return sets
}

function parsePhrase(item: unknown, label: string): TagPhrase {
  if (!item || typeof item !== 'object') throw new TagValidationError(`${label} must be an object.`)
  const row = item as Record<string, unknown>
  if (typeof row.phrase !== 'string') throw new TagValidationError(`${label} needs a phrase.`)
  const phrase = row.phrase.trim()
  if (phrase.length < 2 || phrase.length > 80) throw new TagValidationError(`${label} phrase must be 2 to 80 characters.`)
  if (typeof row.confidence !== 'number' || !Number.isFinite(row.confidence) || row.confidence < 0 || row.confidence > 1) {
    throw new TagValidationError(`${label} confidence must be between 0 and 1.`)
  }
  if (typeof row.evidence !== 'string') throw new TagValidationError(`${label} needs evidence.`)
  const evidence = row.evidence.trim()
  if (evidence.length < 2 || evidence.length > 400) throw new TagValidationError(`${label} needs evidence.`)
  return { phrase, confidence: row.confidence, evidence }
}

export function isUsable(confidence: number): boolean {
  return confidence >= USABLE_CONFIDENCE
}

// Published descriptions carry typesetting leftovers: invisible hyphens inside words, words still split where a
// line once broke ("read- able"), doubled quote marks. The model quotes the words without them, so they are
// ignored on both sides. The words themselves must still match, in order.
export function foldText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/["“”„«»]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/\s*[-\u2010\u2011]\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Evidence counts as cited when it is in the source. A quote the model shortened with an ellipsis counts
// when every piece between the ellipses is in the source, in that order.
function isCited(evidence: string, haystack: string): boolean {
  const pieces = foldText(evidence)
    .split(/\s*(?:\.\s*\.\s*\.|…)\s*/)
    .map((piece) => piece.trim())
    .filter(Boolean)
  if (pieces.length === 0) return false
  let from = 0
  for (const piece of pieces) {
    const at = haystack.indexOf(piece, from)
    if (at === -1) return false
    from = at + piece.length
  }
  return true
}

// The title counts as a source too (it often carries the subtitle), and the subjects can be quoted as a list.
export function citeTags(sets: TagSets, source: { title?: string; description: string; subjects: string[] }): TagSets {
  const haystack = foldText(
    [source.title ?? '', source.description, source.subjects.join('\n'), source.subjects.join('; '), source.subjects.join(', ')].join('\n'),
  )
  const cited = {} as TagSets
  for (const axis of AXES) {
    cited[axis] = sets[axis].filter((phrase) => isCited(phrase.evidence, haystack))
    if (cited[axis].length < 3 || cited[axis].length > 6) {
      const missing = sets[axis]
        .filter((phrase) => !cited[axis].includes(phrase))
        .map((phrase) => `"${phrase.evidence}"`)
        .join(', ')
      throw new TagValidationError(`${axis} evidence is not in the description or subjects: ${missing}`)
    }
  }
  return cited
}

const FIXTURE_PHRASES: Record<TagAxis, string[]> = {
  atmosphere: ['quiet unease', 'tender melancholy', 'uncanny wonder', 'warm solitude', 'creeping dread', 'sunlit calm'],
  style: ['spare prose', 'close third person', 'lyrical description', 'plain speech', 'fragmented scenes', 'measured narration'],
  idea: ['grief and rebuilding', 'a life under observation', 'home and departure', 'power and tenderness', 'memory as a place', 'choice and consequence'],
}

function hashText(text: string): number {
  let value = 0
  for (let index = 0; index < text.length; index += 1) value = (value * 33 + text.charCodeAt(index)) >>> 0
  return value
}

export function evidencePool(description: string, subjects: string[]): string[] {
  const sentences = description
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 20)
  const pool = [...sentences, ...subjects.map((subject) => subject.trim()).filter(Boolean)]
  if (pool.length === 0 && description.trim()) pool.push(description.trim().slice(0, 180))
  return pool
}

export function fixtureTags(input: { title: string; description: string; subjects: string[] }): TagSets {
  const pool = evidencePool(input.description, input.subjects)
  if (pool.length === 0) throw new TagValidationError('Not enough text to tag this book.')
  const start = hashText(input.title)
  const sets = {} as TagSets
  AXES.forEach((axis, axisIndex) => {
    const phrases = FIXTURE_PHRASES[axis]
    sets[axis] = [0, 1, 2, 3].map((offset) => ({
      phrase: phrases[(start + axisIndex * 3 + offset) % phrases.length] ?? phrases[0],
      confidence: 0.74,
      evidence: pool[(start + offset) % pool.length] ?? pool[0],
    }))
  })
  return citeTags(sets, input)
}

export function isThinBook(description: string | null, subjects: string[]): boolean {
  const text = (description ?? '').replace(/\s+/g, ' ').trim()
  return text.length < 120 && subjects.length < 2
}

export function fixturePrivateTags(review: string): Array<TagPhrase & { axis: TagAxis }> {
  const sentences = review
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 20)
  if (sentences.length === 0 && review.trim().length >= 40) sentences.push(review.trim().slice(0, 180))
  return sentences.slice(0, 3).flatMap((evidence) => {
    const phrase = evidence
      .replace(/[^a-zA-Z\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 5)
      .join(' ')
      .toLowerCase()
    if (phrase.length < 2 || phrase.length > 80) return []
    if (!foldText(review).includes(foldText(evidence))) return []
    return [{ axis: 'idea' as const, phrase, confidence: 0.7, evidence }]
  })
}

// The texts a book's four vectors are built from: one per tag axis, plus the description with every phrase.
export function embeddingTexts(description: string, phrases: Record<TagAxis, string[]>): Array<{ axis: EmbeddingAxis; text: string }> {
  return [
    ...AXES.map((axis) => ({ axis, text: phrases[axis].join('; ') })),
    { axis: 'combined' as const, text: `${description}\n${AXES.flatMap((axis) => phrases[axis]).join('; ')}` },
  ]
}
