import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button, Card, Notice, SkeletonRows } from '../components/ui'
import { api, ApiError } from '../lib/api'

export type Account = { signedIn: boolean; email: string | null; books: number }

const input = 'min-h-11 w-full rounded-full border border-line bg-raised px-4 text-cream'

function message(caught: unknown, fallback: string) {
  return caught instanceof ApiError ? caught.message : fallback
}

// A new account or a sign-in changes whose library every page shows, so the app starts again from the library.
function reopen(path: string) {
  window.location.assign(path)
}

export function ProfilePage({ mode = 'profile' }: { mode?: 'profile' | 'signin' }) {
  const [account, setAccount] = useState<Account | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void api<Account>('/api/account')
      .then(setAccount)
      .catch((caught) => setError(message(caught, 'Your account could not be loaded.')))
  }, [])

  return (
    <div className="pt-2">
      <h1 className="font-serif text-4xl">{mode === 'signin' ? 'Sign in' : 'Profile'}</h1>
      {error ? (
        <div className="mt-6 max-w-2xl">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}
      {!account && !error ? (
        <div className="mt-6 max-w-2xl">
          <SkeletonRows />
        </div>
      ) : null}
      {account ? (
        <div className="mt-6 grid max-w-5xl gap-5 lg:grid-cols-2">
          <AccountCard account={account} startWith={mode === 'signin' ? 'signin' : 'signup'} onChange={setAccount} />
          {mode === 'profile' ? <ExportCard account={account} /> : null}
        </div>
      ) : null}
    </div>
  )
}

function AccountCard({ account, startWith, onChange }: { account: Account; startWith: 'signup' | 'signin'; onChange: (account: Account) => void }) {
  if (account.signedIn) return <SignedIn account={account} onChange={onChange} />
  return <Guest account={account} startWith={startWith} />
}

function Guest({ account, startWith }: { account: Account; startWith: 'signup' | 'signin' }) {
  const [form, setForm] = useState<'signup' | 'signin'>(startWith)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const signup = form === 'signup'

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api<Account>(`/api/account/${form}`, { method: 'POST', body: JSON.stringify({ email, password }) })
      reopen(signup ? '/profile' : '/library')
    } catch (caught) {
      setError(message(caught, signup ? 'Your account was not created.' : 'You were not signed in.'))
      setBusy(false)
    }
  }

  const count = `${account.books} ${account.books === 1 ? 'book' : 'books'}`
  return (
    <Card>
      <h2 className="font-serif text-2xl">{signup ? 'Save your library' : 'Sign in to your library'}</h2>
      {signup ? (
        <p className="mt-3 text-sm leading-relaxed text-muted">
          {account.books > 0
            ? `Your ${count} live only in this browser right now. Clearing cookies or switching browsers would lose them. Add an email and password to open them anywhere.`
            : 'Add an email and password to keep your library safe and open it from any browser.'}
        </p>
      ) : (
        <p className="mt-3 text-sm leading-relaxed text-muted">
          {account.books > 0
            ? `This browser holds ${count} that are not saved to an account. Signing in switches to your account's library, and those ${count} stay behind in this browser's old session, out of reach. Save them first if you need them.`
            : 'Open the library you saved on another browser.'}
        </p>
      )}
      <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-3">
        <label className="block text-sm text-muted">
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className={`${input} mt-1`} />
        </label>
        <label className="block text-sm text-muted">
          Password
          <input
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
            minLength={signup ? 8 : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={`${input} mt-1`}
          />
          {signup ? <span className="mt-1 block text-xs">At least 8 characters. There is no email reset yet, so keep it somewhere safe.</span> : null}
        </label>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-4 pt-1">
          <Button type="submit" disabled={busy}>
            {signup ? 'Save my library' : 'Sign in'}
          </Button>
          <button type="button" className="text-sm text-amber" onClick={() => setForm(signup ? 'signin' : 'signup')}>
            {signup ? 'I already have an account' : 'Make an account instead'}
          </button>
        </div>
      </form>
    </Card>
  )
}

function SignedIn({ account, onChange }: { account: Account; onChange: (account: Account) => void }) {
  const [error, setError] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)

  async function signOut() {
    setError(null)
    try {
      await api('/api/account/signout', { method: 'POST' })
      reopen('/')
    } catch (caught) {
      setError(message(caught, 'You were not signed out.'))
    }
  }

  return (
    <Card>
      <h2 className="font-serif text-2xl">Your account</h2>
      <p className="mt-3 text-sm text-muted">
        Signed in as <span className="text-cream">{account.email}</span>. {account.books} {account.books === 1 ? 'book' : 'books'} in your library, saved to
        this account.
      </p>
      {error ? (
        <div className="mt-4">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button tone="quiet" onClick={() => void signOut()}>
          Sign out of this browser
        </Button>
        <Button tone="quiet" onClick={() => setChanging((value) => !value)}>
          Change password
        </Button>
      </div>
      {changing ? <PasswordForm onDone={(next) => { onChange(next); setChanging(false) }} /> : null}
    </Card>
  )
}

function PasswordForm({ onDone }: { onDone: (account: Account) => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onDone(await api<Account>('/api/account/password', { method: 'POST', body: JSON.stringify({ currentPassword: current, newPassword: next }) }))
    } catch (caught) {
      setError(message(caught, 'Your password was not changed.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-3">
      <label className="block text-sm text-muted">
        Current password
        <input type="password" autoComplete="current-password" required value={current} onChange={(event) => setCurrent(event.target.value)} className={`${input} mt-1`} />
      </label>
      <label className="block text-sm text-muted">
        New password
        <input type="password" autoComplete="new-password" required minLength={8} value={next} onChange={(event) => setNext(event.target.value)} className={`${input} mt-1`} />
      </label>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button type="submit" disabled={busy}>
        Save new password
      </Button>
    </form>
  )
}

function Download({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} download className="inline-flex min-h-11 items-center rounded-full border border-line px-5 text-sm text-cream no-underline hover:border-amber">
      {children}
    </a>
  )
}

function ExportCard({ account }: { account: Account }) {
  return (
    <Card>
      <h2 className="font-serif text-2xl">Your data</h2>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        Download every book with its shelf, rating, dates, review and moods. The CSV uses Goodreads' columns, so it goes back into Goodreads or into
        BookBound. Goodreads rounds half stars.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Download href="/api/library/export?format=csv">Download CSV</Download>
        <Download href="/api/library/export?format=json">Download JSON</Download>
      </div>
      <p className="mt-5 text-sm text-muted">
        {account.books === 0 ? 'Nothing to export yet. ' : ''}
        <Link to="/import" className="text-amber">
          Import a newer Goodreads export
        </Link>
      </p>
    </Card>
  )
}
