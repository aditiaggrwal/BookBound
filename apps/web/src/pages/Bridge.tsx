import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import type { BridgeConnection, BridgeSource, BridgeView, DismissReason, Steering } from '@bookbound/shared'
import { MarkRead, type ReadResult } from '../components/MarkRead'
import { Button, Card, Cover, Notice, SkeletonRows } from '../components/ui'
import { dismissedEffect, dismissedLabel, DismissReasons } from '../components/DismissReasons'
import { api, ApiError } from '../lib/api'

type Anchor = { bookId: string; title: string; authors: string[]; coverUrl: string | null; rating: number | null }
type Generated = { bridge: BridgeView | null; message?: string }

const AXIS_LABEL: Record<BridgeConnection['axis'], string> = { atmosphere: 'Atmosphere', style: 'Style', idea: 'Idea' }

const STATUS_LABEL: Record<BridgeView['status'], string> = {
  waiting: 'Waiting',
  viewed: 'Viewed',
  saved: 'Saved',
  crossed: 'Crossed',
  dismissed: 'Not for me',
}

function message(caught: unknown, fallback: string) {
  return caught instanceof ApiError ? caught.message : fallback
}

export function BridgePage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const skip = ((location.state as { skip?: string[] } | null)?.skip ?? []) as string[]
  const anchorParam = params.get('anchor')

  const [bridge, setBridge] = useState<BridgeView | null>(null)
  const [anchors, setAnchors] = useState<Anchor[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [historyKey, setHistoryKey] = useState(0)
  const [source, setSource] = useState<BridgeSource | null>(null)
  const [removed, setRemoved] = useState(0)
  const [steering, setSteering] = useState<Steering | null>(null)

  const loadAnchors = () =>
    api<{ anchors: Anchor[] }>('/api/bridges/anchors')
      .then((body) => setAnchors(body.anchors))
      .catch(() => setAnchors((current) => current ?? []))

  useEffect(() => {
    void loadAnchors()
    void api<{ source: BridgeSource }>('/api/bridges/source')
      .then((body) => setSource(body.source))
      .catch(() => setSource('discover'))
  }, [])

  // Turning a bridge down, or removing one from the list below, changes what later bridges steer away from.
  useEffect(() => {
    void api<Steering>('/api/bridges/steering')
      .then(setSteering)
      .catch(() => setSteering(null))
  }, [historyKey, removed])

  async function chooseSource(next: BridgeSource) {
    if (next === source) return
    const previous = source
    setSource(next)
    try {
      await api('/api/bridges/source', { method: 'PUT', body: JSON.stringify({ source: next }) })
      if (bridge) void generate(bridge.anchor.bookId, [])
    } catch (caught) {
      setSource(previous)
      setError(message(caught, 'That choice did not save. Try again.'))
    }
  }

  async function generate(anchorBookId: string | undefined, nextSkip: string[]) {
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const body = await api<Generated>('/api/bridges', { method: 'POST', body: JSON.stringify({ anchorBookId, skip: nextSkip }) })
      if (!body.bridge) {
        setNote(body.message ?? 'No bridge could be built from that book yet.')
        return
      }
      navigate(`/bridge/${body.bridge.id}`, { replace: Boolean(anchorParam), state: { skip: nextSkip } })
    } catch (caught) {
      setError(message(caught, 'The bridge could not be built.'))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (id) {
      setBridge(null)
      setError(null)
      void api<{ bridge: BridgeView }>(`/api/bridges/${id}`)
        .then((body) => setBridge(body.bridge))
        .catch((caught) => setError(message(caught, 'That bridge could not be opened.')))
      return
    }
    setBridge(null)
    if (anchorParam) void generate(anchorParam, [])
  }, [id, anchorParam])

  async function act(action: 'save' | 'dismiss', reason: DismissReason | null = null) {
    if (!bridge) return
    setBusy(true)
    setError(null)
    try {
      const body = await api<{ bridge: BridgeView }>(`/api/bridges/${bridge.id}/${action}`, {
        method: 'POST',
        ...(action === 'dismiss' ? { body: JSON.stringify({ reason }) } : {}),
      })
      setBridge(body.bridge)
      setHistoryKey((key) => key + 1)
    } catch (caught) {
      setError(message(caught, 'That did not save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  function onRead(result: ReadResult) {
    setBridge((current) =>
      current && current.target.bookId === result.bookId
        ? { ...current, target: { ...current.target, shelf: result.shelf, onShelf: false, rating: result.rating, dateRead: result.dateRead } }
        : current,
    )
    setHistoryKey((key) => key + 1)
    // A book rated highly becomes a place to start from.
    void loadAnchors()
  }

  return (
    <div className="pt-2">
      <h1 className="font-serif text-4xl">Bridges</h1>
      <p className="mt-3 max-w-2xl text-muted">A bridge starts from a book you loved and leads to one you have not read, with the reason they connect.</p>

      <AnchorPicker
        anchors={anchors}
        current={bridge?.anchor.bookId ?? anchorParam ?? ''}
        busy={busy}
        onPick={(anchorBookId) => void generate(anchorBookId, [])}
        onSurprise={() => void generate(undefined, [])}
      />
      {anchors && anchors.length > 0 && source ? <SourcePicker source={source} busy={busy} onChange={(next) => void chooseSource(next)} /> : null}
      {anchors && anchors.length > 0 && steering ? <SteeringLine steering={steering} /> : null}

      <div className="mt-6 space-y-4">
        {error ? <Notice tone="error">{error}</Notice> : null}
        {note ? <Notice>{note}</Notice> : null}
        {busy && source === 'discover' ? <p className="text-sm text-muted">Looking beyond your library. Finding and reading new books can take up to 20 seconds.</p> : null}
        {busy && !bridge ? <SkeletonRows /> : null}
        {id && !bridge && !error ? <SkeletonRows /> : null}
        {bridge ? (
          <BridgeCard
            bridge={bridge}
            busy={busy}
            onSave={() => void act('save')}
            onRead={onRead}
            onDismiss={(reason) => void act('dismiss', reason)}
            onAnother={() => void generate(bridge.anchor.bookId, [...skip, bridge.target.bookId])}
          />
        ) : null}
      </div>

      <History key={historyKey} anchors={anchors ?? []} currentId={bridge?.id ?? null} onRemoved={() => setRemoved((count) => count + 1)} />
    </div>
  )
}

function AnchorPicker({
  anchors,
  current,
  busy,
  onPick,
  onSurprise,
}: {
  anchors: Anchor[] | null
  current: string
  busy: boolean
  onPick: (bookId: string) => void
  onSurprise: () => void
}) {
  if (anchors === null) return null
  if (anchors.length === 0) {
    return (
      <Card className="mt-6">
        <p>Bridges start from books you rated 4 or 5 stars. Rate a few in your library once their tags are ready.</p>
        <Link to="/library" className="mt-3 inline-block text-amber">
          Go to your library
        </Link>
      </Card>
    )
  }
  return (
    <div className="mt-6 flex flex-wrap items-end gap-3">
      <label className="flex max-w-full flex-col gap-1 text-sm text-muted">
        Start from
        <select
          value={anchors.some((anchor) => anchor.bookId === current) ? current : ''}
          disabled={busy}
          onChange={(event) => event.target.value && onPick(event.target.value)}
          className="min-h-11 min-w-[18rem] max-w-full rounded-full border border-line bg-raised px-4 text-cream"
        >
          <option value="">Choose a book you loved</option>
          {anchors.map((anchor) => (
            <option key={anchor.bookId} value={anchor.bookId}>
              {anchor.title} · {anchor.rating}★
            </option>
          ))}
        </select>
      </label>
      <Button tone="quiet" onClick={onSurprise} disabled={busy}>
        Pick one of my five-star books
      </Button>
    </div>
  )
}

const SOURCE_LABEL: Record<BridgeSource, string> = {
  discover: 'Books new to me',
  shelf: 'My to-read shelf',
}

function SourcePicker({ source, busy, onChange }: { source: BridgeSource; busy: boolean; onChange: (source: BridgeSource) => void }) {
  return (
    <fieldset className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted">
      <legend className="sr-only">Where bridges lead</legend>
      <span aria-hidden="true">Lead to</span>
      {(Object.keys(SOURCE_LABEL) as BridgeSource[]).map((option) => (
        <label
          key={option}
          className={`inline-flex min-h-10 cursor-pointer items-center rounded-full border px-4 ${source === option ? 'border-amber text-cream' : 'border-line hover:border-amber'} ${busy ? 'opacity-60' : ''}`}
        >
          <input type="radio" name="bridge-source" value={option} checked={source === option} disabled={busy} onChange={() => onChange(option)} className="sr-only" />
          {SOURCE_LABEL[option]}
        </label>
      ))}
    </fieldset>
  )
}

function SteeringLine({ steering }: { steering: Steering }) {
  const count = (books: number) => (books === 1 ? 'one' : books.toLocaleString())
  const parts = [
    steering.lowRated > 0 ? `${count(steering.lowRated)} you rated low` : null,
    steering.turnedDown > 0 ? `${count(steering.turnedDown)} you turned down` : null,
  ].filter(Boolean)
  if (parts.length === 0) return null
  return <p className="mt-3 text-sm text-muted">Steering away from books like the {parts.join(' and the ')}.</p>
}

function BridgeCard({
  bridge,
  busy,
  onSave,
  onRead,
  onDismiss,
  onAnother,
}: {
  bridge: BridgeView
  busy: boolean
  onSave: () => void
  onRead: (result: ReadResult) => void
  onDismiss: (reason: DismissReason | null) => void
  onAnother: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const saved = bridge.status === 'saved'
  const read = bridge.target.shelf === 'read'
  return (
    <Card>
      {bridge.looser ? <p className="text-label uppercase tracking-[0.1em] text-[#93a3b5]">A looser link</p> : null}
      <div className="grid gap-5 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
        <End label={(bridge.anchor.rating ?? 0) >= 4 ? 'You loved' : 'Starting from'} end={bridge.anchor} />
        <span className="hidden font-serif text-3xl text-amber sm:block" aria-hidden="true">
          →
        </span>
        <End label={read ? 'Led to, and you read it' : bridge.target.onShelf ? 'Leads to, from your to-read shelf' : 'Leads to, new to you'} end={bridge.target} />
      </div>

      <ul className="mt-5 flex flex-wrap gap-2" aria-label="Connections">
        {bridge.connections.map((connection) => (
          <li key={`${connection.axis}:${connection.targetPhrase}`} className="rounded-full border border-line px-3 py-1 text-xs">
            <span className="text-[#93a3b5]">{AXIS_LABEL[connection.axis]} · </span>
            <span className="text-cream">{connection.targetPhrase}</span>
          </li>
        ))}
      </ul>

      <p className="mt-4 max-w-2xl font-serif text-lg leading-relaxed text-cream">{bridge.explanation}</p>

      {expanded ? (
        <div className="mt-4 space-y-3 rounded-2xl border border-line p-4">
          {bridge.connections.map((connection) => (
            <div key={`${connection.axis}:${connection.anchorPhrase}`}>
              <p className="text-label uppercase tracking-[0.1em] text-[#93a3b5]">{AXIS_LABEL[connection.axis]}</p>
              <p className="mt-1 text-sm">
                <span className="text-cream">{bridge.anchor.title}: </span>
                <span className="text-amber">{connection.anchorPhrase}</span>
                <span className="text-muted"> — “{connection.anchorEvidence}”</span>
              </p>
              <p className="mt-1 text-sm">
                <span className="text-cream">{bridge.target.title}: </span>
                <span className="text-amber">{connection.targetPhrase}</span>
                <span className="text-muted"> — “{connection.targetEvidence}”</span>
              </p>
            </div>
          ))}
          <p className="text-xs text-muted">Evidence is quoted from each book's published description or subject headings.</p>
        </div>
      ) : null}

      {bridge.status === 'dismissed' && !read ? (
        <div className="mt-5 rounded-2xl border border-line p-4">
          <p className="mb-3 text-sm text-cream">
            What put you off? <span className="text-muted">Optional.</span>
          </p>
          <DismissReasons selected={bridge.reason} disabled={busy} onPick={(reason) => onDismiss(reason === bridge.reason ? null : reason)} />
          <p className="mt-3 text-sm text-muted" aria-live="polite">
            {dismissedEffect(bridge.reason, bridge.target.title, bridge.target.authors[0])} To undo this, remove it from Your bridges below.
          </p>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-3">
        {read ? null : (
          <Button onClick={onSave} disabled={busy || saved || bridge.status === 'dismissed'}>
            {saved ? 'Added to your mist' : bridge.target.onShelf ? 'Keep this bridge' : 'Add to TBR'}
          </Button>
        )}
        <Button tone="quiet" onClick={onAnother} disabled={busy}>
          Try another bridge
        </Button>
        <Button tone="quiet" onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Hide connection' : 'View connection'}
        </Button>
        {!read && !saved && bridge.status !== 'dismissed' ? (
          <Button tone="quiet" onClick={() => onDismiss(null)} disabled={busy}>
            Not for me
          </Button>
        ) : null}
      </div>
      <div className="mt-4 max-w-sm">
        <MarkRead key={bridge.target.bookId} book={bridge.target} disabled={busy} onSaved={onRead} />
      </div>
    </Card>
  )
}

function End({ label, end }: { label: string; end: BridgeView['anchor'] }) {
  return (
    <div className="flex gap-4">
      <Cover url={end.coverUrl} title={end.title} />
      <div className="min-w-0">
        <p className="text-label uppercase tracking-[0.1em] text-[#93a3b5]">{label}</p>
        <p className="mt-1 font-serif text-xl leading-tight text-white">{end.title}</p>
        <p className="text-sm text-muted">{end.authors.join(', ')}</p>
        <p className="mt-1 text-sm text-muted">
          {end.rating ? `${end.rating}★` : null}
          {end.rating && end.land ? ' · ' : null}
          {end.land ? `${end.land}` : null}
        </p>
      </div>
    </div>
  )
}

function History({ anchors, currentId, onRemoved }: { anchors: Anchor[]; currentId: string | null; onRemoved: () => void }) {
  const [filter, setFilter] = useState('')
  const [rows, setRows] = useState<BridgeView[] | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)

  async function remove(id: string) {
    setRemovingId(id)
    setRemoveError(null)
    try {
      await api(`/api/bridges/${id}`, { method: 'DELETE' })
      setRows((current) => current?.filter((row) => row.id !== id) ?? null)
      setConfirmId(null)
      onRemoved()
    } catch (caught) {
      setRemoveError(message(caught, 'That bridge was not removed. Try again.'))
    } finally {
      setRemovingId(null)
    }
  }

  useEffect(() => {
    void api<{ bridges: BridgeView[] }>(`/api/bridges${filter ? `?anchor=${encodeURIComponent(filter)}` : ''}`)
      .then((body) => setRows(body.bridges))
      .catch(() => setRows([]))
  }, [filter, currentId])

  if (!rows || (rows.length === 0 && !filter)) return null
  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-serif text-2xl">Your bridges</h2>
        <label className="flex max-w-full items-center gap-2 text-sm text-muted">
          From
          <select value={filter} onChange={(event) => setFilter(event.target.value)} className="min-h-10 min-w-0 rounded-full border border-line bg-raised px-3 text-cream">
            <option value="">Every book</option>
            {anchors.map((anchor) => (
              <option key={anchor.bookId} value={anchor.bookId}>
                {anchor.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rows.length === 0 ? <p className="mt-4 text-sm text-muted">No bridges from that book yet.</p> : null}
      {removeError ? <p className="mt-3 text-sm text-amber">{removeError}</p> : null}
      <ul className="mt-4 divide-y divide-white/5">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-x-3">
            <Link
              to={`/bridge/${row.id}`}
              className={`flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-2 py-3 no-underline ${row.id === currentId ? 'text-amber' : 'text-cream hover:text-amber'}`}
            >
              <span>
                <span className="font-serif text-lg">{row.anchor.title}</span>
                <span className="text-muted"> → </span>
                <span className="font-serif text-lg">{row.target.title}</span>
              </span>
              <span className="text-xs uppercase tracking-[0.14em] text-[#93a3b5]">{row.target.shelf === 'read' ? 'Read' : row.status === 'dismissed' ? dismissedLabel(row.reason) : STATUS_LABEL[row.status]}</span>
            </Link>
            {confirmId === row.id ? (
              <span className="flex items-center gap-1 py-2">
                <button
                  type="button"
                  onClick={() => void remove(row.id)}
                  disabled={removingId !== null}
                  className="min-h-9 rounded-full bg-amber px-3 text-sm font-medium text-ink hover:bg-amber-deep disabled:opacity-70"
                >
                  {removingId === row.id ? 'Removing…' : 'Remove'}
                </button>
                <button type="button" onClick={() => setConfirmId(null)} disabled={removingId !== null} className="min-h-9 rounded-full px-2 text-sm text-muted hover:text-cream">
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setConfirmId(row.id)
                  setRemoveError(null)
                }}
                aria-label={`Remove the bridge from ${row.anchor.title} to ${row.target.title}`}
                className="min-h-9 rounded-full px-2 text-sm text-muted hover:text-cream"
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
