import { describe, expect, it } from 'vitest'
import { datesProblem, isDay, isRating, parseLibraryPatch } from '@bookbound/shared'

describe('library changes', () => {
  it('accepts half stars and rejects other fractions', () => {
    expect(isRating(3.5)).toBe(true)
    expect(isRating(0.5)).toBe(true)
    expect(isRating(5)).toBe(true)
    expect(isRating(3.25)).toBe(false)
    expect(isRating(0)).toBe(false)
    expect(isRating(5.5)).toBe(false)
    expect(isRating('4')).toBe(false)
  })

  it('accepts real calendar days only', () => {
    expect(isDay('2026-02-28')).toBe(true)
    expect(isDay('2026-02-30')).toBe(false)
    expect(isDay('2026/02/28')).toBe(false)
  })

  it('reads a shelf move with dates and leaves other fields alone', () => {
    expect(parseLibraryPatch({ shelf: 'reading', dateStarted: '2026-12-01' })).toEqual({ ok: true, patch: { shelf: 'reading', dateStarted: '2026-12-01' } })
    expect(parseLibraryPatch({ rating: null, dateRead: '' })).toEqual({ ok: true, patch: { rating: null, dateRead: null } })
  })

  it('refuses unknown shelves, bad ratings and empty changes', () => {
    expect(parseLibraryPatch({ shelf: 'favourites' }).ok).toBe(false)
    expect(parseLibraryPatch({ rating: 4.2 }).ok).toBe(false)
    expect(parseLibraryPatch({ dateRead: 'yesterday' }).ok).toBe(false)
    expect(parseLibraryPatch({}).ok).toBe(false)
    expect(parseLibraryPatch(null).ok).toBe(false)
  })

  it('will not finish a book before it was started', () => {
    expect(datesProblem('2026-12-10', '2026-12-01')).toMatch(/before/)
    expect(datesProblem('2026-12-01', '2026-12-10')).toBeNull()
    expect(datesProblem(null, '2026-12-10')).toBeNull()
  })
})
