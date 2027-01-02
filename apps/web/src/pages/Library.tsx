import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { isShelf, SHELF_LABEL, SHELVES, type BatchSummary, type Shelf, type TagAxis } from '@bookbound/shared'
import { StarRating } from '../components/StarRating'
import { Button, Card, Cover, Notice, SkeletonRows } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { localToday } from '../lib/dates'

type LibraryBook = {
  userBookId: string
  bookId: string
  title: string
  authors: string[]
  coverUrl: string | null
  shelf: Shelf
  rating: number | null
  dateStarted: string | null
  dateRead: string | null
  dateAdded: string | null
  source: string
  enrichment: 'thin' | 'tagging' | 'failed' | 'ready'
  tags: Record<TagAxis, string[]>
}

type Change = { shelf?: Shelf; rating?: number | null; dateStarted?: string | null; dateRead?: string | null }

const FILTERS: { value: Shelf | null; label: string }[] = [
  { value: null, label: 'All' },
  { value: 'reading', label: 'Reading' },
  { value: 'read', label: 'Read' },
  { value: 'to-read', label: 'To read' },
  { value: 'did-not-finish', label: 'Did not finish' },
]

export function LibraryPage({ shelf: fixedShelf }: { shelf?: 'to-read' } = {}) {
  const [params, setParams] = useSearchParams()
  const query = params.get('q')?.trim() ?? ''
  const shelfParam = params.get('shelf')
  const shelf: Shelf | undefined = fixedShelf ?? (isShelf(shelfParam) ? shelfParam : undefined)
  const location = useLocation()
  const note = (location.state as { note?: string } | null)?.note
  const batchId = params.get('batch')
  const [books, setBooks] = useState<LibraryBook[] | null>(null)
  const [total, setTotal] = useState(0)
  const [ratedCount, setRatedCount] = useState(0)
  const [summary, setSummary] = useState<BatchSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)
  const [guest, setGuest] = useState(false)

  useEffect(() => {
    void api<{ signedIn: boolean }>('/api/account')
      .then((account) => setGuest(!account.signedIn))
      .catch(() => setGuest(false))
  }, [])

  async function load(nextOffset: number, replace: boolean) {
    const [page, librarySummary, batch] = await Promise.all([
      api<{ books: LibraryBook[]; total: number }>(
        `/api/library?offset=${nextOffset}&limit=100${shelf ? `&shelf=${shelf}` : ''}${query ? `&q=${encodeURIComponent(query)}` : ''}`,
      ),
      api<{ ratedCount: number }>('/api/library/summary'),
      batchId ? api<BatchSummary>(`/api/import/batches/${batchId}`) : Promise.resolve(null),
    ])
    setBooks((current) => (replace || !current ? page.books : [...current, ...page.books]))
    setTotal(page.total)
    setRatedCount(librarySummary.ratedCount)
    setSummary(batch)
    setOffset(nextOffset + page.books.length)
  }

  useEffect(() => {
    void load(0, true).catch((caught) => setError(caught instanceof ApiError ? caught.message : 'Your library could not be loaded.'))
  }, [batchId, shelf, query])

  const tagging = books?.some((book) => book.enrichment === 'tagging') ?? false
  useEffect(() => {
    if (!tagging) return
    const timer = window.setInterval(() => {
      void load(0, true).catch(() => undefined)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [tagging, batchId])

  async function change(book: LibraryBook, patch: Change) {
    setError(null)
    const before = books
    // Show the change at once, and put it back if the server refuses it.
    setBooks((current) => current?.map((item) => (item.userBookId === book.userBookId ? { ...item, ...patch } : item)) ?? null)
    try {
      await api(`/api/library/${book.userBookId}`, { method: 'PATCH', body: JSON.stringify(patch) })
    } catch (caught) {
      setBooks(before)
      setError(caught instanceof ApiError ? caught.message : 'That change was not saved.')
    }
  }

  async function remove(book: LibraryBook) {
    setError(null)
    try {
      await api(`/api/library/${book.userBookId}`, { method: 'DELETE' })
      setBooks((current) => current?.filter((item) => item.userBookId !== book.userBookId) ?? null)
      setTotal((count) => Math.max(0, count - 1))
      setOffset((count) => Math.max(0, count - 1))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'That book was not removed.')
    }
  }

  async function retry(book: LibraryBook) {
    setError(null)
    try {
      await api(`/api/library/${book.bookId}/retry`, { method: 'POST' })
      setBooks((current) => current?.map((item) => (item.bookId === book.bookId ? { ...item, enrichment: 'tagging' } : item)) ?? null)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Tagging could not be restarted.')
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-4xl">{query ? `Books matching “${query}”` : fixedShelf === 'to-read' ? 'In the mist' : 'Your library'}</h1>
        <Link
          to={query ? `/add?q=${encodeURIComponent(query)}` : '/add'}
          className="inline-flex min-h-11 items-center rounded-full bg-amber px-5 text-sm font-medium text-ink no-underline hover:bg-amber-deep"
        >
          Add a book
        </Link>
      </div>
      <p className="mt-3 max-w-2xl text-muted">
        {query
          ? `${total === 1 ? '1 book' : `${total} books`} in your library by title or author.`
          : fixedShelf === 'to-read'
            ? 'Every book you have not read yet. Each one is somewhere to explore, not a debt.'
            : 'Move books between shelves, rate them in half stars, and note when you started and finished.'}
      </p>
      {query ? (
        <p className="mt-2 text-sm">
          <Link to={`/add?q=${encodeURIComponent(query)}`} className="text-amber">
            Not here? Search every book for “{query}”
          </Link>
        </p>
      ) : null}
      {!fixedShelf && !query ? (
        <nav aria-label="Shelves" className="mt-5 flex flex-wrap gap-2">
          {FILTERS.map((filter) => {
            const active = (shelf ?? null) === filter.value
            return (
              <button
                key={filter.label}
                type="button"
                aria-pressed={active}
                onClick={() => setParams(filter.value ? { shelf: filter.value } : {})}
                className={`min-h-10 rounded-full border px-4 text-sm ${active ? 'border-amber bg-amber/15 text-cream' : 'border-control text-muted hover:text-cream'}`}
              >
                {filter.label}
              </button>
            )
          })}
        </nav>
      ) : null}
      {guest && total > 0 && !query ? (
        <div className="mt-4">
          <Notice>
            This library lives only in this browser, so clearing cookies would lose it.{' '}
            <Link to="/profile" className="text-amber">
              Save it to an account
            </Link>{' '}
            to open it anywhere.
          </Notice>
        </div>
      ) : null}
      {books && books.length > 0 && ratedCount < 15 ? (
        <p className="mt-4 font-serif text-lg italic text-amber">Early library: it grows as you read.</p>
      ) : null}
      {summary ? (
        <p className="mt-3 text-sm text-muted">
          Added {summary.added}. Updated {summary.changed}. Skipped {summary.skipped}.
        </p>
      ) : null}
      {note ? <p className="mt-3 text-sm text-muted">{note}</p> : null}
      {error ? (
        <div className="mt-4">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}
      {books === null ? <div className="mt-6"><SkeletonRows /></div> : null}
      {books && books.length === 0 && (query || shelf) ? (
        <Card className="mt-6">
          <p>
            {query
              ? 'Nothing in your library matches that.'
              : fixedShelf === 'to-read'
                ? 'Nothing in the mist yet. Find a bridge, or add a book you want to read.'
                : `Nothing on your ${SHELF_LABEL[shelf!].toLowerCase()} shelf yet.`}
          </p>
        </Card>
      ) : null}
      {books && books.length === 0 && !query && !shelf ? (
        <Card className="mt-6">
          <p>Nothing here yet. Upload a Goodreads export, or start from three books you love.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link to="/import" className="inline-flex min-h-11 items-center rounded-full bg-amber px-5 text-sm font-medium text-ink no-underline">
              Upload an export
            </Link>
            <Link to="/import/favorites?from=cold" className="inline-flex min-h-11 items-center text-sm text-muted no-underline">
              Start from three books
            </Link>
          </div>
        </Card>
      ) : null}
      <ul className="mt-6 space-y-3">
        {books?.map((book) => (
          <li key={book.userBookId}>
            <Card>
              <div className="flex gap-4">
                <Cover url={book.coverUrl} title={book.title} />
                <div className="min-w-0 flex-1">
                  <h2 className="font-serif text-xl leading-tight text-white">{book.title}</h2>
                  <p className="text-sm text-muted">{book.authors.join(', ')}</p>
                  <ShelfControls book={book} onChange={(patch) => void change(book, patch)} onRemove={() => void remove(book)} />
                  <TagLine book={book} onRetry={() => void retry(book)} />
                  {book.shelf === 'read' && (book.rating ?? 0) >= 4 && book.enrichment === 'ready' ? (
                    <Link to={`/bridge?anchor=${book.bookId}`} className="mt-3 inline-block text-sm text-amber">
                      Find a bridge from here
                    </Link>
                  ) : null}
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {books && offset < total ? (
        <div className="mt-6">
          <Button tone="quiet" onClick={() => void load(offset, false).catch((caught) => setError(caught instanceof ApiError ? caught.message : 'More books could not be loaded.'))}>
            Show more
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function ShelfControls({ book, onChange, onRemove }: { book: LibraryBook; onChange: (patch: Change) => void; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const field = 'min-h-10 rounded-full border border-control bg-raised px-3 text-sm text-cream'

  function move(shelf: Shelf) {
    const patch: Change = { shelf }
    const today = localToday()
    // Starting or finishing a book today is the usual case, so the date fills itself in; it can be changed after.
    if (shelf === 'reading' && !book.dateStarted) patch.dateStarted = today
    if (shelf === 'read' && !book.dateRead) patch.dateRead = today
    onChange(patch)
  }

  const rated = book.shelf === 'read' || book.shelf === 'did-not-finish'
  const started = book.shelf !== 'to-read' || Boolean(book.dateStarted)
  const finished = book.shelf === 'read'
  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <label className="flex items-center gap-2 text-sm text-muted">
          Shelf
          <select value={book.shelf} onChange={(event) => move(event.target.value as Shelf)} className={field}>
            {SHELVES.map((value) => (
              <option key={value} value={value}>
                {SHELF_LABEL[value]}
              </option>
            ))}
          </select>
        </label>
        {rated || book.rating !== null ? (
          <StarRating value={book.rating} label={`Your rating for ${book.title}`} onChange={(rating) => onChange({ rating })} />
        ) : null}
      </div>
      {book.shelf === 'to-read' || book.shelf === 'reading' ? (
        <Button tone="quiet" onClick={() => move('read')}>
          I've read it
        </Button>
      ) : null}
      {started || finished ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          {started ? (
            <label className="flex items-center gap-2 text-sm text-muted">
              Started
              <input
                type="date"
                value={book.dateStarted ?? ''}
                max={book.dateRead ?? undefined}
                onChange={(event) => onChange({ dateStarted: event.target.value || null })}
                className={field}
              />
            </label>
          ) : null}
          {finished ? (
            <label className="flex items-center gap-2 text-sm text-muted">
              Finished
              <input
                type="date"
                value={book.dateRead ?? ''}
                min={book.dateStarted ?? undefined}
                onChange={(event) => onChange({ dateRead: event.target.value || null })}
                className={field}
              />
            </label>
          ) : null}
        </div>
      ) : null}
      <div className="flex items-center gap-3 text-sm">
        {confirming ? (
          <>
            <span className="text-muted">Take this book off your shelves?</span>
            <button type="button" onClick={onRemove} className="text-amber underline">
              Remove
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="text-muted">
              Keep it
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="text-muted hover:text-cream">
            Remove from library
          </button>
        )}
      </div>
    </div>
  )
}

function TagLine({ book, onRetry }: { book: LibraryBook; onRetry: () => void }) {
  if (book.enrichment === 'tagging') return <p className="mt-3 text-sm text-amber">Tagging…</p>
  if (book.enrichment === 'thin') return <p className="mt-3 text-sm text-muted">Not enough published text to tag this book yet.</p>
  if (book.enrichment === 'failed') {
    return (
      <div className="mt-3 flex items-center gap-3">
        <p className="text-sm text-muted">Tagging did not finish.</p>
        <Button tone="quiet" onClick={onRetry}>
          Retry tagging
        </Button>
      </div>
    )
  }
  const chips = [...book.tags.atmosphere, ...book.tags.style, ...book.tags.idea]
  if (chips.length === 0) return <p className="mt-3 text-sm text-muted">Tags will appear here when they are ready.</p>
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {chips.map((phrase) => (
        <li key={phrase} className="rounded-full border border-control px-3 py-1 text-xs text-muted">
          {phrase}
        </li>
      ))}
    </ul>
  )
}
