export type Point = { x: number; y: number }
// An area the line should stay out of, in the same percent units as the points.
export type Box = { left: number; right: number; top: number; bottom: number }
// The two control points of a cubic curve.
export type Bend = [Point, Point]

const STEPS = 40
// When no way is clear, how much further the line may be pulled from its usual curve to spare one step of crossing.
const WORTH = 5

const size = (shift: Point) => Math.hypot(shift.x, shift.y)

function grid(across: number, down: number, step: number): Point[] {
  const shifts: Point[] = []
  for (let x = -across; x <= across; x += step) for (let y = -down; y <= down; y += step) shifts.push({ x, y })
  return shifts.sort((a, b) => size(a) - size(b))
}

// Ways to move the usual curve, gentlest first: the whole bend together, then each end on its own, which lets
// the line turn twice to thread between labels.
const TOGETHER: Bend[] = grid(25, 30, 2.5).map((shift) => [shift, shift])
const APART: Bend[] = grid(30, 40, 10)
  .flatMap((first, _, all) => all.map((second): Bend => [first, second]))
  .sort((a, b) => size(a[0]) + size(a[1]) - size(b[0]) - size(b[1]))

// The control points for a curved line from start to end that stays out of the boxes, or where it can't, that
// crosses them briefly without a long detour. `bow` is the usual bend, positive down the map; it is kept whenever
// nothing is in its way.
export function bendAround(start: Point, end: Point, bow: number, boxes: Box[]): Bend {
  const peak = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 + bow }
  const toward = (from: Point) => ({ x: from.x + ((peak.x - from.x) * 2) / 3, y: from.y + ((peak.y - from.y) * 2) / 3 })
  const usual: Bend = [toward(start), toward(end)]
  let best = usual
  let least = Infinity
  for (const shifts of [TOGETHER, APART]) {
    for (const [first, second] of shifts) {
      const bend: Bend = [
        { x: usual[0].x + first.x, y: usual[0].y + first.y },
        { x: usual[1].x + second.x, y: usual[1].y + second.y },
      ]
      const pulled = (size(first) + size(second)) / 2
      // Counting can stop once this bend has lost, but never before one step, so only a clear way counts as clear.
      const covered = stepsInside(start, bend, end, boxes, Math.max(1, (least - pulled) / WORTH))
      if (covered === 0) return bend
      const cost = covered * WORTH + pulled
      if (cost < least) {
        best = bend
        least = cost
      }
    }
  }
  return best
}

// How many of the points along the curve fall inside a box, or off the map. Stops counting at `limit`.
export function stepsInside(start: Point, [one, two]: Bend, end: Point, boxes: Box[], limit = Infinity): number {
  let inside = 0
  for (let step = 0; step <= STEPS && inside < limit; step += 1) {
    const t = step / STEPS
    const u = 1 - t
    const x = u ** 3 * start.x + 3 * u * u * t * one.x + 3 * u * t * t * two.x + t ** 3 * end.x
    const y = u ** 3 * start.y + 3 * u * u * t * one.y + 3 * u * t * t * two.y + t ** 3 * end.y
    const off = x < 1 || x > 99 || y < 1 || y > 99
    if (off || boxes.some((box) => x > box.left && x < box.right && y > box.top && y < box.bottom)) inside += 1
  }
  return inside
}
