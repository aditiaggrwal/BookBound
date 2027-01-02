// Draws the map's artwork: flat, two-tone isometric islands at night, each standing in its own shallows.
// Run `pnpm atlas:art` after a change here; it writes apps/web/public/atlas/*.svg.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../apps/web/public/atlas')

// ---------- basics ----------

const n = (value) => String(Math.round(value * 10) / 10)
const pts = (list) => list.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')
const poly = (list, fill, extra = '') => `<path d="M${pts(list)}Z" fill="${fill}"${extra ? ` ${extra}` : ''}/>`
const line = (list, stroke, width, extra = '') =>
  `<path d="M${pts(list)}" fill="none" stroke="${stroke}" stroke-width="${width}"${extra.includes('linecap') ? '' : ' stroke-linecap="round"'} stroke-linejoin="round"${extra ? ` ${extra}` : ''}/>`
const oval = (x, y, rx, ry, fill, extra = '') =>
  `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`
const dot = (x, y, r, fill, extra = '') => oval(x, y, r, r, fill, extra)
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`

function random(seed) {
  let state = seed >>> 0 || 1
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

// Ground is addressed the way it is seen: u runs right and v runs toward the viewer, from the island's middle.
const CX = 200
const CY = 232
const iso = (x, y, z = 0) => [CX + (x - y) * 0.866, CY + (x + y) * 0.5 - z]
// Distances over the ground are drawn in by this much, so houses and trees stand large on small islands, like toys.
const SNUG = 0.82
const ground = (u, v) => ({ x: (v + u / 1.732) * SNUG, y: (v - u / 1.732) * SNUG })
// Grass stands this far above the water.
const LAWN = 15
const at = (u, v, z = LAWN) => [CX + u * SNUG, CY + v * SNUG - z]

const C = {
  glow: '#ffd27a',
  lamp: '#ffe3a3',
  wood: ['#a87650', '#7d5439', '#c39064'],
  trunk: ['#8a5a44', '#5f3c33'],
  stone: ['#8f97a8', '#666f86', '#b3bac6'],
  pine: [
    ['#4f8a68', '#2f5f52'],
    ['#437a63', '#29544c'],
    ['#5f9870', '#3a6c57'],
  ],
}

const DEFS = `<defs>
<radialGradient id="g"><stop offset="0" stop-color="#ffd27a" stop-opacity=".62"/><stop offset=".45" stop-color="#ffb85c" stop-opacity=".2"/><stop offset="1" stop-color="#ffb85c" stop-opacity="0"/></radialGradient>
<radialGradient id="t"><stop offset="0" stop-color="#8ff0e0" stop-opacity=".6"/><stop offset="1" stop-color="#8ff0e0" stop-opacity="0"/></radialGradient>
<radialGradient id="w"><stop offset=".45" stop-color="#3fa3a8" stop-opacity=".62"/><stop offset=".74" stop-color="#2b7d92" stop-opacity=".3"/><stop offset="1" stop-color="#245f80" stop-opacity="0"/></radialGradient>
</defs>
<style>
.f{animation:f 6s ease-in-out infinite;transform-origin:200px 240px}
.f2{animation:f 6s ease-in-out -3s infinite;transform-origin:200px 240px}
.l{animation:l 5s ease-in-out infinite}
.s{animation:s 7s linear infinite}
.b{animation:b 5s ease-in-out infinite}
.r{animation:r 4s ease-in-out infinite}
@keyframes f{0%,100%{transform:scale(.99);opacity:.5}50%{transform:scale(1.025);opacity:.95}}
@keyframes l{0%,100%{opacity:1}40%{opacity:.72}60%{opacity:.95}}
@keyframes s{0%{transform:translate(0,6px);opacity:0}25%{opacity:.5}100%{transform:translate(9px,-24px);opacity:0}}
@keyframes b{0%,100%{transform:translateY(0)}50%{transform:translateY(2.5px)}}
@keyframes r{0%,100%{opacity:.35;transform:translateX(-1px)}50%{opacity:.75;transform:translateX(2px)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.s{opacity:.35}}
</style>`

const svg = (body, box = '38 56 324 324') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${DEFS}${body}</svg>\n`.replace(/\n(?=[.@<])/g, '')

const halo = (x, y, r, id = 'g', cls = 'l') => dot(x, y, r, `url(#${id})`, `class="${cls}"`)

// ---------- the island itself ----------

// A soft, slightly lumpy outline, in screen units around the island's middle.
function coast(seed, rx, ry, wobble = 0.07) {
  const next = random(seed)
  const waves = [2, 3, 5].map((k) => ({ k, a: (wobble * (0.6 + next() * 0.6)) / Math.sqrt(k - 1), p: next() * Math.PI * 2 }))
  return Array.from({ length: 72 }, (_, i) => {
    const angle = (i / 72) * Math.PI * 2
    const r = 1 + waves.reduce((sum, w) => sum + w.a * Math.sin(w.k * angle + w.p), 0)
    return [Math.cos(angle) * rx * r, Math.sin(angle) * ry * r]
  })
}

const grow = (shape, k, extra = 0) =>
  shape.map(([u, v]) => {
    const length = Math.hypot(u, v) || 1
    return [u * k + (u / length) * extra, v * k + (v / length) * extra * 0.6]
  })
const lift = (shape, z) => shape.map(([u, v]) => at(u, v, z))

// A smooth closed curve through every other point, so the shores have no corners.
function smooth(list) {
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const p = list.filter((_, i) => i % 2 === 0)
  const start = mid(p[p.length - 1], p[0])
  return `M${pts([start])}${p
    .map((q, i) => {
      const m = mid(q, p[(i + 1) % p.length])
      return `Q${n(q[0])} ${n(q[1])} ${n(m[0])} ${n(m[1])}`
    })
    .join('')}Z`
}

// The bank below an edge: three flat tones, lit from the left.
function bank(shape, top, bottom, tones) {
  const runs = []
  for (let i = 0; i < shape.length; i += 1) {
    const a = shape[i]
    const b = shape[(i + 1) % shape.length]
    if (b[0] >= a[0]) continue
    const slope = (b[1] - a[1]) / (a[0] - b[0])
    const tone = slope < -0.28 ? 0 : slope < 0.24 ? 1 : 2
    const last = runs[runs.length - 1]
    if (last && last.tone === tone) last.points.push(b)
    else runs.push({ tone, points: [a, b] })
  }
  return runs
    .map(({ tone, points }) =>
      poly([...lift(points, top), ...lift([...points].reverse(), bottom)], tones[tone], `stroke="${tones[tone]}" stroke-width=".8" stroke-linejoin="round"`),
    )
    .join('')
}

// Everything between the sea and the lawn: shallows, the drowned foot of the island, foam, wet sand, beach, bank.
function island({ seed, rx = 128, ry = 74, lawn, patch, earth, sand = ['#d3b489', '#a98a69'], wobble, lights = [] }) {
  const beach = coast(seed, rx + 17, ry + 12, wobble)
  const grass = coast(seed, rx, ry, wobble)
  const next = random(seed * 7)
  let out = oval(CX, CY + 14, rx * 1.36, ry * 1.46, 'url(#w)')
  out += path(smooth(lift(grow(beach, 1, 15), -13)), '#2a7285', 'opacity=".55"')
  out += path(smooth(lift(grow(beach, 1, 6), -8)), '#4aa6a6', 'opacity=".5"')
  const foam = (extra, z, width, cls, dash) =>
    `<path class="${cls}" d="${smooth(lift(grow(beach, 1, extra), z))}" fill="none" stroke="#d8f3ee" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="${dash}"/>`
  out += foam(21, -8, 1.6, 'f', '34 16 58 22 18 26')
  out += foam(11, -5, 2, 'f2', '70 12 40 18')
  // Lamplight lying on the water in front of the shore.
  for (const [u, width] of lights) {
    for (let i = 0; i < 4; i += 1) {
      const v = ry + 22 + i * 7
      const half = (width * (1 - i * 0.18)) / 2
      const shift = (next() - 0.5) * 7
      out += line([at(u - half + shift, v, 0), at(u + half + shift, v, 0)], C.glow, 2.4, `class="r" opacity=".5" style="animation-delay:-${n(i * 0.9)}s"`)
    }
  }
  out += path(smooth(lift(grow(beach, 1, 3.5), -2)), '#e9fbf5', 'opacity=".85"')
  out += path(smooth(lift(beach, 0)), sand[1])
  out += path(smooth(lift(grow(beach, 1, -3), 3)), sand[0])
  out += bank(grass, LAWN, 3, earth)
  out += path(smooth(lift(grass, LAWN)), lawn)
  out += path(smooth(lift(grow(coast(seed + 3, rx * 0.66, ry * 0.62, 0.12), 1), LAWN)), patch, 'opacity=".55"')
  for (let i = 0; i < 16; i += 1) {
    const angle = next() * Math.PI * 2
    const r = 0.3 + next() * 0.55
    const [x, y] = at(Math.cos(angle) * rx * r, Math.sin(angle) * ry * r)
    out += line([[x - 2.4, y - 3], [x, y], [x + 2.2, y - 3.4]], patch, 1.3)
  }
  return out
}

// ---------- solids ----------

function box(u, v, w, d, h, [left, right, top], z = LAWN) {
  const c = ground(u, v)
  const [x0, x1, y0, y1] = [c.x - w / 2, c.x + w / 2, c.y - d / 2, c.y + d / 2]
  return (
    poly([iso(x0, y1, z), iso(x1, y1, z), iso(x1, y1, z + h), iso(x0, y1, z + h)], left) +
    poly([iso(x1, y1, z), iso(x1, y0, z), iso(x1, y0, z + h), iso(x1, y1, z + h)], right) +
    poly([iso(x0, y0, z + h), iso(x1, y0, z + h), iso(x1, y1, z + h), iso(x0, y1, z + h)], top)
  )
}

const shade = (u, v, rx, ry = rx * 0.5) => oval(...at(u + rx * 0.2, v + 1), rx, ry, '#14302f', 'opacity=".34"')

// A gabled house. The long wall faces front-left and the gable faces front-right. Openings are [along, up, width, height].
function house(u, v, o) {
  const { w, d, h, rise, z = LAWN, wall, roof, trim = '#efe2cb', left = [], right = [], door, over = 5, attic = true, chimney, dark = false } = o
  const c = ground(u, v)
  const X1 = c.x + w / 2
  const Y1 = c.y + d / 2
  const X0 = c.x - w / 2
  const Y0 = c.y - d / 2
  const L = (along, up) => iso(X0 + along, Y1, z + up)
  const R = (along, up) => iso(X1, Y1 - along, z + up)
  const pane = (F, [a, b, pw, ph], side) => {
    const frame = poly([F(a - 1.6, b - 1.6), F(a + pw + 1.6, b - 1.6), F(a + pw + 1.6, b + ph + 1.6), F(a - 1.6, b + ph + 1.6)], trim)
    const lit = poly([F(a, b), F(a + pw, b), F(a + pw, b + ph), F(a, b + ph)], dark ? '#d8f0a0' : side === 'l' ? '#ffdc8f' : '#ffc766', 'class="l"')
    return frame + lit + line([F(a + pw / 2, b), F(a + pw / 2, b + ph)], trim, 1.1) + line([F(a, b + ph / 2), F(a + pw, b + ph / 2)], trim, 1.1)
  }
  let out = ''
  const [sx, sy] = iso(c.x, c.y, z)
  if (z === LAWN) out += oval(sx + 6, sy + 5, (w + d) * 0.55, (w + d) * 0.3, '#14302f', 'opacity=".34"')
  // Stone footing, walls, gable.
  out += poly([L(0, 0), L(w, 0), L(w, h), L(0, h)], wall[0])
  out += poly([R(0, 0), R(d, 0), R(d, h), R(d / 2, h + rise), R(0, h)], wall[1])
  out += poly([L(0, 0), L(w, 0), L(w, 3.5), L(0, 3.5)], C.stone[0]) + poly([R(0, 0), R(d, 0), R(d, 3.5), R(0, 3.5)], C.stone[1])
  for (const item of left) out += pane(L, item, 'l')
  for (const item of right) out += pane(R, item, 'r')
  if (attic) {
    const [x, y] = R(d / 2, h + rise * 0.34)
    out += oval(x, y, 4.6, 5.4, trim) + oval(x, y, 3.2, 4, '#ffc766', 'class="l"')
  }
  if (door) {
    const F = door.side === 'l' ? L : R
    const [a, dw, dh] = door.at
    const arch = (g, fill) => path(`M${pts([F(a - g, 0), F(a - g, dh * 0.68)])}Q${pts([F(a - g, dh + g * 1.6)])} ${pts([F(a + dw / 2, dh + g * 1.6)])}Q${pts([F(a + dw + g, dh + g * 1.6)])} ${pts([F(a + dw + g, dh * 0.68)])}L${pts([F(a + dw + g, 0)])}Z`, fill)
    out += arch(1.6, trim) + arch(0, door.color) + dot(...F(a + dw * 0.76, dh * 0.42), 0.9, C.glow)
  }
  // Roof: one broad slope toward us, and the thickness of its edge along the gable.
  const k = rise / (d / 2)
  const drop = over * k
  const eave = (x, lower = 0) => iso(x, Y1 + over, z + h - drop - lower)
  const ridge = (x, lower = 0) => iso(x, c.y, z + h + rise - lower)
  const far = (x, lower = 0) => iso(x, Y0 - over, z + h - drop - lower)
  const xa = X0 - over
  const xb = X1 + over
  const slope = [eave(xa), eave(xb), ridge(xb), ridge(xa)]
  out += poly([eave(xa, 3.5), eave(xb, 3.5), eave(xb), eave(xa)], roof[2])
  out += poly(slope, roof[0])
  const on = (x, t) => {
    const a = eave(x)
    const b = ridge(x)
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  }
  for (const t of [0.25, 0.5, 0.75]) {
    const steps = Math.round((xb - xa) / 7)
    const q = (xb - xa) / steps
    let d1 = `M${pts([on(xa, t)])}`
    for (let i = 0; i < steps; i += 1) d1 += `Q${pts([on(xa + (i + 0.5) * q, t - 0.11)])} ${pts([on(xa + (i + 1) * q, t)])}`
    out += `<path d="${d1}" fill="none" stroke="${roof[1]}" stroke-width="1.3" opacity=".7"/>`
  }
  out += poly([eave(xb, 3.5), eave(xb), ridge(xb), far(xb), far(xb, 3.5), ridge(xb, 4.5)], roof[2])
  out += line([ridge(xa), ridge(xb)], roof[3] ?? roof[0], 2.4)
  if (chimney) {
    const [along, height] = chimney
    const base = iso(X0 + along, c.y + d * 0.13, z + h + rise * 0.62)
    const [x, y] = base
    out += poly([[x - 5, y + 3], [x, y + 6], [x, y - height], [x - 5, y - height - 3]], '#a5796a') + poly([[x, y + 6], [x + 5, y + 3], [x + 5, y - height - 3], [x, y - height]], '#7c5650')
    out += poly([[x - 6.5, y - height - 3], [x, y - height + 1], [x + 6.5, y - height - 3], [x, y - height - 7]], '#c79a86')
    for (let i = 0; i < 3; i += 1) out += dot(x + 2 + i * 3, y - height - 11 - i * 8, 3.6 + i * 1.5, '#dfe6f2', `class="s" opacity=".4" style="animation-delay:-${n(i * 2.3)}s"`)
  }
  return out
}

// ---------- props (u, v is where they touch the ground) ----------

function pine(u, v, s = 1, tone = 0) {
  const [x, y] = at(u, v)
  const [light, dark] = C.pine[tone]
  let out = shade(u, v, 15 * s)
  out += poly([[x - 3 * s, y - 14 * s], [x, y - 14 * s], [x, y + 1.5], [x - 3 * s, y]], C.trunk[0]) + poly([[x, y - 14 * s], [x + 3 * s, y - 14 * s], [x + 3 * s, y], [x, y + 1.5]], C.trunk[1])
  for (const [base, half, height] of [[9, 17, 27], [24, 13.5, 24], [38, 9.5, 23]]) {
    const b = y - base * s
    const w = half * s
    const t = b - height * s
    out += path(`M${n(x)} ${n(t)}Q${n(x - w * 0.42)} ${n(b - height * s * 0.36)} ${n(x - w)} ${n(b - 1)}Q${n(x - w * 0.96)} ${n(b + 3 * s)} ${n(x - w * 0.62)} ${n(b + 2.4 * s)}Q${n(x - w * 0.3)} ${n(b + 6 * s)} ${n(x)} ${n(b + 5 * s)}Z`, light)
    out += path(`M${n(x)} ${n(t)}Q${n(x + w * 0.42)} ${n(b - height * s * 0.36)} ${n(x + w)} ${n(b - 1)}Q${n(x + w * 0.96)} ${n(b + 3 * s)} ${n(x + w * 0.62)} ${n(b + 2.4 * s)}Q${n(x + w * 0.3)} ${n(b + 6 * s)} ${n(x)} ${n(b + 5 * s)}Z`, dark)
  }
  return out
}

function puffTree(u, v, s, [light, mid, dark], petals) {
  const [x, y] = at(u, v)
  let out = shade(u, v, 17 * s)
  out += path(`M${n(x - 3 * s)} ${n(y)}Q${n(x - 1 * s)} ${n(y - 14 * s)} ${n(x - 6 * s)} ${n(y - 28 * s)}L${n(x + 6 * s)} ${n(y - 28 * s)}Q${n(x + 1.5 * s)} ${n(y - 14 * s)} ${n(x + 3.4 * s)} ${n(y)}Z`, C.trunk[0])
  for (const [dx, dy, r] of [[-11, -30, 11], [12, -30, 12], [0, -40, 16]]) out += dot(x + dx * s, y + dy * s, r * s, dark)
  for (const [dx, dy, r] of [[-12, -33, 9], [9, -34, 9.5], [-2, -43, 13.5]]) out += dot(x + dx * s, y + dy * s, r * s, mid)
  for (const [dx, dy, r] of [[-14, -36, 4.6], [-5, -48, 7], [7, -38, 4]]) out += dot(x + dx * s, y + dy * s, r * s, light)
  if (petals) for (const [dx, dy] of [[-16, 2], [-7, 6], [9, 4], [17, 0], [2, 9]]) out += oval(x + dx * s, y + dy * s, 1.8, 1.1, light)
  return out
}

function bush(u, v, s, [light, dark], berries) {
  const [x, y] = at(u, v)
  let out = dot(x - 6 * s, y - 3 * s, 6 * s, dark) + dot(x + 6 * s, y - 3 * s, 6 * s, dark) + dot(x, y - 6 * s, 7.5 * s, dark)
  out += dot(x - 6.5 * s, y - 4.4 * s, 4.6 * s, light) + dot(x - 1 * s, y - 7.6 * s, 5.6 * s, light)
  if (berries) for (const [dx, dy] of [[-7, -5], [-1, -9], [5, -4], [1, -3]]) out += dot(x + dx * s, y + dy * s, 1.5 * s, berries)
  return out
}

function rock(u, v, s, tones = C.stone, z = LAWN) {
  const [x, y] = at(u, v, z)
  const p = (dx, dy) => [x + dx * s, y + dy * s]
  return poly([p(-10, 0), p(-7, -8), p(-1, -6), p(1, 4)], tones[0]) + poly([p(1, 4), p(-1, -6), p(7, -7), p(10, -1)], tones[1]) + poly([p(-7, -8), p(0, -12), p(7, -7), p(-1, -6)], tones[2])
}

function flowers(u, v, colors, seed = 1, spread = 9) {
  const next = random(seed)
  return Array.from({ length: 7 }, (_, i) => {
    const [x, y] = at(u + (next() - 0.5) * spread * 2, v + (next() - 0.5) * spread)
    return line([[x, y], [x, y - 4]], '#77a77c', 1) + dot(x, y - 5, 1.9, colors[i % colors.length]) + dot(x, y - 5, 0.7, '#fff2c4')
  }).join('')
}

function lantern(u, v, height = 26) {
  const [x, y] = at(u, v)
  return (
    halo(x + 5, y - height + 5, 20) +
    oval(x + 4, y + 1, 12, 5, C.glow, 'opacity=".2"') +
    line([[x, y], [x, y - height], [x + 5, y - height]], '#5d4742', 1.9) +
    `<rect x="${n(x + 2.4)}" y="${n(y - height + 1.5)}" width="5.4" height="7.4" rx="1.8" fill="${C.lamp}"/>` +
    path(`M${n(x + 1.4)} ${n(y - height + 2.4)}h7.4l-2-3h-3.4Z`, '#5d4742')
  )
}

// A small pile of books left out on the grass; every island has one.
function books(u, v, z = LAWN) {
  const spines = [['#c9644f', '#94443b', '#e6dcc8'], ['#4f8a98', '#356573', '#e6dcc8'], ['#e0a94f', '#ab7b35', '#e6dcc8']]
  return spines.map((tone, i) => box(u + (i % 2) * 1.4 - 0.6, v, 12 - i, 9 - i * 0.6, 3.2, [tone[0], tone[1], i === 2 ? tone[0] : tone[1]], z + i * 3.2)).join('')
}

// Stepping stones along a curve.
function stones(list, fill = '#c5ab8a') {
  return list.map(([u, v], i) => oval(...at(u, v), 5.4 - (i % 2), 2.9 - (i % 2) * 0.5, fill)).join('')
}

function jetty(u, v, count, side = 1) {
  let out = ''
  for (let i = 0; i < count; i += 1) {
    const pu = u + side * i * 8.66
    const pv = v + i * 5
    if (i % 2 === 1 || i === count - 1) {
      for (const k of [-1, 1]) {
        const [x, y] = at(pu - side * k * 8, pv + k * 4.6, 6)
        out += line([[x, y], [x, y + 9]], '#5f4034', 2.6) + line([[x - 4, y + 10], [x + 4, y + 10]], '#d8f3ee', 1.2, 'opacity=".7"')
      }
    }
  }
  for (let i = 0; i < count; i += 1) out += box(u + side * i * 8.66, v + i * 5, side > 0 ? 8.6 : 21, side > 0 ? 21 : 8.6, 2.6, i % 2 ? C.wood : ['#9c6c49', '#744d35', '#b8855b'], 4)
  return out
}

function rowboat(u, v, flip = 1) {
  const [x, y] = at(u, v, 0)
  return `<g class="b"><g transform="translate(${n(x)} ${n(y)}) scale(${flip} 1)">${oval(0, 6, 22, 6, '#14405a', 'opacity=".6"')}${path('M-20 -4Q-16 8 0 8Q16 8 21 -6Q10 1 0 1Q-12 1 -20 -4Z', '#b5694c')}${path('M-20 -4Q-10 -8 2 -7Q14 -7 21 -6Q10 1 0 1Q-12 1 -20 -4Z', '#6c4034')}${line([[-7, -6], [-5, 0]], '#d29a6b', 3)}${line([[7, -6.6], [9, -1]], '#d29a6b', 3)}${line([[-17, 9], [17, 9]], '#d8f3ee', 1.3, 'opacity=".7"')}</g></g>`
}

function bench(u, v) {
  return box(u - 6, v - 3.5, 3, 9, 6, C.wood) + box(u + 6, v + 3.5, 3, 9, 6, C.wood) + box(u, v, 21, 10, 2.4, C.wood, LAWN + 6) + box(u + 4, v - 2.4, 21, 2, 9, C.wood, LAWN + 8)
}

function cat(u, v, z = LAWN) {
  const [x, y] = at(u, v, z)
  return `<g transform="translate(${n(x)} ${n(y)})">${path('M7 -1Q14 -2 12 -9', 'none', 'stroke="#d98a4a" stroke-width="2.4" stroke-linecap="round"')}${oval(1, -4, 7.5, 4.6, '#e09a58')}${dot(-6, -8, 4.3, '#eaa868')}${path('M-10 -9.5L-9.4 -14.4L-6.4 -11.8ZM-2.4 -9.5L-2.6 -14.4L-5.6 -11.8Z', '#eaa868')}${line([[-8.4, -8], [-7.2, -7.6]], '#5a3628', 0.9)}${line([[-4.8, -7.6], [-3.6, -8]], '#5a3628', 0.9)}${line([[1, -8.2], [1.6, -5.4]], '#c27840', 1.2)}${line([[4, -7.8], [4.6, -5]], '#c27840', 1.2)}</g>`
}

function fence(list) {
  const rail = (z) => line(list.map(([u, v]) => at(u, v, LAWN + z)), '#d9c3a0', 1.5)
  return rail(3) + rail(6.5) + list.map(([u, v]) => line([at(u, v), at(u, v, LAWN + 9)], '#efdcba', 2.3)).join('')
}

function mushroom(u, v, s, [cap, under, spot], lit) {
  const [x, y] = at(u, v)
  let out = lit ? halo(x, y - 16 * s, 26 * s, 't') : ''
  out += shade(u, v, 8 * s)
  out += path(`M${n(x - 3.4 * s)} ${n(y)}Q${n(x - 2 * s)} ${n(y - 9 * s)} ${n(x - 3 * s)} ${n(y - 17 * s)}h${n(6 * s)}Q${n(x + 2 * s)} ${n(y - 9 * s)} ${n(x + 3.8 * s)} ${n(y)}Z`, '#e9dfd2')
  out += oval(x, y - 16 * s, 12.5 * s, 4 * s, under)
  out += path(`M${n(x - 13 * s)} ${n(y - 16 * s)}Q${n(x - 11 * s)} ${n(y - 31 * s)} ${n(x)} ${n(y - 31 * s)}Q${n(x + 11 * s)} ${n(y - 31 * s)} ${n(x + 13 * s)} ${n(y - 16 * s)}Q${n(x)} ${n(y - 12 * s)} ${n(x - 13 * s)} ${n(y - 16 * s)}Z`, cap)
  for (const [dx, dy, r] of [[-6, -21, 2.3], [1, -26, 2.7], [7, -20, 1.8]]) out += oval(x + dx * s, y + dy * s, r * s, r * 0.8 * s, spot)
  return out
}

function bare(u, v, s, flip = 1) {
  const [x, y] = at(u, v)
  const limb = (list, w) => line(list.map(([dx, dy]) => [x + dx * s * flip, y + dy * s]), '#5b4a63', w * s)
  return shade(u, v, 11 * s) + limb([[0, 0], [-1, -16], [3, -30], [0, -46]], 4.6) + limb([[-1, -17], [-12, -28], [-13, -40]], 2.8) + limb([[-12, -28], [-20, -31]], 2) + limb([[3, -29], [14, -37], [15, -48]], 2.6) + limb([[14, -37], [22, -38]], 1.9) + limb([[1, -40], [-6, -50]], 1.8)
}

function pumpkin(u, v, s = 1) {
  const [x, y] = at(u, v)
  return halo(x, y - 5, 15 * s) + oval(x - 4 * s, y - 4 * s, 4.6 * s, 5 * s, '#d8793c') + oval(x + 4 * s, y - 4 * s, 4.6 * s, 5 * s, '#b85d30') + oval(x, y - 4 * s, 4.4 * s, 5.6 * s, '#ea9350') + line([[x, y - 9 * s], [x + 1.5, y - 12 * s]], '#6f8f5a', 1.8) + path(`M${n(x - 4.4 * s)} ${n(y - 5 * s)}l1.6 -2.2l1.6 2.2ZM${n(x + 1.2 * s)} ${n(y - 5 * s)}l1.6 -2.2l1.6 2.2ZM${n(x - 4 * s)} ${n(y - 3 * s)}q4 3.6 8 0Z`, '#ffe08a')
}

function palm(u, v, s, lean = 1) {
  const [x, y] = at(u, v)
  const tx = x + 13 * s * lean
  const ty = y - 50 * s
  let out = shade(u, v, 11 * s)
  out += `<path d="M${n(x)} ${n(y)}Q${n(x + 1 * lean)} ${n(y - 30 * s)} ${n(tx)} ${n(ty)}" fill="none" stroke="#a5765a" stroke-width="${n(5 * s)}" stroke-linecap="round"/>`
  out += `<path d="M${n(x + 1.3)} ${n(y)}Q${n(x + 1.3 + 1 * lean)} ${n(y - 30 * s)} ${n(tx + 1.3)} ${n(ty)}" fill="none" stroke="#7d5646" stroke-width="${n(2.4 * s)}" stroke-dasharray="3 3"/>`
  const frond = (dx, dy, bend, fill) => path(`M${n(tx)} ${n(ty)}Q${n(tx + dx * 0.5 * s)} ${n(ty + (dy - bend) * s)} ${n(tx + dx * s)} ${n(ty + dy * s)}Q${n(tx + dx * 0.45 * s)} ${n(ty + (dy - bend * 0.35) * s)} ${n(tx)} ${n(ty + 3 * s)}Z`, fill)
  out += frond(-22, 15, 24, '#35705c') + frond(24, 14, 24, '#2f6454') + frond(-27, 3, 20, '#4f9a72') + frond(27, 1, 20, '#3d8265') + frond(-13, -11, 9, '#62ad7f') + frond(14, -12, 9, '#4f9a72')
  return out + dot(tx - 2, ty + 3, 2.4 * s, '#8a5a3f') + dot(tx + 3, ty + 4, 2.4 * s, '#70462f')
}

function column(u, v, h, r = 6, whole = true) {
  const [x, y] = at(u, v)
  const t = y - h
  let out = shade(u, v, r * 1.9) + oval(x, y, r * 1.5, r * 0.8, '#8c8a90') + oval(x, y - 2.5, r * 1.5, r * 0.8, '#c9c2b6')
  out += path(`M${n(x - r)} ${n(y - 3)}L${n(x - r)} ${n(t)}H${n(x + 0.5)}V${n(y - 1)}Z`, '#d6cdbd') + path(`M${n(x + 0.5)} ${n(y - 1)}V${n(t)}H${n(x + r)}V${n(y - 3)}Z`, '#a39c9b')
  for (const dx of [-r * 0.5, r * 0.45]) out += line([[x + dx, y - 5], [x + dx, t + 4]], '#8c8a90', 0.9, 'opacity=".6"')
  out += whole
    ? oval(x, t + 2, r * 1.45, r * 0.75, '#a39c9b') + oval(x, t - 1.5, r * 1.45, r * 0.75, '#e6ddcc')
    : poly([[x - r, t + 1], [x - r * 0.4, t - 4], [x + r * 0.2, t], [x + r, t - 3], [x + r, t + 4], [x, t + 5]], '#e6ddcc')
  return out
}

function tent(u, v, s = 1) {
  const c = ground(u, v)
  const p = (x, y, z) => iso(c.x + x * s, c.y + y * s, LAWN + z * s)
  const front = [p(20, 17, 0), p(20, -17, 0), p(20, 0, 32)]
  let out = shade(u, v, 32 * s, 15 * s)
  const a = [p(-20, 17, 0), p(20, 17, 0), p(20, 0, 32), p(-20, 0, 32)]
  out += poly(a, '#e7c98f')
  for (const k of [-10, 10]) out += poly([p(k - 5, 17, 0), p(k + 5, 17, 0), p(k + 5, 0, 32), p(k - 5, 0, 32)], '#d9745a')
  out += poly(front, '#b98d5e') + poly([p(20, 9, 0), p(20, -9, 0), p(20, 0, 24)], C.glow, 'class="l"')
  return out + line([p(20, 0, 32), p(20, 0, 38)], '#7d5439', 1.8) + poly([p(20, 0, 38), [p(20, 0, 38)[0] + 9, p(20, 0, 38)[1] + 3], p(20, 0, 33)], '#58a3a0')
}

function campfire(u, v) {
  const [x, y] = at(u, v)
  return halo(x, y - 6, 34) + oval(x, y, 15, 7, C.glow, 'opacity=".25"') + [[-8, 0], [-4, 3.4], [3, 4], [8, 1]].map(([dx, dy]) => oval(x + dx, y + dy, 2.8, 2, '#8f97a8')).join('') + line([[x - 6, y + 1], [x + 6, y - 2]], '#7d5439', 2.8) + line([[x - 6, y - 2], [x + 6, y + 1]], '#5f3c33', 2.8) + path(`M${n(x - 5)} ${n(y - 2)}Q${n(x - 6)} ${n(y - 9)} ${n(x)} ${n(y - 17)}Q${n(x + 6)} ${n(y - 9)} ${n(x + 5)} ${n(y - 2)}Z`, '#f08a4a', 'class="l"') + path(`M${n(x - 2.6)} ${n(y - 2)}Q${n(x - 3)} ${n(y - 6)} ${n(x)} ${n(y - 11)}Q${n(x + 3)} ${n(y - 6)} ${n(x + 2.6)} ${n(y - 2)}Z`, '#ffe08a')
}

// Bulbs hung between two points, [u, v, height].
function bulbs(a, b, sag = 12, count = 7) {
  const p = at(a[0], a[1], LAWN + a[2])
  const q = at(b[0], b[1], LAWN + b[2])
  const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + sag * 2]
  let out = `<path d="M${pts([p])}Q${pts([m])} ${pts([q])}" fill="none" stroke="#5d4742" stroke-width="1"/>`
  for (let i = 1; i < count; i += 1) {
    const t = i / count
    const x = (1 - t) ** 2 * p[0] + 2 * t * (1 - t) * m[0] + t * t * q[0]
    const y = (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * m[1] + t * t * q[1]
    out += halo(x, y + 2, 8) + dot(x, y + 2, 1.9, i % 3 === 1 ? '#ffb3a0' : C.lamp, `class="l" style="animation-delay:-${n(i * 0.7)}s"`)
  }
  return out
}

// Farther things first. Each entry is [v, drawing].
const scene = (items) => items.sort((a, b) => a[0] - b[0]).map((item) => item[1]).join('')
const glowOnGround = (u, v, rx) => oval(...at(u, v), rx, rx * 0.5, 'url(#g)', 'class="l"')

// ---------- the nine lands ----------

const GREEN = { lawn: '#4a7d62', patch: '#5f9670', earth: ['#96684f', '#7c5343', '#5d3d38'] }

const lands = {
  // A cottage with its lamps on, a garden and a cat.
  home: () =>
    island({ seed: 12, ...GREEN, lights: [[-30, 34], [44, 26]] }) +
    jetty(82, 52, 5) +
    rowboat(150, 62) +
    glowOnGround(18, 34, 66) +
    stones([[30, 29], [36, 37], [46, 43], [58, 47], [71, 50]]) +
    scene([
      [-54, pine(-34, -54, 1.15, 1)],
      [-50, pine(40, -50, 1.3, 0)],
      [-40, pine(74, -36, 1, 1)],
      [-36, pine(-74, -34, 1.3, 2)],
      [-10, pine(-104, -8, 0.95, 0)],
      [-6, pine(104, -6, 0.9, 2)],
      [0, house(-6, -6, { w: 62, d: 46, h: 27, rise: 31, wall: ['#f0dcba', '#c8a98c'], roof: ['#c8684f', '#a04c40', '#7c3a36', '#dc8567'], left: [[9, 9, 12, 12], [41, 9, 12, 12]], right: [[28, 9, 11, 12]], door: { side: 'r', at: [7, 12, 20], color: '#4f8a87' }, chimney: [14, 20] })],
      [26, bush(-66, 24, 1, ['#6fa878', '#3f7460'], '#f3a6a0')],
      [34, flowers(-34, 40, ['#f6b7ae', '#ffe08a', '#e6dff5'], 4, 13)],
      [30, lantern(56, 28)],
      [46, fence([[-72, 38], [-56, 47], [-38, 54], [-20, 59]])],
      [44, cat(14, 48)],
      [20, books(84, 18)],
    ]),

  // Blossom trees around a little rose gazebo strung with lights.
  romance: () => {
    const pink = ['#ffd0d4', '#ee9fb1', '#b96f90']
    const [x, y] = at(0, -2)
    const post = (dx, dy) => line([[x + dx, y + dy], [x + dx, y + dy - 38]], '#f3e4d6', 3.4)
    const gazebo =
      shade(0, 2, 42, 20) + oval(x, y + 2, 38, 19, '#b08a86') + oval(x, y - 3, 38, 19, '#ecd6c8') +
      post(-20, -12) + post(20, -12) + halo(x, y - 22, 36) +
      // Two chairs and a small table with a book on it.
      oval(x, y - 9, 9, 4.6, '#c98d72') + line([[x, y - 8], [x, y]], '#8a5a44', 2.4) + path(`M${n(x - 5)} ${n(y - 10)}q2.5 -2 5 0q2.5 -2 5 0v-3q-2.5 -2 -5 0q-2.5 -2 -5 0Z`, '#fff6e2') +
      post(-34, -3) + post(34, -3) + post(-14, 12) + post(14, 12) +
      path(`M${n(x - 44)} ${n(y - 38)}Q${n(x - 24)} ${n(y - 52)} ${n(x)} ${n(y - 78)}L${n(x)} ${n(y - 18)}Q${n(x - 30)} ${n(y - 20)} ${n(x - 44)} ${n(y - 38)}Z`, '#d98a98') +
      path(`M${n(x + 44)} ${n(y - 38)}Q${n(x + 24)} ${n(y - 52)} ${n(x)} ${n(y - 78)}L${n(x)} ${n(y - 18)}Q${n(x + 30)} ${n(y - 20)} ${n(x + 44)} ${n(y - 38)}Z`, '#a85f7c') +
      path(`M${n(x - 18)} ${n(y - 21)}Q${n(x - 12)} ${n(y - 52)} ${n(x)} ${n(y - 78)}Q${n(x - 2)} ${n(y - 48)} ${n(x)} ${n(y - 18)}Z`, '#eba9b0') +
      path(`M${n(x)} ${n(y - 80)}q-7 -7 -3.4 -10.4q2.4 -1.6 3.4 1.4q1 -3 3.4 -1.4q3.6 3.4 -3.4 10.4Z`, '#ffd0d4')
    return (
      island({ seed: 31, lawn: '#527f6c', patch: '#6a9a7c', earth: ['#a06f62', '#845751', '#623f47'], lights: [[0, 46]] }) +
      glowOnGround(0, 30, 74) +
      stones([[0, 26], [-5, 35], [4, 43], [-2, 52], [6, 60]], '#e0c2ae') +
      scene([
        [-50, puffTree(-52, -44, 1.3, pink, true)],
        [-48, puffTree(54, -46, 1.35, ['#ffdcd2', '#f4b3a8', '#c27f86'], true)],
        [-52, pine(4, -58, 1.1, 1)],
        [0, gazebo],
        [-8, puffTree(-96, -6, 1.05, ['#ffe0d4', '#f4b3a8', '#c27f86'], true)],
        [4, puffTree(94, 6, 1.1, pink, true)],
        [30, bush(-54, 28, 1, ['#6fa878', '#3f7460'], '#ff9fb0')],
        [34, bush(52, 34, 1, ['#6fa878', '#3f7460'], '#ff9fb0')],
        [42, flowers(-26, 50, ['#ffb3c4', '#fff', '#ffcf9f'], 9, 12)],
        [46, books(32, 52)],
        [40, bulbs([-52, -30, 42], [-34, 0, 34], 7, 5) + bulbs([34, 0, 34], [54, -32, 42], 7, 5)],
      ])
    )
  },

  // A narrow, slightly secretive house in thick pines, with one window lit upstairs.
  mystery: () =>
    island({ seed: 47, lawn: '#3d6a62', patch: '#4d8071', earth: ['#7d6661', '#645053', '#493b47'], lights: [[20, 28]] }) +
    glowOnGround(22, 34, 52) +
    stones([[30, 28], [25, 36], [14, 42], [2, 47], [-6, 55], [-2, 64]], '#a9a6a3') +
    scene([
      [-58, pine(-18, -56, 1.5, 1)],
      [-52, pine(28, -56, 1.55, 1)],
      [-44, pine(-58, -42, 1.45, 0)],
      [-40, pine(66, -40, 1.45, 0)],
      [-16, pine(-92, -16, 1.3, 1)],
      [-14, pine(98, -14, 1.2, 1)],
      [2, house(4, -4, { w: 46, d: 42, h: 44, rise: 38, wall: ['#7f8fa6', '#5c6a86'], roof: ['#4c4f78', '#3a3b60', '#2c2c4c', '#6a6c98'], trim: '#dfd8cf', left: [[7, 27, 10, 11], [28, 27, 10, 11], [7, 7, 10, 12]], right: [[26, 7, 10, 12], [16, 28, 10, 11]], door: { side: 'r', at: [6, 11, 20], color: '#8a4a4f' }, chimney: [10, 22] })],
      [14, pine(-70, 16, 1.05, 0)],
      [18, pine(82, 20, 1, 2)],
      [36, lantern(48, 34)],
      [44, (() => {
        // A magnifying glass left on a case of letters.
        const [x, y] = at(-36, 42)
        return box(-36, 44, 18, 12, 7, C.wood) + dot(x + 1, y - 11, 5, '#bfe3e6', 'stroke="#e0b066" stroke-width="1.8" fill-opacity=".7"') + line([[x + 4.6, y - 7.4], [x + 9, y - 3]], '#e0b066', 2.4)
      })()],
      [48, bush(66, 38, 0.9, ['#5d9a80', '#35665c'])],
      [56, books(36, 54)],
    ]),

  // A crooked haunted house, a round little ghost and lit pumpkins.
  dread: () => {
    const [gx, gy] = at(-62, 30)
    const ghost = `<g class="b">${halo(gx, gy - 14, 24, 't')}${path(`M${n(gx - 9)} ${n(gy - 1)}V${n(gy - 15)}Q${n(gx - 9)} ${n(gy - 26)} ${n(gx)} ${n(gy - 26)}Q${n(gx + 9)} ${n(gy - 26)} ${n(gx + 9)} ${n(gy - 15)}V${n(gy - 1)}q-3 -4 -4.5 0q-2 3 -4.5 0q-2.500 -3 -4.5 0q-2 3 -4.5 0Z`, '#eef3fb')}${oval(gx - 3.4, gy - 16, 1.4, 2, '#3d3a5c')}${oval(gx + 3.4, gy - 16, 1.4, 2, '#3d3a5c')}${oval(gx - 5.6, gy - 12.4, 1.6, 1, '#f5b3bb')}${oval(gx + 5.6, gy - 12.4, 1.6, 1, '#f5b3bb')}${oval(gx, gy - 11.6, 1.3, 1.6, '#3d3a5c')}</g>`
    const grave = (u, v, s) => {
      const [x, y] = at(u, v)
      return path(`M${n(x - 5 * s)} ${n(y)}V${n(y - 10 * s)}Q${n(x - 5 * s)} ${n(y - 16 * s)} ${n(x)} ${n(y - 16 * s)}Q${n(x + 5 * s)} ${n(y - 16 * s)} ${n(x + 5 * s)} ${n(y - 10 * s)}V${n(y)}Z`, '#a3a3b8') + path(`M${n(x + 5 * s)} ${n(y)}V${n(y - 10 * s)}Q${n(x + 5 * s)} ${n(y - 15 * s)} ${n(x + 1)} ${n(y - 16 * s)}l3 -1.400Q${n(x + 8 * s)} ${n(y - 16 * s)} ${n(x + 8 * s)} ${n(y - 11 * s)}V${n(y - 1.5)}Z`, '#70708c') + line([[x - 2.4, y - 9 * s], [x + 2.4, y - 9 * s]], '#70708c', 1.1)
    }
    return (
      island({ seed: 58, lawn: '#4f5a75', patch: '#65708a', earth: ['#6b5670', '#55445f', '#3e334c'], sand: ['#a396a0', '#7c7184'], lights: [[14, 30], [-58, 14]] }) +
      glowOnGround(22, 36, 56) +
      stones([[34, 30], [30, 39], [18, 45], [8, 54], [12, 63]], '#8d8a9f') +
      scene([
        [-50, bare(-40, -46, 1.3, 1)],
        [-46, bare(58, -42, 1.45, -1)],
        [-14, bare(-92, -10, 1.05, -1)],
        [0, house(0, -8, { w: 54, d: 44, h: 34, rise: 42, wall: ['#85789c', '#61567c'], roof: ['#565079', '#413c62', '#302c4d', '#766f9c'], trim: '#cfc6dc', left: [[8, 12, 11, 15], [34, 12, 11, 15]], right: [[26, 10, 11, 15]], door: { side: 'r', at: [6, 12, 22], color: '#8f4450' }, chimney: [12, 16] })],
        [6, bare(100, 4, 0.95, 1)],
        [26, grave(-96, 18, 0.9) + grave(-84, 30, 1)],
        [31, ghost],
        [34, pumpkin(58, 34, 1.15)],
        [44, pumpkin(44, 47, 0.85)],
        [46, grave(74, 34, 0.9)],
        [56, books(-26, 52)],
      ])
    )
  },

  // A small observatory among glowing mushrooms.
  wonder: () => {
    const [x, y] = at(4, 2)
    const dome =
      shade(4, 6, 44, 20) +
      path(`M${n(x - 32)} ${n(y)}V${n(y - 38)}H${n(x)}V${n(y + 16)}Q${n(x - 30)} ${n(y + 15)} ${n(x - 32)} ${n(y)}Z`, '#e4d8cf') +
      path(`M${n(x + 32)} ${n(y)}V${n(y - 38)}H${n(x)}V${n(y + 16)}Q${n(x + 30)} ${n(y + 15)} ${n(x + 32)} ${n(y)}Z`, '#a99db4') +
      path(`M${n(x - 32)} ${n(y)}Q${n(x - 30)} ${n(y + 15)} ${n(x)} ${n(y + 16)}V${n(y + 11)}Q${n(x - 30)} ${n(y + 10)} ${n(x - 32)} ${n(y - 5)}Z`, C.stone[0]) +
      path(`M${n(x + 32)} ${n(y)}Q${n(x + 30)} ${n(y + 15)} ${n(x)} ${n(y + 16)}V${n(y + 11)}Q${n(x + 30)} ${n(y + 10)} ${n(x + 32)} ${n(y - 5)}Z`, C.stone[1]) +
      path(`M${n(x - 35)} ${n(y - 38)}A35 37 0 0 1 ${n(x + 35)} ${n(y - 38)}Q${n(x + 33)} ${n(y - 23)} ${n(x)} ${n(y - 22)}Q${n(x - 33)} ${n(y - 23)} ${n(x - 35)} ${n(y - 38)}Z`, '#4f9a9c') +
      path(`M${n(x)} ${n(y - 75)}A35 37 0 0 1 ${n(x + 35)} ${n(y - 38)}Q${n(x + 33)} ${n(y - 23)} ${n(x)} ${n(y - 22)}Q${n(x + 8)} ${n(y - 48)} ${n(x)} ${n(y - 75)}Z`, '#37717f') +
      // The open slit, and the telescope looking out of it.
      path(`M${n(x - 5)} ${n(y - 74.6)}Q${n(x + 7)} ${n(y - 78)} ${n(x + 9)} ${n(y - 73)}Q${n(x + 19)} ${n(y - 58)} ${n(x + 17)} ${n(y - 36)}L${n(x + 3)} ${n(y - 34)}Q${n(x + 5)} ${n(y - 58)} ${n(x - 5)} ${n(y - 74.6)}Z`, '#ffcf7d', 'class="l"') +
      line([[x + 9, y - 48], [x + 36, y - 74]], '#d9c9a8', 8, 'stroke-linecap="butt"') + line([[x + 11, y - 45], [x + 38, y - 71]], '#a58d72', 3, 'stroke-linecap="butt"') + line([[x + 32, y - 76], [x + 39, y - 69]], '#8b6f5c', 4) +
      oval(x - 18, y - 12, 6, 8, '#f3ead9') + oval(x - 18, y - 12, 4.3, 6.2, '#ffdc8f', 'class="l"') +
      path(`M${n(x + 9)} ${n(y + 15.400)}V${n(y - 7)}Q${n(x + 15)} ${n(y - 15)} ${n(x + 21)} ${n(y - 9)}V${n(y + 12)}Z`, '#5b4a7a') + dot(x + 18, y + 3, 1, C.glow)
    const star = (sx, sy, r, delay) => path(`M${n(sx)} ${n(sy - r)}Q${n(sx + r * 0.2)} ${n(sy - r * 0.2)} ${n(sx + r)} ${n(sy)}Q${n(sx + r * 0.2)} ${n(sy + r * 0.2)} ${n(sx)} ${n(sy + r)}Q${n(sx - r * 0.2)} ${n(sy + r * 0.2)} ${n(sx - r)} ${n(sy)}Q${n(sx - r * 0.2)} ${n(sy - r * 0.2)} ${n(sx)} ${n(sy - r)}Z`, '#ffe9b0', `class="r" style="animation-delay:-${delay}s"`)
    return (
      island({ seed: 64, lawn: '#3f7a74', patch: '#549a8a', earth: ['#7d6a86', '#62536f', '#483e58'], lights: [[10, 32]] }) +
      glowOnGround(18, 36, 50) +
      stones([[20, 30], [14, 39], [22, 47], [16, 56]], '#b9b3c4') +
      scene([
        [-50, pine(-36, -52, 1.35, 0)],
        [-48, pine(50, -46, 1.2, 1)],
        [-30, mushroom(-72, -24, 1.7, ['#9a78c8', '#c9b4e6', '#e9dcfa'], true)],
        [-20, pine(90, -20, 1.15, 0)],
        [2, dome],
        [4, mushroom(-98, 8, 0.95, ['#6fb9c9', '#b9e6e6', '#e6fbfa'], true)],
        [24, mushroom(72, 22, 1.25, ['#e58a8a', '#f3c4bb', '#fff0e4'], false)],
        [32, mushroom(88, 30, 0.7, ['#e58a8a', '#f3c4bb', '#fff0e4'], false)],
        [34, mushroom(-52, 36, 0.85, ['#6fb9c9', '#b9e6e6', '#e6fbfa'], true)],
        [48, flowers(-22, 50, ['#b9e6e6', '#e9dcfa', '#ffe9b0'], 5, 12)],
        [50, books(50, 48)],
      ]) +
      star(98, 118, 6, 1) + star(292, 96, 5, 2.4) + star(322, 142, 4, 3.3) + star(150, 92, 4, 0.5)
    )
  },

  // Ivy on a broken colonnade, with a lit brazier in the middle.
  history: () => {
    const ivy = (u, v, z, seed) => {
      const next = random(seed)
      return Array.from({ length: 9 }, () => {
        const [x, y] = at(u + (next() - 0.5) * 20, v, z - next() * 22)
        return oval(x, y, 3.6, 2.8, next() > 0.5 ? '#6fa878' : '#43795f')
      }).join('')
    }
    const arch = () => {
      const c = ground(-6, -22)
      const F = (a, z) => iso(c.x + a, c.y, LAWN + z)
      const T = (a, z) => iso(c.x + a, c.y - 13, LAWN + z)
      const face = (fill, a, b, r) => path(`M${pts([F(a, 0), F(a, 72), F(b, 72), F(b, 0), F(b - 14, 0), F(b - 14, 32)])}Q${pts([F(b - 14, 32 + r)])} ${pts([F((a + b) / 2, 34 + r)])}Q${pts([F(a + 14, 32 + r)])} ${pts([F(a + 14, 32)])}L${pts([F(a + 14, 0)])}Z`, fill)
      let out = oval(...at(0, -14), 52, 22, '#14302f', 'opacity=".34"')
      out += poly([F(36, 0), T(36, 0), T(36, 72), F(36, 72)], '#8b868f') + poly([F(-36, 72), F(36, 72), T(36, 72), T(-36, 72)], '#ece3d2')
      out += poly([F(-22, 0), T(-22, 0), T(-22, 50), F(-22, 40)], '#77737f') + face('#cfc6b6', -36, 36, 20)
      for (const [a, z] of [[-34, 20], [-32, 44], [24, 16], [25, 48], [-8, 64], [10, 62]]) out += line([F(a, z), F(a + 8, z)], '#a39c9b', 1.3)
      out += poly([F(-40, 72), F(40, 72), F(40, 78), F(-40, 78)], '#ded5c4') + poly([F(40, 72), T(40, 72), T(40, 78), F(40, 78)], '#8b868f') + poly([F(-40, 78), F(40, 78), T(40, 78), T(-40, 78)], '#f3ebdb')
      return out
    }
    const [bx, by] = at(6, 20)
    const brazier = halo(bx, by - 18, 44) + oval(bx, by + 1, 13, 6.5, '#8c8a90') + oval(bx, by - 2, 13, 6.5, '#d6cdbd') + line([[bx, by - 3], [bx, by - 12]], '#a39c9b', 6, 'stroke-linecap="butt"') + path(`M${n(bx - 11)} ${n(by - 17)}Q${n(bx)} ${n(by - 5)} ${n(bx + 11)} ${n(by - 17)}Z`, '#8b6f5c') + path(`M${n(bx - 7)} ${n(by - 17)}Q${n(bx - 7)} ${n(by - 25)} ${n(bx)} ${n(by - 34)}Q${n(bx + 7)} ${n(by - 25)} ${n(bx + 7)} ${n(by - 17)}Z`, '#f08a4a', 'class="l"') + path(`M${n(bx - 3.500)} ${n(by - 17)}Q${n(bx - 3.500)} ${n(by - 21)} ${n(bx)} ${n(by - 27)}Q${n(bx + 3.500)} ${n(by - 21)} ${n(bx + 3.500)} ${n(by - 17)}Z`, '#ffe08a')
    return (
      island({ seed: 71, lawn: '#5a7d5e', patch: '#73966c', earth: ['#9a8272', '#7e6a63', '#5f5055'], lights: [[6, 36]] }) +
      glowOnGround(6, 24, 70) +
      scene([
        [-52, pine(58, -50, 1.35, 2)],
        [-50, pine(-62, -46, 1.35, 1)],
        [-22, arch() + ivy(-38, -40, 62, 3) + ivy(18, -14, 74, 8)],
        [-20, column(74, -20, 62)],
        [-10, column(-86, -12, 54)],
        [6, column(-58, 12, 30, 6, false)],
        [8, column(86, 12, 24, 6, false)],
        [22, brazier],
        [30, rock(-90, 22, 0.9, ['#d6cdbd', '#a39c9b', '#e6ddcc'])],
        [36, (() => {
          // A fallen column lying in the grass.
          const [x, y] = at(56, 38)
          return oval(x + 2, y + 4, 24, 7, '#14302f', 'opacity=".34"') + line([[x - 15, y - 6], [x + 13, y + 2]], '#b9b1ab', 12, 'stroke-linecap="butt"') + line([[x - 13, y - 9], [x + 15, y - 1]], '#ded5c4', 5, 'stroke-linecap="butt"') + oval(x - 15, y - 6, 4, 6.4, '#8b868f', `transform="rotate(16 ${n(x - 15)} ${n(y - 6)})"`)
        })()],
        [44, bush(-44, 42, 0.95, ['#7cae78', '#4b7c60'])],
        [50, flowers(-10, 52, ['#ffe08a', '#f3e6d0', '#f0a88c'], 6, 12)],
        [54, books(24, 52)],
      ])
    )
  },

  // A lighthouse on its rock, with the keeper's hut and a slow beam.
  isolation: () => {
    const [x, y] = at(14, -6, LAWN + 12)
    const ring = (z, r) => r * (1 - z / 260)
    const band = (z0, z1, l, r) => {
      const a = ring(z0, 21)
      const b = ring(z1, 21)
      const low = y - z0
      const high = y - z1
      return path(`M${n(x - a)} ${n(low)}L${n(x - b)} ${n(high)}Q${n(x - b * 0.5)} ${n(high + b * 0.45)} ${n(x)} ${n(high + b * 0.47)}V${n(low + a * 0.47)}Q${n(x - a * 0.5)} ${n(low + a * 0.45)} ${n(x - a)} ${n(low)}Z`, l) + path(`M${n(x + a)} ${n(low)}L${n(x + b)} ${n(high)}Q${n(x + b * 0.5)} ${n(high + b * 0.45)} ${n(x)} ${n(high + b * 0.47)}V${n(low + a * 0.47)}Q${n(x + a * 0.5)} ${n(low + a * 0.45)} ${n(x + a)} ${n(low)}Z`, r)
    }
    const top = y - 104
    const tower =
      band(0, 26, '#f1e6d4', '#b3a8b0') + band(26, 52, '#d0695a', '#964650') + band(52, 78, '#f1e6d4', '#b3a8b0') + band(78, 102, '#d0695a', '#964650') +
      oval(x - 9, y - 38, 3.4, 4.8, '#ffdc8f', 'class="l"') + oval(x - 8, y - 88, 3, 4.2, '#ffdc8f', 'class="l"') +
      path(`M${n(x + 4)} ${n(y + 9)}V${n(y - 8)}Q${n(x + 9)} ${n(y - 14)} ${n(x + 14)} ${n(y - 9)}V${n(y + 6)}Z`, '#4f6f8a') +
      oval(x, top + 5, 19, 8.5, '#3d4562') + oval(x, top + 2, 19, 8.5, '#67708f') +
      `<rect x="${n(x - 9)}" y="${n(top - 19)}" width="18" height="22" rx="3" fill="${C.lamp}"/>` + line([[x - 4, top - 18], [x - 4, top + 2]], '#3d4562', 1.3) + line([[x + 4, top - 18], [x + 4, top + 2]], '#3d4562', 1.3) +
      path(`M${n(x - 13)} ${n(top - 17)}Q${n(x - 9)} ${n(top - 29)} ${n(x)} ${n(top - 33)}V${n(top - 13)}Q${n(x - 9)} ${n(top - 13)} ${n(x - 13)} ${n(top - 17)}Z`, '#d0695a') + path(`M${n(x + 13)} ${n(top - 17)}Q${n(x + 9)} ${n(top - 29)} ${n(x)} ${n(top - 33)}V${n(top - 13)}Q${n(x + 9)} ${n(top - 13)} ${n(x + 13)} ${n(top - 17)}Z`, '#964650') + dot(x, top - 34, 2.4, C.lamp) +
      halo(x, top - 8, 32)
    const beam = `<linearGradient id="k"><stop offset="0" stop-color="#ffe3a3" stop-opacity=".6"/><stop offset="1" stop-color="#ffe3a3" stop-opacity="0"/></linearGradient>` + path(`M${n(x)} ${n(top - 11)}L${n(x + 138)} ${n(top - 30)}V${n(top + 28)}L${n(x)} ${n(top - 5)}Z`, 'url(#k)', 'class="l"')
    const crag = ['#8d93a6', '#6c7389', '#a9afbf']
    const knoll = (u, v, rx, ry, z, h) => {
      const shape = coast(91, rx, ry, 0.09).map(([a, b]) => [a + u, b + v])
      return bank(shape, z + h, z, ['#8d93a6', '#747b91', '#585f77']) + path(smooth(lift(shape, z + h)), '#a5b0ae')
    }
    return (
      island({ seed: 83, rx: 108, ry: 64, lawn: '#55806f', patch: '#6f9a80', earth: ['#8d93a6', '#6c7389', '#50576e'], sand: ['#b9ae9f', '#8d857f'], lights: [[14, 30], [-46, 18]] }) +
      rock(-128, 18, 1.1, crag, -6) + rock(124, 30, 0.9, crag, -6) + rock(112, 48, 0.6, crag, -6) +
      beam +
      scene([
        [-46, pine(-40, -42, 1.1, 1)],
        [-30, pine(-72, -24, 0.95, 0)],
        [-7, knoll(14, -6, 44, 25, LAWN, 12)],
        [-6, tower],
        [18, house(-46, 12, { w: 32, d: 26, h: 15, rise: 18, wall: ['#f1e6d4', '#bcaeac'], roof: ['#5f7f9a', '#466480', '#344c66', '#7f9db5'], left: [[10, 5, 9, 7]], door: { side: 'r', at: [8, 8, 12], color: '#d0695a' }, attic: false, over: 4, chimney: [8, 9] })],
        [20, stones([[18, 24], [6, 31], [-8, 36], [-18, 34]], '#c2bdb4')],
        [30, rock(70, 26, 1, crag)],
        [34, rock(56, 36, 0.65, crag)],
        [44, flowers(14, 46, ['#e6dff5', '#fff', '#ffe08a'], 8, 11)],
        [42, books(-40, 44)],
      ])
    )
  },

  // A willow over a still pond that holds the moon.
  longing: () => {
    const [x, y] = at(-34, -20)
    const strand = (dx, top, length, tone) => `<path d="M${n(x + dx)} ${n(y - top)}q${n(dx * 0.12)} ${n(length * 0.5)} ${n(dx * 0.05)} ${n(length)}" fill="none" stroke="${tone}" stroke-width="5" stroke-linecap="round"/>`
    const willow =
      shade(-34, -18, 46, 19) +
      path(`M${n(x - 7)} ${n(y)}Q${n(x - 2)} ${n(y - 28)} ${n(x - 12)} ${n(y - 62)}H${n(x + 12)}Q${n(x + 2)} ${n(y - 28)} ${n(x + 8)} ${n(y)}Z`, C.trunk[0]) +
      [-46, -34, -22, 24, 36, 48].map((dx, i) => strand(dx, 66, 46 + (i % 3) * 7, '#3a6f66')).join('') +
      dot(x - 26, y - 70, 24, '#3a6f66') + dot(x + 27, y - 70, 25, '#346459') + dot(x, y - 86, 30, '#3f776b') +
      dot(x - 28, y - 75, 19, '#579680') + dot(x + 20, y - 77, 18, '#4d8a76') + dot(x - 5, y - 92, 24, '#68a78b') + dot(x - 14, y - 100, 11, '#86bf9d') +
      [-52, -44, -35, -26, -17, 17, 26, 35, 44, 52].map((dx, i) => strand(dx, 70 - Math.abs(dx) * 0.1, 40 + ((i * 7) % 4) * 6, i % 2 ? '#579680' : '#68a78b')).join('')
    const [px, py] = at(40, 18)
    const pond = oval(px, py + 1, 42, 21, '#35574f') + oval(px, py + 3, 39, 18.500, '#2f7186') + oval(px - 2, py + 5, 31, 13.5, '#438fa0') + oval(px + 4, py + 4, 11, 6, '#fff0c4') + oval(px + 7.500, py + 2.800, 8.500, 4.600, '#438fa0') + line([[px - 9, py + 13], [px + 12, py + 13]], '#fff0c4', 1.6, 'class="r"') + oval(px - 22, py + 2, 6, 3, '#7cb98a') + oval(px - 14, py + 9, 5, 2.500, '#66a67c') + dot(px - 22, py, 2.4, '#f6b7c8') + [[30, -8], [34, -4], [-34, -7]].map(([a, b]) => line([[px + a, py + b], [px + a + 1, py + b - 15]], '#77a77c', 1.5) + line([[px + a + 1, py + b - 15], [px + a + 1, py + b - 10]], '#8a5a44', 3)).join('')
    return (
      island({ seed: 97, lawn: '#47756f', patch: '#5b8e82', earth: ['#7f6a74', '#665462', '#4b3f50'], lights: [[-60, 22], [60, 16]] }) +
      jetty(-76, 46, 4, -1) +
      rowboat(-142, 52, -1) +
      pond +
      scene([
        [-50, pine(48, -50, 1.3, 1)],
        [-42, pine(80, -36, 1.05, 0)],
        [-18, willow],
        [2, pine(108, 2, 0.85, 1)],
        [24, bench(-34, 20)],
        [28, lantern(-70, 24, 30)],
        [30, glowOnGround(-62, 28, 34)],
        [44, flowers(-22, 46, ['#c9d6f5', '#e6dff5', '#fff'], 3, 13)],
        [52, books(8, 52)],
      ])
    )
  },

  // A striped tent and a campfire under palms and string lights.
  summer: () => {
    const [px, py] = at(-76, 28)
    const parasol =
      shade(-76, 30, 20, 9) + line([[px, py], [px + 4, py - 40]], '#efdcba', 2.400) +
      path(`M${n(px - 22)} ${n(py - 27)}Q${n(px - 16)} ${n(py - 48)} ${n(px + 5)} ${n(py - 48)}Q${n(px + 25)} ${n(py - 46)} ${n(px + 29)} ${n(py - 26)}Q${n(px + 21)} ${n(py - 31)} ${n(px + 15)} ${n(py - 24)}Q${n(px + 7)} ${n(py - 30)} ${n(px - 2)} ${n(py - 24)}Q${n(px - 10)} ${n(py - 31)} ${n(px - 22)} ${n(py - 27)}Z`, '#f3e2c0') +
      path(`M${n(px + 5)} ${n(py - 48)}Q${n(px - 5)} ${n(py - 40)} ${n(px - 2)} ${n(py - 24)}Q${n(px + 7)} ${n(py - 30)} ${n(px + 15)} ${n(py - 24)}Q${n(px + 16)} ${n(py - 40)} ${n(px + 5)} ${n(py - 48)}Z`, '#58a3a0') +
      poly([at(-66, 40), at(-46, 51), at(-58, 58), at(-78, 47)], '#d9745a') + poly([at(-61, 42.800), at(-55, 46), at(-67, 53), at(-73, 49.800)], '#f3e2c0')
    return (
      island({ seed: 22, lawn: '#5f8f66', patch: '#7aab74', earth: ['#b48a62', '#96704f', '#705045'], sand: ['#e3c595', '#b5956e'], lights: [[24, 40]] }) +
      glowOnGround(24, 36, 72) +
      scene([
        [-46, palm(-46, -44, 1.35, -1)],
        [-50, palm(44, -48, 1.45, 1)],
        [-54, pine(0, -58, 1.05, 2)],
        [-14, palm(94, -12, 1.1, 1)],
        [-12, palm(-98, -8, 1.05, -1)],
        [-6, tent(-10, -8, 1.15)],
        [-4, bulbs([-58, -44, 58], [56, -48, 62], 13, 10)],
        [32, parasol],
        [36, campfire(36, 34)],
        [30, line([at(56, 18, LAWN + 4), at(76, 30, LAWN + 4)], '#8a5a44', 8) + dot(...at(76, 30, LAWN + 4), 4, '#c39064')],
        [26, (() => {
          const [x, y] = at(88, 22)
          return `<g transform="rotate(12 ${n(x)} ${n(y)})">${oval(x, y - 20, 6.5, 22, '#f0a07c')}${oval(x - 1.500, y - 20, 4, 19, '#ffd9a8')}${line([[x - 1, y - 38], [x - 1, y - 2]], '#d9745a', 1.400)}</g>`
        })()],
        [52, books(2, 54)],
      ])
    )
  },
}

// ---------- the Unknown ----------

// A flat cartoon cloud: round crowns on a level base, pale on the moonlit side.
function cloud(x, y, s, [light, mid, dark]) {
  const puff = (list, fill, dy = 0) => list.map(([dx, dyy, r]) => dot(x + dx * s, y + (dyy + dy) * s, r * s, fill)).join('')
  const shape = [[-34, -8, 13], [-17, -18, 18], [6, -23, 21], [28, -12, 16], [42, -6, 9]]
  const base = (fill, h) => `<rect x="${n(x - 47 * s)}" y="${n(y - 14 * s)}" width="${n(98 * s)}" height="${n(h * s)}" rx="${n((h / 2) * s)}" fill="${fill}"/>`
  return puff(shape, dark, 4) + base(dark, 21) + puff(shape, mid) + base(mid, 16) + puff([[-20, -22, 12], [3, -28, 14], [-35, -10, 8]], light)
}

const fog = () => {
  const shape = coast(40, 92, 52)
  const tone = [['#8d9bc0', '#6b7aa3', '#4b5a84'], ['#7d8cb4', '#5d6c97', '#425079']]
  const dark = (u, v, s) => pine(u, v, s, 0).replaceAll(C.pine[0][0], '#40517a').replaceAll(C.pine[0][1], '#33426a').replaceAll(C.trunk[0], '#33426a').replaceAll(C.trunk[1], '#2b385c')
  const drift = (body, delay) => `<g class="d" style="animation-delay:-${delay}s">${body}</g>`
  return (
    `<style>.d{animation:d 16s ease-in-out infinite}@keyframes d{0%,100%{transform:translateX(-7px)}50%{transform:translateX(8px)}}</style>` +
    oval(CX, CY + 22, 176, 92, 'url(#w)', 'opacity=".55"') +
    path(smooth(lift(grow(shape, 1, 10), -2)), '#8fb4c9', 'opacity=".5"') +
    bank(shape, 15, 0, ['#45557e', '#3b4a72', '#313e63']) + path(smooth(lift(shape, 15)), '#4b5d88') +
    dark(-46, -26, 1.5) + dark(44, -26, 1.6) + dark(-4, -36, 1.9) + dark(-76, -4, 1.1) + dark(78, -2, 1.15) +
    drift(cloud(104, 246, 1.05, tone[1]) + cloud(304, 240, 1.05, tone[1]), 3) +
    drift(cloud(200, 268, 1.55, tone[0]), 9) +
    drift(cloud(118, 292, 0.95, tone[0]) + cloud(292, 290, 1.05, tone[0]), 14)
  )
}

// ---------- the sea and what is on it ----------

function sea() {
  const next = random(2026)
  const W = 1600
  const H = 1200
  let out = `<radialGradient id="o" cx=".46" cy=".44" r=".78"><stop offset="0" stop-color="#1a3c5a"/><stop offset=".55" stop-color="#142d48"/><stop offset="1" stop-color="#0e1c33"/></radialGradient><rect width="${W}" height="${H}" fill="url(#o)"/>`
  // Broad, flat currents.
  const swell = (x, y, rx, ry, seed, fill, opacity) => path(smooth(coast(seed, rx, ry, 0.2).map(([u, v]) => [x + u, y + v])), fill, `opacity="${opacity}"`)
  for (let i = 0; i < 9; i += 1) out += swell(next() * W, next() * H, 190 + next() * 240, 70 + next() * 90, i + 3, i % 2 ? '#235573' : '#0d2038', i % 2 ? 0.2 : 0.26)
  // Small drawn waves, evenly scattered with a little jitter.
  for (let row = 0; row < 15; row += 1) {
    for (let col = 0; col < 13; col += 1) {
      if (next() < 0.25) continue
      const x = (col + (row % 2) * 0.5 + next() * 0.45) * 126
      const y = (row + 0.3 + next() * 0.5) * 81
      const w = 9 + next() * 7
      const bright = next() > 0.72
      const humps = next() > 0.5 ? 2 : 3
      let d = `M${n(x)} ${n(y)}`
      for (let i = 0; i < humps; i += 1) d += `q${n(w / 2)} ${n(-w * 0.52)} ${n(w)} 0`
      out += `<path class="r" d="${d}" fill="none" stroke="${bright ? '#7fb4c2' : '#3a7088'}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="animation-delay:-${n(next() * 4)}s"/>`
    }
  }
  return out
}

const wake = (w) => line([[50 - w, 84], [50 + w, 84]], '#d8f3ee', 2, 'opacity=".75"') + line([[50 - w * 0.55, 90], [50 + w * 0.7, 90]], '#d8f3ee', 1.6, 'opacity=".4"')
const sailboat = (main, shadeTone, hull) =>
  oval(50, 84, 32, 8, '#123650', 'opacity=".6"') + wake(34) +
  path('M20 68Q24 84 40 84H62Q76 84 82 66Z', hull[0]) + path('M50 84H62Q76 84 82 66L50 67.500Z', hull[1]) + path('M19 68L83 66L82 70L20 72Z', '#f0e0c4') +
  line([[49, 68], [49, 12]], '#8a5a44', 2.600) + path('M46 16Q40 44 22 61Q36 64 46 62Z', main) + path('M52 12Q72 34 77 60Q64 63 52 61Z', shadeTone) + path('M49 12L61 8L49 4.500Z', '#e0a94f') +
  dot(28, 66, 9, 'url(#g)') + dot(28, 65, 2.400, C.lamp, 'class="l"')
const whale =
  oval(48, 80, 42, 10, '#123650', 'opacity=".55"') +
  path('M10 74Q8 44 42 42Q70 42 78 60Q82 66 86 56Q78 52 76 42Q84 42 88 48Q90 40 98 38Q98 50 91 55Q90 74 74 80H18Q11 80 10 74Z', '#6f9fc4') +
  path('M10 72Q24 76 44 72Q50 80 46 82H18Q10 82 10 72Z', '#dbe9f2') + path('M44 42Q70 42 78 60Q82 66 86 56Q90 62 88 68Q84 80 72 81H52Q72 70 62 52Q56 44 44 42Z', '#527fa8', 'opacity=".7"') +
  dot(24, 64, 2.300, '#22344f') + oval(29, 69, 3, 1.800, '#f3b3b3') + `<g class="b">${path('M40 40Q38 30 30 28M40 40Q42 28 50 27', 'none', 'stroke="#cdeef2" stroke-width="3" stroke-linecap="round"')}${dot(28, 30, 2, '#cdeef2')}${dot(53, 29, 2, '#cdeef2')}</g>` +
  line([[4, 83], [34, 83]], '#d8f3ee', 2.200, 'opacity=".8"') + line([[42, 86], [90, 84]], '#d8f3ee', 2.200, 'opacity=".8"') + line([[20, 91], [66, 91]], '#d8f3ee', 1.600, 'opacity=".4"')
const islet =
  oval(50, 78, 44, 16, '#2b7d92', 'opacity=".55"') + oval(50, 75, 34, 11, '#d8f3ee', 'opacity=".8"') + oval(50, 73, 32, 10, '#a98a69') + oval(50, 71, 31, 9.500, '#d3b489') + oval(48, 68, 21, 6.500, '#4a7d62') +
  `<g transform="translate(-152 -155)">${pine(0, 8, 0.9, 0)}${pine(-13, 11, 0.55, 2)}</g>` + path('M62 72l3 -7l7 -2l5 7l-3 4h-10Z', '#8f97a8') + path('M69 74l-1 -7l4 -4l5 7l-3 4Z', '#666f86')
const buoy =
  oval(50, 80, 24, 7, '#123650', 'opacity=".6"') + halo(50, 30, 26) + path('M34 74Q36 84 50 84V62H40Z', '#d0695a') + path('M66 74Q64 84 50 84V62H60Z', '#964650') + path('M42 62L47 38H50V62Z', '#f1e6d4') + path('M58 62L53 38H50V62Z', '#b3a8b0') + dot(50, 31, 6, C.lamp, 'class="l"') + line([[28, 84], [72, 84]], '#d8f3ee', 2, 'opacity=".75"')

mkdirSync(OUT, { recursive: true })
const write = (name, text) => writeFileSync(resolve(OUT, `${name}.svg`), text)
for (const [name, draw] of Object.entries(lands)) write(name, svg(draw()))
write('fog', svg(fog()))
write('sea', svg(sea(), '0 0 1600 1200'))
write('boat-cream', svg(sailboat('#f6e9cf', '#cbb8a8', ['#b5694c', '#864838']), '0 0 100 100'))
write('boat-coral', svg(sailboat('#f0a08a', '#bf6f6c', ['#5f8fa6', '#416a84']), '0 0 100 100'))
write('whale', svg(whale, '0 0 100 100'))
write('islet', svg(islet, '0 0 100 100'))
write('buoy', svg(buoy, '0 0 100 100'))
