import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { BridgeView } from '@bookbound/shared'
import { Atlas } from '../components/Atlas'
import { Cover, Notice, OpenBookIcon } from '../components/ui'
import { api, ApiError } from '../lib/api'

type MapMember = {
  bookId: string
  title: string
  authors: string[]
  coverUrl: string | null
  phrase: string
}

type MapLand = {
  id: string
  name: string
  biome: string
  x: number
  y: number
  books: MapMember[]
  unread: MapMember[]
}

type MapUnknown = {
  id: string
  name: string
  x: number
  y: number
  nearId: string | null
  bookCount: number
}

type LinkBook = MapMember & { unread: boolean }

type LandLink = {
  id: string
  fromLandId: string
  fromLand: string
  toLandId: string
  toLand: string
  unknown: boolean
  bookCount: number
  books: LinkBook[]
}

type MapPayload = {
  libraryCount: number
  unreadCount: number
  placedCount: number
  charting: number
  changes: string[]
  lands: MapLand[]
  unknown: MapUnknown[]
  forming: MapMember[]
  links: LandLink[]
}

type Waiting = { bridge: BridgeView | null; message?: string }

const PATH_STEPS = 3

export function MapPage() {
  const [payload, setPayload] = useState<MapPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null)
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const [kept, setKept] = useState<BridgeView | null>(null)

  useEffect(() => {
    void api<MapPayload>('/api/map')
      .then(setPayload)
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : 'The map could not be loaded.'))
    void api<Waiting>('/api/bridges/waiting')
      .then(setWaiting)
      .catch(() => setWaiting({ bridge: null, message: 'Bridges could not be loaded. Try again in a moment.' }))
    void api<{ bridges: BridgeView[] }>('/api/bridges')
      .then((body) => setKept(body.bridges.find((bridge) => bridge.status === 'saved' || bridge.status === 'crossed') ?? null))
      .catch(() => setKept(null))
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setSelectedIds([])
      setSelectedLinkId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const clear = () => {
    setSelectedIds([])
    setSelectedLinkId(null)
  }

  const lands = payload?.lands ?? []
  const links = payload?.links ?? []
  const selected = selectedIds.map((id) => lands.find((land) => land.id === id)).filter((land) => land != null)
  const pair =
    selected.length === 2
      ? links.find(
          (link) =>
            !link.unknown &&
            ((link.fromLandId === selected[0].id && link.toLandId === selected[1].id) ||
              (link.fromLandId === selected[1].id && link.toLandId === selected[0].id)),
        ) ?? null
      : null
  const selectedLink = links.find((link) => link.id === selectedLinkId && link.unknown) ?? null
  const shores = selected.length === 2 ? [] : selectedLink ? [selectedLink] : links.filter((link) => link.unknown)
  // One land selected: show the paths to the lands it shares the most border books with.
  const neighbours =
    selected.length === 1
      ? links
          .filter((link) => !link.unknown && (link.fromLandId === selected[0].id || link.toLandId === selected[0].id))
          .slice(0, 3)
      : []
  const shown = [...(pair ? [pair] : []), ...neighbours, ...shores]
  const changes = useNewChanges(payload?.changes ?? [])
  const active = kept ?? waiting?.bridge ?? null

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto px-3 pb-3 sm:px-4 xl:flex-row xl:overflow-hidden">
      <section
        aria-label="Your reading atlas"
        className="relative min-h-[26rem] shrink-0 overflow-hidden rounded-2xl border border-[#c9d2dc]/20 sm:min-h-[34rem] xl:min-h-0 xl:flex-1"
      >
        {payload ? (
          <Atlas
            lands={lands.map((land) => ({
              id: land.id,
              name: land.name,
              biome: land.biome,
              x: land.x,
              y: land.y,
              count: land.books.length,
              unread: land.unread.length,
            }))}
            unknown={(payload.unknown ?? []).map((land) => ({ id: land.id, name: land.name, x: land.x, y: land.y }))}
            selectedIds={selected.map((land) => land.id)}
            onSelect={(id) => {
              setSelectedLinkId(null)
              setSelectedIds((current) => {
                if (current.includes(id)) return current.filter((item) => item !== id)
                if (current.length >= 2) return [id]
                return [...current, id]
              })
            }}
            onClear={clear}
            links={shown.map((link) => ({
              id: link.id,
              fromId: link.fromLandId,
              fromName: link.fromLand,
              toId: link.toLandId,
              toName: link.toLand,
              unknown: link.unknown,
            }))}
            selectedLinkId={selectedLink?.id ?? null}
            onSelectLink={(id) => {
              const link = links.find((item) => item.id === id)
              if (!link?.unknown) return
              setSelectedIds([])
              setSelectedLinkId(id)
            }}
          />
        ) : (
          <div className="absolute inset-0 bg-[#0c1424]">
            <img src="/atlas/sea.jpg" alt="" className="h-full w-full object-cover opacity-70" />
            <span className="sr-only">Loading your map</span>
          </div>
        )}
        {error ? (
          <div className="absolute inset-x-4 top-4 z-40">
            <Notice tone="error">{error}</Notice>
          </div>
        ) : null}
        {payload && lands.length === 0 ? (
          <div className="absolute inset-x-4 top-4 z-40 max-w-md">
            <Notice>
              {payload.charting > 0
                ? `Still charting ${payload.charting} ${payload.charting === 1 ? 'book' : 'books'}. Lands rise once they are tagged.`
                : 'No lands yet. Lands rise when several books you have read share a mood.'}
            </Notice>
          </div>
        ) : null}
        {payload && lands.length > 0 && changes.items.length > 0 ? (
          <div className="absolute left-4 top-4 z-40 max-w-sm rounded-2xl border border-[#c9d2dc]/30 bg-[#0e1726]/90 px-4 py-3 text-sm text-[#dfe6ee] backdrop-blur-md">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] font-medium uppercase tracking-[0.16em] text-[#e2b06a]">Since your last visit</p>
                <ul className="mt-1.5 list-none space-y-0.5 p-0">
                  {changes.items.map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              </div>
              <button type="button" onClick={changes.dismiss} aria-label="Dismiss map changes" className="min-h-8 px-1 text-[#c9d2dc] hover:text-white">
                ×
              </button>
            </div>
          </div>
        ) : null}
        <SelectionPanel selected={selected} pair={pair} link={selectedLink} onClose={clear} />
      </section>

      <aside aria-label="Your next steps" className="grid shrink-0 items-start gap-3 md:grid-cols-2 xl:flex xl:w-[23.5rem] xl:flex-col xl:overflow-auto">
        <QuestCard bridge={active} waiting={waiting} />
        <MistCard
          lands={lands}
          unreadCount={payload?.unreadCount ?? 0}
          onOpen={(id) => {
            setSelectedLinkId(null)
            setSelectedIds([id])
          }}
        />
        <BridgeCard waiting={waiting} onSaved={(bridge) => setKept(bridge)} />
        <PathCard bridge={active} />
      </aside>
    </div>
  )
}

// Map changes are shown until dismissed, and only once per set of changes.
function useNewChanges(changes: string[]) {
  const key = changes.join('|')
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem('bb-map-changes-seen')
    } catch {
      return null
    }
  })
  return {
    items: key && key !== dismissed ? changes : [],
    dismiss: () => {
      setDismissed(key)
      try {
        window.localStorage.setItem('bb-map-changes-seen', key)
      } catch {
        // Private browsing can refuse storage; the notice just comes back next time.
      }
    },
  }
}

function SideCard({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-[#c9d2dc]/20 bg-[#0e1726]/90 p-5 ${className}`}>{children}</section>
}

function Eyebrow({ icon, children, aside }: { icon?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2.5 text-[12px] font-medium uppercase tracking-[0.16em] text-[#e2b06a]">
        {icon}
        {children}
      </h2>
      {aside}
    </div>
  )
}

function QuestCard({ bridge, waiting }: { bridge: BridgeView | null; waiting: Waiting | null }) {
  if (!waiting && !bridge) return <SideCard className="skeleton h-56 border-0" />
  const done = bridge ? 1 + (bridge.status === 'crossed' ? 1 : 0) : 0
  const anchorLand = bridge?.anchor.land
  const targetLand = bridge?.target.land
  const goal = bridge
    ? targetLand && targetLand !== anchorLand
      ? `Start from ${bridge.anchor.title}${anchorLand ? ` in ${anchorLand}` : ''} and follow a thread of linked books into ${targetLand}.`
      : `Start from ${bridge.anchor.title} and follow a thread of linked books to somewhere you have not been.`
    : waiting?.message ?? 'Rate a book you loved 4 or 5 stars, and a quest can start from it.'
  return (
    <SideCard>
      <Eyebrow icon={<StarIcon />} aside={bridge ? <span className="text-sm text-[#c9d2dc]">{done}/{PATH_STEPS}</span> : null}>
        Today&rsquo;s quest
      </Eyebrow>
      <h3 className="mt-3 font-serif text-[1.9rem] leading-tight text-white">Follow the Thread</h3>
      <p className="mt-2 font-serif text-[1.05rem] leading-snug text-[#dfe6ee]">{goal}</p>
      {bridge ? (
        <Link
          to={`/bridge/${bridge.id}`}
          className="mt-5 flex min-h-11 items-center justify-center gap-2 rounded-full bg-amber px-5 font-medium text-ink no-underline hover:bg-amber-deep"
        >
          Start Exploring <span aria-hidden="true">→</span>
        </Link>
      ) : null}
    </SideCard>
  )
}

function MistCard({ lands, unreadCount, onOpen }: { lands: MapLand[]; unreadCount: number; onOpen: (id: string) => void }) {
  const misty = lands.filter((land) => land.unread.length > 0).sort((a, b) => b.unread.length - a.unread.length)
  return (
    <SideCard className="py-4">
      <Eyebrow>In the mist</Eyebrow>
      {misty.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          {unreadCount > 0 ? 'Your unread books have not settled on a land yet.' : 'Nothing in the mist yet. Find a bridge to add one.'}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-white/10">
          {misty.slice(0, 3).map((land) => (
            <li key={land.id}>
              <button type="button" onClick={() => onOpen(land.id)} className="flex w-full items-center gap-4 py-3 text-left hover:text-[#e9c48c]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#c9d2dc]/25 text-[#c9d2dc]">
                  <OpenBookIcon size={20} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-serif text-[1.05rem] leading-tight text-white">{land.name}</span>
                  <span className="text-sm text-[#c9d2dc]">{land.unread.length} to read</span>
                </span>
                <span aria-hidden="true" className="text-[#c9d2dc]">
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {unreadCount > 0 ? (
        <Link to="/tbr" className="mt-1 inline-block text-sm text-amber">
          All {unreadCount} in the mist
        </Link>
      ) : null}
    </SideCard>
  )
}

function BridgeCard({ waiting, onSaved }: { waiting: Waiting | null; onSaved: (bridge: BridgeView) => void }) {
  const [bridge, setBridge] = useState<BridgeView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setBridge(waiting?.bridge ?? null), [waiting])

  if (!waiting) return <SideCard className="skeleton h-64 border-0" />
  if (!bridge) {
    return (
      <SideCard>
        <Eyebrow icon={<BridgeIcon />}>A bridge is waiting</Eyebrow>
        <p className="mt-3 text-sm text-muted">{waiting.message}</p>
      </SideCard>
    )
  }

  const saved = bridge.status === 'saved' || bridge.status === 'crossed'
  async function save() {
    if (!bridge) return
    setBusy(true)
    setError(null)
    try {
      const body = await api<{ bridge: BridgeView }>(`/api/bridges/${bridge.id}/save`, { method: 'POST' })
      setBridge(body.bridge)
      onSaved(body.bridge)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'That did not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SideCard>
      <Eyebrow icon={<BridgeIcon />}>A bridge is waiting</Eyebrow>
      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-start gap-3">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#e2b06a]">
            {bridge.anchor.rating && bridge.anchor.rating >= 5 ? 'Your five-star' : 'A book you loved'}
          </p>
          <p className="mt-1 font-serif text-[1.05rem] leading-tight text-white">{bridge.anchor.title}</p>
        </div>
        <span aria-hidden="true" className="mt-5 text-lg text-[#dfe6ee]">
          →
        </span>
        <div>
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#e2b06a]">{bridge.target.onShelf ? 'From your shelf' : 'New to you'}</p>
          <p className="mt-1 font-serif text-[1.05rem] leading-tight text-white">{bridge.target.title}</p>
        </div>
      </div>
      {bridge.looser ? <p className="mt-3 text-[11px] uppercase tracking-[0.14em] text-[#93a3b5]">A looser link</p> : null}
      <p className="mt-3 line-clamp-5 text-[0.95rem] leading-relaxed text-[#dfe6ee]">{bridge.explanation}</p>
      {error ? <p className="mt-2 text-sm text-amber">{error}</p> : null}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Link
          to={`/bridge/${bridge.id}`}
          className="flex min-h-11 items-center justify-center rounded-full bg-amber px-3 text-sm font-medium text-ink no-underline hover:bg-amber-deep"
        >
          View connection
        </Link>
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || saved}
          className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#c9d2dc]/35 px-3 text-sm text-cream hover:border-amber disabled:opacity-70"
        >
          {saved ? 'Added to your mist' : bridge.target.onShelf ? 'Keep this one' : 'Add to TBR'}
          {!saved ? <BookmarkSmall /> : null}
        </button>
      </div>
    </SideCard>
  )
}

function PathCard({ bridge }: { bridge: BridgeView | null }) {
  if (!bridge) return null
  const crossed = bridge.status === 'crossed'
  const steps = [
    { key: 'start', title: bridge.anchor.title, note: 'Your starting point', cover: bridge.anchor.coverUrl, done: true, unknown: false },
    { key: 'next', title: bridge.target.title, note: 'A surprising connection', cover: bridge.target.coverUrl, done: crossed, unknown: false },
    { key: 'unknown', title: '???', note: 'More to discover', cover: null, done: false, unknown: true },
  ]
  return (
    <SideCard>
      <Eyebrow icon={<StarIcon />}>Your current path</Eyebrow>
      <ol className="relative mt-4">
        <span aria-hidden="true" className="absolute bottom-6 left-[5px] top-6 w-px bg-[#c99a5b]/60" />
        {steps.map((step, index) => (
          <li key={step.key} className={`relative flex items-center gap-4 py-2.5 pl-6 ${index > 0 ? 'border-t border-white/10' : ''}`}>
            <span aria-hidden="true" className="absolute left-0 top-1/2 h-[11px] w-[11px] -translate-y-1/2 rounded-full bg-[#c99a5b] ring-4 ring-[#0e1726]" />
            {step.unknown ? (
              <span className="flex h-16 w-11 shrink-0 items-center justify-center rounded-md bg-[#2a3448]" aria-hidden="true">
                <svg width="26" height="34" viewBox="0 0 26 34" fill="#46536b">
                  <circle cx="13" cy="10" r="6" />
                  <path d="M2 34c0-8 5-13 11-13s11 5 11 13Z" />
                </svg>
              </span>
            ) : (
              <span className="shrink-0 [&>*]:!h-16 [&>*]:!w-11">
                <Cover url={step.cover} title={step.title} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block font-serif leading-tight text-white">{step.title}</span>
              <span className="text-sm text-[#c9d2dc]">{step.note}</span>
            </span>
            <span
              aria-label={step.done ? 'Done' : 'Not yet'}
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${step.done ? 'bg-[#e2b06a] text-ink' : 'border border-[#c9d2dc]/40'}`}
            >
              {step.done ? (
                <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3">
                  <path d="m5 12.5 4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </SideCard>
  )
}

function SelectionPanel({
  selected,
  pair,
  link,
  onClose,
}: {
  selected: MapLand[]
  pair: LandLink | null
  link: LandLink | null
  onClose: () => void
}) {
  let body: ReactNode = null
  if (link) {
    body = (
      <BookList
        eyebrow="The Unknown"
        title={`Toward ${link.toLand}`}
        note={`Unread books that lean ${link.toLand}. You have not read enough of that mood for a land yet. They share a thread with ${link.fromLand}.`}
        books={link.books}
      />
    )
  } else if (pair) {
    body = (
      <BookList
        eyebrow="Between lands"
        title={`${pair.fromLand} and ${pair.toLand}`}
        note={pair.bookCount > pair.books.length ? `${pair.bookCount} books in common. Showing ${pair.books.length}.` : 'Books these lands have in common.'}
        books={pair.books}
      />
    )
  } else if (selected.length === 2) {
    body = (
      <div>
        <h2 className="font-serif text-2xl text-white">
          {selected[0].name} and {selected[1].name}
        </h2>
        <p className="mt-2 text-sm text-muted">These lands do not share a book.</p>
      </div>
    )
  } else if (selected.length === 1) {
    const land = selected[0]
    body = (
      <div>
        <BookList eyebrow="Lit" title={land.name} note={`${land.books.length} read here.`} books={land.books} />
        {land.unread.length > 0 ? (
          <div className="mt-5 border-t border-white/10 pt-4">
            <BookList eyebrow="In the mist" title={`${land.unread.length} to read`} books={land.unread} compact />
          </div>
        ) : null}
        <Link to="/bridge" className="mt-4 inline-block text-sm text-amber">
          Find a bridge from here
        </Link>
      </div>
    )
  }
  if (!body) return null
  return (
    <div className="absolute inset-x-3 bottom-3 z-40 max-h-[70%] overflow-auto rounded-2xl border border-[#c9d2dc]/25 bg-[#0e1726]/95 p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] backdrop-blur-md sm:left-4 sm:right-auto sm:w-[23rem]">
      <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-[#c9d2dc] hover:bg-white/10">
        ×
      </button>
      {body}
    </div>
  )
}

function BookList({ eyebrow, title, note, books, compact = false }: { eyebrow: string; title: string; note?: string; books: MapMember[]; compact?: boolean }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.16em] text-[#93a3b5]">{eyebrow}</p>
      <h2 className={`mt-1 pr-8 font-serif text-white ${compact ? 'text-lg' : 'text-2xl'}`}>{title}</h2>
      {note ? <p className="mt-1 text-sm text-muted">{note}</p> : null}
      <ul className="mt-3 space-y-3">
        {books.map((book) => (
          <li key={book.bookId} className="flex gap-3">
            <Cover url={book.coverUrl} title={book.title} />
            <div className="min-w-0">
              <p className="font-serif leading-tight text-white">{book.title}</p>
              <p className="text-sm text-muted">{book.authors.join(', ')}</p>
              {book.phrase ? <p className="mt-1 text-sm text-[#c4a36a]">{book.phrase}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function StarIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 1.5 13.4 10.6 22.5 12 13.4 13.4 12 22.5 10.6 13.4 1.5 12 10.6 10.6Z" fill="currentColor" fillOpacity="0.25" strokeLinejoin="round" />
    </svg>
  )
}

function BridgeIcon() {
  return (
    <svg width="22" height="16" viewBox="0 0 24 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M2 12c3-6 17-6 20 0" />
      <path d="M2 12h20M6 12V8.6M10 12V7.2M14 12V7.2M18 12V8.6" />
    </svg>
  )
}

function BookmarkSmall() {
  return (
    <svg width="14" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M6.5 3.5h11v17L12 16.5l-5.5 4v-17Z" />
    </svg>
  )
}
