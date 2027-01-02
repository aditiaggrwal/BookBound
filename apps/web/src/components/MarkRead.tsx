import { useRef, useState } from 'react'
import { LOW_RATING } from '@bookbound/shared'
import { api, ApiError } from '../lib/api'
import { localToday } from '../lib/dates'
import { StarRating } from './StarRating'

export type ReadBook = { bookId: string; title: string; shelf: string | null; rating: number | null; dateRead: string | null }
export type ReadResult = { bookId: string; shelf: 'read'; rating: number | null; dateRead: string | null }

const field = 'min-h-10 rounded-full border border-control bg-raised px-3 text-sm text-cream'

/** What a rating changes, so the reader knows it counts. Ratings in between move suggestions only a little. */
function effect(rating: number | null): string | null {
  if (rating === null) return 'A rating helps later suggestions fit you better.'
  if (rating >= 4) return 'Later suggestions can start from this book.'
  return rating <= LOW_RATING ? 'Later suggestions will steer away from books like it.' : null
}

function save(bookId: string, change: { rating?: number | null; dateRead?: string | null }) {
  return api<ReadResult>(`/api/books/${bookId}/read`, { method: 'PUT', body: JSON.stringify(change) })
}

/**
 * Says a book has been read and what the reader made of it, wherever the book turns up. The rating and the date are
 * saved together with "read", so whatever is suggested next already knows the rating. Once read, both stay editable.
 */
export function MarkRead({ book, disabled = false, onSaved }: { book: ReadBook; disabled?: boolean; onSaved: (result: ReadResult) => void }) {
  return book.shelf === 'read' ? <Rated book={book} onSaved={onSaved} /> : <Ask book={book} disabled={disabled} onSaved={onSaved} />
}

function Ask({ book, disabled, onSaved }: { book: ReadBook; disabled: boolean; onSaved: (result: ReadResult) => void }) {
  const [open, setOpen] = useState(false)
  const [rating, setRating] = useState<number | null>(book.rating)
  // A book from the reader's own shelves was most likely just finished. One that was only suggested could have been
  // read years ago, so its date is left for them to fill in.
  const [day, setDay] = useState(book.dateRead ?? (book.shelf === 'to-read' || book.shelf === 'reading' ? localToday() : ''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      onSaved(await save(book.bookId, { rating, dateRead: day || null }))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'That did not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled}
        className="min-h-11 w-full rounded-full border border-[#c9d2dc]/35 px-4 text-sm text-cream hover:border-amber disabled:opacity-70"
      >
        I've read it
      </button>
    )
  }
  return (
    <form
      aria-label={`You read ${book.title}`}
      className="space-y-3 rounded-2xl border border-[#c9d2dc]/25 p-4"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div>
        <p className="mb-2 text-sm text-cream">
          What did you think of it? <span className="text-muted">Optional.</span>
        </p>
        <StarRating value={rating} onChange={setRating} label={`Your rating for ${book.title}`} size={28} disabled={busy} />
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm text-muted">
        Finished
        <input type="date" value={day} max={localToday()} onChange={(event) => setDay(event.target.value)} disabled={busy} className={field} />
        {day ? null : <span className="text-xs">Leave blank if you don't remember.</span>}
      </label>
      {error ? (
        <p role="alert" className="text-sm text-amber">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="min-h-10 rounded-full bg-amber px-4 text-sm font-medium text-ink hover:bg-amber-deep disabled:opacity-70">
          {busy ? 'Saving…' : 'Save as read'}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className="min-h-10 rounded-full px-3 text-sm text-muted hover:text-cream">
          Cancel
        </button>
      </div>
    </form>
  )
}

function Rated({ book, onSaved }: { book: ReadBook; onSaved: (result: ReadResult) => void }) {
  // What the reader just chose, shown until the server answers.
  const [pending, setPending] = useState<{ rating?: number | null; dateRead?: string | null }>({})
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(0)
  const shown = { rating: book.rating, dateRead: book.dateRead, ...pending }

  async function change(patch: { rating?: number | null; dateRead?: string | null }) {
    const turn = ++latest.current
    setError(null)
    setPending((current) => ({ ...current, ...patch }))
    try {
      const result = await save(book.bookId, { rating: shown.rating, dateRead: shown.dateRead, ...patch })
      // A newer change is on its way and carries this one with it.
      if (turn !== latest.current) return
      onSaved(result)
      setPending({})
    } catch (caught) {
      if (turn !== latest.current) return
      setPending({})
      setError(caught instanceof ApiError ? caught.message : 'That did not save. Try again.')
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-[#c9d2dc]/25 p-4">
      <p className="text-sm text-cream">{shown.rating === null ? 'You read this. How was it?' : 'You read this'}</p>
      <StarRating value={shown.rating} onChange={(rating) => void change({ rating })} label={`Your rating for ${book.title}`} size={28} />
      {effect(shown.rating) ? <p className="text-sm text-muted">{effect(shown.rating)}</p> : null}
      <label className="flex flex-wrap items-center gap-2 text-sm text-muted">
        Finished
        <input type="date" value={shown.dateRead ?? ''} max={localToday()} onChange={(event) => void change({ dateRead: event.target.value || null })} className={field} />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-amber">
          {error}
        </p>
      ) : null}
    </div>
  )
}
