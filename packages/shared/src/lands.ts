import { isPlaceholderPhrase } from './map'

// Lands are clusters of a reader's books by mood and idea (PRD 5.3), kept stable between visits (PRD 5.4).
// Everything here is pure: the API loads vectors and stored lands, calls these, and writes the result.

export const MIN_LANDS = 5
export const MAX_LANDS = 9
export const MIN_LAND_BOOKS = 3
export const MAX_UNKNOWN = 4
// A land is renamed (unless the reader named it) once this share of its books has changed since it was named.
export const RENAME_DRIFT = 0.4

export const BIOMES = ['home', 'romance', 'mystery', 'dread', 'wonder', 'history', 'isolation', 'longing', 'summer'] as const
export type Biome = (typeof BIOMES)[number]

export type LandTag = { axis: string; phrase: string; usable?: boolean }

export type LandBook = {
  id: string
  read: boolean
  vector: number[]
  tags: LandTag[]
}

export type Slot = { x: number; y: number }

// Positions on the map, in percent of its width and height. The first slot is the centre.
export const LAND_SLOTS: Slot[] = [
  { x: 42, y: 58 },
  { x: 40, y: 28 },
  { x: 66, y: 40 },
  { x: 14, y: 26 },
  { x: 14, y: 62 },
  { x: 88, y: 22 },
  { x: 88, y: 64 },
  { x: 20, y: 88 },
  { x: 72, y: 86 },
]

export const UNKNOWN_SLOTS: Slot[] = [
  { x: 63, y: 10 },
  { x: 46, y: 90 },
  { x: 92, y: 44 },
  { x: 6, y: 44 },
]

type NameEntry = { name: string; biomes: Biome[]; words: string[] }

// Human-written names come first (PRD 5.3); a cluster gets a generated name only when none of these fit.
const NAMES: NameEntry[] = [
  { name: 'Cozy & Comforting', biomes: ['home', 'summer'], words: ['cozy', 'comforting', 'warm', 'warmth', 'gentle', 'heartwarming', 'hopeful', 'charming', 'sweet', 'tender', 'uplifting'] },
  { name: 'Romance & Longing', biomes: ['romance', 'longing'], words: ['romantic', 'romance', 'longing', 'yearning', 'love', 'desire', 'chemistry', 'swoon', 'flirtatious'] },
  { name: 'Mystery & Suspense', biomes: ['mystery', 'dread'], words: ['mystery', 'suspense', 'suspenseful', 'secrets', 'secret', 'twisty', 'puzzle', 'investigation', 'thriller', 'tense', 'deception'] },
  { name: 'Dark & Unsettling', biomes: ['dread', 'mystery'], words: ['dread', 'haunting', 'unsettling', 'eerie', 'menace', 'ominous', 'creeping', 'sinister', 'horror', 'dark', 'disturbing', 'chilling'] },
  { name: 'Wonder & Enchantment', biomes: ['wonder', 'romance'], words: ['wonder', 'magical', 'magic', 'enchanted', 'enchanting', 'whimsical', 'dreamlike', 'fantastical', 'mythic', 'awe', 'fairy'] },
  { name: 'History & Memory', biomes: ['history', 'longing'], words: ['historical', 'history', 'memory', 'past', 'war', 'wartime', 'era', 'generational', 'ancestral', 'legacy', 'colonial'] },
  { name: 'Solitude & Wilds', biomes: ['isolation', 'longing'], words: ['isolation', 'isolated', 'solitude', 'lonely', 'loneliness', 'wilderness', 'stark', 'desolate', 'remote', 'survival', 'nature', 'wild'] },
  { name: 'Grief & Bittersweet', biomes: ['longing', 'isolation'], words: ['grief', 'melancholy', 'melancholic', 'bittersweet', 'loss', 'mourning', 'nostalgic', 'wistful', 'sorrow', 'heartbreak'] },
  { name: 'Wit & Sunlight', biomes: ['summer', 'home'], words: ['summer', 'sunny', 'sunlit', 'breezy', 'beach', 'playful', 'witty', 'wit', 'banter', 'humor', 'humorous', 'funny', 'comedic', 'lighthearted'] },
  { name: 'Character-Driven', biomes: ['home', 'longing'], words: ['character', 'introspective', 'interior', 'intimate', 'quiet', 'reflective', 'personal', 'emotional'] },
  { name: 'Ideas & Inquiry', biomes: ['wonder', 'isolation'], words: ['philosophical', 'analytical', 'intellectual', 'scientific', 'science', 'ideas', 'curiosity', 'inquiry', 'thought', 'research'] },
  { name: 'Adventure & Travel', biomes: ['summer', 'isolation'], words: ['adventure', 'adventurous', 'journey', 'travel', 'expedition', 'quest', 'voyage', 'exploration', 'escape'] },
  { name: 'Family & Home', biomes: ['home', 'history'], words: ['family', 'familial', 'domestic', 'sibling', 'siblings', 'mother', 'father', 'motherhood', 'kinship', 'marriage'] },
  { name: 'Power & Ambition', biomes: ['dread', 'history'], words: ['power', 'ambition', 'political', 'politics', 'rivalry', 'corruption', 'empire', 'class', 'status', 'control'] },
]

const MIN_NAME_SCORE = 0.06

const STOP = new Set([
  'and', 'the', 'with', 'from', 'into', 'about', 'that', 'this', 'their', 'over', 'under', 'between', 'through',
  'sense', 'feeling', 'story', 'stories', 'narrative', 'prose', 'tone', 'voice', 'life', 'lives', 'world', 'human',
  'deep', 'deeply', 'quietly', 'very', 'subtle', 'heavy', 'light', 'driven', 'atmosphere',
])

// ---------- vectors ----------

export function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0))
  if (norm === 0) return vector.slice()
  return vector.map((value) => value / norm)
}

export function dot(left: number[], right: number[]): number {
  let sum = 0
  for (let index = 0; index < left.length; index += 1) sum += (left[index] ?? 0) * (right[index] ?? 0)
  return sum
}

// The vector a book is clustered by: its atmosphere and idea vectors, each normalized, added, normalized again.
export function moodVector(atmosphere: number[] | undefined, idea: number[] | undefined): number[] | null {
  if (!atmosphere || !idea || atmosphere.length === 0 || atmosphere.length !== idea.length) return null
  const a = normalize(atmosphere)
  const b = normalize(idea)
  return normalize(a.map((value, index) => value + (b[index] ?? 0)))
}

export function centroidOf(vectors: number[][]): number[] {
  if (vectors.length === 0) return []
  const sum = new Array<number>(vectors[0]!.length).fill(0)
  for (const vector of vectors) for (let index = 0; index < sum.length; index += 1) sum[index]! += vector[index] ?? 0
  return normalize(sum)
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashIds(ids: string[]): number {
  let hash = 2166136261
  for (const id of ids) for (let index = 0; index < id.length; index += 1) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619)
  return hash >>> 0
}

// ---------- clustering ----------

type Clustering = { assignment: number[]; centroids: number[][]; inertia: number }

// Spherical k-means (cosine), seeded k-means++ so the same library always gives the same lands.
export function kMeans(vectors: number[][], k: number, seed: number, iterations = 60): Clustering {
  const random = seededRandom(seed)
  const n = vectors.length
  const centroids: number[][] = [vectors[Math.floor(random() * n)]!.slice()]
  while (centroids.length < k) {
    const distances = vectors.map((vector) => Math.max(0, 1 - Math.max(...centroids.map((centroid) => dot(vector, centroid)))))
    const total = distances.reduce((sum, value) => sum + value, 0)
    let pick = random() * total
    let chosen = 0
    for (let index = 0; index < n; index += 1) {
      pick -= distances[index]!
      if (pick <= 0) {
        chosen = index
        break
      }
    }
    centroids.push(vectors[chosen]!.slice())
  }
  const assignment = new Array<number>(n).fill(0)
  for (let round = 0; round < iterations; round += 1) {
    let moved = false
    for (let index = 0; index < n; index += 1) {
      let best = 0
      let bestSim = -Infinity
      for (let c = 0; c < k; c += 1) {
        const sim = dot(vectors[index]!, centroids[c]!)
        if (sim > bestSim) {
          bestSim = sim
          best = c
        }
      }
      if (assignment[index] !== best) moved = true
      assignment[index] = best
    }
    for (let c = 0; c < k; c += 1) {
      const members = vectors.filter((_, index) => assignment[index] === c)
      if (members.length > 0) centroids[c] = centroidOf(members)
    }
    if (!moved && round > 0) break
  }
  const inertia = vectors.reduce((sum, vector, index) => sum + (1 - dot(vector, centroids[assignment[index]!]!)), 0)
  return { assignment, centroids, inertia }
}

// Mean silhouette with cosine distance, on a fixed sample so large libraries stay fast.
export function silhouette(vectors: number[][], assignment: number[], k: number, seed: number, sampleSize = 500): number {
  const random = seededRandom(seed ^ 0x9e3779b9)
  const indexes = vectors.map((_, index) => index)
  for (let index = indexes.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    ;[indexes[index], indexes[swap]] = [indexes[swap]!, indexes[index]!]
  }
  const sample = indexes.slice(0, Math.min(sampleSize, indexes.length))
  let total = 0
  let counted = 0
  for (const i of sample) {
    const own = assignment[i]!
    const sums = new Array<number>(k).fill(0)
    const counts = new Array<number>(k).fill(0)
    for (const j of sample) {
      if (i === j) continue
      const cluster = assignment[j]!
      sums[cluster]! += 1 - dot(vectors[i]!, vectors[j]!)
      counts[cluster]! += 1
    }
    if (counts[own] === 0) continue
    const a = sums[own]! / counts[own]!
    let b = Infinity
    for (let c = 0; c < k; c += 1) if (c !== own && counts[c]! > 0) b = Math.min(b, sums[c]! / counts[c]!)
    if (!Number.isFinite(b)) continue
    total += (b - a) / Math.max(a, b)
    counted += 1
  }
  return counted === 0 ? -1 : total / counted
}

export type Cluster = { bookIds: string[]; centroid: number[] }

// Picks 5 to 9 clusters, whichever separates the books best. Smaller libraries get fewer.
export function clusterBooks(books: LandBook[]): Cluster[] {
  if (books.length < MIN_LAND_BOOKS) return []
  const ordered = [...books].sort((a, b) => a.id.localeCompare(b.id))
  const vectors = ordered.map((book) => normalize(book.vector))
  const seed = hashIds(ordered.map((book) => book.id))
  const most = Math.min(MAX_LANDS, Math.floor(ordered.length / MIN_LAND_BOOKS))
  const least = Math.min(MIN_LANDS, most)
  let best: { clustering: Clustering; k: number; score: number } | null = null
  for (let k = Math.max(1, least); k <= most; k += 1) {
    let clustering: Clustering | null = null
    for (let restart = 0; restart < 8; restart += 1) {
      const attempt = kMeans(vectors, k, seed + restart * 7919 + k)
      if (!clustering || attempt.inertia < clustering.inertia) clustering = attempt
    }
    const score = k === 1 ? 0 : silhouette(vectors, clustering!.assignment, k, seed)
    if (!best || score > best.score) best = { clustering: clustering!, k, score }
  }
  if (!best) return []
  const clusters: Cluster[] = []
  for (let c = 0; c < best.k; c += 1) {
    const members = ordered.filter((_, index) => best!.clustering.assignment[index] === c)
    if (members.length === 0) continue
    clusters.push({ bookIds: members.map((book) => book.id), centroid: centroidOf(members.map((book) => normalize(book.vector))) })
  }
  return clusters.sort((a, b) => b.bookIds.length - a.bookIds.length)
}

// ---------- naming ----------

function moodWords(book: Pick<LandBook, 'tags'>): Set<string> {
  const out = new Set<string>()
  for (const tag of book.tags) {
    if (tag.usable === false || isPlaceholderPhrase(tag.phrase) || (tag.axis !== 'atmosphere' && tag.axis !== 'idea')) continue
    for (const word of tag.phrase.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/)) {
      if (word.length >= 3 && !STOP.has(word)) out.add(word)
    }
  }
  return out
}

// How much more often each word appears in this group than in the whole library.
export function distinctiveWords(group: LandBook[], all: LandBook[]): Map<string, number> {
  const share = (books: LandBook[]) => {
    const counts = new Map<string, number>()
    for (const book of books) for (const word of moodWords(book)) counts.set(word, (counts.get(word) ?? 0) + 1)
    return new Map([...counts].map(([word, count]) => [word, count / Math.max(1, books.length)]))
  }
  const inside = share(group)
  const overall = share(all)
  const out = new Map<string, number>()
  for (const [word, value] of inside) {
    const lift = value - (overall.get(word) ?? 0)
    if (lift > 0) out.set(word, lift)
  }
  return out
}

function nameScore(entry: NameEntry, words: Map<string, number>): number {
  return entry.words.reduce((sum, word) => sum + (words.get(word) ?? 0), 0)
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1)
}

// A place name for each island picture, for a land whose books have no mood words to name it by yet.
const SHORE_NAMES: Record<Biome, string> = {
  romance: 'Rose Harbour',
  wonder: 'Starlit Isle',
  isolation: 'The Far Reach',
  longing: 'Lantern Point',
  home: 'Hearthside',
  mystery: 'Hollow Cove',
  dread: 'Shadowfen',
  history: 'Old Stones',
  summer: 'Sunward Isle',
}

const SPARE_NAMES = ['Quiet Harbour', 'Driftwood Isle', 'Morning Shore', 'The Long Bay', 'Lamplight Isle', 'Saltmarsh', 'Windward Isle']

const PLACEHOLDER_NAME = /^Land \d+$/

// "Land 9" and the like: what older maps called a land they could not name.
export function isPlaceholderName(name: string): boolean {
  return PLACEHOLDER_NAME.test(name)
}

export function generatedName(words: Map<string, number>, taken: Set<string>, biome?: Biome): string {
  const ranked = [...words.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([word]) => word)
  for (let first = 0; first < ranked.length; first += 1) {
    for (let second = first + 1; second < ranked.length; second += 1) {
      const name = `${titleCase(ranked[first]!)} & ${titleCase(ranked[second]!)}`
      if (!taken.has(name)) return name
    }
  }
  const single = ranked.find((word) => !taken.has(titleCase(word)))
  if (single) return titleCase(single)
  // No words to go on: a written name that suits the island's picture, then its place name, then any free one.
  const suited = biome ? NAMES.find((entry) => entry.biomes[0] === biome && !taken.has(entry.name)) : undefined
  if (suited) return suited.name
  if (biome && !taken.has(SHORE_NAMES[biome])) return SHORE_NAMES[biome]
  const spare = [...Object.values(SHORE_NAMES), ...SPARE_NAMES].find((name) => !taken.has(name))
  if (spare) return spare
  let index = 2
  while (taken.has(`Isle ${index}`)) index += 1
  return `Isle ${index}`
}

export type NamedGroup = { name: string; biome: Biome }

// Names every group at once so no two share a name or an island picture.
// `fixed` holds groups that keep what they have (stable or reader-named lands); they only reserve it.
export function nameGroups(
  groups: LandBook[][],
  all: LandBook[],
  fixed: Array<{ name: string; biome: Biome }> = [],
): NamedGroup[] {
  const words = groups.map((group) => distinctiveWords(group, all))
  const takenNames = new Set(fixed.map((entry) => entry.name))
  const takenBiomes = new Set<Biome>(fixed.map((entry) => entry.biome))
  const out: Array<NamedGroup | null> = groups.map(() => null)
  const pairs: Array<{ group: number; entry: NameEntry; score: number }> = []
  groups.forEach((_, group) => {
    for (const entry of NAMES) {
      const score = nameScore(entry, words[group]!)
      if (score >= MIN_NAME_SCORE) pairs.push({ group, entry, score })
    }
  })
  pairs.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
  const chosen = new Map<number, NameEntry>()
  for (const pair of pairs) {
    if (chosen.has(pair.group) || takenNames.has(pair.entry.name)) continue
    chosen.set(pair.group, pair.entry)
    takenNames.add(pair.entry.name)
  }
  // Biomes: a named group takes its preferred free picture; the rest take whichever free one fits their words best.
  const order = groups.map((_, index) => index).sort((a, b) => groups[b]!.length - groups[a]!.length)
  for (const group of order) {
    const entry = chosen.get(group)
    const preferred = entry?.biomes ?? []
    let biome = preferred.find((candidate) => !takenBiomes.has(candidate))
    if (!biome) {
      const ranked = NAMES.map((candidate) => ({ candidate, score: nameScore(candidate, words[group]!) }))
        .sort((a, b) => b.score - a.score)
        .flatMap((item) => item.candidate.biomes)
      biome = ranked.find((candidate) => !takenBiomes.has(candidate)) ?? BIOMES.find((candidate) => !takenBiomes.has(candidate)) ?? BIOMES[group % BIOMES.length]!
    }
    takenBiomes.add(biome)
    const name = entry?.name ?? generatedName(words[group]!, takenNames, biome)
    takenNames.add(name)
    out[group] = { name, biome }
  }
  return out as NamedGroup[]
}

// Each land's distinctive mood words, for placing books whose vectors cannot be compared with the land's
// (a different embedding model, mid re-embed) by what their tags say instead.
export function landWordProfiles(groups: Array<{ id: string; books: LandBook[] }>, all: LandBook[]): Map<string, Map<string, number>> {
  return new Map(groups.map((group) => [group.id, distinctiveWords(group.books, all)]))
}

export function landByWords(book: Pick<LandBook, 'tags'>, profiles: Map<string, Map<string, number>>): string | null {
  const words = moodWords(book)
  let best: string | null = null
  let bestScore = 0
  for (const [id, lift] of profiles) {
    let score = 0
    for (const word of words) score += lift.get(word) ?? 0
    if (score > bestScore) {
      bestScore = score
      best = id
    }
  }
  return best
}

// ---------- layout ----------

function distance(a: Slot, b: Slot): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

// Biggest land in the centre; then each land goes where it sits closest to the lands it is most like.
// `pinned` maps a group index to a position it must keep (an existing or reader-moved land).
export function layoutGroups(centroids: number[][], sizes: number[], pinned: Map<number, Slot> = new Map()): Slot[] {
  const count = centroids.length
  const out: Array<Slot | null> = centroids.map((_, index) => pinned.get(index) ?? null)
  const used = (slot: Slot) => out.some((placed) => placed && distance(placed, slot) < 6)
  const free = () => LAND_SLOTS.filter((slot) => !used(slot))
  const sim = (a: number, b: number) => dot(centroids[a]!, centroids[b]!)
  const order = centroids.map((_, index) => index).filter((index) => !out[index]).sort((a, b) => sizes[b]! - sizes[a]!)
  for (const index of order) {
    const options = free()
    if (options.length === 0) break
    const placed = out.map((slot, other) => (slot ? other : -1)).filter((other) => other >= 0)
    if (placed.length === 0) {
      out[index] = options[0]!
      continue
    }
    let best = options[0]!
    let bestCost = Infinity
    for (const slot of options) {
      const cost = placed.reduce((sum, other) => sum + Math.max(0, sim(index, other)) * distance(slot, out[other]!), 0)
      if (cost < bestCost) {
        bestCost = cost
        best = slot
      }
    }
    out[index] = best
  }
  // Swap pairs of unpinned lands while it brings similar lands closer.
  const cost = () => {
    let total = 0
    for (let a = 0; a < count; a += 1) for (let b = a + 1; b < count; b += 1) total += Math.max(0, sim(a, b)) * distance(out[a]!, out[b]!)
    return total
  }
  let improved = true
  while (improved) {
    improved = false
    for (let a = 0; a < count; a += 1) {
      for (let b = a + 1; b < count; b += 1) {
        if (pinned.has(a) || pinned.has(b) || a === order[0] || b === order[0]) continue
        const before = cost()
        ;[out[a], out[b]] = [out[b]!, out[a]!]
        if (cost() < before - 1e-9) improved = true
        else [out[a], out[b]] = [out[b]!, out[a]!]
      }
    }
  }
  return out.map((slot, index) => slot ?? LAND_SLOTS[index % LAND_SLOTS.length]!)
}

// Unknown lands sit in the free spot nearest the land they lean toward.
export function placeUnknown(nearest: Slot[], taken: Slot[]): Slot[] {
  const used = [...taken]
  return nearest.map((near) => {
    const options = [...UNKNOWN_SLOTS, ...LAND_SLOTS].filter((slot) => used.every((other) => distance(other, slot) >= 6))
    const pick = options.sort((a, b) => distance(a, near) - distance(b, near))[0] ?? UNKNOWN_SLOTS[0]!
    used.push(pick)
    return pick
  })
}

// ---------- the atlas ----------

export type StoredLand = {
  id: string
  kind: 'land' | 'unknown'
  name: string
  biome: Biome
  x: number
  y: number
  nameOverridden: boolean
  positionOverridden: boolean
  bookIds: string[]
  namedBookIds: string[]
}

export type PlannedLand = {
  id: string | null
  kind: 'land' | 'unknown'
  name: string
  biome: Biome
  x: number
  y: number
  nameOverridden: boolean
  positionOverridden: boolean
  bookIds: string[]
  namedBookIds: string[]
  centroid: number[]
  nearLand: number | null
}

export type AtlasPlan = { lands: PlannedLand[]; changes: string[] }

function readCount(ids: string[], byId: Map<string, LandBook>): number {
  return ids.reduce((sum, id) => sum + (byId.get(id)?.read ? 1 : 0), 0)
}

function drift(now: string[], then: string[]): number {
  const a = new Set(now)
  const b = new Set(then)
  const union = new Set([...a, ...b])
  if (union.size === 0) return 0
  let shared = 0
  for (const id of a) if (b.has(id)) shared += 1
  return 1 - shared / union.size
}

// The similarity a book needs to its nearest land's centre to join it: the 20th percentile of how close
// the current members sit to their own centres. Anything looser waits in the pool.
export function joinThreshold(groups: Array<{ centroid: number[]; vectors: number[][] }>): number {
  const sims = groups.flatMap((group) => group.vectors.map((vector) => dot(vector, group.centroid))).sort((a, b) => a - b)
  if (sims.length === 0) return 0.5
  return sims[Math.floor(sims.length * 0.2)]!
}

function unknownFromPool(pool: LandBook[], lands: Array<{ centroid: number[] }>): Array<{ books: LandBook[]; centroid: number[]; nearLand: number }> {
  const unread = pool.filter((book) => !book.read)
  if (unread.length < MIN_LAND_BOOKS || lands.length === 0) return []
  const clusters = clusterBooks(unread)
  const byId = new Map(unread.map((book) => [book.id, book]))
  return clusters
    .filter((cluster) => cluster.bookIds.length >= MIN_LAND_BOOKS)
    .slice(0, MAX_UNKNOWN)
    .map((cluster) => {
      let nearLand = 0
      let bestSim = -Infinity
      lands.forEach((land, index) => {
        const sim = dot(cluster.centroid, land.centroid)
        if (sim > bestSim) {
          bestSim = sim
          nearLand = index
        }
      })
      return { books: cluster.bookIds.map((id) => byId.get(id)!), centroid: cluster.centroid, nearLand }
    })
}

// First visit (or a fresh map): cluster everything, name it, lay it out.
export function buildAtlas(books: LandBook[]): AtlasPlan {
  const byId = new Map(books.map((book) => [book.id, book]))
  const clusters = clusterBooks(books)
  // A land needs at least one book the reader has read; all-unread clusters become Unknown territory.
  const lit = clusters.filter((cluster) => cluster.bookIds.length >= MIN_LAND_BOOKS && readCount(cluster.bookIds, byId) > 0)
  const litIds = new Set(lit.flatMap((cluster) => cluster.bookIds))
  const pool = books.filter((book) => !litIds.has(book.id))
  const groups = lit.map((cluster) => cluster.bookIds.map((id) => byId.get(id)!))
  const names = nameGroups(groups, books)
  const slots = layoutGroups(
    lit.map((cluster) => cluster.centroid),
    lit.map((cluster) => readCount(cluster.bookIds, byId)),
  )
  const lands: PlannedLand[] = lit.map((cluster, index) => ({
    id: null,
    kind: 'land',
    name: names[index]!.name,
    biome: names[index]!.biome,
    x: slots[index]!.x,
    y: slots[index]!.y,
    nameOverridden: false,
    positionOverridden: false,
    bookIds: cluster.bookIds,
    namedBookIds: cluster.bookIds,
    centroid: cluster.centroid,
    nearLand: null,
  }))
  lands.push(...unknownLands(pool, lands, books))
  const count = lands.filter((land) => land.kind === 'land').length
  return { lands, changes: count > 0 ? [`Your map has ${count} ${count === 1 ? 'land' : 'lands'}.`] : [] }
}

function unknownLands(pool: LandBook[], lands: PlannedLand[], all: LandBook[]): PlannedLand[] {
  const lit = lands.filter((land) => land.kind === 'land')
  const found = unknownFromPool(pool, lit)
  if (found.length === 0) return []
  const names = nameGroups(
    found.map((group) => group.books),
    all,
    lit.map((land) => ({ name: land.name, biome: land.biome })),
  )
  const slots = placeUnknown(
    found.map((group) => ({ x: lit[group.nearLand]!.x, y: lit[group.nearLand]!.y })),
    lit.map((land) => ({ x: land.x, y: land.y })),
  )
  return found.map((group, index) => ({
    id: null,
    kind: 'unknown' as const,
    name: names[index]!.name,
    biome: names[index]!.biome,
    x: slots[index]!.x,
    y: slots[index]!.y,
    nameOverridden: false,
    positionOverridden: false,
    bookIds: group.books.map((book) => book.id),
    namedBookIds: group.books.map((book) => book.id),
    centroid: group.centroid,
    nearLand: lands.indexOf(lit[group.nearLand]!),
  }))
}

// Later visits: lands keep their name, picture and place. New books join the nearest land; a new land rises only
// when at least three loose books (one of them read) group together far from every land.
export function updateAtlas(stored: StoredLand[], books: LandBook[]): AtlasPlan {
  const byId = new Map(books.map((book) => [book.id, book]))
  const changes: string[] = []
  const existing = stored.filter((land) => land.kind === 'land')
  const lands: PlannedLand[] = existing.map((land) => {
    const kept = land.bookIds.filter((id) => byId.has(id))
    const centroid = centroidOf(kept.map((id) => normalize(byId.get(id)!.vector)))
    return { ...land, id: land.id, bookIds: kept, centroid, nearLand: null }
  })
  const placed = new Set(lands.flatMap((land) => land.bookIds))
  const threshold = joinThreshold(lands.map((land) => ({ centroid: land.centroid, vectors: land.bookIds.map((id) => normalize(byId.get(id)!.vector)) })))
  const pool: LandBook[] = []
  const joined = new Map<number, number>()
  for (const book of books) {
    if (placed.has(book.id)) continue
    const vector = normalize(book.vector)
    let best = -1
    let bestSim = -Infinity
    lands.forEach((land, index) => {
      if (land.centroid.length === 0) return
      const sim = dot(vector, land.centroid)
      if (sim > bestSim) {
        bestSim = sim
        best = index
      }
    })
    if (best >= 0 && bestSim >= threshold) {
      lands[best]!.bookIds.push(book.id)
      joined.set(best, (joined.get(best) ?? 0) + 1)
    } else {
      pool.push(book)
    }
  }
  for (const [index, count] of joined) changes.push(`${count === 1 ? '1 book' : `${count} books`} joined ${lands[index]!.name}.`)

  // A new land from the pool.
  if (lands.length < MAX_LANDS) {
    const candidates = clusterBooks(pool).filter(
      (cluster) =>
        cluster.bookIds.length >= MIN_LAND_BOOKS &&
        readCount(cluster.bookIds, byId) > 0 &&
        lands.every((land) => land.centroid.length === 0 || dot(cluster.centroid, land.centroid) < threshold),
    )
    const room = MAX_LANDS - lands.length
    const rising = candidates.slice(0, room)
    if (rising.length > 0) {
      const names = nameGroups(
        rising.map((cluster) => cluster.bookIds.map((id) => byId.get(id)!)),
        books,
        lands.map((land) => ({ name: land.name, biome: land.biome })),
      )
      const all = [...lands.map((land) => land.centroid), ...rising.map((cluster) => cluster.centroid)]
      const pinned = new Map(lands.map((land, index) => [index, { x: land.x, y: land.y }]))
      const slots = layoutGroups(all, all.map(() => 1), pinned)
      rising.forEach((cluster, index) => {
        lands.push({
          id: null,
          kind: 'land',
          name: names[index]!.name,
          biome: names[index]!.biome,
          x: slots[lands.length]!.x,
          y: slots[lands.length]!.y,
          nameOverridden: false,
          positionOverridden: false,
          bookIds: cluster.bookIds,
          namedBookIds: cluster.bookIds,
          centroid: cluster.centroid,
          nearLand: null,
        })
        changes.push(`A new land rose: ${names[index]!.name}.`)
      })
      const risen = new Set(rising.flatMap((cluster) => cluster.bookIds))
      pool.splice(0, pool.length, ...pool.filter((book) => !risen.has(book.id)))
    }
  }

  // Lands whose books have changed a lot, or that never had a real name, get a fresh name and picture,
  // unless the reader named them.
  const stale = lands
    .map((land, index) => ({ land, index }))
    .filter(({ land }) => land.id && !land.nameOverridden && (drift(land.bookIds, land.namedBookIds) > RENAME_DRIFT || isPlaceholderName(land.name)))
  if (stale.length > 0) {
    const keep = lands.filter((land) => !stale.some((item) => item.land === land)).map((land) => ({ name: land.name, biome: land.biome }))
    const names = nameGroups(
      stale.map(({ land }) => land.bookIds.map((id) => byId.get(id)!)),
      books,
      keep,
    )
    stale.forEach(({ land }, index) => {
      const next = names[index]!
      if (next.name !== land.name) changes.push(`${land.name} is now ${next.name}.`)
      land.name = next.name
      land.biome = next.biome
      land.namedBookIds = land.bookIds.slice()
    })
  }

  const live = lands.filter((land) => land.bookIds.length > 0)
  for (const land of lands) if (land.bookIds.length === 0 && land.id) changes.push(`${land.name} has no books left and sank.`)
  live.push(...unknownLands(pool, live, books))
  return { lands: live, changes }
}

// ---------- paths ----------

// A path joins two lands when at least two books sit almost as close to the other land as to their own:
// books on the shore between them. Books are listed closest-to-the-border first.
export const BORDER_MARGIN = 0.04
export const MIN_BORDER_BOOKS = 2

export type Border = { fromId: string; toId: string; bookIds: string[] }

export function borderLinks(
  lands: Array<{ id: string; centroid: number[]; bookIds: string[] }>,
  vectors: Map<string, number[]>,
  margin = BORDER_MARGIN,
): Border[] {
  const pairs = new Map<string, { fromId: string; toId: string; books: Array<{ id: string; gap: number }> }>()
  for (const land of lands) {
    for (const id of land.bookIds) {
      const vector = vectors.get(id)
      if (!vector) continue
      const own = dot(vector, land.centroid)
      let other: (typeof lands)[number] | null = null
      let otherSim = -Infinity
      for (const candidate of lands) {
        if (candidate.id === land.id) continue
        const sim = dot(vector, candidate.centroid)
        if (sim > otherSim) {
          otherSim = sim
          other = candidate
        }
      }
      if (!other || otherSim < own - margin) continue
      const [fromId, toId] = [land.id, other.id].sort()
      const key = `${fromId}:${toId}`
      const entry = pairs.get(key) ?? { fromId: fromId!, toId: toId!, books: [] }
      entry.books.push({ id, gap: own - otherSim })
      pairs.set(key, entry)
    }
  }
  return [...pairs.values()]
    .filter((entry) => entry.books.length >= MIN_BORDER_BOOKS)
    .map((entry) => ({ fromId: entry.fromId, toId: entry.toId, bookIds: entry.books.sort((a, b) => a.gap - b.gap).map((book) => book.id) }))
    .sort((a, b) => b.bookIds.length - a.bookIds.length || `${a.fromId}${a.toId}`.localeCompare(`${b.fromId}${b.toId}`))
}

// The land whose centre is most like this one's.
export function nearestLand(centroid: number[], lands: Array<{ id: string; centroid: number[] }>): string | null {
  let best: string | null = null
  let bestSim = -Infinity
  for (const land of lands) {
    const sim = dot(centroid, land.centroid)
    if (sim > bestSim) {
      bestSim = sim
      best = land.id
    }
  }
  return best
}
