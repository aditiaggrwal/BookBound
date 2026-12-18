import { createHash, randomBytes } from 'node:crypto'
import { eq, or } from 'drizzle-orm'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import { sessions, users } from '@bookbound/db'
import type { Database } from '@bookbound/db'

const COOKIE = 'bb_session'
const MAX_AGE = 60 * 60 * 24 * 400
// last_seen_at is only written when it is older than this, so reading a page does not write every time.
const TOUCH_MS = 60 * 60 * 1000

export type User = typeof users.$inferSelect

/** Only a hash of a session token is stored, so a leaked database does not leak working sessions. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function newToken(): string {
  return randomBytes(32).toString('base64url')
}

function writeCookie(c: Context, token: string) {
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure: process.env.COOKIE_SECURE === 'true',
    maxAge: MAX_AGE,
  })
}

async function userFromCookie(c: Context, db: Database): Promise<User | null> {
  const token = getCookie(c, COOKIE)
  if (!token) return null
  const hashed = hashToken(token)

  // A browser signed in to an account.
  const [session] = await db.select().from(sessions).where(eq(sessions.tokenHash, hashed)).limit(1)
  if (session) {
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1)
    if (!user || user.dataDeletedAt) return null
    if (Date.now() - session.lastSeenAt.getTime() > TOUCH_MS) {
      await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, session.id))
    }
    return user
  }

  // A guest library, which lives on the users row itself. The token may be stored plain or hashed.
  const [guest] = await db
    .select()
    .from(users)
    .where(or(eq(users.sessionToken, hashed), eq(users.sessionToken, token)))
    .limit(1)
  if (!guest || guest.dataDeletedAt) return null
  return guest
}

/** The reader behind this request. A browser with no session gets a new guest library. */
export async function getUser(c: Context, db: Database): Promise<User> {
  const existing = await userFromCookie(c, db)
  if (existing) return existing

  const token = newToken()
  const id = crypto.randomUUID()
  await db.insert(users).values({ id, email: null, sessionToken: hashToken(token), settings: {} })
  writeCookie(c, token)
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1)
  if (!user) throw new Error('Could not start a session.')
  return user
}

/** The reader behind this request, without starting a guest library when there is none. */
export function currentUser(c: Context, db: Database): Promise<User | null> {
  return userFromCookie(c, db)
}

/** Signs this browser in to an account with a fresh token. */
export async function startSession(c: Context, db: Database, userId: string): Promise<void> {
  const token = newToken()
  await db.insert(sessions).values({
    id: crypto.randomUUID(),
    userId,
    tokenHash: hashToken(token),
    userAgent: c.req.header('user-agent')?.slice(0, 300) ?? null,
  })
  writeCookie(c, token)
}

/** Signs this browser out. The next request starts an empty guest library. */
export async function endSession(c: Context, db: Database): Promise<void> {
  const token = getCookie(c, COOKIE)
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)))
  deleteCookie(c, COOKIE, { path: '/' })
}

/**
 * The guest token on a users row stops working once the library belongs to an account: from then on only
 * sessions sign in to it. The column is required and unique, so it gets a random value nobody holds.
 */
export async function retireGuestToken(db: Database, userId: string): Promise<void> {
  await db.update(users).set({ sessionToken: hashToken(newToken()) }).where(eq(users.id, userId))
}
