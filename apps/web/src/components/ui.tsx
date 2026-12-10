import { useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'

export function Shell() {
  const onMap = useLocation().pathname === '/map'
  return (
    <div className="flex h-screen bg-ink">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:rounded-full focus:bg-amber focus:px-4 focus:py-2 focus:text-ink">
        Skip to content
      </a>
      <aside className="flex w-[4.75rem] shrink-0 flex-col items-center gap-1 border-r border-white/5 bg-[#0b1220] px-2 py-4">
        <SideLink to="/map" label="Map">
          <MapIcon />
        </SideLink>
        <SideLink to="/library" label="Library">
          <LibraryIcon />
        </SideLink>
      </aside>
      <div className={`relative flex min-w-0 flex-1 flex-col ${onMap ? 'overflow-hidden' : 'overflow-auto'}`}>
        <header className={`z-40 flex items-center px-7 py-5 ${onMap ? 'pointer-events-none absolute inset-x-0 top-0' : ''}`}>
          <Link to="/" className="pointer-events-auto flex items-center gap-3 text-white no-underline">
            <Compass />
            <span>
              <span className="block font-serif text-[1.65rem] font-medium leading-none tracking-tight">BookBound</span>
              <span className="mt-1.5 block font-serif text-[0.82rem] italic leading-none text-[#b7c3d0]">Every book leads somewhere.</span>
            </span>
          </Link>
        </header>
        <main id="content" className={onMap ? 'relative min-h-0 flex-1' : 'mx-auto w-full max-w-6xl px-6 pb-16'}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function SideLink({ to, label, children }: { to: string; label: string; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `flex w-full flex-col items-center gap-1 rounded-2xl px-1 py-2.5 text-[11px] no-underline ${
          isActive ? 'bg-white/10 text-cream' : 'text-muted hover:bg-white/5 hover:text-cream'
        }`
      }
    >
      {children}
      {label}
    </NavLink>
  )
}

function MapIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M4 6.5 9 4l6 2.5L20 4v13.5L15 20l-6-2.5L4 20V6.5Z" />
      <path d="M9 4v13.5M15 6.5V20" />
    </svg>
  )
}

function LibraryIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M5 5.5h9.5A2.5 2.5 0 0 1 17 8v11H7.5A2.5 2.5 0 0 0 5 16.5v-11Z" />
      <path d="M17 8h2.2A1.8 1.8 0 0 1 21 9.8V19H8" />
    </svg>
  )
}

export function Compass() {
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
      <circle cx="18" cy="18" r="16" fill="#121b2e" stroke="#e2a85a" strokeWidth="1.4" />
      <path d="M18 6 L21 18 L18 30 L15 18 Z" fill="#e2a85a" />
      <path d="M6 18 L18 15 L30 18 L18 21 Z" fill="#d5cbe2" opacity="0.85" />
      <circle cx="18" cy="18" r="2" fill="#0c1424" />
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
