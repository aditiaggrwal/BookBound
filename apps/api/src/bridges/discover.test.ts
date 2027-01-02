import { describe, expect, it } from 'vitest'
import {
  chooseStock,
  discoveryQueries,
  lovedSubjects,
  readerStanding,
  parseTagSubjects,
  rankDiscoveries,
  specificSubjects,
  type BookCandidate,
  type BridgeTag,
  type DiscoveryHit,
  type DiscoveryQuery,
} from '@bookbound/shared'
import { strongestTags } from './discover'

function found(key: string, title: string, options: Partial<BookCandidate> = {}): BookCandidate {
  return {
    bookId: null,
    title,
    authors: ['Some Author'],
    isbn13: null,
    isbn10: null,
    isbns: [],
    coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
    year: 2010,
    subjects: [],
    openLibraryKey: `/works/${key}`,
    description: null,
    language: 'eng',
    source: 'open-library',
    ...options,
  }
}

const magic: DiscoveryQuery = { subject: 'Magic realism', weight: 1 }
const circus: DiscoveryQuery = { subject: 'Circus', weight: 0.7 }

const anchor = { title: 'The Night Circus', authors: ['Erin Morgenstern'], subjects: ['Fiction', 'Circus', 'Magicians', 'Magic'], language: 'eng' }

function hits(query: DiscoveryQuery, books: BookCandidate[]): DiscoveryHit[] {
  return books.map((candidate, rank) => ({ candidate, query, rank }))
}

describe('specificSubjects', () => {
  it('drops headings that fit nearly every book or describe the record', () => {
    expect(specificSubjects(['Fiction', 'Fiction, general', 'Large type books', 'Circus', 'nyt:bestseller', 'Magic', 'circus', 'Accessible book'])).toEqual([
      'Circus',
      'Magic',
    ])
  })
})

describe('discoveryQueries', () => {
  it('leads with headings from the tags and adds the anchor’s own at a lower weight, without repeats', () => {
    const queries = discoveryQueries(['Magic realism', 'Circus', 'Fiction'], anchor.subjects)
    expect(queries).toEqual([
      { subject: 'Magic realism', weight: 1 },
      { subject: 'Circus', weight: 1 },
      { subject: 'Magicians', weight: 0.7 },
      { subject: 'Magic', weight: 0.7 },
    ])
  })

  it('searches by the anchor’s headings alone when no model suggested any', () => {
    expect(discoveryQueries([], anchor.subjects).map((query) => query.weight)).toEqual([0.7, 0.7, 0.7])
  })
})

describe('parseTagSubjects', () => {
  it('keeps short headings and drops broad or long ones', () => {
    expect(parseTagSubjects({ subjects: ['Gothic fiction', 'Fiction', '“Grief”', 'a very long heading that is a sentence', 3] })).toEqual(['Gothic fiction', 'Grief'])
    expect(parseTagSubjects('nonsense')).toEqual([])
  })
})

describe('rankDiscoveries', () => {
  it('leaves out books the reader owns, the anchor, study aids and other languages', () => {
    const ranked = rankDiscoveries(
      hits(magic, [
        found('owned', 'Owned By Key'),
        found('other-edition', 'The Starless Sea', { authors: ['Erin Morgenstern'] }),
        found('anchor', 'The Night Circus', { authors: ['Erin Morgenstern'] }),
        found('guide', 'Summary of The Night Circus'),
        found('set', 'The Complete Series Box Set'),
        found('french', 'Le Cirque', { language: 'fre' }),
        found('keep', 'Something New'),
      ]),
      {
        anchor,
        owned: [
          { title: 'Anything', authors: ['X'], openLibraryKey: '/works/owned' },
          { title: 'The Starless Sea: A Novel', authors: ['Morgenstern, Erin'], openLibraryKey: null },
        ],
        limit: 10,
      },
    )
    expect(ranked.map((item) => item.candidate.title)).toEqual(['Something New'])
  })

  it('ranks a book found by several searches, sharing the anchor’s headings, above a single hit', () => {
    const shared = found('shared', 'Found Twice', { subjects: ['Circus', 'Magic'] })
    const once = found('once', 'Found Once', { subjects: ['Cooking'] })
    const ranked = rankDiscoveries([...hits(magic, [once, shared]), ...hits(circus, [shared])], { anchor, owned: [], limit: 10 })
    expect(ranked.map((item) => item.candidate.title)).toEqual(['Found Twice', 'Found Once'])
    expect(ranked[0]?.queries).toEqual(['Magic realism', 'Circus'])
  })

  it('prefers books with a cover and by other authors, and keeps to the limit', () => {
    const ranked = rankDiscoveries(
      hits(magic, [
        found('same-author', 'Same Author', { authors: ['Erin Morgenstern'] }),
        found('no-cover', 'No Cover', { coverUrl: null }),
        found('plain', 'Plain'),
      ]),
      { anchor, owned: [], limit: 2 },
    )
    expect(ranked.map((item) => item.candidate.title)).toEqual(['Plain', 'Same Author'])
  })
})

describe('strongestTags', () => {
  const tag = (axis: string, phrase: string, confidence: number, usable = true): BridgeTag => ({ axis, phrase, confidence, evidence: phrase, usable })

  it('orders usable tags by confidence times rarity', () => {
    const book = {
      tags: [
        tag('atmosphere', 'cozy warmth', 0.9),
        tag('idea', 'grief and rebuilding', 0.8),
        tag('style', 'spare prose', 0.95, false),
        tag('atmosphere', 'uncanny wonder', 0.7),
      ],
    }
    const weight = (phrase: string) => (phrase === 'cozy warmth' ? 0.3 : 1)
    expect(strongestTags(book, weight, 2).map((item) => item.phrase)).toEqual(['grief and rebuilding', 'uncanny wonder'])
  })
})

describe('readerStanding', () => {
  it('puts a well-read, well-liked book above an obscure record', () => {
    expect(readerStanding({ readers: 900, ratingAverage: 4.4, ratingCount: 80 })).toBeGreaterThan(readerStanding({ readers: 2, ratingAverage: null, ratingCount: 0 }))
  })

  it('does not trust a perfect score from one reader, and says nothing without counts', () => {
    const one = readerStanding({ readers: 100, ratingAverage: 5, ratingCount: 1 })
    expect(one).toBeLessThan(readerStanding({ readers: 100, ratingAverage: 4.5, ratingCount: 60 }))
    expect(readerStanding({})).toBe(0)
  })
})

describe('lovedSubjects', () => {
  const rated = (subject: string, loved: number, other: number) => [
    ...Array.from({ length: loved }, () => ({ subjects: ['Fiction', subject], loved: true })),
    ...Array.from({ length: other }, () => ({ subjects: ['Fiction', subject], loved: false })),
  ]

  it('keeps headings on loved books, and drops broad ones, rare ones and ones on books they did not like', () => {
    const books = [...rated('Circus', 5, 1), ...rated('Sailing', 2, 0), ...rated('Tax law', 3, 7)]
    expect(lovedSubjects(books, 10)).toEqual(['Circus'])
  })
})

describe('chooseStock', () => {
  const rated = Array.from({ length: 50 }, () => ({ subjects: ['Circus'], year: 2015, loved: true }))
  const read = (key: string, options: Partial<BookCandidate> = {}) => found(key, `Title ${key}`, { authors: [`Author ${key}`], readers: 300, year: 2015, ...options })
  const choose = (lists: BookCandidate[][], options: Partial<Parameters<typeof chooseStock>[1]> = {}) =>
    chooseStock(lists.map((books, index) => ({ subject: `s${index}`, books })), { rated, owned: [], limit: 10, ...options }).map((book) => book.openLibraryKey?.replace('/works/', ''))

  it('takes turns between subjects, and counts a book found twice once', () => {
    expect(choose([[read('a'), read('b'), read('c')], [read('a'), read('d')]], { limit: 3 })).toEqual(['a', 'd', 'b'])
  })

  it('leaves out owned books in any edition, obscure records, later volumes and a third book by one author', () => {
    const owned = [{ title: 'Title mine', authors: ['Author mine'], openLibraryKey: null }]
    const same = ['p', 'q', 'r'].map((key) => read(key, { authors: ['One Author'] }))
    expect(choose([[read('mine'), read('obscure', { readers: 3 }), read('late', { title: 'Saga (Saga #3)' }), ...same]], { owned })).toEqual(['p', 'q'])
  })

  it('leaves out kinds and years of book the reader hardly reads, unless they do read them', () => {
    const list = [read('kids', { subjects: ['Juvenile fiction'] }), read('old', { year: 1890 }), read('fits')]
    expect(choose([list])).toEqual(['fits'])
    const reads = [...rated, ...Array.from({ length: 30 }, () => ({ subjects: ['Juvenile fiction'], year: 1890, loved: true }))]
    expect(choose([list], { rated: reads })?.sort()).toEqual(['fits', 'kids', 'old'])
  })
})
