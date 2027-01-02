import { describe, expect, it } from 'vitest'
import { bendAround, stepsInside } from './curve'

const start = { x: 10, y: 80 }
const end = { x: 90, y: 20 }

describe('bendAround', () => {
  it('keeps the usual bend when nothing is in the way', () => {
    const [one, two] = bendAround(start, end, 10, [])
    // The same curve as a single control point at the peak, (50, 60).
    expect(one.x).toBeCloseTo(36.67, 1)
    expect(one.y).toBeCloseTo(66.67, 1)
    expect(two.x).toBeCloseTo(63.33, 1)
    expect(two.y).toBeCloseTo(46.67, 1)
  })

  it('bends away from a label the usual line would cross', () => {
    const label = { left: 42, right: 58, top: 50, bottom: 58 }
    expect(stepsInside(start, bendAround(start, end, 10, []), end, [label])).toBeGreaterThan(0)
    expect(stepsInside(start, bendAround(start, end, 10, [label]), end, [label])).toBe(0)
  })

  it('turns twice to pass between two labels', () => {
    const from = { x: 10, y: 50 }
    const to = { x: 90, y: 50 }
    const labels = [
      { left: 25, right: 35, top: 42, bottom: 99 },
      { left: 65, right: 75, top: 1, bottom: 58 },
    ]
    expect(stepsInside(from, bendAround(from, to, 10, labels), to, labels)).toBe(0)
  })

  it('crosses briefly, without a long detour, when every way is blocked', () => {
    const wall = { left: 48, right: 52, top: 0, bottom: 100 }
    const usual = bendAround(start, end, 10, [])
    const bend = bendAround(start, end, 10, [wall])
    const crossed = stepsInside(start, bend, end, [wall])
    expect(crossed).toBeGreaterThan(0)
    expect(crossed).toBeLessThanOrEqual(stepsInside(start, usual, end, [wall]))
    for (const at of [0, 1] as const) expect(Math.hypot(bend[at].x - usual[at].x, bend[at].y - usual[at].y)).toBeLessThan(20)
  })
})
