import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api } from '../lib/api'
import { localToday } from '../lib/dates'

const NAV = [
  { to: '/map', label: 'Map', icon: <MapIcon /> },
  { to: '/bridge', label: 'Bridges', icon: <BridgeNavIcon /> },
  { to: '/library', label: 'Library', icon: <LibraryIcon /> },
  { to: '/tbr', label: 'TBR', icon: <BookmarkIcon /> },
  { to: '/profile', label: 'Profile', icon: <ProfileIcon /> },
]

export function Shell() {
  const onMap = useLocation().pathname === '/map'
  return (
    <div className="flex h-dvh flex-col bg-ink">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-amber focus:px-4 focus:py-2 focus:text-ink">
        Skip to content
      </a>
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Rail />
        <main id="content" className={`min-w-0 flex-1 ${onMap ? 'min-h-0 pb-16 sm:pb-0' : 'overflow-auto pb-24 sm:pb-0'}`}>
          {onMap ? (
            <Outlet />
          ) : (
            <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
              <Outlet />
            </div>
          )}
        </main>
      </div>
      <TabBar />
    </div>
  )
}

function TopBar() {
  return (
    <header className="z-40 flex h-[4.5rem] shrink-0 items-center gap-4 px-4 sm:h-20 sm:px-6">
      <Link to="/" className="flex shrink-0 items-center gap-3 text-white no-underline">
        <Compass />
        <span className="hidden sm:block">
          <span className="block font-serif text-[2rem] font-medium leading-none tracking-tight">BookBound</span>
          <span className="mt-1 block font-serif text-[0.95rem] italic leading-none text-[#c9d2dc]">Every book leads somewhere.</span>
        </span>
      </Link>
      <div className="flex flex-1 justify-center">
        <SearchBox />
      </div>
      <div className="flex shrink-0 items-center gap-3 sm:gap-5">
        <ReadingButton />
        <AvatarMenu />
      </div>
    </header>
  )
}

function SearchBox() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [value, setValue] = useState(params.get('q') ?? '')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      if (event.key === '/' && !typing) {
        event.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    const query = value.trim()
    navigate(query ? `/library?q=${encodeURIComponent(query)}` : '/library')
  }

  return (
    <form role="search" onSubmit={submit} className="relative w-full max-w-[29.5rem]">
      <label htmlFor="global-search" className="sr-only">
        Search your library by title or author
      </label>
      <SearchIcon />
      <input
        id="global-search"
        ref={input}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Search for a book, author, or theme..."
        className="h-11 w-full rounded-full border border-[#c9d2dc]/45 bg-[#0d1626]/70 pl-12 pr-4 text-sm text-cream placeholder:text-[#8f9db0] focus:border-amber focus:outline-none"
      />
    </form>
  )
}

type ReadingBook = { userBookId: string; bookId: string; title: string; authors: string[]; coverUrl: string | null }

function ReadingButton() {
  const [open, setOpen] = useState(false)
  const [books, setBooks] = useState<ReadingBook[] | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const ref = useOutsideClose<HTMLDivElement>(open, () => setOpen(false))

  async function finish(book: ReadingBook) {
    try {
      await api(`/api/library/${book.userBookId}`, { method: 'PATCH', body: JSON.stringify({ shelf: 'read', dateRead: localToday() }) })
      setBooks((current) => current?.filter((item) => item.userBookId !== book.userBookId) ?? null)
      setDone(book.title)
    } catch {
      setDone(null)
    }
  }

  useEffect(() => {
    if (!open) {
      setBooks(null)
      setDone(null)
      return
    }
    if (books) return
    void api<{ books: ReadingBook[] }>('/api/library?shelf=reading&limit=5')
      .then((body) => setBooks(body.books))
      .catch(() => setBooks([]))
  }, [open, books])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="Currently reading"
        onClick={() => setOpen((value) => !value)}
        className="flex h-11 w-11 items-center justify-center rounded-full text-[#dfe6ee] hover:bg-white/5"
      >
        <OpenBookIcon size={28} />
      </button>
      {open ? (
        <div className="absolute right-0 top-14 z-50 w-72 rounded-2xl border border-line bg-raised p-4 shadow-[0_16px_40px_rgba(0,0,0,0.45)]">
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#93a3b5]">Currently reading</p>
          {books === null ? <div className="skeleton mt-3 h-16" /> : null}
          {books?.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing on your currently-reading shelf.</p> : null}
          {done ? (
            <p className="mt-2 text-sm text-muted">
              {done} moved to Read.{' '}
              <Link to="/library?shelf=read" className="text-amber" onClick={() => setOpen(false)}>
                Rate it
              </Link>
            </p>
          ) : null}
          <ul className="mt-3 space-y-3">
            {books?.map((book) => (
              <li key={book.userBookId} className="flex gap-3">
                <Cover url={book.coverUrl} title={book.title} />
                <div className="min-w-0">
                  <p className="font-serif leading-tight text-white">{book.title}</p>
                  <p className="text-sm text-muted">{book.authors.join(', ')}</p>
                  <button
                    type="button"
                    onClick={() => void finish(book)}
                    className="mt-1 text-sm text-amber"
                  >
                    Finished it
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function AvatarMenu() {
  const [open, setOpen] = useState(false)
  const [account, setAccount] = useState<{ signedIn: boolean; email: string | null } | null>(null)
  const ref = useOutsideClose<HTMLDivElement>(open, () => setOpen(false))

  useEffect(() => {
    if (!open) return
    void api<{ signedIn: boolean; email: string | null }>('/api/account')
      .then(setAccount)
      .catch(() => setAccount(null))
  }, [open])
  const item = 'block rounded-xl px-3 py-2 text-sm text-cream no-underline hover:bg-white/5'
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-full text-[#dfe6ee]"
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-amber/60 bg-[#243352] text-amber">
          <ProfileIcon />
        </span>
        <Chevron />
      </button>
      {open ? (
        <div className="absolute right-0 top-14 z-50 w-60 rounded-2xl border border-line bg-raised p-2 shadow-[0_16px_40px_rgba(0,0,0,0.45)]" onClick={() => setOpen(false)}>
          {account ? (
            <p className="truncate px-3 pb-2 pt-1 text-xs text-muted">{account.signedIn ? account.email : 'Not saved to an account'}</p>
          ) : null}
          {account && !account.signedIn ? (
            <Link to="/profile" className={`${item} text-amber`}>
              Save your library
            </Link>
          ) : null}
          <Link to="/add" className={item}>
            Add a book
          </Link>
          <Link to="/library" className={item}>
            Your library
          </Link>
          <Link to="/profile" className={item}>
            Profile and export
          </Link>
          <Link to="/import" className={item}>
            Import a newer export
          </Link>
          {account && !account.signedIn ? (
            <Link to="/signin" className={item}>
              Sign in
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function useOutsideClose<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])
  return ref
}

function Rail() {
  return (
    <aside className="hidden w-[4.5rem] shrink-0 flex-col items-stretch px-2 pb-4 sm:flex lg:w-[6.25rem] lg:px-3">
      <nav aria-label="Main" className="flex flex-col gap-2">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1.5 rounded-2xl px-1 py-3 text-[13px] no-underline lg:text-[15px] ${
                isActive ? 'bg-[#1c2a42] text-[#e9c48c]' : 'text-[#dfe6ee] hover:bg-white/5'
              }`
            }
          >
            {item.icon}
            <span className="hidden lg:inline">{item.label}</span>
            <span className="sr-only lg:hidden">{item.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto hidden flex-col items-center gap-3 lg:flex [@media(max-height:760px)]:!hidden">
        <p className="-rotate-[14deg] text-center font-serif text-[13px] italic leading-snug text-[#c9d2dc]">
          Good books
          <br />
          lead to great
          <br />
          places.
        </p>
        <Lantern />
      </div>
    </aside>
  )
}

function TabBar() {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-50 flex border-t border-white/10 bg-[#0b1220]/95 backdrop-blur sm:hidden">
      {NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center gap-1 py-2 text-[11px] no-underline ${isActive ? 'text-[#e9c48c]' : 'text-[#c9d2dc]'}`
          }
        >
          {item.icon}
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}

function MapIcon() {
  return <OpenBookIcon size={24} />
}

export function OpenBookIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z" />
      <path d="M12 6.5v13" />
    </svg>
  )
}

function BridgeNavIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M2.5 16.5h19" />
      <path d="M4 16.5c2-5 4.7-7.5 8-7.5s6 2.5 8 7.5" />
      <path d="M8 16.5v-4.2M12 16.5V9M16 16.5v-4.2" />
    </svg>
  )
}

function LibraryIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M3.5 5.5c2.5-.6 5-.4 8.5 1.4 3.5-1.8 6-2 8.5-1.4v13c-2.5-.6-5-.4-8.5 1.4-3.5-1.8-6-2-8.5-1.4v-13Z" />
      <path d="M12 6.9v13" />
      <path d="M6 9.2c1.4-.2 2.7 0 4 .6M6 12.2c1.4-.2 2.7 0 4 .6M14 9.8c1.3-.6 2.6-.8 4-.6M14 12.8c1.3-.6 2.6-.8 4-.6" />
    </svg>
  )
}

function BookmarkIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M6.5 3.5h11v17L12 16.5l-5.5 4v-17Z" />
    </svg>
  )
}

function ProfileIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6" strokeLinecap="round" />
    </svg>
  )
}

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#dfe6ee" strokeWidth="1.8" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" strokeLinecap="round" />
    </svg>
  )
}

function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" className="hidden sm:block">
      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Lantern() {
  return (
    <svg width="78" height="96" viewBox="0 0 78 96" aria-hidden="true">
      <defs>
        <radialGradient id="lantern-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#f4c47a" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#f4c47a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="52" cy="40" r="26" fill="url(#lantern-glow)" className="lantern-glow" />
      <rect x="6" y="78" width="54" height="9" rx="2" fill="#3b4a66" />
      <rect x="10" y="69" width="46" height="9" rx="2" fill="#5a4636" />
      <rect x="4" y="60" width="50" height="9" rx="2" fill="#2f3d57" />
      <path d="M12 73h30M10 64h26M14 82h32" stroke="#c4a36a" strokeOpacity="0.5" strokeWidth="1" />
      <path d="M44 22h16l3 6v22l-3 6H44l-3-6V28Z" fill="#1c2638" stroke="#7b6a52" strokeWidth="1.4" />
      <path d="M46 30h12v18H46Z" fill="#f2b862" className="lantern-flame" />
      <path d="M52 14v8M48 14h8" stroke="#7b6a52" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M24 60c0-10 4-16 8-22" stroke="#4f6b4a" strokeWidth="1.4" fill="none" />
      <path d="M28 46c-4-1-6-4-6-7 3 0 6 2 6 7ZM30 52c4 0 7-2 8-5-3-1-7 1-8 5Z" fill="#4f6b4a" />
    </svg>
  )
}

export function Compass() {
  return (
    <svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true" className="shrink-0">
      <circle cx="26" cy="26" r="17" fill="none" stroke="#c99a5b" strokeWidth="1.2" />
      <circle cx="26" cy="26" r="13.5" fill="none" stroke="#c99a5b" strokeOpacity="0.5" strokeWidth="0.8" />
      <path d="M26 4 29 23 26 26 23 23Z M26 48 23 29 26 26 29 29Z M4 26 23 23 26 26 23 29Z M48 26 29 29 26 26 29 23Z" fill="#e2b06a" />
      <path d="M26 4 26 26 23 23Z M26 48 26 26 29 29Z M4 26 26 26 23 29Z M48 26 26 26 29 23Z" fill="#8a6234" />
      <path d="M26 12 27.6 24.4 26 26ZM40 26 27.6 27.6 26 26ZM26 40 24.4 27.6 26 26ZM12 26 24.4 24.4 26 26Z" fill="#c99a5b" transform="rotate(45 26 26)" />
      <circle cx="26" cy="26" r="1.8" fill="#0c1424" stroke="#e2b06a" />
    </svg>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-card p-5 ${className}`}>{children}</section>
}

export function Button({
  children,
  type = 'button',
  onClick,
  disabled,
  tone = 'primary',
}: {
  children: ReactNode
  type?: 'button' | 'submit'
  onClick?: () => void
  disabled?: boolean
  tone?: 'primary' | 'quiet'
}) {
  const styles =
    tone === 'primary'
      ? 'bg-amber text-ink hover:bg-amber-deep disabled:opacity-50'
      : 'border border-line bg-transparent text-cream hover:border-amber disabled:opacity-50'
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-11 items-center justify-center rounded-full px-5 py-2 text-sm font-medium ${styles}`}
    >
      {children}
    </button>
  )
}

export function Cover({ url, title }: { url: string | null; title: string }) {
  const [failed, setFailed] = useState(false)
  const initials = title
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  if (!url || failed) return <Placeholder initials={initials} title={title} />
  return (
    <img
      src={url}
      alt=""
      referrerPolicy="no-referrer"
      className="h-20 w-14 rounded-md object-cover"
      onError={() => setFailed(true)}
    />
  )
}

function Placeholder({ initials, title }: { initials: string; title: string }) {
  return (
    <div className="flex h-20 w-14 items-center justify-center rounded-md bg-raised font-serif text-sm text-amber" aria-hidden="true" title={title}>
      {initials || 'Bk'}
    </div>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error'; children: ReactNode }) {
  const styles = tone === 'error' ? 'border-amber text-cream' : 'border-line text-muted'
  return <p className={`rounded-2xl border px-4 py-3 text-sm ${styles}`}>{children}</p>
}

export function SkeletonRows() {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="skeleton h-24" />
      ))}
    </div>
  )
}
