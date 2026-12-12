import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { BookDetail, BridgeView } from '@bookbound/shared'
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

// Kept bridges stay on the map as faint routes: the trail your reading has taken.
const KEPT_ROUTES = 8

export function MapPage() {
  const [payload, setPayload] = useState<MapPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null)
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null)
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null)
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const [kept, setKept] = useState<BridgeView[]>([])

  useEffect(() => {
    void api<MapPayload>('/api/map')
      .then(setPayload)
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : 'The map could not be loaded.'))
    void api<Waiting>('/api/bridges/waiting')
      .then(setWaiting)
      .catch(() => setWaiting({ bridge: null, message: 'Bridges could not be loaded. Try again in a moment.' }))
    void api<{ bridges: BridgeView[] }>('/api/bridges')
      .then((body) => setKept(body.bridges.filter((bridge) => bridge.status === 'saved' || bridge.status === 'crossed')))
      .catch(() => setKept([]))
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setSelectedIds([])
      setSelectedLinkId(null)
      setSelectedRouteId(null)
      setSelectedBookId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const clear = () => {
    setSelectedIds([])
    setSelectedLinkId(null)
    setSelectedRouteId(null)
    setSelectedBookId(null)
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
  // Only what the reader asked about is drawn besides bridges: the pair they picked, or the fog they opened.
  const shown = [...(pair ? [pair] : []), ...(selectedLink ? [selectedLink] : [])]
  const changes = useNewChanges(payload?.changes ?? [])

  const next = waiting?.bridge ?? null
  const bridges = [...(next ? [next] : []), ...kept.filter((bridge) => bridge.id !== next?.id).slice(0, KEPT_ROUTES)]
  const selectedBridge = bridges.find((bridge) => bridge.id === selectedRouteId) ?? null

  const showBridge = (id: string) => {
    setSelectedIds([])
    setSelectedLinkId(null)
    setSelectedBookId(null)
    setSelectedRouteId(id)
  }
  // A cover pin opens the book, and its route stays lit so it's clear which bridge the book belongs to.
  const showBook = (bookId: string, routeId: string) => {
    setSelectedIds([])
    setSelectedLinkId(null)
    setSelectedRouteId(routeId)
    setSelectedBookId(bookId)
  }
  const replaceNext = (result: Waiting) => {
    setWaiting(result)
    setSelectedRouteId(result.bridge?.id ?? null)
  }
  const keep = (bridge: BridgeView) => {
    setKept((current) => [bridge, ...current.filter((item) => item.id !== bridge.id)])
    // The kept bridge stays drawn as a trail; a new one lines up as the next bridge.
    void api<Waiting>('/api/bridges/waiting')
      .then(setWaiting)
      .catch(() => setWaiting({ bridge: null, message: 'Bridges could not be loaded. Try again in a moment.' }))
    setSelectedRouteId(bridge.id)
  }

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
              setSelectedRouteId(null)
              setSelectedBookId(null)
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
            onSelectLink={() => undefined}
            onSelectUnknown={(id) => {
              const link = links.find((item) => item.unknown && item.toLandId === id)
              if (!link) return
              setSelectedIds([])
              setSelectedRouteId(null)
              setSelectedBookId(null)
              setSelectedLinkId(link.id)
            }}
            routes={bridges.map((bridge) => ({
              id: bridge.id,
              kind: bridge.id === next?.id ? 'next' : 'kept',
              fromId: bridge.anchor.landId,
              toId: bridge.target.landId,
              from: { id: bridge.anchor.bookId, title: bridge.anchor.title, coverUrl: bridge.anchor.coverUrl },
              to: { id: bridge.target.bookId, title: bridge.target.title, coverUrl: bridge.target.coverUrl },
            }))}
            selectedRouteId={selectedBridge?.id ?? null}
            onSelectRoute={showBridge}
            onSelectBook={showBook}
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
        {payload && lands.length > 0 && changes.items.length > 0 && !selectedBridge ? (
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
        {selectedBridge && selectedBookId ? (
          <BookPanel
            key={selectedBookId}
            bookId={selectedBookId}
            side={routeSide(selectedBridge, lands)}
            bridgeTitle={`${selectedBridge.anchor.title} → ${selectedBridge.target.title}`}
            onShowBridge={() => showBridge(selectedBridge.id)}
            onClose={clear}
          />
        ) : selectedBridge ? (
          <BridgePanel
            bridge={selectedBridge}
            side={routeSide(selectedBridge, lands)}
            isNext={selectedBridge.id === next?.id}
            onClose={clear}
            onKeep={keep}
            onReplaced={replaceNext}
            onRemoved={(id) => {
              setKept((current) => current.filter((item) => item.id !== id))
              setSelectedRouteId(null)
            }}
          />
        ) : (
          <SelectionPanel selected={selected} pair={pair} link={selectedLink} onClose={clear} />
        )}
      </section>

      <aside aria-label="Your next steps" className="grid shrink-0 items-start gap-3 md:grid-cols-2 xl:flex xl:w-[23.5rem] xl:flex-col xl:overflow-auto">
        <NextBridgeCard
          waiting={waiting}
          keptCount={kept.length}
          selected={selectedBridge?.id === next?.id && next !== null}
          onShow={showBridge}
          onPicked={(result) => {
            setWaiting(result)
            // If the old bridge was open over the map, the new one takes its place there.
            setSelectedRouteId((current) => (current !== null && current === next?.id ? result.bridge?.id ?? null : current))
          }}
        />
        <MistCard
          lands={lands}
          unreadCount={payload?.unreadCount ?? 0}
          onOpen={(id) => {
            setSelectedLinkId(null)
            setSelectedRouteId(null)
            setSelectedIds([id])
          }}
        />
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
      <h2 className="flex items-center gap-2.5 whitespace-nowrap text-[12px] font-medium uppercase tracking-[0.16em] text-[#e2b06a]">
        {icon}
        {children}
      </h2>
      {aside}
    </div>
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

function landPhrase(bridge: BridgeView) {
  const from = bridge.anchor.land
  const to = bridge.target.land
  if (!from && !to) return null
  if (from && to && from === to) return `Both on ${from}`
  if (from && to) return `From ${from} ${bridge.target.toward ? 'toward' : 'to'} ${to}`
  return to ? `Toward ${to}` : `From ${from}`
}

function NextBridgeCard({
  waiting,
  keptCount,
  selected,
  onShow,
  onPicked,
}: {
  waiting: Waiting | null
  keptCount: number
  selected: boolean
  onShow: (id: string) => void
  onPicked: (result: Waiting) => void
}) {
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!waiting) return <SideCard className="skeleton h-56 border-0" />
  const bridge = waiting.bridge

  // Sets the current bridge aside (it stays in history) and lines up a different one.
  async function pickNew() {
    setPicking(true)
    setError(null)
    try {
      onPicked(bridge ? await api<Waiting>(`/api/bridges/${bridge.id}/next`, { method: 'POST' }) : await api<Waiting>('/api/bridges/waiting'))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'A new bridge could not be found. Try again.')
    } finally {
      setPicking(false)
    }
  }

  return (
    <SideCard>
      <Eyebrow
        icon={<BridgeIcon />}
        aside={
          <button
            type="button"
            onClick={() => void pickNew()}
            disabled={picking}
            className="-mr-2 flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[13px] text-[#c9d2dc] hover:bg-white/5 hover:text-white disabled:opacity-70"
          >
            <RefreshIcon spinning={picking} />
            {picking ? 'Finding…' : 'Pick a new bridge'}
          </button>
        }
      >
        Your next bridge
      </Eyebrow>
      <span className="sr-only" aria-live="polite">
        {picking ? 'Finding a new bridge' : ''}
      </span>
      {bridge ? (
        <>
          <div className="mt-4 flex items-center gap-3">
            <span className="shrink-0 [&>*]:!h-[4.25rem] [&>*]:!w-12">
              <Cover url={bridge.anchor.coverUrl} title={bridge.anchor.title} />
            </span>
            <span aria-hidden="true" className="text-lg text-[#ffd79a]">
              ⋯→
            </span>
            <span className="shrink-0 [&>*]:!h-[4.25rem] [&>*]:!w-12">
              <Cover url={bridge.target.coverUrl} title={bridge.target.title} />
            </span>
          </div>
          <p className="mt-3 font-serif text-[1.1rem] leading-snug text-white">
            You loved <em className="not-italic text-[#ffd79a]">{bridge.anchor.title}</em>. Try{' '}
            <em className="not-italic text-[#ffd79a]">{bridge.target.title}</em> next.
          </p>
          {landPhrase(bridge) ? <p className="mt-1 text-sm text-[#c9d2dc]">{landPhrase(bridge)}</p> : null}
          <button
            type="button"
            onClick={() => onShow(bridge.id)}
            aria-pressed={selected}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-amber px-5 font-medium text-ink hover:bg-amber-deep"
          >
            {selected ? 'Shown on the map' : 'Why these connect'}
          </button>
        </>
      ) : (
        <p className="mt-3 text-sm text-muted">{waiting.message}</p>
      )}
      {error ? <p className="mt-2 text-sm text-amber">{error}</p> : null}
      <Link to="/bridge" className="mt-3 inline-block text-sm text-amber">
        {keptCount > 0 ? `${keptCount} kept ${keptCount === 1 ? 'bridge' : 'bridges'} · all bridges` : 'All bridges'}
      </Link>
    </SideCard>
  )
}

// The panel opens on the half of the map the route mostly is not on, so the route stays visible.
function routeSide(bridge: BridgeView, lands: MapLand[]): 'left' | 'right' {
  const xs = [bridge.anchor.landId, bridge.target.landId].map((id) => lands.find((land) => land.id === id)?.x).filter((x): x is number => x !== undefined)
  if (xs.length === 0) return 'left'
  return xs.reduce((sum, x) => sum + x, 0) / xs.length < 50 ? 'right' : 'left'
}

function BridgePanel({
  bridge,
  side,
  isNext,
  onClose,
  onKeep,
  onReplaced,
  onRemoved,
}: {
  bridge: BridgeView
  side: 'left' | 'right'
  isNext: boolean
  onClose: () => void
  onKeep: (bridge: BridgeView) => void
  onReplaced: (result: Waiting) => void
  onRemoved: (id: string) => void
}) {
  const [busy, setBusy] = useState<null | 'keep' | 'next' | 'dismiss' | 'remove'>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => {
    setError(null)
    setConfirming(false)
  }, [bridge.id])
  const kept = bridge.status === 'saved' || bridge.status === 'crossed'

  async function run(action: 'keep' | 'next' | 'dismiss' | 'remove') {
    setBusy(action)
    setError(null)
    try {
      if (action === 'remove') {
        await api(`/api/bridges/${bridge.id}`, { method: 'DELETE' })
        onRemoved(bridge.id)
      } else if (action === 'keep') {
        const body = await api<{ bridge: BridgeView }>(`/api/bridges/${bridge.id}/save`, { method: 'POST' })
        onKeep(body.bridge)
      } else {
        if (action === 'dismiss') await api(`/api/bridges/${bridge.id}/dismiss`, { method: 'POST' })
        onReplaced(await api<Waiting>(`/api/bridges/${bridge.id}/next`, { method: 'POST' }))
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'That did not work. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const ends = [
    { key: 'from', label: bridge.anchor.rating && bridge.anchor.rating >= 5 ? 'Your five-star' : 'A book you loved', end: bridge.anchor },
    { key: 'to', label: bridge.target.onShelf || kept ? 'On your to-read shelf' : 'New to you', end: bridge.target },
  ]
  return (
    <div
      className={`absolute inset-x-3 bottom-3 z-40 max-h-[78%] overflow-auto rounded-2xl border border-[#ffd79a]/30 bg-[#0e1726]/95 p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] backdrop-blur-md sm:w-[25rem] ${
        side === 'right' ? 'sm:left-auto sm:right-4' : 'sm:left-4 sm:right-auto'
      }`}
    >
      <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-[#c9d2dc] hover:bg-white/10">
        ×
      </button>
      <p className="text-[12px] font-medium uppercase tracking-[0.16em] text-[#e2b06a]">{isNext ? 'Your next bridge' : kept ? 'A bridge you kept' : 'A bridge'}</p>
      <ol className="mt-3 space-y-3">
        {ends.map((item) => (
          <li key={item.key} className="flex items-center gap-3">
            <span className="shrink-0 [&>*]:!h-16 [&>*]:!w-11">
              <Cover url={item.end.coverUrl} title={item.end.title} />
            </span>
            <span className="min-w-0">
              <span className="block text-[10px] font-medium uppercase tracking-[0.14em] text-[#93a3b5]">{item.label}</span>
              <span className="block font-serif text-[1.05rem] leading-tight text-white">{item.end.title}</span>
              <span className="block truncate text-sm text-[#c9d2dc]">
                {item.end.authors.join(', ')}
                {item.end.land ? ` · ${item.end.toward ? 'toward ' : ''}${item.end.land}` : ''}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[0.95rem] leading-relaxed text-[#dfe6ee]">{bridge.explanation}</p>
      {bridge.connections.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {bridge.connections.map((connection) => (
            <li key={`${connection.axis}:${connection.anchorPhrase}:${connection.targetPhrase}`} className="rounded-full border border-[#c9d2dc]/25 px-2.5 py-1 text-xs text-[#c9d2dc]">
              <span className="text-[#93a3b5]">{connection.axis}</span> · {connection.shared ? connection.anchorPhrase : `${connection.anchorPhrase} / ${connection.targetPhrase}`}
            </li>
          ))}
        </ul>
      ) : null}
      {bridge.looser ? <p className="mt-2 text-xs text-[#93a3b5]">A looser link than most.</p> : null}
      {error ? <p className="mt-3 text-sm text-amber">{error}</p> : null}
      {isNext ? (
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void run('keep')}
            disabled={busy !== null}
            className="col-span-2 min-h-11 rounded-full bg-amber px-4 text-sm font-medium text-ink hover:bg-amber-deep disabled:opacity-70"
          >
            {busy === 'keep' ? 'Keeping…' : bridge.target.onShelf ? 'Keep this bridge' : 'Keep and add to TBR'}
          </button>
          <button
            type="button"
            onClick={() => void run('next')}
            disabled={busy !== null}
            className="min-h-11 rounded-full border border-[#c9d2dc]/35 px-4 text-sm text-cream hover:border-amber disabled:opacity-70"
          >
            {busy === 'next' ? 'Finding…' : 'Show another'}
          </button>
          <button
            type="button"
            onClick={() => void run('dismiss')}
            disabled={busy !== null}
            className="min-h-11 rounded-full px-3 text-sm text-[#c9d2dc] hover:text-white disabled:opacity-70"
          >
            Not for me
          </button>
        </div>
      ) : confirming ? (
        <div className="mt-5 rounded-xl border border-[#c9d2dc]/20 p-3">
          <p className="text-sm text-[#dfe6ee]">
            Remove this bridge from your map? {bridge.target.title} stays on your to-read shelf.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => void run('remove')}
              disabled={busy !== null}
              className="min-h-10 rounded-full bg-amber px-4 text-sm font-medium text-ink hover:bg-amber-deep disabled:opacity-70"
            >
              {busy === 'remove' ? 'Removing…' : 'Remove bridge'}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy !== null}
              className="min-h-10 rounded-full px-3 text-sm text-[#c9d2dc] hover:text-white disabled:opacity-70"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex items-center justify-between gap-3">
          <Link to={`/bridge/${bridge.id}`} className="text-sm text-amber">
            Open in Bridges
          </Link>
          <button type="button" onClick={() => setConfirming(true)} className="min-h-9 rounded-full px-2 text-sm text-[#c9d2dc] hover:text-white">
            Remove
          </button>
        </div>
      )}
    </div>
  )
}

const SHELF_LABEL: Record<string, string> = { read: 'You read this', reading: 'Reading now', 'to-read': 'On your to-read shelf' }
const MOOD_AXES = [
  { key: 'atmosphere', label: 'Feels' },
  { key: 'style', label: 'Reads' },
  { key: 'idea', label: 'About' },
] as const

function BookPanel({
  bookId,
  side,
  bridgeTitle,
  onShowBridge,
  onClose,
}: {
  bookId: string
  side: 'left' | 'right'
  bridgeTitle: string
  onShowBridge: () => void
  onClose: () => void
}) {
  const [book, setBook] = useState<BookDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    let live = true
    api<{ book: BookDetail }>(`/api/books/${bookId}`)
      .then((body) => live && setBook(body.book))
      .catch((caught) => live && setError(caught instanceof ApiError ? caught.message : 'This book could not be loaded.'))
    return () => {
      live = false
    }
  }, [bookId])

  const status = book
    ? [book.shelf ? SHELF_LABEL[book.shelf] ?? null : 'Not in your library yet', book.rating ? `${'★'.repeat(Math.round(book.rating))}` : null].filter(Boolean).join(' · ')
    : ''
  const long = (book?.description?.length ?? 0) > 320
  return (
    <div
      className={`absolute inset-x-3 bottom-3 z-40 max-h-[78%] overflow-auto rounded-2xl border border-[#ffd79a]/30 bg-[#0e1726]/95 p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] backdrop-blur-md sm:w-[25rem] ${
        side === 'right' ? 'sm:left-auto sm:right-4' : 'sm:left-4 sm:right-auto'
      }`}
    >
      <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-[#c9d2dc] hover:bg-white/10">
        ×
      </button>
      {error ? <p className="pr-8 text-sm text-amber">{error}</p> : null}
      {!book && !error ? (
        <div className="flex gap-4" aria-busy="true">
          <span className="skeleton h-24 w-16 shrink-0 rounded-[4px] bg-white/10" />
          <span className="flex-1 space-y-2 pt-1">
            <span className="skeleton block h-5 w-3/4 rounded bg-white/10" />
            <span className="skeleton block h-4 w-1/2 rounded bg-white/10" />
          </span>
          <span className="sr-only">Loading the book</span>
        </div>
      ) : null}
      {book ? (
        <>
          <div className="flex gap-4 pr-6">
            <span className="shrink-0 [&>*]:!h-24 [&>*]:!w-16">
              <Cover url={book.coverUrl} title={book.title} />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#e2b06a]">{status}</p>
              <h2 className="mt-1 font-serif text-[1.3rem] leading-tight text-white">{book.title}</h2>
              <p className="mt-0.5 text-sm text-[#c9d2dc]">
                {book.authors.join(', ')}
                {book.year ? ` · ${book.year}` : ''}
              </p>
              {book.land ? (
                <p className="mt-1.5 text-sm text-[#93a3b5]">
                  {book.land.toward ? 'Leans toward ' : 'On '}
                  <span className="text-[#dfe6ee]">{book.land.name}</span>
                </p>
              ) : null}
            </div>
          </div>
          {MOOD_AXES.some((axis) => book.moods[axis.key].length > 0) ? (
            <dl className="mt-4 space-y-2">
              {MOOD_AXES.filter((axis) => book.moods[axis.key].length > 0).map((axis) => (
                <div key={axis.key} className="flex gap-3">
                  <dt className="w-12 shrink-0 pt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#93a3b5]">{axis.label}</dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {book.moods[axis.key].map((phrase) => (
                      <span key={phrase} className="rounded-full border border-[#c9d2dc]/25 px-2.5 py-0.5 text-xs text-[#dfe6ee]">
                        {phrase}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {book.description ? (
            <div className="mt-4">
              <p className={`whitespace-pre-line text-[0.92rem] leading-relaxed text-[#c9d2dc] ${long && !more ? 'line-clamp-5' : ''}`}>{book.description}</p>
              {long ? (
                <button type="button" onClick={() => setMore((value) => !value)} className="mt-1 min-h-8 text-sm text-amber">
                  {more ? 'Show less' : 'Read more'}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
      <button
        type="button"
        onClick={onShowBridge}
        className="mt-4 flex min-h-10 w-full items-center justify-between gap-3 rounded-xl border border-[#ffd79a]/25 px-3 text-left text-sm text-[#dfe6ee] hover:border-amber"
      >
        <span className="min-w-0 truncate">
          <span className="text-[#93a3b5]">Bridge · </span>
          {bridgeTitle}
        </span>
        <span aria-hidden="true" className="text-amber">
          →
        </span>
      </button>
    </div>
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

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spinning ? 'animate-spin motion-reduce:animate-none' : ''}
    >
      <path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" />
      <path d="M4 3.5V8h4.5" />
      <path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" />
      <path d="M20 20.5V16h-4.5" />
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

