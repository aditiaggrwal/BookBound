import { describe, expect, it } from 'vitest'
import { borderLinks, buildAtlas, centroidOf, clusterBooks, isPlaceholderName, landByWords, landWordProfiles, nameGroups, updateAtlas, type LandBook, type PlannedLand, type StoredLand } from '@bookbound/shared'

const DIM = 32

function random(seed: number) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

// Books around a direction `axis`, with a little noise, tagged with words that describe the group.
function group(prefix: string, axis: number, count: number, words: string[], options: { read?: boolean; seed?: number } = {}): LandBook[] {
  const next = random(options.seed ?? axis + 1)
  return Array.from({ length: count }, (_, index) => {
    const vector = Array.from({ length: DIM }, (_, slot) => (slot === axis ? 1 : 0) + (next() - 0.5) * 0.25)
    return {
      id: `${prefix}-${index}`,
      read: options.read ?? true,
      vector,
      tags: words.map((word) => ({ axis: 'atmosphere', phrase: `${word} mood`, usable: true })),
    }
  })
}

const library = [
  ...group('cozy', 0, 12, ['cozy', 'warm']),
  ...group('dread', 4, 10, ['dread', 'haunting']),
  ...group('magic', 8, 9, ['whimsical', 'magical']),
  ...group('history', 12, 8, ['historical', 'wartime']),
  ...group('romance', 16, 8, ['romantic', 'yearning']),
  ...group('wilds', 20, 7, ['solitude', 'wilderness']),
]

function stored(plan: PlannedLand[]): StoredLand[] {
  return plan.map((land, index) => ({
    id: `land-${index}`,
    kind: land.kind,
    name: land.name,
    biome: land.biome,
    x: land.x,
    y: land.y,
    nameOverridden: land.nameOverridden,
    positionOverridden: land.positionOverridden,
    bookIds: land.bookIds,
    namedBookIds: land.namedBookIds,
  }))
}

describe('clusterBooks', () => {
  it('finds the groups that are really there, and is the same every time', () => {
    const clusters = clusterBooks(library)
    expect(clusters).toHaveLength(6)
    for (const cluster of clusters) {
      const prefixes = new Set(cluster.bookIds.map((id) => id.split('-')[0]))
      expect(prefixes.size).toBe(1)
    }
    expect(clusterBooks([...library].reverse())).toEqual(clusters)
  })
})

describe('nameGroups', () => {
  it('uses the human-written names and never repeats a name or picture', () => {
    const groups = [library.filter((book) => book.id.startsWith('cozy')), library.filter((book) => book.id.startsWith('dread'))]
    const names = nameGroups(groups, library)
    expect(names.map((name) => name.name)).toEqual(['Cozy & Comforting', 'Dark & Unsettling'])
    expect(new Set(names.map((name) => name.biome)).size).toBe(2)
  })

  it('generates a name from distinctive tag words when no written name fits', () => {
    const odd = group('odd', 24, 4, ['bureaucratic', 'clockwork'])
    const [named] = nameGroups([odd], [...library, ...odd])
    expect(named?.name).toBe('Bureaucratic & Clockwork')
  })

  it('names a land with no mood words after its island, never "Land 9"', () => {
    const quiet = group('quiet', 24, 4, []).map((book) => ({ ...book, tags: [] }))
    const [named] = nameGroups([quiet], [...library, ...quiet])
    expect(named?.name).toBeTruthy()
    expect(isPlaceholderName(named!.name)).toBe(false)
  })
})

describe('buildAtlas', () => {
  it('lays out one land per group, biggest in the centre, each at its own spot', () => {
    const plan = buildAtlas(library)
    const lands = plan.lands.filter((land) => land.kind === 'land')
    expect(lands).toHaveLength(6)
    expect(lands[0]?.bookIds.length).toBe(12)
    expect({ x: lands[0]?.x, y: lands[0]?.y }).toEqual({ x: 42, y: 58 })
    expect(new Set(lands.map((land) => `${land.x},${land.y}`)).size).toBe(6)
  })

  it('turns an all-unread group into Unknown territory beside its nearest land', () => {
    const unread = group('mist', 26, 5, ['nautical', 'stormy'], { read: false })
    const plan = buildAtlas([...library, ...unread])
    const unknown = plan.lands.filter((land) => land.kind === 'unknown')
    expect(unknown).toHaveLength(1)
    expect(unknown[0]?.bookIds.every((id) => id.startsWith('mist'))).toBe(true)
    expect(plan.lands.filter((land) => land.kind === 'land').every((land) => land.bookIds.every((id) => !id.startsWith('mist')))).toBe(true)
  })

  it('keeps every loose to-read book on one Unknown, however mixed they are', () => {
    const first = stored(buildAtlas(library).lands)
    const loose = [
      ...group('mist', 26, 5, ['nautical'], { read: false }),
      ...group('ash', 28, 4, ['volcanic'], { read: false }),
      ...group('glass', 30, 1, ['brittle'], { read: false }),
    ]
    const unknown = updateAtlas(first, [...library, ...loose]).lands.filter((land) => land.kind === 'unknown')
    expect(unknown).toHaveLength(1)
    expect(unknown[0]?.name).toBe('The Unknown')
    expect([...unknown[0]!.bookIds].sort()).toEqual(loose.map((book) => book.id).sort())
  })
})

describe('updateAtlas', () => {
  const first = stored(buildAtlas(library).lands)

  it('keeps names, pictures and places, and lets a new book join its nearest land', () => {
    const newcomer = group('cozy', 0, 1, ['cozy'], { seed: 99 }).map((book) => ({ ...book, id: 'cozy-new' }))
    const plan = updateAtlas(first, [...library, ...newcomer])
    const cozy = plan.lands.find((land) => land.bookIds.includes('cozy-0'))!
    const before = first.find((land) => land.bookIds.includes('cozy-0'))!
    expect(cozy.bookIds).toContain('cozy-new')
    expect({ id: cozy.id, name: cozy.name, biome: cozy.biome, x: cozy.x, y: cozy.y }).toEqual({
      id: before.id,
      name: before.name,
      biome: before.biome,
      x: before.x,
      y: before.y,
    })
    expect(plan.changes).toContain(`1 book joined ${before.name}.`)
  })

  it('raises a new land when read books gather far from every land', () => {
    const fresh = group('sea', 28, 4, ['nautical', 'stormy'])
    const plan = updateAtlas(first, [...library, ...fresh])
    const risen = plan.lands.find((land) => land.id === null && land.kind === 'land')
    expect(risen?.bookIds.sort()).toEqual(fresh.map((book) => book.id).sort())
    expect(plan.changes.some((change) => change.startsWith('A new land rose'))).toBe(true)
    expect(plan.lands.filter((land) => land.id).every((land) => first.some((old) => old.id === land.id && old.x === land.x))).toBe(true)
  })

  it('keeps a name the reader chose even after the land changes a lot', () => {
    const renamed = first.map((land) => (land.bookIds.includes('dread-0') ? { ...land, name: 'My Haunts', nameOverridden: true } : land))
    const remaining = library.filter((book) => !book.id.startsWith('dread') || Number(book.id.split('-')[1]) < 3)
    const plan = updateAtlas(renamed, remaining)
    expect(plan.lands.find((land) => land.bookIds.includes('dread-0'))?.name).toBe('My Haunts')
  })

  it('renames a land that still has a placeholder name, unless the reader named it', () => {
    const placeholder = first.map((land) => (land.bookIds.includes('wilds-0') ? { ...land, name: 'Land 9' } : land))
    const renamed = updateAtlas(placeholder, library).lands.find((land) => land.bookIds.includes('wilds-0'))!
    expect(isPlaceholderName(renamed.name)).toBe(false)
    const chosen = placeholder.map((land) => (land.name === 'Land 9' ? { ...land, nameOverridden: true } : land))
    expect(updateAtlas(chosen, library).lands.find((land) => land.bookIds.includes('wilds-0'))?.name).toBe('Land 9')
  })

  it('drops books that left the library', () => {
    const plan = updateAtlas(first, library.filter((book) => book.id !== 'cozy-0'))
    expect(plan.lands.some((land) => land.bookIds.includes('cozy-0'))).toBe(false)
  })
})

describe('borderLinks', () => {
  it('joins two lands only through books that sit between them', () => {
    const left = group('left', 0, 6, ['cozy'])
    const right = group('right', 4, 6, ['dread'])
    const far = group('far', 8, 6, ['magic'])
    const between = [0.7, 0.75].map((share, index) => ({
      id: `between-${index}`,
      read: true,
      vector: Array.from({ length: DIM }, (_, slot) => (slot === 0 ? share : slot === 4 ? 1 - share + 0.25 : 0)),
      tags: [],
    }))
    const vectors = new Map([...left, ...right, ...far, ...between].map((book) => [book.id, book.vector.map((value) => value)]))
    for (const [id, vector] of vectors) {
      const norm = Math.hypot(...vector)
      vectors.set(id, vector.map((value) => value / norm))
    }
    const land = (id: string, books: LandBook[]) => ({ id, bookIds: books.map((book) => book.id), centroid: centroidOf(books.map((book) => vectors.get(book.id)!)) })
    const borders = borderLinks([land('a', [...left, ...between]), land('b', right), land('c', far)], vectors, 0.5)
    expect(borders).toHaveLength(1)
    expect(borders[0]).toMatchObject({ fromId: 'a', toId: 'b' })
    expect(borders[0]?.bookIds.sort()).toEqual(['between-0', 'between-1'])
  })
})

describe('landByWords', () => {
  it('places a book with no comparable vector on the land whose books share its mood words', () => {
    const cozy = group('cozy', 0, 5, ['cozy', 'warm'])
    const dread = group('dread', 4, 5, ['dread', 'haunting'])
    const profiles = landWordProfiles(
      [
        { id: 'cozy-land', books: cozy },
        { id: 'dread-land', books: dread },
      ],
      [...cozy, ...dread],
    )
    expect(landByWords({ tags: [{ axis: 'atmosphere', phrase: 'haunting dread at night', usable: true }] }, profiles)).toBe('dread-land')
    expect(landByWords({ tags: [{ axis: 'atmosphere', phrase: 'nautical adventure', usable: true }] }, profiles)).toBeNull()
  })
})
