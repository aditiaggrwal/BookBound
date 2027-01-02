export type Point = { x: number; y: number }
// An area the line should stay out of, in the same percent units as the points.
export type Box = { left: number; right: number; top: number; bottom: number }

const STEPS = 60
// How far the line's control point may be moved from its usual place, nearest first.
const SHIFTS: Point[] = []
for (let x = -35; x <= 35; x += 5) for (let y = -45; y <= 45; y += 5) SHIFTS.push({ x, y })
SHIFTS.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))

// The control point for a curved line from start to end that runs through as few boxes as it can. `bow` is the
// usual bend, positive down the map; it is kept whenever nothing is in its way.
export function bendAround(start: Point, end: Point, bow: number, boxes: Box[]): Point {
  const usual = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 + bow }
  let best = usual
  let fewest = Infinity
  for (const shift of SHIFTS) {
    const control = { x: usual.x + shift.x, y: usual.y + shift.y }
    const covered = stepsInside(start, control, end, boxes)
    if (covered < fewest) {
      best = control
      fewest = covered
    }
    if (covered === 0) break
  }
  return best
}

// How many of the points along the curve fall inside a box, or off the map.
export function stepsInside(start: Point, control: Point, end: Point, boxes: Box[]): number {
  let inside = 0
  for (let step = 0; step <= STEPS; step += 1) {
    const t = step / STEPS
    const x = (1 - t) ** 2 * start.x + 2 * t * (1 - t) * control.x + t ** 2 * end.x
    const y = (1 - t) ** 2 * start.y + 2 * t * (1 - t) * control.y + t ** 2 * end.y
    const off = x < 1 || x > 99 || y < 1 || y > 99
    if (off || boxes.some((box) => x > box.left && x < box.right && y > box.top && y < box.bottom)) inside += 1
  }
  return inside
}
