import { describe, expect, it } from 'vitest'
import { libraryCsv, type ExportBook } from '@bookbound/shared'
import { parseGoodreadsCsv } from './parse'

const base: ExportBook = {
  title: 'Piranesi',
  authors: ['Susanna Clarke'],
  isbn10: null,
  isbn13: '9781635575637',
  year: 2020,
  shelf: 'read',
  rating: 4.5,
  dateStarted: '2026-11-02',
  dateRead: '2026-11-20',
  dateAdded: '2026-10-01',
  review: 'Strange, "quiet", and kind,\nall at once.',
  moods: ['uncanny wonder', 'field-note voice'],
}

describe('library export', () => {
  it('reads back through the Goodreads importer with shelves, half stars, dates and reviews intact', () => {
    const csv = libraryCsv([
      base,
      { ...base, title: 'The Secret History', authors: ['Donna Tartt', 'Someone Else'], isbn13: null, shelf: 'reading', rating: null, dateRead: null, review: null },
      { ...base, title: 'Middlemarch', authors: ['George Eliot'], isbn13: null, shelf: 'did-not-finish', rating: 2, review: null },
      { ...base, title: 'Circe', authors: ['Madeline Miller'], isbn13: null, shelf: 'to-read', rating: null, dateRead: null, review: null },
    ])
    const { books } = parseGoodreadsCsv(csv)
    expect(books).toHaveLength(4)
    const byTitle = new Map(books.map((book) => [book.title, book]))
    expect(byTitle.get('Piranesi')).toMatchObject({ isbn13: '9781635575637', rating: 4.5, shelf: 'read', dateRead: '2026-11-20', dateAdded: '2026-10-01', review: base.review })
    expect(byTitle.get('The Secret History')).toMatchObject({ shelf: 'reading', rating: null, authors: ['Donna Tartt', 'Someone Else'] })
    expect(byTitle.get('Middlemarch')?.shelf).toBe('did-not-finish')
    expect(byTitle.get('Circe')?.shelf).toBe('to-read')
  })

  it('keeps BookBound columns after the Goodreads ones and defuses formula-like cells', () => {
    const csv = libraryCsv([{ ...base, title: '=HYPERLINK("x")' }])
    const [header, row] = csv.replace(/^\uFEFF/, '').split('\r\n')
    expect(header?.endsWith('Date Started,BookBound Moods')).toBe(true)
    expect(row?.startsWith(`"'=HYPERLINK(""x"")"`)).toBe(true)
    expect(row).toContain('2026/11/02,"uncanny wonder, field-note voice"')
  })
})
