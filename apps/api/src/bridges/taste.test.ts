import { describe, expect, it } from 'vitest'
import {
  AVOID_AT,
  buildAppeal,
  buildAversion,
  pickBridge,
  qualityOf,
  rankCandidates,
  rankDiscoveries,
  tasteValue,
  type BookCandidate,
  type BridgeBook,
  type TasteSignal,
} from '@bookbound/shared'

// Unit vectors at an angle, so closeness is easy to picture: 0° is the mood the reader loves, 90° the one they do not.
const at = (degrees: number) => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]

let count = 0
function signal(rating: number | null, degrees: number, author = `Writer ${(count += 1)}`): TasteSignal {
  return { value: tasteValue(rating, rating === null) ?? 0, authors: [author], vector: at(degrees), vectorModel: 'm' }
}

function book(id: string, degrees: number, author = `Candidate ${id}`): BridgeBook {
  return {
    id,
    title: id,
    authors: [author],
    coverUrl: null,
    thin: false,
    landId: null,
    vectorModel: 'm',
    vectors: { atmosphere: at(degrees), style: at(degrees), idea: at(degrees), combined: at(degrees) },
    tags: [{ axis: 'idea', phrase: 'grief and rebuilding', confidence: 0.8, evidence: 'e', usable: true }],
  }
}

const loved = [signal(5, 0), signal(4, 5), signal(5, 10)]

describe('tasteValue', () => {
  it('counts low ratings against, high ones for, and three stars as nothing', () => {
    expect([1, 2, 2.5, 3, 4, 5].map((rating) => tasteValue(rating, false))).toEqual([-1, -0.8, -0.4, 0, 0.8, 1])
    expect(tasteValue(null, false)).toBeNull()
  })

  it('lets a rating speak over a turned-down bridge', () => {
    expect(tasteValue(null, true)).toBe(-0.5)
    expect(tasteValue(5, true)).toBe(1)
  })
})

describe('buildAversion', () => {
  it('steers away from books nearest to a low-rated one, and leaves the loved mood alone', () => {
    const aversion = buildAversion([...loved, signal(1, 90)])
    expect(aversion(book('near-disliked', 85))).toBeGreaterThanOrEqual(AVOID_AT)
    expect(aversion(book('near-loved', 6))).toBe(0)
  })

  it('does not let one disliked book count against a mood the reader loves', () => {
    expect(buildAversion([...loved, signal(1, 6), signal(5, 90)])(book('same-mood', 4))).toBe(0)
  })

  it('leans away from turned-down bridges without ruling anything out, however many there are', () => {
    const one = buildAversion([...loved, signal(null, 90)])(book('a', 88))
    const many = buildAversion([...loved, ...[84, 86, 88, 90, 92, 94, 96].map((degrees) => signal(null, degrees))])(book('a', 88))
    expect(one).toBeGreaterThan(0)
    expect(many).toBeGreaterThan(one)
    expect(many).toBeLessThan(AVOID_AT)
  })

  it('steers away from an author the reader has only disliked, even before a book is tagged', () => {
    const aversion = buildAversion([signal(1, 90, 'Ann Low'), signal(1, 90, 'Bo Mixed'), signal(5, 0, 'Bo Mixed')])
    expect(aversion({ authors: ['Low, Ann'] })).toBeGreaterThanOrEqual(AVOID_AT)
    expect(aversion({ authors: ['Bo Mixed'] })).toBe(0)
  })

  it('ignores vectors from another embedding model, and does nothing when nothing is disliked', () => {
    expect(buildAversion([...loved, signal(1, 90)])({ ...book('other', 90), vectorModel: 'other' })).toBe(0)
    expect(buildAversion(loved)(book('any', 90))).toBe(0)
  })
})

describe('reasons on "Not for me"', () => {
  const tagged = (id: string, ...phrases: string[]) => ({
    ...book(id, 40),
    tags: phrases.map((phrase) => ({ axis: 'atmosphere', phrase, confidence: 0.8, evidence: 'e', usable: true })),
  })
  const none = { slow: 0, dark: 0, authors: [] }
  const dark = tagged('dark', 'bleak winter dread', 'brutal survival')
  const slow = tagged('slow', 'slow-burn longing', 'meandering prose')

  it('reads slow and dark from tags, but not jokes about the dark', () => {
    expect([qualityOf(dark, 'dark'), qualityOf(dark, 'slow'), qualityOf(slow, 'slow')]).toEqual([1, 0, 1])
    expect(qualityOf(tagged('funny', 'dark humor', 'not slow'), 'dark')).toBe(0)
    expect(qualityOf(tagged('quick', 'not slow'), 'slow')).toBe(0)
  })

  it('leans away from the quality named, and harder each time it is named', () => {
    const once = buildAversion([], { ...none, dark: 1 })
    const thrice = buildAversion([], { ...none, dark: 3 })
    expect(once(slow)).toBe(0)
    expect(once(dark)).toBeGreaterThan(0)
    expect(once(dark)).toBeLessThan(AVOID_AT)
    expect(thrice(dark)).toBeGreaterThanOrEqual(AVOID_AT)
  })

  it('softens "too dark" for a reader whose favourites are dark', () => {
    const reasons = { ...none, dark: 3 }
    expect(buildAversion([], reasons, [dark, dark, slow])(dark)).toBeLessThan(buildAversion([], reasons, [slow])(dark) / 2)
  })

  it('never offers an author the reader asked not to see, on the shelf or from a search', () => {
    const aversion = buildAversion([signal(5, 0, 'Ann Low')], { ...none, authors: [['Ann Low', 'A Translator']] })
    expect(rankCandidates(book('anchor', 40), [book('theirs', 40, 'Low, Ann')], { aversion })).toEqual([])
    expect(aversion(book('other', 40, 'A Translator'))).toBe(0)
  })

  it('takes "not right now" and "not this author" as nothing against similar books', () => {
    expect(tasteValue(null, true, 'not-now')).toBeNull()
    expect(tasteValue(null, true, 'author')).toBeNull()
    expect(tasteValue(null, true, 'dark')).toBe(-0.25)
  })
})

describe('buildAppeal', () => {
  const rated = (rating: number, degrees: number, author?: string) => ({ ...signal(rating, degrees, author), rating })
  const fives = [0, 2, 4, 6, 8].map((degrees) => rated(5, degrees))
  const threes = [82, 84, 86, 88, 90].map((degrees) => rated(3, degrees))

  it('favours books nearest to high ratings, and marks down those nearest to ratings under the average', () => {
    const appeal = buildAppeal([...fives, ...threes])
    expect(appeal(book('like-fives', 3))).toBeGreaterThan(0.3)
    expect(appeal(book('like-threes', 87))).toBeLessThan(-0.3)
  })

  it('reads ratings against the reader: giving everything five stars says nothing', () => {
    const appeal = buildAppeal([...fives, ...threes.map((item) => ({ ...item, rating: 5 }))])
    expect(appeal(book('any', 3))).toBeCloseTo(0)
  })

  it('counts an author the reader rates highly', () => {
    const appeal = buildAppeal([...fives.slice(1), rated(5, 45, 'Liked Writer'), ...threes])
    expect(appeal(book('by', 45, 'Liked Writer'))).toBeGreaterThan(appeal(book('not-by', 45)))
  })

  it('says nothing from a few ratings, or from books only turned down', () => {
    expect(buildAppeal(fives)(book('any', 3))).toBe(0)
    expect(buildAppeal(Array.from({ length: 12 }, () => signal(null, 3)))(book('any', 3))).toBe(0)
  })

  it('lifts the better-liked of two books that match the anchor equally', () => {
    const anchor = book('anchor', 45)
    const pair = [book('a-threes', 87), book('b-fives', 3)]
    expect(rankCandidates(anchor, pair)[0]?.book.id).toBe('a-threes')
    expect(rankCandidates(anchor, pair, { appeal: buildAppeal([...fives, ...threes]) })[0]?.book.id).toBe('b-fives')
  })
})

describe('ranking with aversion', () => {
  const anchor = book('anchor', 40)
  // The disliked side is the closer match to the anchor.
  const closer = book('closer', 60)
  const further = book('further', 5)
  const aversion = buildAversion([...loved, signal(1, 65)])

  it('offers a further match over a closer one like a disliked book', () => {
    expect(pickBridge(anchor, rankCandidates(anchor, [closer, further]))?.book.id).toBe('closer')
    expect(pickBridge(anchor, rankCandidates(anchor, [closer, further], { aversion }))?.book.id).toBe('further')
  })

  it('does not jump to another land for a book it should avoid', () => {
    const home = { ...further, landId: 'home' }
    const away = { ...closer, landId: 'away' }
    const ranked = rankCandidates({ ...anchor, landId: 'home' }, [home, away], { aversion })
    expect(pickBridge({ ...anchor, landId: 'home' }, ranked)?.book.id).toBe('further')
  })

  it('still offers an avoided book when nothing else connects', () => {
    const [only] = rankCandidates(anchor, [closer], { aversion })
    expect(only?.avoid).toBe(true)
    expect(pickBridge(anchor, [only!])?.book.id).toBe('closer')
  })
})

describe('rankDiscoveries with aversion', () => {
  it('spends tagging on other authors first', () => {
    const found = (key: string, author: string): BookCandidate =>
      ({ title: key, authors: [author], subjects: [], coverUrl: 'c', language: 'eng', openLibraryKey: key }) as unknown as BookCandidate
    const query = { subject: 'Magic realism', weight: 1 }
    const ranked = rankDiscoveries(
      [found('disliked', 'Ann Low'), found('new', 'Cy New')].map((candidate, rank) => ({ candidate, query, rank })),
      { anchor: { title: 'A', authors: ['B'], subjects: [], language: 'eng' }, owned: [], limit: 1, aversion: buildAversion([signal(1, 90, 'Ann Low')]) },
    )
    expect(ranked.map((item) => item.candidate.title)).toEqual(['new'])
  })
})
