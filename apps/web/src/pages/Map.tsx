import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { anchorLabel, MAX_LANDS, type BookDetail, type BridgeView, type DismissReason } from '@bookbound/shared'
import { Atlas } from '../components/Atlas'
import { DismissReasons } from '../components/DismissReasons'
import { MarkRead, type ReadResult } from '../components/MarkRead'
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

// Where the reader was before they opened a book or a suggestion, so Back returns to the same place in the list.
type Step = { routeId: string | null; bookId: string | null; label: string; scroll: number; pageScroll: number; focus: Element | null }

// Kept bridges are counted on their islands, and drawn only when one of those islands is open. The panel lists
// them all; the map draws the latest few so a busy island stays readable.
const DRAWN_KEPT = 8

const touches = (bridge: BridgeView, landId: string) => bridge.anchor.landId === landId || bridge.target.landId === landId

export function MapPage() {
  const [payload, setPayload] = useState<MapPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null)
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null)
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null)
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const [kept, setKept] = useState<BridgeView[]>([])
  // Bridges the reader asked for from a book they opened, during this visit.
  const [suggested, setSuggested] = useState<BridgeView[]>([])
  // Confirms, on the overview, a book the reader marked as read there.
  const [justRead, setJustRead] = useState<string | null>(null)
  const [trail, setTrail] = useState<Step[]>([])
  const pageRef = useRef<HTMLDivElement>(null)
  const asideRef = useRef<HTMLElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const returning = useRef<Step | null>(null)

  const loadMap = () => api<MapPayload>('/api/map').then(setPayload)
  const loadWaiting = () =>
    api<Waiting>('/api/bridges/waiting')
      .then(setWaiting)
      .catch(() => setWaiting({ bridge: null, message: 'Bridges could not be loaded. Try again in a moment.' }))

  useEffect(() => {
    void loadMap().catch((caught) => setError(caught instanceof ApiError ? caught.message : 'The map could not be loaded.'))
    void loadWaiting()
    void api<{ bridges: BridgeView[] }>('/api/bridges?kept=1')
      .then((body) => setKept(body.bridges))
      .catch(() => setKept([]))
  }, [])

  const clear = () => {
    setJustRead(null)
    setTrail([])
    setSelectedIds([])
    setSelectedLinkId(null)
    setSelectedRouteId(null)
    setSelectedBookId(null)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clear()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
  const changes = useNewChanges(payload?.changes ?? [])

  const next = waiting?.bridge ?? null
  const tucked = kept.filter((bridge) => bridge.id !== next?.id)
  const selectedBridge = [...(next ? [next] : []), ...tucked, ...suggested].find((bridge) => bridge.id === selectedRouteId) ?? null
  const isSuggestion =
    selectedBridge !== null && suggested.some((bridge) => bridge.id === selectedBridge.id) && !kept.some((bridge) => bridge.id === selectedBridge.id)
  // Only what the reader asked about is drawn besides bridges: the pair they picked, or the fog they opened.
  const shown = selectedBridge ? [] : [...(pair ? [pair] : []), ...(selectedLink ? [selectedLink] : [])]
  // A list stays open underneath a book or suggestion opened from it, but the map then shows the bridge alone.
  const litIds = selectedBridge ? [] : selected.map((land) => land.id)
  const openLand = selected.length === 1 ? selected[0]! : null
  const landBridges = openLand ? tucked.filter((bridge) => touches(bridge, openLand.id)) : []
  // The next bridge is drawn unless a suggestion is open. A kept one comes out when it, or an island it touches, is open.
  const bridges = [
    ...(next && !isSuggestion ? [next] : []),
    ...(selectedBridge ? [] : landBridges.slice(0, DRAWN_KEPT)),
    ...(selectedBridge && (isSuggestion || selectedBridge.id !== next?.id) ? [selectedBridge] : []),
  ]

  // Goes one step deeper from what is open now, remembering the way back.
  const step = (label: string, to: { routeId: string | null; bookId: string | null }) => {
    const here: Step = {
      routeId: selectedRouteId,
      bookId: selectedBookId,
      label,
      scroll: asideRef.current?.scrollTop ?? 0,
      pageScroll: pageRef.current?.scrollTop ?? 0,
      focus: document.activeElement,
    }
    setTrail((current) => [...current, here])
    setSelectedRouteId(to.routeId)
    setSelectedBookId(to.bookId)
  }
  const back = () => {
    const last = trail[trail.length - 1]
    if (!last) return clear()
    returning.current = last
    setTrail(trail.slice(0, -1))
    setSelectedRouteId(last.routeId)
    setSelectedBookId(last.bookId)
  }
  const openBook = (bookId: string) => {
    const from = selectedBridge ? 'the bridge' : selectedLink ? 'The Unknown' : selected.map((land) => land.name).join(' and ')
    step(from, { routeId: selectedRouteId, bookId })
  }
  const openSuggestion = (bridge: BridgeView) => {
    setSuggested((current) => [...current.filter((item) => item.id !== bridge.id), bridge])
    step(bridge.anchor.title, { routeId: bridge.id, bookId: null })
  }
  // Another book from the same starting point, leaving out the ones already shown.
  const suggestAnother = (bridge: BridgeView) =>
    suggestFrom(
      bridge.anchor.bookId,
      suggested.filter((item) => item.anchor.bookId === bridge.anchor.bookId).map((item) => item.target.bookId),
    )

  const showBridge = (id: string) => {
    setTrail([])
    setSelectedIds([])
    setSelectedLinkId(null)
    setSelectedBookId(null)
    setSelectedRouteId(id)
  }
  // A cover pin opens the book, and its route stays lit so it's clear which bridge the book belongs to.
  const showBook = (bookId: string, routeId: string) => {
    if (selectedBridge?.id === routeId && !selectedBookId) return openBook(bookId)
    setTrail([])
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
    // The kept bridge stays drawn while it is open, then tucks into its islands; a new one lines up as the next.
    void loadWaiting()
    setSelectedRouteId(bridge.id)
  }
  // A book was marked as read, or its rating changed. Every bridge that shows it follows, and the map redraws.
  const bookRead = (result: ReadResult) => {
    const known = [...(next ? [next] : []), ...kept, ...suggested]
    const leading = known.filter((bridge) => bridge.target.bookId === result.bookId)
    setSuggested((current) => {
      // A kept or waiting bridge has done its job once its book is read. It stays to hand while the reader has it open.
      const ids = new Set(current.map((bridge) => bridge.id))
      return [...current, ...leading.filter((bridge) => !ids.has(bridge.id))].map((bridge) => withRead(bridge, result))
    })
    setKept((current) => current.filter((bridge) => bridge.target.bookId !== result.bookId).map((bridge) => withRead(bridge, result)))
    if (next?.target.bookId === result.bookId) {
      // Looked for only now that the rating is saved, so it can follow from it.
      setWaiting(null)
      void loadWaiting()
    } else if (next) setWaiting({ bridge: withRead(next, result) })
    void loadMap().catch(() => undefined)
  }

  const selectPair = (a: string, b: string) => {
    setTrail([])
    setSelectedLinkId(null)
    setSelectedRouteId(null)
    setSelectedBookId(null)
    setSelectedIds([a, b])
  }
  const selectLand = (id: string) => {
    setTrail([])
    setSelectedLinkId(null)
    setSelectedRouteId(null)
    setSelectedBookId(null)
    setSelectedIds([id])
  }

  // Whatever the reader opened on the map is shown in the side column, so the map itself is never covered.
  let detail: ReactNode = null
  if (selectedBookId) {
    detail = (
      <BookPanel
        key={selectedBookId}
        bookId={selectedBookId}
        // Opened from the bridge itself, Back already leads there.
        bridge={trail.length === 0 ? selectedBridge : null}
        onShowBridge={showBridge}
        onSuggested={openSuggestion}
        onRead={bookRead}
      />
    )
  } else if (selectedBridge) {
    detail = (
      <BridgePanel
        key={selectedBridge.id}
        bridge={selectedBridge}
        role={isSuggestion ? 'suggestion' : selectedBridge.id === next?.id ? 'next' : 'kept'}
        onKeep={keep}
        onRead={bookRead}
        onShowNext={waiting === null ? 'looking' : next ? () => showBridge(next.id) : null}
        onReplaced={replaceNext}
        findAnother={() => suggestAnother(selectedBridge)}
        onAnother={(bridge) => {
          setSuggested((current) => [...current.filter((item) => item.id !== bridge.id), bridge])
          setSelectedRouteId(bridge.id)
        }}
        onOpenBook={openBook}
        onRemoved={(id) => {
          setKept((current) => current.filter((item) => item.id !== id))
          setSuggested((current) => current.filter((item) => item.id !== id))
          back()
        }}
      />
    )
  }
  // Kept in place under an opened book, so Back finds the list as the reader left it.
  const list =
    selected.length > 0 || selectedLink ? (
      <div hidden={detail !== null}>
        <SelectionPanel
          selected={selected}
          pair={pair}
          link={selectedLink}
          links={links}
          landCount={lands.length}
          bridges={landBridges}
          onSelectLand={selectLand}
          onSelectPair={selectPair}
          onShowBridge={showBridge}
          onOpenBook={openBook}
        />
      </div>
    ) : null

  const hasDetail = detail !== null || list !== null
  useEffect(() => {
    // Below the wide layout the side column sits under the map: bring a newly opened detail into view.
    const aside = asideRef.current
    if (!aside) return
    const last = returning.current
    returning.current = null
    if (last) {
      aside.scrollTop = last.scroll
      if (pageRef.current) pageRef.current.scrollTop = last.pageScroll
      if (last.focus instanceof HTMLElement && last.focus.isConnected) last.focus.focus({ preventScroll: true })
      return
    }
    // The button the reader pressed is gone, so keyboard and screen reader users carry on from Back.
    if (trail.length > 0) backRef.current?.focus({ preventScroll: true })
    // Each newly opened detail starts at its top.
    aside.scrollTop = 0
    if (!hasDetail || window.matchMedia('(min-width: 1280px)').matches) return
    aside.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [hasDetail, selectedIds.join('|'), selectedLinkId, selectedRouteId, selectedBookId])

  return (
    <div ref={pageRef} className="flex h-full flex-col gap-3 overflow-auto px-3 pb-3 sm:px-4 xl:flex-row xl:overflow-hidden">
      <section
        aria-label="Your reading atlas"
        className="relative min-h-[30rem] shrink-0 overflow-hidden rounded-2xl border border-[#c9d2dc]/20 sm:min-h-[34rem] xl:min-h-0 xl:flex-1"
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
              bridges: tucked.filter((bridge) => touches(bridge, land.id)).length,
            }))}
            unknown={(payload.unknown ?? []).map((land) => ({ id: land.id, name: land.name, count: land.bookCount, x: land.x, y: land.y }))}
            selectedIds={litIds}
            onSelect={(id) => {
              setTrail([])
              setSelectedLinkId(null)
              setSelectedRouteId(null)
              setSelectedBookId(null)
              setSelectedIds((current) => {
                // A click opens one land; comparing two goes through the land's "Shares books with" list.
                // With a book open on top of its land, the click goes back to that land instead of closing it.
                if (current.length === 1 && current[0] === id && trail.length === 0) return []
                return [id]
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
              setTrail([])
              setSelectedIds([])
              setSelectedRouteId(null)
              setSelectedBookId(null)
              setSelectedLinkId(link.id)
            }}
            routes={bridges.map((bridge) => ({
              id: bridge.id,
              kind: bridge.id === next?.id || (isSuggestion && bridge.id === selectedBridge?.id) ? 'next' : 'kept',
              fromLabel: anchorLabel(bridge.anchor.rating),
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
      </section>

      <aside
        ref={asideRef}
        aria-label={hasDetail ? 'Details' : 'Your next steps'}
        // Under the map, an open detail fills the screen, so it can scroll to the top even while its book loads.
        className={`${hasDetail ? 'min-h-full content-start xl:min-h-0' : ''} grid shrink-0 scroll-mt-3 items-start gap-3 md:grid-cols-2 xl:flex xl:w-[23.5rem] xl:flex-col xl:items-stretch xl:overflow-auto`}
      >
        {hasDetail ? (
          <SideCard className="md:col-span-2">
            <button
              ref={backRef}
              type="button"
              onClick={back}
              className="-ml-2 -mt-2 mb-2 flex min-h-9 max-w-full items-center gap-1.5 rounded-full px-2 text-sm text-[#c9d2dc] hover:bg-white/5 hover:text-white"
            >
              <span aria-hidden="true">←</span>
              <span className="truncate">Back to {trail[trail.length - 1]?.label ?? 'overview'}</span>
            </button>
            {detail}
            {list}
          </SideCard>
        ) : (
          <>
            <NextBridgeCard
              waiting={waiting}
              keptCount={kept.length}
              note={justRead}
              onShow={showBridge}
              onPicked={(result) => {
                setJustRead(null)
                setWaiting(result)
              }}
              onRead={(title, result) => {
                setJustRead(`Saved: you read ${title}${result.rating === null ? '' : `, ${result.rating} ${result.rating === 1 ? 'star' : 'stars'}`}.`)
                bookRead(result)
              }}
            />
            <MistCard lands={lands} unreadCount={payload?.unreadCount ?? 0} onOpen={selectLand} />
            {lands.length > 0 && changes.items.length > 0 ? (
              <SideCard>
                <div className="flex items-start justify-between gap-3">
                  <div className="text-sm text-[#dfe6ee]">
                    <Eyebrow>Since your last visit</Eyebrow>
                    <ul className="mt-2 list-none space-y-0.5 p-0">
                      {changes.items.map((change) => (
                        <li key={change}>{change}</li>
                      ))}
                    </ul>
                  </div>
                  <button type="button" onClick={changes.dismiss} aria-label="Dismiss map changes" className="-mt-2 min-h-8 px-1 text-[#c9d2dc] hover:text-white">
                    ×
                  </button>
                </div>
              </SideCard>
            ) : null}
            {payload && lands.length > 0 && payload.charting > 0 ? (
              <p className="flex items-start gap-2 px-5 py-1 text-xs text-[#c9d2dc]">
                <span aria-hidden="true" className="mt-[5px] h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[#e2b06a] motion-reduce:animate-none" />
                <span>
                  Still charting {payload.charting} {payload.charting === 1 ? 'book' : 'books'}. Lands fill in as they are tagged.
                </span>
              </p>
            ) : null}
          </>
        )}
      </aside>
    </div>
  )
}

function withRead(bridge: BridgeView, result: ReadResult): BridgeView {
  const { bookId, shelf, rating, dateRead } = result
  return {
    ...bridge,
    anchor: bridge.anchor.bookId === bookId ? { ...bridge.anchor, rating } : bridge.anchor,
    target: bridge.target.bookId === bookId ? { ...bridge.target, rating, shelf, dateRead, onShelf: false } : bridge.target,
  }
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
  return <section className={`min-w-0 rounded-2xl border border-[#c9d2dc]/20 bg-[#0e1726]/90 p-5 ${className}`}>{children}</section>
}

function Eyebrow({ icon, children, aside }: { icon?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2.5 whitespace-nowrap text-label font-medium uppercase tracking-[0.1em] text-[#e2b06a]">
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
                  <span className="block font-serif text-[1.1875rem] leading-tight text-white">{land.name}</span>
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
  note,
  onShow,
  onPicked,
  onRead,
}: {
  waiting: Waiting | null
  keptCount: number
  note: string | null
  onShow: (id: string) => void
  onPicked: (result: Waiting) => void
  onRead: (title: string, result: ReadResult) => void
}) {
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saved = (
    <p aria-live="polite" className={note ? 'text-sm text-[#c9d2dc]' : 'sr-only'}>
      {note}
    </p>
  )
  if (!waiting) {
    return (
      <>
        {saved}
        <SideCard className="skeleton h-56 border-0" />
      </>
    )
  }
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
    <>
      {saved}
      <SideCard>
        <Eyebrow icon={<BridgeIcon />}>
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
            <p className="mt-3 font-serif text-lg leading-snug text-white">
              You loved <em className="not-italic text-[#ffd79a]">{bridge.anchor.title}</em>. Try{' '}
              <em className="not-italic text-[#ffd79a]">{bridge.target.title}</em> next.
            </p>
            {landPhrase(bridge) ? <p className="mt-1 text-sm text-[#c9d2dc]">{landPhrase(bridge)}</p> : null}
            <button
              type="button"
              onClick={() => onShow(bridge.id)}
              className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-amber px-5 font-medium text-ink hover:bg-amber-deep"
            >
              See why they connect
            </button>
            <div className="mt-2">
              <MarkRead key={bridge.target.bookId} book={bridge.target} onSaved={(result) => onRead(bridge.target.title, result)} />
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm text-muted">{waiting.message}</p>
            <button
              type="button"
              onClick={() => void pickNew()}
              disabled={picking}
              className="mt-3 flex min-h-9 items-center gap-1.5 rounded-full border border-[#c9d2dc]/35 px-3 text-sm text-cream hover:border-amber disabled:opacity-70"
            >
              <RefreshIcon spinning={picking} />
              {picking ? 'Looking…' : 'Look again'}
            </button>
          </>
        )}
        {error ? <p className="mt-2 text-sm text-amber">{error}</p> : null}
        <Link to="/bridge" className="mt-3 inline-block text-sm text-amber">
          {keptCount > 0 ? `${keptCount} kept ${keptCount === 1 ? 'bridge' : 'bridges'} · all bridges` : 'All bridges'}
        </Link>
      </SideCard>
    </>
  )
}

function suggestFrom(anchorBookId: string, skip: string[] = []) {
  return api<Waiting>('/api/bridges', { method: 'POST', body: JSON.stringify({ anchorBookId, skip }) })
}

// Whether the component is still on screen, for requests that can outlast it.
function useLive() {
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  return live
}

const SEARCHING = 'This can take up to half a minute if it needs to look beyond the books it knows.'

function BridgePanel({
  bridge,
  role: current,
  onKeep,
  onRead,
  onShowNext,
  onReplaced,
  findAnother,
  onAnother,
  onOpenBook,
  onRemoved,
}: {
  bridge: BridgeView
  // The one waiting bridge, one the reader asked for from a book, or one they kept.
  role: 'next' | 'suggestion' | 'kept'
  onKeep: (bridge: BridgeView) => void
  onRead: (result: ReadResult) => void
  // Opens the next bridge, or null when there is none to open.
  onShowNext: (() => void) | 'looking' | null
  onReplaced: (result: Waiting) => void
  // For a suggestion: looks for another book from the same one.
  findAnother: () => Promise<Waiting>
  onAnother: (bridge: BridgeView) => void
  onOpenBook: (bookId: string) => void
  onRemoved: (id: string) => void
}) {
  const [busy, setBusy] = useState<null | 'keep' | 'next' | 'dismiss' | 'remove'>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  // Turned down, and waiting for an optional reason before the next bridge is looked for.
  const [turnedDown, setTurnedDown] = useState(false)
  const live = useLive()
  const read = bridge.target.shelf === 'read'
  // Marking the book as read ends a next or kept bridge, but what the reader can do from here still follows from
  // what it was when they opened it.
  const [opened] = useState(current)
  const role = read ? opened : current
  const open = role !== 'kept'
  const kept = bridge.status === 'saved' || bridge.status === 'crossed'

  async function run(action: 'keep' | 'next' | 'dismiss' | 'remove', reason: DismissReason | null = null) {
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
        if (action === 'dismiss' || reason) await api(`/api/bridges/${bridge.id}/dismiss`, { method: 'POST', body: JSON.stringify({ reason }) })
        // The reason shapes what comes next, so the next bridge waits for it.
        if (action === 'dismiss') setTurnedDown(true)
        else if (role === 'suggestion') {
          const result = await findAnother()
          // The reader may have moved on while it looked.
          if (!live.current) return
          if (result.bridge) onAnother(result.bridge)
          else setError(result.message ?? 'No other book connects to this one yet.')
        } else onReplaced(await api<Waiting>(`/api/bridges/${bridge.id}/next`, { method: 'POST' }))
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'That did not work. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const ends = [
    { key: 'from', label: anchorLabel(bridge.anchor.rating), end: bridge.anchor },
    { key: 'to', label: read ? 'You read this' : bridge.target.onShelf || kept ? 'On your to-read shelf' : 'New to you', end: bridge.target },
  ]
  return (
    <div>
      <p className="text-label font-medium uppercase tracking-[0.1em] text-[#e2b06a]">{read ? 'A bridge you crossed' : role === 'next' ? 'Your next bridge' : role === 'suggestion' ? 'A suggestion' : kept ? 'A bridge you kept' : 'A bridge'}</p>
      <ol className="mt-2 space-y-1">
        {ends.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              onClick={() => onOpenBook(item.end.bookId)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl p-2 text-left hover:bg-white/5"
            >
              <span className="shrink-0 [&>*]:!h-16 [&>*]:!w-11">
                <Cover url={item.end.coverUrl} title={item.end.title} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-label font-medium uppercase tracking-[0.1em] text-[#93a3b5]">{item.label}</span>
                <span className="block font-serif text-[1.1875rem] leading-tight text-white">{item.end.title}</span>
                <span className="block truncate text-sm text-[#c9d2dc]">
                  {item.end.authors.join(', ')}
                  {item.end.land ? ` · ${item.end.toward ? 'toward ' : ''}${item.end.land}` : ''}
                </span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-[#93a3b5]">
                ›
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-base leading-relaxed text-[#dfe6ee]">{bridge.explanation}</p>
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
      {busy === 'next' && role === 'suggestion' ? <p className="mt-3 text-sm text-[#93a3b5]">{SEARCHING}</p> : null}
      {read ? (
        <div className="mt-5 space-y-3">
          <MarkRead book={bridge.target} onSaved={onRead} />
          {role === 'suggestion' ? (
            <button
              type="button"
              onClick={() => void run('next')}
              disabled={busy !== null}
              className="min-h-11 w-full rounded-full bg-amber px-4 text-sm font-medium text-ink hover:bg-amber-deep disabled:opacity-70"
            >
              {busy === 'next' ? 'Finding…' : 'Suggest another'}
            </button>
          ) : role === 'next' && onShowNext ? (
            <button
              type="button"
              onClick={() => onShowNext !== 'looking' && onShowNext()}
              disabled={onShowNext === 'looking'}
              className="min-h-11 w-full rounded-full bg-amber px-4 text-sm font-medium text-ink hover:bg-amber-deep disabled:opacity-70"
            >
              {onShowNext === 'looking' ? 'Finding your next bridge…' : 'Show the next bridge'}
            </button>
          ) : null}
        </div>
      ) : open && turnedDown ? (
        <div className="mt-5">
          <p className="mb-3 text-sm text-[#dfe6ee]">
            What put you off? <span className="text-[#93a3b5]">Optional.</span>
          </p>
          <DismissReasons selected={null} disabled={busy !== null} onPick={(reason) => void run('next', reason)} />
          <button
            type="button"
            onClick={() => void run('next')}
            disabled={busy !== null}
            className="mt-3 min-h-11 w-full rounded-full border border-[#c9d2dc]/35 px-4 text-sm text-cream hover:border-amber disabled:opacity-70"
          >
            {busy === 'next' ? 'Finding…' : role === 'suggestion' ? 'Skip, suggest another' : 'Skip, show the next bridge'}
          </button>
        </div>
      ) : open ? (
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
          <div className="col-span-2">
            <MarkRead book={bridge.target} disabled={busy !== null} onSaved={onRead} />
          </div>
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
        <div className="mt-5">
          <MarkRead book={bridge.target} disabled={busy !== null} onSaved={onRead} />
          <div className="mt-3 flex items-center justify-between gap-3">
            <Link to={`/bridge/${bridge.id}`} className="text-sm text-amber">
              Open in Bridges
            </Link>
            <button type="button" onClick={() => setConfirming(true)} className="min-h-9 rounded-full px-2 text-sm text-[#c9d2dc] hover:text-white">
              Remove
            </button>
          </div>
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
  bridge,
  onShowBridge,
  onSuggested,
  onRead,
}: {
  bookId: string
  // The bridge this book was opened from, when there is one to go to.
  bridge: BridgeView | null
  onShowBridge: (id: string) => void
  onSuggested: (bridge: BridgeView) => void
  onRead: (result: ReadResult) => void
}) {
  const [book, setBook] = useState<BookDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [finding, setFinding] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const live = useLive()

  async function suggest() {
    setFinding(true)
    setNote(null)
    try {
      const result = await suggestFrom(bookId)
      // The reader may have opened something else while it looked.
      if (!live.current) return
      if (result.bridge) onSuggested(result.bridge)
      else setNote(result.message ?? 'Nothing connects to this book yet.')
    } catch (caught) {
      setNote(caught instanceof ApiError ? caught.message : 'A suggestion could not be found. Try again.')
    } finally {
      setFinding(false)
    }
  }

  useEffect(() => {
    let live = true
    api<{ book: BookDetail }>(`/api/books/${bookId}`)
      .then((body) => live && setBook(body.book))
      .catch((caught) => live && setError(caught instanceof ApiError ? caught.message : 'This book could not be loaded.'))
    return () => {
      live = false
    }
  }, [bookId])

  const status = book ? (book.shelf ? (SHELF_LABEL[book.shelf] ?? '') : 'Not in your library yet') : ''
  const long = (book?.description?.length ?? 0) > 320
  return (
    <div>
      {error ? <p className="text-sm text-amber">{error}</p> : null}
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
          <div className="flex gap-4">
            <span className="shrink-0 [&>*]:!h-24 [&>*]:!w-16">
              <Cover url={book.coverUrl} title={book.title} />
            </span>
            <div className="min-w-0">
              <p className="text-label font-medium uppercase tracking-[0.1em] text-[#e2b06a]">{status}</p>
              <h2 className="mt-1 font-serif text-2xl leading-tight text-white">{book.title}</h2>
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
          <button
            type="button"
            onClick={() => void suggest()}
            disabled={finding}
            className="mt-4 min-h-11 w-full rounded-full bg-amber px-5 text-sm font-medium text-ink hover:bg-amber-deep disabled:opacity-70"
          >
            {finding ? 'Finding a book…' : 'Suggest a book from this one'}
          </button>
          <p aria-live="polite" className={finding ? 'mt-2 text-sm text-[#93a3b5]' : note ? 'mt-2 text-sm text-amber' : 'sr-only'}>
            {finding ? SEARCHING : note}
          </p>
          <div className="mt-3">
            <MarkRead
              book={{ ...book, bookId: book.id }}
              disabled={finding}
              onSaved={(result) => {
                setBook((current) => (current ? { ...current, shelf: result.shelf, rating: result.rating, dateRead: result.dateRead } : current))
                onRead(result)
              }}
            />
          </div>
          {MOOD_AXES.some((axis) => book.moods[axis.key].length > 0) ? (
            <dl className="mt-4 space-y-2">
              {MOOD_AXES.filter((axis) => book.moods[axis.key].length > 0).map((axis) => (
                <div key={axis.key} className="flex gap-3">
                  <dt className="w-14 shrink-0 pt-1 text-label font-medium uppercase tracking-[0.1em] text-[#93a3b5]">{axis.label}</dt>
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
              <p className={`whitespace-pre-line text-base leading-relaxed text-[#c9d2dc] ${long && !more ? 'line-clamp-5' : ''}`}>{book.description}</p>
              {long ? (
                <button type="button" onClick={() => setMore((value) => !value)} className="mt-1 min-h-8 text-sm text-amber">
                  {more ? 'Show less' : 'Read more'}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
      {bridge ? (
        <button
          type="button"
          onClick={() => onShowBridge(bridge.id)}
          className="mt-4 flex min-h-10 w-full items-center justify-between gap-3 rounded-xl border border-[#ffd79a]/25 px-3 text-left text-sm text-[#dfe6ee] hover:border-amber"
        >
          <span className="min-w-0 truncate">
            <span className="text-[#93a3b5]">Bridge · </span>
            {bridge.anchor.title} → {bridge.target.title}
          </span>
          <span aria-hidden="true" className="text-amber">
            →
          </span>
        </button>
      ) : null}
    </div>
  )
}

function SelectionPanel({
  selected,
  pair,
  link,
  links,
  landCount,
  bridges,
  onSelectLand,
  onSelectPair,
  onShowBridge,
  onOpenBook,
}: {
  selected: MapLand[]
  pair: LandLink | null
  link: LandLink | null
  links: LandLink[]
  landCount: number
  // Kept bridges that touch the open land.
  bridges: BridgeView[]
  onSelectLand: (id: string) => void
  onSelectPair: (a: string, b: string) => void
  onShowBridge: (id: string) => void
  onOpenBook: (bookId: string) => void
}) {
  if (link) {
    return (
      <BookList
        eyebrow="The Unknown"
        title="Books without a land"
        note={`${link.bookCount} ${link.bookCount === 1 ? 'book' : 'books'} on your to-read shelf that no land on your map is close enough to. ${
          landCount < MAX_LANDS
            ? 'When you have read some that are alike, they can rise as a land of their own.'
            : `Your map is full, with ${MAX_LANDS} lands, so they stay together here.`
        }`}
        books={link.books}
        onOpen={onOpenBook}
        total={link.bookCount}
      />
    )
  }
  if (selected.length === 2) {
    const [first, second] = selected as [MapLand, MapLand]
    return (
      <div>
        <BookList
          eyebrow="Shared between"
          title={`${first.name} and ${second.name}`}
          note={pair ? `${pair.bookCount} ${pair.bookCount === 1 ? 'book' : 'books'} in common` : 'These lands do not share a book.'}
          books={pair?.books ?? []}
          onOpen={onOpenBook}
          total={pair?.bookCount}
        />
        <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-4">
          {[first, second].map((land) => (
            <button
              key={land.id}
              type="button"
              onClick={() => onSelectLand(land.id)}
              className="min-h-9 rounded-full border border-[#c9d2dc]/30 px-3 text-sm text-[#dfe6ee] hover:border-amber"
            >
              Open {land.name}
            </button>
          ))}
        </div>
      </div>
    )
  }
  const land = selected[0]
  if (!land) return null
  // The lands this one shares the most books with, so comparing two lands is a visible choice.
  const neighbours = links
    .filter((item) => !item.unknown && (item.fromLandId === land.id || item.toLandId === land.id))
    .sort((a, b) => b.bookCount - a.bookCount)
    .slice(0, 4)
  return (
    <div>
      <BookList
        eyebrow="Land"
        title={land.name}
        note={`${land.books.length} read${land.unread.length > 0 ? ` · ${land.unread.length} to read` : ''}`}
        books={land.books}
        onOpen={onOpenBook}
        lead={bridges.length > 0 ? <LandBridges bridges={bridges} onShow={onShowBridge} /> : null}
      />
      {land.unread.length > 0 ? (
        <div className="mt-5 border-t border-white/10 pt-4">
          <BookList eyebrow="In the mist" title={`${land.unread.length} to read`} books={land.unread} onOpen={onOpenBook} compact />
        </div>
      ) : null}
      {neighbours.length > 0 ? (
        <div className="mt-5 border-t border-white/10 pt-4">
          <p className="text-label uppercase tracking-[0.1em] text-[#93a3b5]">Shares books with</p>
          <ul className="mt-2 space-y-1">
            {neighbours.map((item) => {
              const otherId = item.fromLandId === land.id ? item.toLandId : item.fromLandId
              const otherName = item.fromLandId === land.id ? item.toLand : item.fromLand
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelectPair(land.id, otherId)}
                    className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-2 text-left text-sm text-[#dfe6ee] hover:bg-white/5"
                  >
                    <span className="font-serif text-[1.1875rem]">{otherName}</span>
                    <span className="shrink-0 text-[#93a3b5]">
                      {item.bookCount} {item.bookCount === 1 ? 'book' : 'books'} <span aria-hidden="true">›</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
      <Link to="/bridge" className="mt-4 inline-block text-sm text-amber">
        Find a bridge
      </Link>
    </div>
  )
}

const LIST_PREVIEW = 6
// Short, so the land's books still show below its bridges.
const BRIDGE_PREVIEW = 3

function LandBridges({ bridges, onShow }: { bridges: BridgeView[]; onShow: (id: string) => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? bridges : bridges.slice(0, BRIDGE_PREVIEW)
  return (
    <div className="my-4 border-y border-white/10 py-3">
      <p className="text-label uppercase tracking-[0.1em] text-[#93a3b5]">Bridges you kept</p>
      <ul className="mt-2 space-y-1">
        {shown.map((bridge) => (
          <li key={bridge.id}>
            <button
              type="button"
              onClick={() => onShow(bridge.id)}
              className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-white/5"
            >
              <span className="min-w-0 font-serif text-[1.1875rem] leading-snug text-[#dfe6ee]">
                {bridge.anchor.title} <span className="text-[#93a3b5]">→</span> {bridge.target.title}
              </span>
              <span aria-hidden="true" className="shrink-0 text-[#93a3b5]">
                ›
              </span>
            </button>
          </li>
        ))}
      </ul>
      {bridges.length > BRIDGE_PREVIEW ? (
        <button type="button" onClick={() => setAll((value) => !value)} className="mt-1 min-h-9 px-2 text-sm text-amber">
          {all ? 'Show fewer' : `Show all ${bridges.length}`}
        </button>
      ) : null}
    </div>
  )
}

function BookList({
  eyebrow,
  title,
  note,
  books,
  total,
  lead,
  onOpen,
  compact = false,
}: {
  eyebrow: string
  title: string
  note?: string
  books: MapMember[]
  // How many exist in all, when the list holds only some of them.
  total?: number
  // Shown between the title and the books.
  lead?: ReactNode
  onOpen: (bookId: string) => void
  compact?: boolean
}) {
  const [all, setAll] = useState(false)
  const shown = all ? books : books.slice(0, LIST_PREVIEW)
  const count = total ?? books.length
  return (
    <div>
      <p className="text-label uppercase tracking-[0.1em] text-[#93a3b5]">{eyebrow}</p>
      <h2 className={`mt-1 font-serif text-white ${compact ? 'text-lg' : 'text-2xl'}`}>{title}</h2>
      {note ? <p className="mt-1 text-sm text-muted">{note}</p> : null}
      {lead}
      {shown.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {shown.map((book) => (
            <li key={book.bookId}>
              <button
                type="button"
                onClick={() => onOpen(book.bookId)}
                className="group -mx-2 flex w-[calc(100%+1rem)] gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-white/5"
              >
                <span className="shrink-0">
                  <Cover url={book.coverUrl} title={book.title} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-serif text-[1.1875rem] leading-tight text-white group-hover:text-[#e9c48c]">{book.title}</span>
                  <span className="block text-sm text-muted">{book.authors.join(', ')}</span>
                  {book.phrase ? <span className="mt-1 block text-sm text-[#c4a36a]">{book.phrase}</span> : null}
                </span>
                <span aria-hidden="true" className="shrink-0 self-center text-[#93a3b5]">
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {books.length > LIST_PREVIEW ? (
        <button type="button" onClick={() => setAll((value) => !value)} className="mt-2 min-h-9 text-sm text-amber">
          {all ? 'Show fewer' : `Show all ${books.length}`}
        </button>
      ) : null}
      {all && count > books.length ? <p className="mt-1 text-xs text-[#93a3b5]">{count} in all. These are the closest {books.length}.</p> : null}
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

