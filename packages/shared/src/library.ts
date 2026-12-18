import { SHELVES, type Shelf } from './types'

// Rules for what a reader can change on a book in their library, shared by the API and the web app.

export const SHELF_LABEL: Record<Shelf, string> = {
  reading: 'Reading',
  read: 'Read',
  'to-read': 'To read',
  'did-not-finish': 'Did not finish',
}

export function isShelf(value: unknown): value is Shelf {
  return typeof value === 'string' && (SHELVES as readonly string[]).includes(value)
}

/** Ratings run from half a star to five stars, in half stars. */
export function isRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 5 && Number.isInteger(value * 2)
}

/** A calendar date written as YYYY-MM-DD. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return date.toISOString().slice(0, 10) === value
}

export type LibraryPatch = {
  shelf?: Shelf
  rating?: number | null
  dateStarted?: string | null
  dateRead?: string | null
}

export type PatchResult = { ok: true; patch: LibraryPatch } | { ok: false; message: string }

/** Reads a change to one library book. Fields left out stay as they are; null clears a rating or a date. */
export function parseLibraryPatch(body: unknown): PatchResult {
  if (!body || typeof body !== 'object') return { ok: false, message: 'Send the change as an object.' }
  const input = body as Record<string, unknown>
  const patch: LibraryPatch = {}
  if ('shelf' in input) {
    if (!isShelf(input.shelf)) return { ok: false, message: 'Choose Reading, Read, To read or Did not finish.' }
    patch.shelf = input.shelf
  }
  if ('rating' in input) {
    if (input.rating !== null && !isRating(input.rating)) return { ok: false, message: 'Choose a rating from half a star to 5 stars, or clear it.' }
    patch.rating = input.rating as number | null
  }
  for (const key of ['dateStarted', 'dateRead'] as const) {
    if (!(key in input)) continue
    const value = input[key] === '' ? null : input[key]
    if (value !== null && !isDay(value)) return { ok: false, message: 'Write dates as year, month and day.' }
    patch[key] = value as string | null
  }
  if (Object.keys(patch).length === 0) return { ok: false, message: 'Nothing to change.' }
  return { ok: true, patch }
}

/** Checks the book as it will be after a change: a book cannot be finished before it was started. */
export function datesProblem(dateStarted: string | null, dateRead: string | null): string | null {
  if (dateStarted && dateRead && dateRead < dateStarted) return 'The finish date is before the start date.'
  return null
}

export type ExportBook = {
  title: string
  authors: string[]
  isbn10: string | null
  isbn13: string | null
  year: number | null
  shelf: string
  rating: number | null
  dateStarted: string | null
  dateRead: string | null
  dateAdded: string | null
  review: string | null
  moods: string[]
}

// The columns of a Goodreads library export, so the file goes back into Goodreads or into BookBound,
// then BookBound's own columns at the end.
export const EXPORT_COLUMNS = [
  'Title',
  'Author',
  'Additional Authors',
  'ISBN',
  'ISBN13',
  'My Rating',
  'Year Published',
  'Date Read',
  'Date Added',
  'Bookshelves',
  'Exclusive Shelf',
  'My Review',
  'Date Started',
  'BookBound Moods',
] as const

const EXCLUSIVE: Record<string, string> = {
  read: 'read',
  'to-read': 'to-read',
  reading: 'currently-reading',
  'did-not-finish': 'did-not-finish',
}

function cell(value: string): string {
  // A cell that starts like a formula is opened as text by spreadsheets, so a title cannot run as one.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

const slashes = (day: string | null) => (day ? day.replace(/-/g, '/') : '')
const isbn = (value: string | null) => (value ? `="${value}"` : '')

export function libraryCsv(rows: ExportBook[]): string {
  const lines = [EXPORT_COLUMNS.join(',')]
  for (const row of rows) {
    const [author = '', ...others] = row.authors
    const values = [
      cell(row.title),
      cell(author),
      cell(others.join(', ')),
      isbn(row.isbn10),
      isbn(row.isbn13),
      row.rating === null ? '0' : String(row.rating),
      row.year === null ? '' : String(row.year),
      slashes(row.dateRead),
      slashes(row.dateAdded),
      row.shelf === 'did-not-finish' ? 'did-not-finish' : '',
      EXCLUSIVE[row.shelf] ?? 'to-read',
      cell(row.review ?? ''),
      slashes(row.dateStarted),
      cell(row.moods.join(', ')),
    ]
    lines.push(values.join(','))
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
