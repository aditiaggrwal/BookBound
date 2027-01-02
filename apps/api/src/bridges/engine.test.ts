import { describe, expect, it } from 'vitest'
import {
  bridgeStatus,
  candidateTier,
  checkExplanation,
  commonnessWeight,
  countWords,
  MAX_REPEATS,
  pickBridge,
  rankCandidates,
  relativeCloseness,
  tellingOverlap,
  templateExplanation,
  wordRarity,
  type BridgeBook,
  type BridgeTag,
} from '@bookbound/shared'
import { parseExplanation } from './explain'

function tag(axis: string, phrase: string, confidence = 0.8): BridgeTag {
  return { axis, phrase, confidence, evidence: `evidence for ${phrase}`, usable: true }
}

function unit(seed: number): number[] {
  return Array.from({ length: 8 }, (_, index) => (index === seed ? 1 : 0))
}

function book(id: string, title: string, tags: BridgeTag[], options: Partial<BridgeBook> = {}): BridgeBook {
  return {
    id,
    title,
    authors: ['Author'],
    coverUrl: null,
    thin: false,
    landId: null,
    vectors: { atmosphere: unit(0), style: unit(1), idea: unit(2), combined: unit(3) },
    tags,
    ...options,
  }
}

const nightCircus = book(
  'anchor',
  'The Night Circus',
  [
    tag('atmosphere', 'dreamlike enchanted wonder'),
    tag('atmosphere', 'velvet midnight hush'),
    tag('style', 'lush sensory description'),
    tag('idea', 'identity and what it means to be seen'),
    tag('idea', 'rivalry turned devotion'),
  ],
  { landId: 'wonder' },
)

const addie = book(
  'addie',
  'The Invisible Life of Addie LaRue',
  [
    tag('atmosphere', 'bittersweet centuries-long longing'),
    tag('style', 'lush lyrical description'),
    tag('idea', 'identity and being seen'),
  ],
  { landId: 'longing' },
)

const unrelated = book('tax', 'Tax Law Basics', [tag('atmosphere', 'brisk practical clarity'), tag('idea', 'compliance deadlines')], {
  vectors: { atmosphere: unit(5), style: unit(6), idea: unit(7), combined: unit(4) },
})

describe('rankCandidates', () => {
  it('picks the book that shares real tags, with typed connections', () => {
    const [best] = rankCandidates(nightCircus, [unrelated, addie])
    expect(best?.book.id).toBe('addie')
    expect(best?.looser).toBe(false)
    expect(best?.connections.length).toBeGreaterThan(0)
    expect(best?.connections.length).toBeLessThanOrEqual(3)
    expect(best?.connections.map((connection) => connection.axis)).toContain('idea')
    const idea = best?.connections.find((connection) => connection.axis === 'idea')
    expect(idea?.anchorPhrase).toBe('identity and what it means to be seen')
    expect(idea?.targetPhrase).toBe('identity and being seen')
  })

  it('drops thin books, the anchor itself and excluded ids', () => {
    const thin = book('thin', 'Thin Book', addie.tags, { thin: true })
    const ranked = rankCandidates(nightCircus, [thin, nightCircus, addie], { exclude: ['addie'] })
    expect(ranked).toEqual([])
  })

  it('marks a candidate with no shared phrase and distant vectors as a looser link', () => {
    const [only] = rankCandidates(nightCircus, [unrelated])
    expect(only?.looser).toBe(true)
    expect(only?.connections).toHaveLength(1)
  })

  it('lets the surprise dial trade an all-round match in the same land for one strong axis elsewhere', () => {
    const familiar = book(
      'familiar',
      'Familiar',
      [tag('atmosphere', 'dreamlike enchanted wonder'), tag('style', 'lush sensory description'), tag('idea', 'rivalry turned devotion')],
      { landId: 'wonder', vectors: { atmosphere: unit(0), style: unit(1), idea: unit(2), combined: unit(3) } },
    )
    const strange = book('strange', 'Strange', [tag('idea', 'identity and what it means to be seen', 0.95)], {
      landId: 'dread',
      vectors: { atmosphere: unit(5), style: unit(6), idea: unit(2), combined: unit(4) },
    })
    expect(rankCandidates(nightCircus, [strange, familiar], { surprise: 0 })[0]?.book.id).toBe('familiar')
    expect(rankCandidates(nightCircus, [familiar, strange], { surprise: 1 })[0]?.book.id).toBe('strange')
  })
})

describe('pickBridge', () => {
  const home = book('home', 'Home Match', nightCircus.tags, { landId: 'wonder' })
  const away = book('away', 'Away Match', [tag('idea', 'identity and what it means to be seen')], {
    landId: 'dread',
    vectors: { atmosphere: unit(5), style: unit(6), idea: unit(2), combined: unit(4) },
  })

  const at = (book: BridgeBook, score: number) => ({ ...rankCandidates(nightCircus, [book])[0]!, score })

  it('leads to another land when a solid match there is about as close as the one at home', () => {
    expect(pickBridge(nightCircus, [at(home, 0.8), at(away, 0.77)])?.book.id).toBe('away')
  })

  it('stays home when the match there is clearly closer, unless the dial asks for the strange', () => {
    const ranked = [at(home, 0.8), at(away, 0.6)]
    expect(pickBridge(nightCircus, ranked)?.book.id).toBe('home')
    expect(pickBridge(nightCircus, ranked, 1)?.book.id).toBe('away')
  })

  it('stays home when everything elsewhere is only a loose link', () => {
    const ranked = rankCandidates(nightCircus, [home, { ...unrelated, landId: 'dread' }])
    expect(pickBridge(nightCircus, ranked)?.book.id).toBe('home')
  })

  it('stays home when the dial asks for the familiar', () => {
    const ranked = rankCandidates(nightCircus, [home, away], { surprise: 0 })
    expect(pickBridge(nightCircus, ranked, 0)?.book.id).toBe('home')
  })
})

describe('repeats', () => {
  // Two books the anchor matches equally, apart from a slight edge to the first.
  const first = book('first', 'First', addie.tags, { landId: 'longing' })
  const second = book('second', 'Second', [...addie.tags.slice(0, 2), tag('idea', 'identity and being noticed')], { landId: 'longing' })
  const top = (times: number) => rankCandidates(nightCircus, [first, second], { suggested: new Map([['first', times]]) })[0]?.book.id

  it('lets a near-equal book through once the best one has been suggested from elsewhere', () => {
    expect(top(0)).toBe('first')
    expect(top(MAX_REPEATS)).toBe('second')
  })

  it('puts a worn book behind every solid match, but still offers it when there is nothing else', () => {
    const ranked = rankCandidates(nightCircus, [first, second], { suggested: new Map([['first', MAX_REPEATS]]) })
    expect(ranked.map((item) => candidateTier(item))).toEqual([0, 1])
    const alone = rankCandidates(nightCircus, [first], { suggested: new Map([['first', 50]]) })
    expect(pickBridge(nightCircus, alone)?.book.id).toBe('first')
    expect(alone[0]?.looser).toBe(false)
  })
})

describe('commonnessWeight', () => {
  it('prefers a rare shared phrase over one that many books carry', () => {
    const generic = book('generic', 'Generic Match', [tag('idea', 'character driven narrative'), tag('atmosphere', 'flat grey calm')], {
      vectors: {},
    })
    const specific = book('specific', 'Specific Match', [tag('idea', 'rivalry turned devotion'), tag('atmosphere', 'flat grey calm')], {
      vectors: {},
    })
    const anchor = book('a', 'Anchor', [tag('idea', 'character driven narrative', 0.95), tag('idea', 'rivalry turned devotion', 0.6)], {
      vectors: {},
    })
    const counts = new Map([
      ['character driven narrative', 90],
      ['rivalry turned devotion', 2],
    ])
    expect(rankCandidates(anchor, [generic, specific])[0]?.book.id).toBe('generic')
    const weighted = rankCandidates(anchor, [generic, specific], { weight: commonnessWeight(counts, 600) })
    expect(weighted[0]?.book.id).toBe('specific')
  })
})

describe('closeness scales', () => {
  const scale = { usual: 0.8, close: 0.9 }
  // Two vectors whose cosine is exactly this.
  const lean = (cos: number) => [cos, Math.sqrt(1 - cos * cos)]
  const all = (vector: number[]) => ({ atmosphere: vector, style: vector, idea: vector, combined: vector })
  const anchor = book('a', 'Anchor', [tag('idea', 'rivalry turned devotion')], { vectors: all([1, 0]) })
  const at = (cos: number, phrase = 'compliance deadlines') => book('t', 'Target', [tag('idea', phrase)], { vectors: all(lean(cos)) })
  const scales = { atmosphere: scale, style: scale, idea: scale, combined: scale }

  it('reads a similarity against how alike books usually are', () => {
    expect(relativeCloseness(0.8, scale)).toBe(0)
    expect(relativeCloseness(0.9, scale)).toBeCloseTo(1)
    expect(relativeCloseness(0.7, scale)).toBe(0)
    expect(relativeCloseness(0.7, undefined)).toBe(0.7)
  })

  it('calls an ordinary pair a looser link, even at a high similarity or with a phrase in common', () => {
    expect(rankCandidates(anchor, [at(0.82)], { scales })[0]?.looser).toBe(true)
    expect(rankCandidates(anchor, [at(0.82, 'rivalry turned devotion')], { scales })[0]?.looser).toBe(true)
    expect(rankCandidates(anchor, [at(0.89)], { scales })[0]?.looser).toBe(false)
  })

  it('ignores the scales across embedding models, and goes by the phrases', () => {
    const other = { ...at(0.89, 'rivalry turned devotion'), vectorModel: 'other' }
    expect(rankCandidates(anchor, [other], { scales })[0]?.looser).toBe(false)
  })
})

describe('wordRarity', () => {
  const shelf = Array.from({ length: 100 }, (_, index) => ['first person perspective', index < 2 ? 'mythic retelling' : 'quiet calm'])

  it('counts a phrase most books carry for much less than a rare one', () => {
    const words = wordRarity(shelf)
    expect(tellingOverlap('first person perspective', 'first person perspective', words)).toBeLessThan(0.1)
    expect(tellingOverlap('mythic retelling', 'epic retelling', words)).toBeGreaterThan(0.3)
  })

  it('treats every word alike until there are enough books to compare', () => {
    expect(wordRarity(shelf.slice(0, 10))('perspective')).toBe(1)
  })
})

describe('templateExplanation', () => {
  it('names a shared tag and stays under 60 words', () => {
    const [best] = rankCandidates(nightCircus, [addie])
    const { text, cited } = templateExplanation(nightCircus, addie, best!.connections, best!.looser)
    expect(countWords(text)).toBeLessThanOrEqual(60)
    expect(text).toContain('The Night Circus')
    expect(checkExplanation(text, cited, nightCircus, addie, best!.connections)).toEqual({ ok: true })
  })

  it('says when the link is looser', () => {
    const [only] = rankCandidates(nightCircus, [unrelated])
    const { text, cited } = templateExplanation(nightCircus, unrelated, only!.connections, true)
    expect(text.startsWith('A looser link.')).toBe(true)
    expect(checkExplanation(text, cited, nightCircus, unrelated, only!.connections)).toEqual({ ok: true })
  })
})

describe('checkExplanation', () => {
  const [best] = rankCandidates(nightCircus, [addie])
  const connections = best!.connections

  it('rejects a cited tag that neither book has', () => {
    const result = checkExplanation('Both are about found family.', ['found family'], nightCircus, addie, connections)
    expect(result.ok).toBe(false)
  })

  it('rejects unsupported praise', () => {
    const text = "You'll love this: identity and being seen."
    expect(checkExplanation(text, ['identity and being seen'], nightCircus, addie, connections).ok).toBe(false)
  })

  it('rejects explanations over 60 words', () => {
    const text = `identity and being seen ${'word '.repeat(60)}`
    expect(checkExplanation(text, ['identity and being seen'], nightCircus, addie, connections).ok).toBe(false)
  })

  it('rejects text that cites only a difference, not a connection', () => {
    const text = 'One is velvet midnight hush.'
    expect(checkExplanation(text, ['velvet midnight hush'], nightCircus, addie, connections).ok).toBe(false)
  })

  it('accepts a short explanation that cites a real connection', () => {
    const text = 'Both turn on identity and being seen; one stays in a circus, the other crosses centuries.'
    expect(checkExplanation(text, ['identity and being seen'], nightCircus, addie, connections)).toEqual({ ok: true })
  })
})

describe('parseExplanation', () => {
  it('reads fenced JSON from a model reply', () => {
    const parsed = parseExplanation('```json\n{"explanation":"Both share spare prose.","cited":["spare prose"]}\n```')
    expect(parsed).toEqual({ text: 'Both share spare prose.', cited: ['spare prose'] })
  })
})

describe('bridgeStatus', () => {
  it('crosses a kept bridge once its book is read, and only then', () => {
    expect(bridgeStatus('saved', 'read')).toBe('crossed')
    expect(bridgeStatus('saved', 'reading')).toBe('saved')
    expect(bridgeStatus('saved', 'to-read')).toBe('saved')
    expect(bridgeStatus('saved', undefined)).toBe('saved')
  })

  it('leaves bridges the reader did not keep as they are', () => {
    expect(bridgeStatus('viewed', 'read')).toBe('viewed')
    expect(bridgeStatus('dismissed', 'read')).toBe('dismissed')
  })
})
