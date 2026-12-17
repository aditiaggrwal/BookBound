import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import { users } from '@bookbound/db'
import type { Database } from '@bookbound/db'
import { HttpError, limit } from './http'

const COOKIE = 'bb_session'

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/
const IPV6 = /^[0-9a-f:]+$/i

/**
 * The visitor's address, for rate limits. Only headers the hosting platform sets are used:
 * x-real-ip and the first X-Forwarded-For hop can be sent by the visitor, so they are ignored,
 * and the last X-Forwarded-For hop is the one the platform's proxy appended.
 */
export function clientIp(c: Context): string {
  const candidates = [
    c.req.header('x-vercel-forwarded-for')?.split(',').at(-1),
    c.req.header('x-forwarded-for')?.split(',').at(-1),
  ]
  for (const raw of candidates) {
    const value = raw?.trim()
    if (value && (IPV4.test(value) || IPV6.test(value))) return value
  }
  return 'unknown'
}

/** Only a hash of the session token is stored, so a leaked database does not leak working sessions. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function cookieSecure(c: Context): boolean {
  if (process.env.COOKIE_SECURE === 'false') return false
  if (process.env.COOKIE_SECURE === 'true') return true
  return Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production' || c.req.url.startsWith('https:')
}

export async function getUser(c: Context, db: Database) {
  const token = getCookie(c, COOKIE)
  if (token) {
    const hashed = hashToken(token)
    const existing = await db.select().from(users).where(eq(users.sessionToken, hashed)).limit(1)
    const user = existing[0]
    if (user && !user.dataDeletedAt) return user
    // Sessions made before tokens were hashed: accept them once and store the hash instead.
    const legacy = await db.select().from(users).where(eq(users.sessionToken, token)).limit(1)
    const old = legacy[0]
    if (old && !old.dataDeletedAt) {
      await db.update(users).set({ sessionToken: hashed }).where(eq(users.id, old.id))
      return { ...old, sessionToken: hashed }
    }
  }

  limit(`session:ip:${clientIp(c)}`, 30, 60 * 60 * 1000)

  const sessionToken = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '')
  const id = crypto.randomUUID()
  await db.insert(users).values({
    id,
    email: null,
    sessionToken: hashToken(sessionToken),
    settings: {},
  })
  setCookie(c, COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure: cookieSecure(c),
    maxAge: 60 * 60 * 24 * 400,
  })
  const created = await db.select().from(users).where(eq(users.id, id)).limit(1)
  const user = created[0]
  if (!user) throw new HttpError('Could not start a session.', 500)
  return user
}
