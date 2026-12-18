import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

// scrypt with a per-password salt. The cost settings are stored with each hash, so they can be raised later
// without breaking passwords saved under the old ones.
const COST = 2 ** 15
const BLOCK = 8
const PARALLEL = 1
const KEY_BYTES = 32
const MAX_MEMORY = 128 * COST * BLOCK * 2

export const MIN_PASSWORD = 8
export const MAX_PASSWORD = 200

function derive(password: string, salt: Buffer, cost: number, block: number, parallel: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_BYTES, { N: cost, r: block, p: parallel, maxmem: Math.max(MAX_MEMORY, 128 * cost * block * 2) }, (error, key) =>
      error ? reject(error) : resolve(key),
    )
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, COST, BLOCK, PARALLEL)
  return ['scrypt', COST, BLOCK, PARALLEL, salt.toString('base64'), key.toString('base64')].join('$')
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false
  const [scheme, cost, block, parallel, salt, key] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !key) return false
  const expected = Buffer.from(key, 'base64')
  const actual = await derive(password, Buffer.from(salt, 'base64'), Number(cost), Number(block), Number(parallel))
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

// A hash of a password nobody has, so a sign-in for an unknown email takes as long as one for a known email.
let decoy: Promise<string> | null = null
export function decoyHash(): Promise<string> {
  decoy ??= hashPassword(randomBytes(24).toString('base64'))
  return decoy
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  if (email.length > 254 || !EMAIL.test(email)) return null
  return email
}

export function passwordProblem(raw: unknown): string | null {
  if (typeof raw !== 'string') return 'Choose a password.'
  if (raw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters for your password.`
  if (raw.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters for your password.`
  return null
}
