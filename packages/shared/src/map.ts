const PLACEHOLDER_PHRASES = new Set([
  'quiet unease',
  'tender melancholy',
  'uncanny wonder',
  'warm solitude',
  'creeping dread',
  'sunlit calm',
  'spare prose',
  'close third person',
  'lyrical description',
  'plain speech',
  'fragmented scenes',
  'measured narration',
  'grief and rebuilding',
  'a life under observation',
  'home and departure',
  'power and tenderness',
  'memory as a place',
  'choice and consequence',
])

export function isPlaceholderPhrase(phrase: string): boolean {
  return PLACEHOLDER_PHRASES.has(phrase)
}

const LANDS = [
  { id: 'longing', name: 'Longing', words: ['longing', 'wistful', 'nostalgia', 'nostalgic', 'bittersweet', 'melancholy', 'yearning'] },
  { id: 'romance', name: 'Romance', words: ['romantic', 'romance', 'intimacy', 'intimate'] },
  { id: 'dread', name: 'Dread', words: ['dread', 'haunting', 'danger', 'unease', 'unsettling', 'ominous', 'foreboding', 'menace'] },
  { id: 'mystery', name: 'Mystery', words: ['mystery', 'secrets', 'secret'] },
  { id: 'isolation', name: 'Isolation', words: ['isolation', 'claustrophobic', 'solitude'] },
  { id: 'wonder', name: 'Wonder', words: ['wonder', 'enchanted', 'magical', 'awe'] },
  { id: 'home', name: 'Home', words: ['domestic', 'family', 'gentle'] },
  { id: 'history', name: 'History', words: ['historical', 'history'] },
  { id: 'summer', name: 'Summer', words: ['summer'] },
] as const

const MIN_LAND_SIZE = 3

export type MapTag = {
  axis: string
  phrase: string
  confidence: number
  usable?: boolean
}

export type MapBookInput = {
  id: string
  title: string
  authors: string[]
  coverUrl: string | null
  thin?: boolean
  rating?: number | null
  tags: MapTag[]
}

export type MapMember = {
  bookId: string
  title: string
  authors: string[]
  coverUrl: string | null
  phrase: string
}

export type MapLand = {
  id: string
  name: string
  books: MapMember[]
}

function placeBook(book: MapBookInput): { member: MapMember; landId: string | null } | null {
  const real = book.tags
    .filter((tag) => tag.usable !== false && !PLACEHOLDER_PHRASES.has(tag.phrase))
    .sort((a, b) => atmosphereFirst(a.axis, b.axis) || b.confidence - a.confidence)
  if (real.length === 0) return null
  const atmosphere = real.filter((tag) => tag.axis === 'atmosphere')
  const placed = atmosphere.map((tag) => ({ tag, land: landFor(tag.phrase) })).find((item) => item.land)
  return {
    member: {
      bookId: book.id,
      title: book.title,
      authors: book.authors,
      coverUrl: book.coverUrl,
      phrase: placed?.tag.phrase ?? atmosphere[0]?.phrase ?? real[0].phrase,
    },
    landId: placed?.land?.id ?? null,
  }
}

// Unread books sit on the land their strongest mood belongs to, the same rule read books follow. They make that
// land misty; they never change its read count.
export function placeUnread(books: MapBookInput[], landIds: Iterable<string>): Map<string, MapMember[]> {
  const formed = new Set(landIds)
  const out = new Map<string, MapMember[]>()
  for (const book of books) {
    if (book.thin) continue
    const placed = placeBook(book)
    if (!placed?.landId || !formed.has(placed.landId)) continue
    const list = out.get(placed.landId) ?? []
    list.push(placed.member)
    out.set(placed.landId, list)
  }
  for (const list of out.values()) list.sort((a, b) => a.title.localeCompare(b.title))
  return out
}

export function buildLands(books: MapBookInput[]): { lands: MapLand[]; forming: MapMember[] } {
  const grouped = new Map<string, MapMember[]>()
  const forming: MapMember[] = []

  for (const book of books) {
    const placed = placeBook(book)
    if (!placed) continue
    if (!placed.landId) {
      forming.push(placed.member)
      continue
    }
    const list = grouped.get(placed.landId) ?? []
    list.push(placed.member)
    grouped.set(placed.landId, list)
  }

  const lands: MapLand[] = []
  for (const land of LANDS) {
    const members = grouped.get(land.id) ?? []
    if (members.length < MIN_LAND_SIZE) {
      forming.push(...members)
      continue
    }
    members.sort((a, b) => a.title.localeCompare(b.title))
    lands.push({ id: land.id, name: land.name, books: members })
  }
  forming.sort((a, b) => a.title.localeCompare(b.title))
  lands.sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name))
  return { lands, forming }
}

export type LinkBook = {
  bookId: string
  title: string
  authors: string[]
  coverUrl: string | null
  phrase: string
  unread: boolean
}

export type LandLink = {
  id: string
  fromLandId: string
  fromLand: string
  toLandId: string
  toLand: string
  unknown: boolean
  bookCount: number
  books: LinkBook[]
}

const LINK_BOOKS = 12
const VISIBLE_PATHS = 3
const MIN_VISIBLE_BOOKS = 2

export function visiblePaths(links: LandLink[], landId: string): LandLink[] {
  const touching = links
    .filter((link) => !link.unknown && (link.fromLandId === landId || link.toLandId === landId))
    .sort((a, b) => b.bookCount - a.bookCount || otherLand(a, landId).localeCompare(otherLand(b, landId)))
  const strong = touching.filter((link) => link.bookCount >= MIN_VISIBLE_BOOKS)
  const chosen = (strong.length > 0 ? strong : touching).slice(0, VISIBLE_PATHS)
  const unknown = links.filter((link) => link.unknown && link.fromLandId === landId)
  return [...chosen, ...unknown]
}

function otherLand(link: LandLink, landId: string) {
  return link.fromLandId === landId ? link.toLand : link.fromLand
}

export function landLinks(
  readBooks: MapBookInput[],
  unreadBooks: MapBookInput[],
  lands: Array<{ id: string; name: string; bookIds: string[] }>,
): LandLink[] {
  const formed = new Map(lands.map((land) => [land.id, land]))
  const members = new Map(lands.map((land) => [land.id, new Set(land.bookIds)]))
  const phrases = new Map<string, Map<string, number>>()
  for (const land of lands) {
    const counts = new Map<string, number>()
    for (const book of readBooks) {
      if (!members.get(land.id)?.has(book.id) || book.thin) continue
      for (const tag of realTags(book)) counts.set(tag.phrase, (counts.get(tag.phrase) ?? 0) + 1)
    }
    phrases.set(land.id, counts)
  }
  const unreadIds = new Set(unreadBooks.map((book) => book.id))
  const byPair = new Map<string, { from: (typeof lands)[number]; to: (typeof lands)[number]; books: LinkBook[] }>()
  const seen = new Set<string>()
  for (const book of [...readBooks, ...unreadBooks]) {
    if (book.thin || seen.has(book.id)) continue
    seen.add(book.id)
    const hits = atmosphereHits(book).filter((hit) => formed.has(hit.id))
    for (let i = 0; i < hits.length; i++) {
      for (let j = i + 1; j < hits.length; j++) {
        const [from, to] = [hits[i], hits[j]].sort((a, b) => a.id.localeCompare(b.id))
        const key = `${from.id}:${to.id}`
        const entry = byPair.get(key) ?? { from: formed.get(from.id)!, to: formed.get(to.id)!, books: [] }
        entry.books.push(linkBook(book, `${from.phrase} · ${to.phrase}`, unreadIds.has(book.id)))
        byPair.set(key, entry)
      }
    }
  }

  const links: LandLink[] = [...byPair.values()].map((entry) => {
    const books = entry.books.sort(byTitle)
    return {
      id: `${entry.from.id}:${entry.to.id}`,
      fromLandId: entry.from.id,
      fromLand: entry.from.name,
      toLandId: entry.to.id,
      toLand: entry.to.name,
      unknown: false,
      bookCount: books.length,
      books: books.slice(0, LINK_BOOKS),
    }
  })

  let branch: { score: number; title: string; from: (typeof lands)[number]; to: { id: string; name: string }; book: LinkBook } | null = null
  for (const book of unreadBooks) {
    if (book.thin) continue
    const nextName = moodLand(book)
    const next = nextName ? LANDS.find((land) => land.name === nextName) : undefined
    if (!next || formed.has(next.id)) continue
    let best: { score: number; land: (typeof lands)[number]; phrase: string } | null = null
    for (const land of lands) {
      const shared = sharedWith(book, phrases.get(land.id) ?? new Map())
      const onLand = members.get(land.id)?.has(book.id) || atmosphereHits(book).some((hit) => hit.id === land.id)
      if (!shared && !onLand) continue
      const score = (onLand ? 8 : 0) + (shared?.score ?? 0)
      if (!best || score > best.score) {
        best = { score, land, phrase: shared?.phrase ?? atmosphereHits(book).find((hit) => hit.id === land.id)?.phrase ?? '' }
      }
    }
    if (!best || best.score <= 0) continue
    if (!branch || best.score > branch.score || (best.score === branch.score && book.title < branch.title)) {
      branch = { score: best.score, title: book.title, from: best.land, to: next, book: linkBook(book, best.phrase, true) }
    }
  }
  const unknown: LandLink[] = []
  if (branch) {
    const more = unreadBooks
      .filter((book) => !book.thin && book.id !== branch.book.bookId && moodLand(book) === branch.to.name)
      .filter((book) => members.get(branch.from.id)?.has(book.id) || atmosphereHits(book).some((hit) => hit.id === branch.from.id) || sharedWith(book, phrases.get(branch.from.id) ?? new Map()))
      .map((book) => linkBook(book, sharedWith(book, phrases.get(branch.from.id) ?? new Map())?.phrase ?? '', true))
    const books = [branch.book, ...more].sort(byTitle)
    unknown.push({
      id: `unknown:${branch.from.id}:${branch.to.id}`,
      fromLandId: branch.from.id,
      fromLand: branch.from.name,
      toLandId: branch.to.id,
      toLand: branch.to.name,
      unknown: true,
      bookCount: books.length,
      books: books.slice(0, LINK_BOOKS),
    })
  }
  for (const shore of discoveryShores(unreadBooks, formed, phrases, lands)) {
    if (unknown.length >= 2) break
    unknown.push(shore)
  }
  links.push(...unknown)

  return links.sort((a, b) => a.fromLand.localeCompare(b.fromLand) || a.toLand.localeCompare(b.toLand))
}

const MIN_SHORE_BOOKS = 4
const LAND_WORDS = new Set<string>(LANDS.flatMap((land) => [...land.words]))
const SHORE_STOP = new Set([
  'about', 'after', 'again', 'along', 'around', 'being', 'clear', 'could', 'deep', 'dark', 'emotional', 'every',
  'feeling', 'great', 'heavy', 'human', 'light', 'never', 'other', 'people', 'perspective', 'quiet', 'reality',
  'sense', 'social', 'still', 'story', 'tense', 'tension', 'their', 'there', 'these', 'those', 'under', 'weight',
  'where', 'which', 'while', 'world', 'would',
])

function discoveryShores(
  unreadBooks: MapBookInput[],
  formed: Map<string, { id: string; name: string; bookIds: string[] }>,
  phrases: Map<string, Map<string, number>>,
  lands: Array<{ id: string; name: string; bookIds: string[] }>,
): LandLink[] {
  if (lands.length === 0) return []
  const candidates = unreadBooks.filter((book) => !book.thin && offIsland(book, formed))
  const byWord = new Map<string, MapBookInput[]>()
  for (const book of candidates) {
    for (const word of shoreWords(book)) {
      const list = byWord.get(word) ?? []
      list.push(book)
      byWord.set(word, list)
    }
  }
  const ranked = [...byWord.entries()]
    .filter(([, books]) => books.length >= MIN_SHORE_BOOKS)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  const shores: LandLink[] = []
  const used = new Set<string>()
  for (const [word, grouped] of ranked) {
    if (shores.length >= 2) break
    const fresh = grouped.filter((book) => !used.has(book.id))
    if (fresh.length < MIN_SHORE_BOOKS) continue
    for (const book of fresh) used.add(book.id)
    const from = departure(fresh, phrases, lands)
    const books = fresh.map((book) => linkBook(book, phraseWith(book, word), true)).sort(byTitle)
    shores.push({
      id: `unknown:${from.id}:${word}`,
      fromLandId: from.id,
      fromLand: from.name,
      toLandId: word,
      toLand: word.charAt(0).toUpperCase() + word.slice(1),
      unknown: true,
      bookCount: books.length,
      books: books.slice(0, LINK_BOOKS),
    })
  }
  return shores
}

function offIsland(book: MapBookInput, formed: Map<string, { id: string }>): boolean {
  const atmosphere = realTags(book).filter((tag) => tag.axis === 'atmosphere')
  if (atmosphere.length === 0) return false
  return atmosphereHits(book).every((hit) => !formed.has(hit.id))
}

function shoreWords(book: MapBookInput): string[] {
  const words = new Set<string>()
  for (const tag of realTags(book)) {
    if (tag.axis !== 'atmosphere') continue
    for (const word of tag.phrase.toLowerCase().split(/\s+/)) {
      if (word.length < 6 || SHORE_STOP.has(word) || LAND_WORDS.has(word)) continue
      words.add(word)
    }
  }
  return [...words]
}

function phraseWith(book: MapBookInput, word: string): string {
  return realTags(book).find((tag) => tag.axis === 'atmosphere' && tag.phrase.toLowerCase().split(/\s+/).includes(word))?.phrase ?? ''
}

function departure(
  books: MapBookInput[],
  phrases: Map<string, Map<string, number>>,
  lands: Array<{ id: string; name: string; bookIds: string[] }>,
): { id: string; name: string } {
  let best: { land: { id: string; name: string }; score: number } | null = null
  for (const land of lands) {
    const score = books.reduce((sum, book) => sum + (sharedWith(book, phrases.get(land.id) ?? new Map())?.score ?? 0), 0)
    if (!best || score > best.score || (score === best.score && land.name.localeCompare(best.land.name) < 0)) best = { land, score }
  }
  return best?.land ?? lands[0]
}

function atmosphereHits(book: MapBookInput): Array<{ id: string; name: string; phrase: string }> {
  const hits: Array<{ id: string; name: string; phrase: string }> = []
  const seen = new Set<string>()
  for (const tag of realTags(book)) {
    if (tag.axis !== 'atmosphere') continue
    const land = landFor(tag.phrase)
    if (!land || seen.has(land.id)) continue
    seen.add(land.id)
    hits.push({ id: land.id, name: land.name, phrase: tag.phrase })
  }
  return hits
}

function sharedWith(book: MapBookInput, counts: Map<string, number>): { phrase: string; score: number } | null {
  let best: { phrase: string; score: number } | null = null
  const seen = new Set<string>()
  for (const tag of realTags(book)) {
    if (tag.axis === 'style' || seen.has(tag.phrase)) continue
    seen.add(tag.phrase)
    const count = counts.get(tag.phrase) ?? 0
    if (count === 0) continue
    const score = (tag.axis === 'idea' ? 4 : 2) + Math.min(count, 4) * 0.25
    if (!best || score > best.score) best = { phrase: tag.phrase, score }
  }
  return best
}

function linkBook(book: MapBookInput, phrase: string, unread: boolean): LinkBook {
  return { bookId: book.id, title: book.title, authors: book.authors, coverUrl: book.coverUrl, phrase, unread }
}

function byTitle(a: LinkBook, b: LinkBook) {
  if (a.unread !== b.unread) return a.unread ? 1 : -1
  return a.title.localeCompare(b.title)
}

function realTags(book: MapBookInput): MapTag[] {
  return book.tags
    .filter((tag) => tag.usable !== false && !PLACEHOLDER_PHRASES.has(tag.phrase))
    .sort((a, b) => b.confidence - a.confidence)
}

export function moodLandOf(book: MapBookInput): { id: string; name: string } | null {
  for (const tag of realTags(book)) {
    if (tag.axis !== 'atmosphere') continue
    const land = landFor(tag.phrase)
    if (land) return { id: land.id, name: land.name }
  }
  return null
}

function moodLand(book: MapBookInput): string | null {
  for (const tag of realTags(book)) {
    if (tag.axis !== 'atmosphere') continue
    const land = landFor(tag.phrase)
    if (land) return land.name
  }
  return null
}

function landFor(phrase: string): (typeof LANDS)[number] | undefined {
  const words = new Set(phrase.toLowerCase().split(/\s+/))
  return LANDS.find((land) => land.words.some((word) => words.has(word)))
}

function atmosphereFirst(a: string, b: string): number {
  return (a === 'atmosphere' ? 0 : 1) - (b === 'atmosphere' ? 0 : 1)
}
