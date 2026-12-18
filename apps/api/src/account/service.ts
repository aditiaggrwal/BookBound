import { eq, sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { userBooks, users } from '@bookbound/db'
import type { Database } from '@bookbound/db'
import { HttpError, isUniqueViolation, limit } from '../http'
import { currentUser, endSession, getUser, retireGuestToken, startSession, type User } from '../session'
import { decoyHash, hashPassword, normalizeEmail, passwordProblem, verifyPassword } from './password'

export type AccountView = { signedIn: boolean; email: string | null; books: number }

const HOUR = 60 * 60 * 1000

async function bookCount(db: Database, userId: string): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(userBooks).where(eq(userBooks.userId, userId))
  return row?.count ?? 0
}

async function view(db: Database, user: User | null): Promise<AccountView> {
  if (!user) return { signedIn: false, email: null, books: 0 }
  return { signedIn: Boolean(user.email && user.passwordHash), email: user.email, books: await bookCount(db, user.id) }
}

function field(body: unknown, key: string): unknown {
  return body && typeof body === 'object' && key in body ? (body as Record<string, unknown>)[key] : undefined
}

export async function readAccount(c: Context, db: Database): Promise<AccountView> {
  return view(db, await currentUser(c, db))
}

/** Puts an email and password on the library this browser holds, so it can be opened from anywhere. */
export async function signUp(c: Context, db: Database, body: unknown): Promise<AccountView> {
  const user = await getUser(c, db)
  if (user.email && user.passwordHash) throw new HttpError('This library already has an account.', 400)
  limit(`signup:${user.id}`, 10, HOUR)
  const email = normalizeEmail(field(body, 'email'))
  if (!email) throw new HttpError('Enter a valid email address.', 400)
  const password = field(body, 'password')
  const problem = passwordProblem(password)
  if (problem) throw new HttpError(problem, 400)

  const [taken] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1)
  if (taken && taken.id !== user.id) throw new HttpError('An account already uses that email. Sign in instead.', 409)
  const passwordHash = await hashPassword(password as string)
  try {
    await db.update(users).set({ email, passwordHash }).where(eq(users.id, user.id))
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError('An account already uses that email. Sign in instead.', 409)
    throw error
  }
  await retireGuestToken(db, user.id)
  await startSession(c, db, user.id)
  return view(db, { ...user, email, passwordHash })
}

/** Opens an account's library in this browser. A guest library this browser held is left as it was. */
export async function signIn(c: Context, db: Database, body: unknown): Promise<AccountView> {
  const email = normalizeEmail(field(body, 'email'))
  const password = field(body, 'password')
  if (!email || typeof password !== 'string' || password.length === 0) throw new HttpError('Enter your email and password.', 400)
  limit(`signin:${email}`, 10, 15 * 60 * 1000)

  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1)
  const ok = await verifyPassword(password, user?.passwordHash ?? (await decoyHash()))
  if (!user || !user.passwordHash || !ok || user.dataDeletedAt) throw new HttpError('That email and password do not match an account.', 401)
  await startSession(c, db, user.id)
  return view(db, user)
}

export async function signOut(c: Context, db: Database): Promise<AccountView> {
  const user = await currentUser(c, db)
  // A guest library has no password to come back with, so signing out of it would lose it.
  if (user && !(user.email && user.passwordHash)) throw new HttpError('Save this library to an account before signing out, or it will be lost.', 400)
  await endSession(c, db)
  return { signedIn: false, email: null, books: 0 }
}

export async function changePassword(c: Context, db: Database, body: unknown): Promise<AccountView> {
  const user = await currentUser(c, db)
  if (!user || !user.passwordHash) throw new HttpError('Sign in first.', 401)
  limit(`password:${user.id}`, 10, HOUR)
  const current = field(body, 'currentPassword')
  if (typeof current !== 'string' || !(await verifyPassword(current, user.passwordHash))) {
    throw new HttpError('Your current password is not right.', 400)
  }
  const next = field(body, 'newPassword')
  const problem = passwordProblem(next)
  if (problem) throw new HttpError(problem, 400)
  await db.update(users).set({ passwordHash: await hashPassword(next as string) }).where(eq(users.id, user.id))
  return view(db, user)
}
