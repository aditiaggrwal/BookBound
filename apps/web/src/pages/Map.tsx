import { useEffect, useState, type ReactNode } from 'react'
import { Atlas } from '../components/Atlas'
import { Cover, Notice, SkeletonRows } from '../components/ui'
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
  books: MapMember[]
}

type LinkBook = {
  bookId: string
  title: string
  authors: string[]
  coverUrl: string | null
  phrase: string
  unread: boolean
}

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
  placedCount: number
  lands: MapLand[]
  forming: MapMember[]
  links: LandLink[]
}

export function MapPage() {
  const [payload, setPayload] = useState<MapPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null)

  useEffect(() => {
    void api<MapPayload>('/api/map')
      .then(setPayload)
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : 'The map could not be loaded.'))
  }, [])

  if (!payload) return error ? <Notice tone="error">{error}</Notice> : <SkeletonRows />
  const selected = selectedIds.map((id) => payload.lands.find((land) => land.id === id)).filter((land) => land != null)
  const pair =
    selected.length === 2
      ? payload.links.find(
          (link) =>
            !link.unknown &&
            ((link.fromLandId === selected[0].id && link.toLandId === selected[1].id) ||
              (link.fromLandId === selected[1].id && link.toLandId === selected[0].id)),
        ) ?? null
      : null
  const selectedLink = payload.links.find((link) => link.id === selectedLinkId && link.unknown) ?? null
  const shores = selected.length === 2 ? [] : selectedLink ? [selectedLink] : payload.links.filter((link) => link.unknown)
  const shown = [...(pair ? [pair] : []), ...shores]
  const offMap = payload.libraryCount - payload.placedCount - payload.forming.length

  return (
    <div className="absolute inset-0">
      <Atlas
        lands={payload.lands.map((land) => ({ id: land.id, name: land.name, count: land.books.length }))}
        selectedIds={selected.map((land) => land.id)}
        onSelect={(id) => {
          setSelectedLinkId(null)
          setSelectedIds((current) => {
            if (current.includes(id)) return current.filter((item) => item !== id)
            if (current.length >= 2) return [id]
            return [...current, id]
          })
        }}
        onClear={() => {
          setSelectedIds([])
          setSelectedLinkId(null)
        }}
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
          const link = payload.links.find((item) => item.id === id)
          if (!link?.unknown) return
          setSelectedIds([])
          setSelectedLinkId(id)
        }}
      />
      <aside className="absolute inset-x-0 bottom-0 z-30 flex max-h-[46%] flex-col gap-3 overflow-auto p-4 lg:inset-y-0 lg:left-auto lg:max-h-none lg:w-[21rem]">
        <p className="rounded-2xl bg-[#121b2e]/75 px-4 py-3 text-sm text-muted backdrop-blur-sm">
          {payload.lands.length === 0
            ? 'No lands yet. Lands appear when several books you have read share a mood.'
            : `${payload.placedCount === 1 ? '1 book sits' : `${payload.placedCount} books sit`} on these islands. Click one island for its books, and a second for the books they share. Click the sea to clear the map.`}
          {offMap > 0 ? ` ${offMap === 1 ? '1 book is' : `${offMap} books are`} off this map for now.` : ''}
        </p>
        {selectedLink ? <LinkPanel link={selectedLink} /> : null}
        {pair ? (
          <LinkPanel link={pair} />
        ) : selected.length === 2 ? (
          <Panel>
            <h2 className="font-serif text-2xl font-medium text-white">{selected[0].name} and {selected[1].name}</h2>
            <p className="mt-2 text-sm text-muted">These islands do not share a book.</p>
          </Panel>
        ) : null}
        {selected.length === 1 ? <BookPanel title={selected[0].name} note="Books you have read on this island." books={selected[0].books} /> : null}
        {payload.forming.length > 0 ? (
          <Panel>
            <h2 className="font-serif text-xl">Still finding a shore</h2>
            <p className="mt-1 text-sm text-muted">Finished books with a real tag, waiting for enough of a shared mood.</p>
            <ul className="mt-3 max-h-40 space-y-1 overflow-auto">
              {payload.forming.map((book) => (
                <li key={book.bookId} className="text-sm">
                  <span className="text-cream">{book.title}</span>
                  <span className="text-muted"> · {book.phrase}</span>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </aside>
    </div>
  )
}

function Panel({ children }: { children: ReactNode }) {
  return <section className="rounded-2xl border border-white/10 bg-[#121b2e]/88 p-4 shadow-[0_16px_40px_rgba(0,0,0,0.28)] backdrop-blur-md">{children}</section>
}

function LinkPanel({ link }: { link: LandLink }) {
  const title = link.unknown ? `Toward ${link.toLand}` : `${link.fromLand} and ${link.toLand}`
  const note = link.unknown
    ? `Still unread. These lean ${link.toLand}, and you have not read enough of that mood for an island yet. They share a thread with ${link.fromLand}.`
      : link.bookCount > link.books.length
        ? `${link.bookCount} books in common. Showing ${link.books.length}.`
        : 'Books these islands have in common.'
  return (
    <Panel>
      <p className="text-[10px] uppercase tracking-[0.16em] text-[#93a3b5]">{link.unknown ? 'An unknown shore' : 'Between islands'}</p>
      <h2 className="mt-2 font-serif text-2xl font-medium text-white">{title}</h2>
      <p className="mt-2 text-sm text-muted">{note}</p>
      <ul className="mt-4 max-h-[32rem] space-y-3 overflow-auto pr-1">
        {link.books.map((book) => (
          <li key={book.bookId} className="flex gap-3">
            <Cover url={book.coverUrl} title={book.title} />
            <div>
              <p className="font-serif text-lg leading-tight">{book.title}</p>
              <p className="text-sm text-muted">{book.authors.join(', ')}</p>
              {book.unread ? <p className="text-[11px] uppercase tracking-[0.14em] text-[#93a3b5]">Unread</p> : null}
              {book.phrase ? <p className="mt-1 text-sm text-[#c4a36a]">{book.phrase}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function BookPanel({ title, note, books }: { title: string; note: string; books: MapMember[] }) {
  return (
    <Panel>
      <h2 className="font-serif text-2xl font-medium text-white">{title}</h2>
      <p className="mt-2 text-sm text-muted">{note}</p>
      <ul className="mt-4 max-h-[32rem] space-y-3 overflow-auto pr-1">
        {books.map((book) => (
          <li key={book.bookId} className="flex gap-3">
            <Cover url={book.coverUrl} title={book.title} />
            <div>
              <p className="font-serif text-lg leading-tight">{book.title}</p>
              <p className="text-sm text-muted">{book.authors.join(', ')}</p>
              <p className="mt-1 text-sm text-[#c4a36a]">{book.phrase}</p>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
