import { describe, expect, it } from 'vitest'
import { landLinks, visiblePaths, type LandLink, type MapBookInput } from '@bookbound/shared'

function book(partial: Partial<MapBookInput> & Pick<MapBookInput, 'id' | 'title' | 'tags'>): MapBookInput {
  return { authors: ['Author'], coverUrl: null, ...partial }
}

const romance = [
  book({
    id: '1',
    title: 'Beach Read',
    tags: [
      { axis: 'atmosphere', phrase: 'witty romantic tension', confidence: 0.9, usable: true },
      { axis: 'idea', phrase: 'second chances', confidence: 0.8, usable: true },
    ],
  }),
  book({
    id: '2',
    title: 'Book Lovers',
    tags: [{ axis: 'atmosphere', phrase: 'witty romantic tension', confidence: 0.9, usable: true }],
  }),
  book({
    id: '3',
    title: 'Happy Place',
    tags: [{ axis: 'atmosphere', phrase: 'witty romantic tension', confidence: 0.9, usable: true }],
  }),
]

describe('landLinks', () => {
  it('connects two islands through books that carry both moods', () => {
    const longing = [
      book({
        id: '7',
        title: 'A',
        tags: [{ axis: 'atmosphere', phrase: 'wistful longing', confidence: 0.9, usable: true }],
      }),
      book({
        id: '8',
        title: 'B',
        tags: [{ axis: 'atmosphere', phrase: 'wistful longing', confidence: 0.9, usable: true }],
      }),
      book({
        id: '9',
        title: 'Circe',
        tags: [
          { axis: 'atmosphere', phrase: 'wistful longing', confidence: 0.9, usable: true },
          { axis: 'atmosphere', phrase: 'quiet romance', confidence: 0.8, usable: true },
        ],
      }),
    ]
    const unread = [
      book({
        id: '10',
        title: 'Unread Shore',
        tags: [
          { axis: 'atmosphere', phrase: 'wistful longing', confidence: 0.9, usable: true },
          { axis: 'atmosphere', phrase: 'slow romance', confidence: 0.8, usable: true },
        ],
      }),
    ]
    const links = landLinks([...romance, ...longing], unread, [
      { id: 'romance', name: 'Romance', bookIds: ['1', '2', '3'] },
      { id: 'longing', name: 'Longing', bookIds: ['7', '8', '9'] },
    ])
    expect(links.filter((link) => !link.unknown)).toHaveLength(1)
    const link = links.find((item) => !item.unknown)
    expect(link?.fromLand).toBe('Longing')
    expect(link?.toLand).toBe('Romance')
    expect(link?.books.map((item) => item.title)).toEqual(['Circe', 'Unread Shore'])
    expect(link?.books[0]?.unread).toBe(false)
    expect(link?.books[1]?.unread).toBe(true)
    expect(link?.books[0]?.phrase).toContain('longing')
    expect(link?.books[0]?.phrase).toContain('romance')
  })

  it('opens one foggy shore from a single island, through unread books', () => {
    const unread = [
      book({
        id: '4',
        title: 'Same Shore',
        tags: [{ axis: 'atmosphere', phrase: 'witty romantic tension', confidence: 0.9, usable: true }],
      }),
      book({
        id: '5',
        title: 'The Night Circus',
        tags: [
          { axis: 'atmosphere', phrase: 'seductive wonder', confidence: 0.9, usable: true },
          { axis: 'idea', phrase: 'second chances', confidence: 0.7, usable: true },
        ],
      }),
    ]
    const links = landLinks(romance, unread, [{ id: 'romance', name: 'Romance', bookIds: ['1', '2', '3'] }])
    expect(links).toHaveLength(1)
    expect(links[0]?.unknown).toBe(true)
    expect(links[0]?.fromLand).toBe('Romance')
    expect(links[0]?.toLand).toBe('Wonder')
    expect(links[0]?.books.map((item) => item.title)).toEqual(['The Night Circus'])
    expect(links[0]?.books[0]?.phrase).toBe('second chances')
  })

  it('keeps the unknown path pointed at a mood that is not an island yet', () => {
    const unread = [
      book({
        id: '5',
        title: 'The Night Circus',
        tags: [
          { axis: 'atmosphere', phrase: 'seductive wonder', confidence: 0.9, usable: true },
          { axis: 'idea', phrase: 'second chances', confidence: 0.7, usable: true },
        ],
      }),
      book({
        id: '6',
        title: 'Mexican Gothic',
        tags: [
          { axis: 'atmosphere', phrase: 'gothic dread', confidence: 0.9, usable: true },
          { axis: 'idea', phrase: 'second chances', confidence: 0.9, usable: true },
        ],
      }),
    ]
    const links = landLinks(romance, unread, [
      { id: 'romance', name: 'Romance', bookIds: ['1', '2', '3'] },
      { id: 'dread', name: 'Dread', bookIds: ['7', '8', '9'] },
    ])
    const unknown = links.filter((link) => link.unknown)
    expect(unknown).toHaveLength(1)
    expect(unknown[0]?.fromLand).toBe('Romance')
    expect(unknown[0]?.toLand).toBe('Wonder')
  })

  it('draws a single path into the unknown when several islands could branch', () => {
    const dreadBooks = [
      book({
        id: '7',
        title: 'Hamnet',
        tags: [{ axis: 'idea', phrase: 'second chances', confidence: 0.8, usable: true }],
      }),
      book({
        id: '8',
        title: 'Rebecca',
        tags: [{ axis: 'atmosphere', phrase: 'quiet dread', confidence: 0.8, usable: true }],
      }),
      book({
        id: '9',
        title: 'Dracula',
        tags: [{ axis: 'atmosphere', phrase: 'gothic dread', confidence: 0.8, usable: true }],
      }),
    ]
    const unread = [
      book({
        id: '5',
        title: 'The Night Circus',
        tags: [
          { axis: 'atmosphere', phrase: 'seductive wonder', confidence: 0.9, usable: true },
          { axis: 'idea', phrase: 'second chances', confidence: 0.8, usable: true },
        ],
      }),
      book({
        id: '6',
        title: 'Piranesi',
        tags: [
          { axis: 'atmosphere', phrase: 'lonely isolation', confidence: 0.9, usable: true },
          { axis: 'idea', phrase: 'second chances', confidence: 0.8, usable: true },
        ],
      }),
    ]
    const links = landLinks([...romance, ...dreadBooks], unread, [
      { id: 'romance', name: 'Romance', bookIds: ['1', '2', '3'] },
      { id: 'dread', name: 'Dread', bookIds: ['7', '8', '9'] },
    ])
    const unknown = links.filter((link) => link.unknown)
    expect(unknown).toHaveLength(1)
    expect(unknown[0]?.fromLand).toBe('Romance')
    expect(unknown[0]?.toLand).toBe('Isolation')
    expect(unknown[0]?.books[0]?.title).toBe('Piranesi')
  })

  it('opens a fog shore for an unread mood that is not an island', () => {
    const unread = ['The Argument', 'The Brief', 'The Inquiry', 'The Study'].map((title, index) =>
      book({
        id: `u${index}`,
        title,
        tags: [
          { axis: 'atmosphere', phrase: 'analytical curiosity', confidence: 0.9, usable: true },
          { axis: 'idea', phrase: 'second chances', confidence: 0.8, usable: true },
        ],
      }),
    )
    unread.push(
      book({
        id: 'placed',
        title: 'Already Romance',
        tags: [{ axis: 'atmosphere', phrase: 'witty romantic tension', confidence: 0.9, usable: true }],
      }),
    )
    const links = landLinks(romance, unread, [{ id: 'romance', name: 'Romance', bookIds: ['1', '2', '3'] }])
    const shores = links.filter((link) => link.unknown)
    expect(shores).toHaveLength(1)
    expect(shores[0]?.toLand).toBe('Analytical')
    expect(shores[0]?.fromLand).toBe('Romance')
    expect(shores[0]?.bookCount).toBe(4)
    expect(shores[0]?.books.every((item) => item.unread)).toBe(true)
    expect(shores[0]?.books.some((item) => item.title === 'Already Romance')).toBe(false)
  })

  it('does not use a placeholder tag or a thin unread book', () => {
    const read = [
      book({
        id: '1',
        title: 'Finished',
        tags: [{ axis: 'idea', phrase: 'second chances', confidence: 0.8, usable: true }],
      }),
    ]
    const unread = [
      book({
        id: '2',
        title: 'Waiting',
        tags: [{ axis: 'atmosphere', phrase: 'tender melancholy', confidence: 0.8, usable: true }],
      }),
      book({
        id: '3',
        title: 'Too Thin',
        thin: true,
        tags: [
          { axis: 'atmosphere', phrase: 'quiet wonder', confidence: 0.9, usable: true },
          { axis: 'idea', phrase: 'second chances', confidence: 0.9, usable: true },
        ],
      }),
    ]
    expect(landLinks([...read, ...romance], unread, [{ id: 'romance', name: 'Romance', bookIds: ['1'] }])).toEqual([])
  })
})

function link(partial: Pick<LandLink, 'fromLandId' | 'toLandId' | 'bookCount'> & Partial<LandLink>): LandLink {
  return {
    id: `${partial.fromLandId}:${partial.toLandId}`,
    fromLand: partial.fromLandId,
    toLand: partial.toLandId,
    unknown: false,
    books: [],
    ...partial,
  }
}

describe('visiblePaths', () => {
  const links = [
    link({ fromLandId: 'dread', toLandId: 'isolation', bookCount: 33 }),
    link({ fromLandId: 'dread', toLandId: 'history', bookCount: 11 }),
    link({ fromLandId: 'dread', toLandId: 'mystery', bookCount: 10 }),
    link({ fromLandId: 'dread', toLandId: 'home', bookCount: 9 }),
    link({ fromLandId: 'dread', toLandId: 'romance', bookCount: 1 }),
    link({ fromLandId: 'summer', toLandId: 'longing', bookCount: 1 }),
    link({ fromLandId: 'romance', fromLand: 'Romance', toLandId: 'wonder', toLand: 'Wonder', bookCount: 4, unknown: true, id: 'unknown:romance:wonder' }),
  ]

  it('keeps the three strongest crossings from the island you are looking at', () => {
    expect(visiblePaths(links, 'dread').map((item) => item.toLandId)).toEqual(['isolation', 'history', 'mystery'])
  })

  it('keeps a faint crossing when it is the only one', () => {
    expect(visiblePaths(links, 'summer').map((item) => item.toLandId)).toEqual(['longing'])
  })

  it('shows the unknown shore only from the island that branches there', () => {
    expect(visiblePaths(links, 'romance').some((item) => item.unknown)).toBe(true)
    expect(visiblePaths(links, 'dread').some((item) => item.unknown)).toBe(false)
  })
})
