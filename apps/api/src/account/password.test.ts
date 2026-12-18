import { describe, expect, it } from 'vitest'
import { hashPassword, normalizeEmail, passwordProblem, verifyPassword } from './password'

describe('passwords', () => {
  it('verifies the password that was hashed and nothing else', async () => {
    const stored = await hashPassword('correct horse battery')
    expect(stored.startsWith('scrypt$')).toBe(true)
    expect(stored).not.toContain('correct horse')
    expect(await verifyPassword('correct horse battery', stored)).toBe(true)
    expect(await verifyPassword('correct horse batterY', stored)).toBe(false)
    expect(await verifyPassword('anything', null)).toBe(false)
    expect(await verifyPassword('anything', 'garbage')).toBe(false)
  })

  it('salts each hash', async () => {
    expect(await hashPassword('same password')).not.toBe(await hashPassword('same password'))
  })

  it('checks emails and password length', () => {
    expect(normalizeEmail('  Reader@Example.COM ')).toBe('reader@example.com')
    expect(normalizeEmail('not an email')).toBeNull()
    expect(normalizeEmail(42)).toBeNull()
    expect(passwordProblem('short')).toMatch(/at least 8/)
    expect(passwordProblem('long enough')).toBeNull()
  })
})
