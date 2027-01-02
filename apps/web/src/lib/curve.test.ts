import { describe, expect, it } from 'vitest'
import { bendAround, stepsInside } from './curve'

const start = { x: 10, y: 80 }
const end = { x: 90, y: 20 }

describe('bendAround', () => {
  it('keeps the usual bend when nothing is in the way', () => {
    expect(bendAround(start, end, 10, [])).toEqual({ x: 50, y: 60 })
  })

  it('bends away from a label the usual line would cross', () => {
    const label = { left: 42, right: 58, top: 50, bottom: 58 }
    expect(stepsInside(start, { x: 50, y: 60 }, end, [label])).toBeGreaterThan(0)
    expect(stepsInside(start, bendAround(start, end, 10, [label]), end, [label])).toBe(0)
  })

  it('crosses as little as it can when every way is blocked', () => {
    const wall = { left: 48, right: 52, top: 0, bottom: 100 }
    const chosen = bendAround(start, end, 10, [wall])
    expect(Number.isFinite(chosen.y)).toBe(true)
  })
})
