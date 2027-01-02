import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { SHELF_LABEL, type BookCandidate, type Shelf } from '@bookbound/shared'
import { StarRating } from '../components/StarRating'
import { Button, Card, Cover, Notice, SkeletonRows } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { localToday } from '../lib/dates'

type Added = { bookId: string; userBookId: string; added: boolean }

const CHOICES: Shelf[] = ['to-read', 'reading', 'read']

function keyOf(candidate: BookCandidate) {
  return `${candidate.title}|${candidate.isbn13 ?? candidate.openLibraryKey ?? candidate.bookId ?? ''}`
}

export function AddBookPage() {
  const [params, setParams] = useSearchParams()
  const initial = params.get('q') ?? ''
  const [query, setQuery] = useState(initial)
  const [results, setResults] = useState<BookCandidate[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shelf, setShelf] = useState<Shelf>('to-read')
  const [rating, setRating] = useState<number | null>(null)
  const [done, setDone] = useState<Record<string, { shelf: Shelf; added: boolean }>>({})

  async function search(term: string) {
    if (term.trim().length < 2) return
    setSearching(true)
    setError(null)
    try {
      const body = await api<{ results: BookCandidate[] }>(`/api/books/search?q=${encodeURIComponent(term.trim())}`)
      setResults(body.results)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Search did not work. Try again.')
    } finally {
      setSearching(false)
    }
  }

  useEffect(() => {
    if (initial) void search(initial)
  }, [initial])

  async function add(candidate: BookCandidate) {
    setError(null)
    const today = localToday()
    try {
      const body = await api<Added>('/api/library/books', {
        method: 'POST',
        body: JSON.stringify({
          candidate,
          shelf,
          rating: shelf === 'read' ? rating : null,
          dateStarted: shelf === 'reading' ? today : null,
          dateRead: shelf === 'read' ? today : null,
        }),
      })
      setDone((current) => ({ ...current, [keyOf(candidate)]: { shelf, added: body.added } }))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'That book was not added.')
    }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="font-serif text-4xl">Add a book</h1>
      <p className="mt-3 text-muted">Search Open Library for any book, then put it on a shelf. BookBound tags it in the background.</p>

      <form
        role="search"
        className="mt-6 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          setParams(query.trim() ? { q: query.trim() } : {})
          void search(query)
        }}
      >
        <label className="sr-only" htmlFor="add-search">
          Title, author or ISBN
        </label>
        <input
          id="add-search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="min-h-11 min-w-64 flex-1 rounded-full border border-control bg-raised px-4 text-cream"
          placeholder="Title, author or ISBN"
        />
        <Button type="submit" disabled={searching || query.trim().length < 2}>
          Search
        </Button>
      </form>

      <fieldset className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <legend className="sr-only">Shelf for the books you add</legend>
        <span className="text-sm text-muted">Add to</span>
        <div className="flex flex-wrap gap-2">
          {CHOICES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={shelf === value}
              onClick={() => setShelf(value)}
              className={`min-h-10 rounded-full border px-4 text-sm ${shelf === value ? 'border-amber bg-amber/15 text-cream' : 'border-control text-muted hover:text-cream'}`}
            >
              {SHELF_LABEL[value]}
            </button>
          ))}
        </div>
        {shelf === 'read' ? <StarRating value={rating} onChange={setRating} label="Rating for the books you add" /> : null}
      </fieldset>
      <p className="mt-2 text-xs text-muted">
        {shelf === 'reading' ? 'Started today. You can change the date in your library.' : shelf === 'read' ? 'Finished today. You can change the date in your library.' : '\u00a0'}
      </p>

      {error ? (
        <div className="mt-4">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}
      {searching ? (
        <div className="mt-6">
          <SkeletonRows />
        </div>
      ) : null}
      {!searching && results?.length === 0 ? (
        <div className="mt-6">
          <Notice>No books matched that search. Try fewer words, or the ISBN.</Notice>
        </div>
      ) : null}
      <ul className="mt-6 space-y-3">
        {!searching &&
          results?.map((candidate) => {
            const result = done[keyOf(candidate)]
            return (
              <li key={keyOf(candidate)}>
                <Card>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <Cover url={candidate.coverUrl} title={candidate.title} />
                      <div className="min-w-0">
                        <h2 className="font-serif text-xl leading-tight text-white">{candidate.title}</h2>
                        <p className="text-sm text-muted">
                          {candidate.authors.join(', ')}
                          {candidate.year ? ` · ${candidate.year}` : ''}
                        </p>
                      </div>
                    </div>
                    {result ? (
                      <p className="shrink-0 text-right text-sm text-muted">
                        {result.added ? `Added to ${SHELF_LABEL[result.shelf]}` : 'Already in your library'}
                        <br />
                        <Link to={`/library?q=${encodeURIComponent(candidate.title)}`} className="text-amber">
                          See it
                        </Link>
                      </p>
                    ) : (
                      <Button onClick={() => void add(candidate)}>Add</Button>
                    )}
                  </div>
                </Card>
              </li>
            )
          })}
      </ul>
    </div>
  )
}
