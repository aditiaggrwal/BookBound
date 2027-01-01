import { describe, expect, it } from 'vitest'
import { withDeadline } from './deadline'

const after = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))

describe('withDeadline', () => {
  it('returns the work when it is done in time', async () => {
    expect(await withDeadline(after(1, 'done'), 500, 'late')).toBe('done')
  })

  it('carries on with the fallback when it is not', async () => {
    expect(await withDeadline(after(500, 'done'), 5, 'late')).toBe('late')
  })

  it('keeps the books that are done when another is slow', async () => {
    const outcomes = await Promise.all([withDeadline(after(1, 'tagged'), 50, 'late'), withDeadline(after(500, 'tagged'), 50, 'late')])
    expect(outcomes).toEqual(['tagged', 'late'])
  })

  it('passes a failure through', async () => {
    await expect(withDeadline(Promise.reject(new Error('no')), 50, null)).rejects.toThrow('no')
  })
})
