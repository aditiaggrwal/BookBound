import { useEffect, useRef, useState } from 'react'
import { bendAround, type Box } from '../lib/curve'

const STAGE_RATIO = 6 / 5

type Spot = { x: number; y: number; size: number }
type Spots = Map<string, Spot>

const MAX_ISLAND = 26
const MIN_ISLAND = 12
// Open water kept between the map's border and everything on it, in percent of each side.
const MARGIN = 2

type Stage = { width: number; ratio: number }

// Islands grow into the sea around them, as in a hand-drawn map: each takes most of the gap to its nearest
// neighbour, and the land with the most books read is a little bigger still. Sizes are in percent of the map's
// width; `ratio` (width / height) turns vertical gaps into the same units.
function spotsFor(lands: AtlasLand[], unknown: AtlasUnknown[], stage: Stage): Spots {
  const { ratio } = stage
  const most = Math.max(1, ...lands.map((land) => land.count))
  const all = [
    ...lands.map((land) => ({ id: land.id, x: land.x, y: land.y, weight: 0.84 + 0.16 * Math.sqrt(land.count / most), unknown: false, label: labelSize(land.name, stage) })),
    ...unknown.map((land) => ({ id: land.id, x: land.x, y: land.y, weight: 0.8, unknown: true, label: unknownSize(stage) })),
  ]
  settle(all, ratio)
  const spots: Spots = new Map()
  for (const item of all) {
    const gap = Math.min(
      60,
      ...all.filter((other) => other.id !== item.id).map((other) => Math.hypot(other.x - item.x, (other.y - item.y) / ratio)),
    )
    const size = clamp(gap * 0.86 * item.weight, MIN_ISLAND, item.unknown ? 20 : MAX_ISLAND)
    // The whole picture and the label under it stay inside the border.
    const tall = size * ratio
    const across = Math.max(size, item.label.width) / 2 + MARGIN
    const below = Math.max(tall / 2, tall * ((item.unknown ? UNKNOWN_LABEL_AT : LABEL_AT) - 0.5) + item.label.height) + MARGIN
    spots.set(item.id, { x: clamp(item.x, across, 100 - across), y: clamp(item.y, tall / 2 + MARGIN, 100 - below), size })
  }
  return spots
}

// The compass rose sits in the bottom-right corner; nothing should be laid over it.
const ROSE = { x: 95, y: 91, r: 8 }
// The closest two island centres may sit, in percent of the map's width. Labels are about an island wide,
// so this keeps one island's name off its neighbour.
const LAND_GAP = 23
const UNKNOWN_GAP = 24
// Nearer than this down the map, in percent of its height, two lands must also sit this far apart across it.
const STACK_DROP = 30
const STACK_ASIDE = 16
// The space between one label and the next, and how far apart two islands in a column sit besides the upper one's
// label: most of a picture, and the cover pin that may stand on the lower one. Both in percent.
const LABEL_GAP = 2
const ROW = 12

type Placed = { id: string; x: number; y: number; unknown: boolean; label: { width: number; height: number } }

// Stored positions come from a fixed set of slots, and Unknown lands are squeezed into whichever slot was free,
// often hard against a neighbour. Before drawing, each Unknown moves to the most open water near its slot,
// then every island is eased apart from any it crowds, and away from the compass.
function settle(items: Placed[], ratio: number) {
  const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, (a.y - b.y) / ratio)
  const lands = items.filter((item) => !item.unknown)
  const fog = items.filter((item) => item.unknown)
  // A land close beneath another steps aside, so the label above doesn't cover its landmark.
  for (const upper of lands) {
    for (const lower of lands) {
      const drop = lower.y - upper.y
      const aside = lower.x - upper.x
      if (drop <= 0 || drop >= STACK_DROP || Math.abs(aside) >= STACK_ASIDE) continue
      const toward = aside !== 0 ? Math.sign(aside) : lower.x < 50 ? 1 : -1
      lower.x = upper.x + toward * STACK_ASIDE
    }
  }
  const placed: Array<{ x: number; y: number }> = lands.map((land) => ({ x: land.x, y: land.y }))
  for (const item of fog) {
    // The nearest spot with room for it; failing that, the roomiest.
    let best = { x: item.x, y: item.y, roomy: false, score: -Infinity }
    for (let x = 11; x <= 89; x += 2) {
      for (let y = 12; y <= 86; y += 2) {
        const clearance = Math.min(gap({ x, y }, ROSE) - ROSE.r + LAND_GAP / 2, ...placed.map((other) => gap({ x, y }, other)))
        const roomy = clearance >= UNKNOWN_GAP
        const score = roomy ? -gap({ x, y }, item) : clearance
        if ((roomy && !best.roomy) || (roomy === best.roomy && score > best.score)) best = { x, y, roomy, score }
      }
    }
    item.x = best.x
    item.y = best.y
    placed.push(best)
  }
  for (let round = 0; round < 160; round += 1) {
    let moved = false
    for (let a = 0; a < items.length; a += 1) {
      for (let b = a + 1; b < items.length; b += 1) {
        const one = items[a]!
        const two = items[b]!
        const want = one.unknown || two.unknown ? UNKNOWN_GAP : LAND_GAP
        const dx = two.x - one.x
        const dy = (two.y - one.y) / ratio
        const now = Math.hypot(dx, dy) || 0.01
        if (now < want) {
          const push = (want - now) / 2
          one.x -= (dx / now) * push
          one.y -= (dy / now) * push * ratio
          two.x += (dx / now) * push
          two.y += (dy / now) * push * ratio
          moved = true
        }
        // Labels are wide and short, so a name also needs room beside its neighbour's, or a full row of its own.
        const upper = one.y <= two.y ? one : two
        const acrossShort = (one.label.width + two.label.width) / 2 + LABEL_GAP - Math.abs(two.x - one.x)
        const downShort = ROW * ratio + (upper.unknown ? 0 : upper.label.height) + LABEL_GAP - Math.abs(two.y - one.y)
        if (acrossShort > 0.1 && downShort > 0.1) {
          if (acrossShort < downShort / ratio) {
            const push = ((two.x >= one.x ? 1 : -1) * acrossShort) / 2
            one.x -= push
            two.x += push
          } else {
            const push = ((two.y >= one.y ? 1 : -1) * downShort) / 2
            one.y -= push
            two.y += push
          }
          moved = true
        }
      }
      const item = items[a]!
      const fromRose = gap(item, ROSE)
      const clear = ROSE.r + LAND_GAP * 0.62
      if (fromRose < clear) {
        const push = clear - fromRose
        item.x -= ((ROSE.x - item.x) / fromRose) * push
        item.y -= ((ROSE.y - item.y) / ratio / fromRose) * push * ratio
        moved = true
      }
    }
    for (const item of items) {
      item.x = clamp(item.x, 11, 89)
      item.y = clamp(item.y, 12, 86)
    }
    if (!moved) break
  }
}

const EMPHASIS_RANK = { dim: 0, near: 1, hot: 2 } as const

function emphasisFor(
  link: { id: string; unknown: boolean },
  selectedLink: { id: string } | null,
): 'hot' | 'near' | 'dim' {
  if (selectedLink?.id === link.id) return 'hot'
  if (selectedLink) return 'dim'
  if (link.unknown) return 'near'
  return 'hot'
}

const LIGHT_DELAY: Record<string, string> = {
  romance: '-0.4s',
  wonder: '-1.8s',
  isolation: '-3.1s',
  longing: '-0.9s',
  home: '-2.4s',
  mystery: '-1.2s',
  dread: '-3.6s',
  history: '-2s',
  summer: '-0.6s',
}

const LIGHT_DURATION: Record<string, string> = {
  romance: '3.6s',
  wonder: '4.8s',
  isolation: '4.1s',
  longing: '5.2s',
  home: '3.9s',
  mystery: '4.4s',
  dread: '3.4s',
  history: '5s',
  summer: '4.6s',
}

export type AtlasLand = {
  id: string
  name: string
  biome: string
  x: number
  y: number
  count: number
  unread: number
  // Bridges the reader kept that touch this land, shown as a count until the land is opened.
  bridges: number
}

export type AtlasUnknown = {
  id: string
  name: string
  count: number
  x: number
  y: number
}

// A bridge drawn on the map: from the island of the book it starts from to the island of one you have not read.
export type AtlasRoute = {
  id: string
  kind: 'next' | 'kept'
  fromId: string | null
  toId: string | null
  // What the starting book is to the reader, such as "A book you loved".
  fromLabel: string
  from: { id: string; title: string; coverUrl: string | null }
  to: { id: string; title: string; coverUrl: string | null }
}

export type AtlasLink = {
  id: string
  fromId: string
  fromName: string
  toId: string
  toName: string
  unknown: boolean
}

export function Atlas({
  lands,
  unknown,
  selectedIds,
  onSelect,
  onClear,
  links,
  selectedLinkId,
  onSelectLink,
  onSelectUnknown,
  routes,
  selectedRouteId,
  onSelectRoute,
  onSelectBook,
}: {
  lands: AtlasLand[]
  unknown: AtlasUnknown[]
  selectedIds: string[]
  onSelect: (id: string) => void
  onClear: () => void
  links: AtlasLink[]
  selectedLinkId: string | null
  onSelectLink: (id: string) => void
  onSelectUnknown: (id: string) => void
  routes: AtlasRoute[]
  selectedRouteId: string | null
  onSelectRoute: (id: string) => void
  // A cover pin opens that book; the route line itself opens the bridge.
  onSelectBook: (bookId: string, routeId: string) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Stage>({ width: 0, ratio: STAGE_RATIO })
  const { ratio } = stage
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const update = () => {
      const width = el.clientWidth
      const height = el.clientHeight
      if (width > 0 && height > 0) setStage({ width, ratio: width / height })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const selectedLink = links.find((link) => link.id === selectedLinkId) ?? null
  const spots = spotsFor(lands, unknown, stage)
  const labels = [
    ...lands.map((land) => labelBox(land.name, spots.get(land.id)!, stage)),
    ...unknown.map((land) => unknownBox(spots.get(land.id)!, stage)),
  ]
  // The Unknown holds books of every kind, so no line ties it to one land.
  const drawn = links
    .filter((link) => !link.unknown)
    .map((link) => {
      const d = pathBetween(spots, link.fromId, link.toId, ratio)
      if (!d) return null
      return { ...link, d, emphasis: emphasisFor(link, selectedLink) }
    })
    .filter((link): link is NonNullable<typeof link> => link !== null)
    .sort((a, b) => EMPHASIS_RANK[a.emphasis] - EMPHASIS_RANK[b.emphasis])
  const highlighted = new Set(selectedIds)
  // A route stays bright when it is the one opened, or when it touches the land that is open.
  const fadedRoute = (route: AtlasRoute) =>
    anySelected && selectedRouteId !== route.id && !selectedIds.some((id) => route.fromId === id || route.toId === id)
  const drawnRoutes = routes
    .map((route) => ({ route, geometry: routeGeometry(spots, route, ratio, labels) }))
    .filter((item): item is { route: AtlasRoute; geometry: RouteGeometry } => item.geometry !== null)
    // Kept routes underneath, the next bridge on top.
    .sort((a, b) => Number(a.route.kind === 'next') - Number(b.route.kind === 'next'))
  const anySelected = selectedIds.length > 0 || selectedLinkId !== null || selectedRouteId !== null

  return (
    <div className="h-full w-full">
      <div className="relative h-full w-full overflow-hidden bg-[#0c1424]">
        <img src="/atlas/sea.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div aria-hidden="true" className="sea-depth absolute inset-0" />
        <div ref={frame} onClick={onClear} className="absolute inset-[1.5%]">
        <ul className="absolute inset-0 m-0 list-none p-0">
          {lands.map((land) => (
            <Island
              key={land.id}
              id={land.id}
              biome={land.biome}
              spot={spots.get(land.id)!}
              name={land.name}
              count={land.count}
              unread={land.unread}
              bridges={land.bridges}
              selected={highlighted.has(land.id)}
              ratio={ratio}
              onSelect={onSelect}
            />
          ))}
          {unknown.map((land, index) => {
            const open = selectedLink?.unknown === true && selectedLink.toId === land.id
            return (
              <FogLand
                key={land.id}
                spot={spots.get(land.id)!}
                rolling={index % 2 === 1}
                name={land.name}
                count={land.count}
                active={open || !anySelected}
                ratio={ratio}
                onSelect={() => onSelectUnknown(land.id)}
              />
            )
          })}
        </ul>
        <CloudLayer unknown={unknown} spots={spots} ratio={ratio} />
        <svg className="absolute inset-0 z-30 h-full w-full" style={{ pointerEvents: 'none' }} viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="Paths between islands">
          {drawn.map((link) => (
            <g key={link.id}>
              <path
                d={link.d}
                fill="none"
                stroke="transparent"
                strokeWidth="2.4"
                style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                role="button"
                tabIndex={0}
                aria-label={link.unknown ? `Toward ${link.toName}` : `${link.fromName} and ${link.toName}`}
                aria-pressed={selectedLinkId === link.id}
                onClick={(event) => {
                  event.stopPropagation()
                  onSelectLink(link.id)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onSelectLink(link.id)
                  }
                }}
              />
              <path
                d={link.d}
                fill="none"
                stroke={link.emphasis === 'hot' ? '#f4e2c4' : '#e2a85a'}
                strokeWidth={link.emphasis === 'hot' ? 0.72 : link.emphasis === 'near' ? 0.5 : 0.36}
                strokeOpacity={link.emphasis === 'dim' ? 0.28 : 1}
                strokeDasharray="1.5 1.2"
                strokeLinecap="round"
                pointerEvents="none"
              />
            </g>
          ))}
        </svg>
        <svg className="absolute inset-0 z-[32] h-full w-full" style={{ pointerEvents: 'none' }} viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="Bridges">
          <defs>
            <filter id="route-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="0.6" />
            </filter>
          </defs>
          {drawnRoutes.map(({ route, geometry }) => {
            const next = route.kind === 'next'
            const selected = selectedRouteId === route.id
            const faded = fadedRoute(route)
            const label = `Bridge from ${route.from.title} to ${route.to.title}`
            return (
              <g key={route.id} opacity={faded ? 0.35 : 1}>
                {next ? <path d={geometry.d} fill="none" stroke="#f0b45e" strokeOpacity="0.55" strokeWidth="1.6" filter="url(#route-glow)" /> : null}
                <path
                  d={geometry.d}
                  fill="none"
                  stroke={next ? '#ffd79a' : '#e9dcc4'}
                  strokeOpacity={next ? 1 : 0.55}
                  strokeWidth={next ? (selected ? 0.75 : 0.6) : selected ? 0.5 : 0.32}
                  strokeDasharray={next ? '1.6 1.1' : '0.9 1.1'}
                  strokeLinecap="round"
                  className={next ? 'route-flow' : undefined}
                />
                <path
                  d={geometry.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="2.6"
                  style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                  className="route-hit"
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  aria-pressed={selected}
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelectRoute(route.id)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelectRoute(route.id)
                    }
                  }}
                />
                {!next ? (
                  <>
                    <circle cx={geometry.start.x} cy={geometry.start.y} r="0.55" fill="#e9dcc4" fillOpacity="0.8" />
                    <circle cx={geometry.end.x} cy={geometry.end.y} r="0.55" fill="#e9dcc4" fillOpacity="0.8" />
                  </>
                ) : null}
              </g>
            )
          })}
        </svg>
        {drawnRoutes
          .filter(({ route }) => route.kind === 'next')
          .flatMap(({ route, geometry }) => [
            { key: `${route.id}:from`, at: geometry.start, book: route.from, route, role: route.fromLabel },
            { key: `${route.id}:to`, at: geometry.end, book: route.to, route, role: route.toId ? 'Where it leads' : 'Somewhere new' },
          ])
          .map((pin) => (
            <button
              key={pin.key}
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onSelectBook(pin.book.id, pin.route.id)
              }}
              aria-label={`${pin.role}: ${pin.book.title}. About this book`}
              className={`route-pin absolute z-[34] -translate-x-1/2 -translate-y-full ${fadedRoute(pin.route) ? 'opacity-50' : ''}`}
              style={{ left: `${pin.at.x}%`, top: `${pin.at.y}%` }}
            >
              <span className="block rounded-[5px] bg-[#ffd79a] p-[2px] shadow-[0_6px_18px_rgba(0,0,0,0.55),0_0_14px_rgba(240,180,94,0.55)]">
                <PinCover book={pin.book} />
              </span>
              <span aria-hidden="true" className="mx-auto block h-2 w-[2px] bg-[#ffd79a]" />
            </button>
          ))}
        {openWater(spots, ratio).map((spot, index) => (
          <Ship
            key={index}
            src={SHIPS[index % SHIPS.length]!}
            top={spot.y}
            left={spot.x}
            width={index === 0 ? 3.6 : 3}
            flip={index % 2 === 1}
            delay={`-${index * 17}s`}
            duration={`${90 + index * 13}s`}
          />
        ))}
        </div>
        <Rose />
      </div>
    </div>
  )
}

function Island({
  id,
  biome,
  spot,
  name,
  count,
  unread,
  bridges,
  selected,
  ratio,
  onSelect,
}: {
  id: string
  biome: string
  spot: Spot
  name: string
  count: number
  unread: number
  bridges: number
  selected: boolean
  ratio: number
  onSelect: (id: string) => void
}) {
  const place = placeFor(spot, ratio)
  return (
    <li className="absolute" style={{ top: `${place.top}%`, left: `${place.left}%`, width: `${place.width}%` }}>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${name}, ${count === 1 ? '1 book read' : `${count} books read`}, ${unread} unread${bridges > 0 ? `, ${bridges} kept ${bridges === 1 ? 'bridge' : 'bridges'}` : ''}`}
        onClick={(event) => {
          event.stopPropagation()
          onSelect(id)
        }}
        className="group relative block w-full"
      >
        <span className={`relative block aspect-square w-full ${selected ? 'z-20' : ''}`}>
          <span
            className={`relative block h-full w-full transition duration-200 ${
              selected ? 'scale-105' : 'group-hover:scale-[1.03]'
            }`}
          >
            <img src={`/atlas/${biome}.webp`} alt="" className="h-full w-full object-contain" />
            <img
              src={`/atlas/${biome}.webp`}
              alt=""
              aria-hidden="true"
              className="island-lights absolute inset-0 h-full w-full object-contain"
              style={{ animationDelay: LIGHT_DELAY[biome] ?? '-1s', animationDuration: LIGHT_DURATION[biome] ?? '4.2s' }}
            />
          </span>
        </span>
        {/* The name sits in the water just off the island's shore, centred under it, so it is clear which island it names.
            It stays above the bridges, for when a line has no clear way round. */}
        <span
          aria-hidden="true"
          style={{ top: `${LABEL_AT * 100}%` }}
          className={`absolute left-1/2 z-[33] flex w-max -translate-x-1/2 flex-col items-center gap-[3px] rounded-[10px] border px-1.5 py-0.5 sm:whitespace-nowrap sm:px-2.5 sm:py-1 text-center shadow-[0_4px_16px_rgba(4,8,16,0.45)] backdrop-blur-sm transition duration-200 ${
            selected ? 'border-[#e9c48c]/70 bg-[#0e1726]/85 shadow-[0_0_18px_rgba(233,196,140,0.3)]' : 'border-[#c9d2dc]/15 bg-[#0e1726]/60 group-hover:border-[#c9d2dc]/40 group-hover:bg-[#0e1726]/75'
          }`}
        >
          <span className="w-min font-serif text-[12px] leading-[1.15] text-[#f4f7fb] sm:w-auto sm:text-[13px] sm:leading-tight xl:text-[14px] min-[87.5rem]:text-[15px]">{name.replace(' & ', '\u00a0& ')}</span>
          {/* A phone has room for the names only; the counts are in the panel an island opens. */}
          <span className="hidden items-center gap-1 text-[12px] leading-none text-[#c9d2dc]/90 sm:flex">
            <OpenBook />
            {count} read{unread > 0 ? <span className="text-[#93a3b5]">· {unread} to read</span> : null}
            {bridges > 0 ? (
              <span className="flex items-center gap-[3px] text-[#ffd79a]">
                <SmallBridge />
                {bridges}
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  )
}

function FogLand({
  spot,
  rolling,
  name,
  count,
  active,
  ratio,
  onSelect,
}: {
  spot: Spot
  rolling: boolean
  name: string
  count: number
  active: boolean
  ratio: number
  onSelect: () => void
}) {
  const place = placeFor(spot, ratio)
  return (
    <li className="absolute z-[13]" style={{ top: `${place.top}%`, left: `${place.left}%`, width: `${place.width}%` }}>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onSelect()
        }}
        aria-label={`${name}, ${count === 1 ? '1 book' : `${count} books`} without a land`}
        className="group relative block w-full"
      >
        <span className="relative block">
          <img
            src="/atlas/fog.webp"
            alt=""
            className={`aspect-square w-full object-contain brightness-[0.62] saturate-[0.6] transition ${active ? '' : 'opacity-80'} group-hover:brightness-75`}
          />
          <span className={`fog-roll ${rolling ? 'fog-roll-south' : ''}`} aria-hidden="true" />
          <span className="unknown-cloud" aria-hidden="true" />
        </span>
        <span aria-hidden="true" className="unknown-label absolute inset-x-0 top-[22%] flex flex-col items-center text-center font-serif text-[#c9d2dc]">
          <span className="text-[1.9rem] leading-none sm:text-[2.1rem] text-[#b5bfcc]/90">?</span>
          <span className="mt-2 hidden whitespace-nowrap text-[14px] sm:block">The Unknown</span>
          <span className="mt-0.5 hidden text-[13px] tracking-[0.2em] sm:block">???</span>
        </span>
      </button>
    </li>
  )
}

function Ship({
  src,
  top,
  left,
  width,
  delay,
  duration,
  flip = false,
}: {
  src: string
  top: number
  left: number
  width: number
  delay: string
  duration: string
  flip?: boolean
}) {
  return (
    <span className={`pointer-events-none absolute z-[11] ${flip ? '-scale-x-100' : ''}`} style={{ top: `${top}%`, left: `${left}%`, width: `${width}%` }}>
      <img src={src} alt="" aria-hidden="true" className="ship-float w-full" style={{ animationDelay: delay, animationDuration: duration }} />
    </span>
  )
}

// How far down its picture an island's label starts. Every picture has its front shore at 80%.
const LABEL_AT = 0.83

// Where an island's square picture goes. spotsFor has already kept it inside the border.
function placeFor(spot: Spot, ratio: number) {
  return { top: spot.y - (spot.size * ratio) / 2, left: spot.x - spot.size / 2, width: spot.size }
}

// About how much of the map an island's label takes up, in percent. On a phone the name wraps onto two lines and
// stands alone; elsewhere the counts sit under it.
function labelSize(name: string, { width, ratio }: Stage) {
  if (width === 0) return { width: 0, height: 0 }
  const phone = width < 600
  const across = phone ? 80 : Math.max(154, name.length * 8.4 + 24)
  const down = phone ? 35 : 44
  return { width: (across / width) * 100, height: (down / (width / ratio)) * 100 }
}

// Roughly where an island's label lies, with a little water around it.
function labelBox(name: string, spot: Spot, stage: Stage): Box {
  const label = labelSize(name, stage)
  const top = placeFor(spot, stage.ratio).top + spot.size * stage.ratio * LABEL_AT
  return { left: spot.x - label.width / 2 - 1, right: spot.x + label.width / 2 + 1, top: top - 1, bottom: top + label.height + 0.5 }
}

// How far down its picture an Unknown land's question mark starts.
const UNKNOWN_LABEL_AT = 0.2

// The question mark on an Unknown land, with its name and ??? beneath except on a phone. The text keeps its size
// however small the land is drawn.
function unknownSize({ width, ratio }: Stage) {
  if (width === 0) return { width: 0, height: 0 }
  const phone = width < 600
  return { width: ((phone ? 36 : 116) / width) * 100, height: ((phone ? 36 : 96) / (width / ratio)) * 100 }
}

function unknownBox(spot: Spot, stage: Stage): Box {
  const text = unknownSize(stage)
  const top = placeFor(spot, stage.ratio).top + spot.size * stage.ratio * UNKNOWN_LABEL_AT
  return { left: spot.x - text.width / 2, right: spot.x + text.width / 2, top, bottom: top + text.height }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function pathBetween(spots: Spots, fromId: string, toId: string, ratio: number): string | null {
  const from = spots.get(fromId)
  const to = spots.get(toId)
  if (!from || !to) return null
  const start = edgeToward(from, to, ratio)
  const end = edgeToward(to, from, ratio)
  const midY = (start.y + end.y) / 2
  const bow = Math.min(14, Math.hypot(end.x - start.x, end.y - start.y) * 0.2)
  const bend = midY < 48 ? bow : -bow
  const cx = (start.x + end.x) / 2
  const cy = midY + bend
  return `M ${start.x} ${start.y} Q ${cx} ${cy} ${end.x} ${end.y}`
}

function edgeToward(fromSpot: Spot, toSpot: Spot, ratio: number): { x: number; y: number } {
  const from = center(fromSpot, ratio)
  const to = center(toSpot, ratio)
  const place = placeFor(fromSpot, ratio)
  const dx = to.x - from.x
  const dy = to.y - from.y
  const halfX = place.width / 2
  const halfY = (place.width * ratio) / 2
  const scaleX = dx === 0 ? Number.POSITIVE_INFINITY : halfX / Math.abs(dx)
  const scaleY = dy === 0 ? Number.POSITIVE_INFINITY : halfY / Math.abs(dy)
  const scale = Math.min(scaleX, scaleY) * 0.82
  return { x: from.x + dx * scale, y: from.y + dy * scale }
}

function center(spot: Spot, ratio: number): { x: number; y: number } {
  const place = placeFor(spot, ratio)
  return {
    x: place.left + place.width / 2,
    y: place.top + (place.width * ratio) / 2,
  }
}

function Rose() {
  const points = 'M60 8 66 54 60 60 54 54Z M60 112 54 66 60 60 66 66Z M8 60 54 54 60 60 54 66Z M112 60 66 66 60 60 66 54Z'
  const shade = 'M60 8 60 60 54 54Z M60 112 60 60 66 66Z M8 60 60 60 54 66Z M112 60 60 60 66 54Z'
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" className="pointer-events-none absolute bottom-[3%] right-[3%] z-20 h-14 w-14 opacity-80 sm:h-20 sm:w-20 xl:h-24 xl:w-24">
      <circle cx="60" cy="60" r="34" fill="none" stroke="#c99a5b" strokeOpacity="0.8" strokeWidth="1" />
      <circle cx="60" cy="60" r="29" fill="none" stroke="#c99a5b" strokeOpacity="0.45" strokeWidth="0.8" strokeDasharray="1 2.4" />
      <path d={points} fill="#e2b06a" fillOpacity="0.85" transform="rotate(45 60 60) scale(0.62) translate(36.8 36.8)" />
      <path d={points} fill="#d9a865" />
      <path d={shade} fill="#7a5530" />
      <circle cx="60" cy="60" r="3" fill="#0c1424" stroke="#e2b06a" />
      <g fill="#dfe6ee" fontFamily="var(--font-serif)" fontSize="11" textAnchor="middle">
        <text x="60" y="6">N</text>
        <text x="60" y="120">S</text>
        <text x="116" y="64">E</text>
        <text x="4" y="64">W</text>
      </g>
    </svg>
  )
}

function SmallBridge() {
  return (
    <svg width="13" height="10" viewBox="0 0 24 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M1 14h22M3 14a9 9 0 0 1 18 0M8 14V7M12 14V5M16 14V7" />
    </svg>
  )
}

function OpenBook() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z" />
      <path d="M12 6.5v13" />
    </svg>
  )
}

function PinCover({ book }: { book: { title: string; coverUrl: string | null } }) {
  const [failed, setFailed] = useState(false)
  if (!book.coverUrl || failed) {
    return (
      <span className="flex h-9 w-[26px] items-center justify-center rounded-[3px] bg-[#2a3448] px-0.5 text-center font-serif text-[8px] leading-tight text-[#dfe6ee] sm:h-11 sm:w-8 xl:h-14 xl:w-10">
        {book.title.slice(0, 24)}
      </span>
    )
  }
  return (
    <img
      src={book.coverUrl}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="block h-9 w-[26px] rounded-[3px] object-cover sm:h-11 sm:w-8 xl:h-14 xl:w-10"
    />
  )
}

type RouteGeometry = { d: string; start: { x: number; y: number }; end: { x: number; y: number } }

// Pins stand on the upper part of each island. A bridge inside one land loops out over the sea and back;
// one leading off the map ends in open water beside the land it starts from.
function routeGeometry(spots: Spots, route: AtlasRoute, ratio: number, labels: Box[]): RouteGeometry | null {
  const from = route.fromId ? spots.get(route.fromId) : undefined
  const to = route.toId ? spots.get(route.toId) : undefined
  if (!from && !to) return null
  const pin = (spot: Spot, shift = 0) => {
    const place = placeFor(spot, ratio)
    return { x: place.left + place.width * (0.36 + shift), y: place.top + place.width * ratio * 0.46 }
  }
  // A book with no land yet sits in open water a little way off the other end's island.
  const offshore = (near: { x: number; y: number }) => ({
    x: clamp(near.x + (near.x > 60 ? -14 : 14), 4, 96),
    y: clamp(near.y + (near.y > 60 ? -12 : 12), 6, 94),
  })
  if (from && to && route.toId === route.fromId) {
    const start = pin(from, -0.16)
    const end = pin(from, 0.16)
    const lift = placeFor(from, ratio).width * ratio * 0.55
    return { d: `M ${start.x} ${start.y} C ${start.x - 4} ${start.y - lift} ${end.x + 4} ${end.y - lift} ${end.x} ${end.y}`, start, end }
  }
  const start = from ? pin(from) : offshore(pin(to!))
  const end = to ? pin(to) : offshore(start)
  const bow = Math.min(12, Math.hypot(end.x - start.x, end.y - start.y) * 0.22)
  const midY = (start.y + end.y) / 2
  const [one, two] = bendAround(start, end, midY < 48 ? bow : -bow, labels)
  return { d: `M ${start.x} ${start.y} C ${one.x} ${one.y} ${two.x} ${two.y} ${end.x} ${end.y}`, start, end }
}

const SHIPS = ['/atlas/ship-b.png', '/atlas/ship-c.png', '/atlas/ship-a.png']

// Up to three spots of open sea, as far from every island as the map allows, for the ships.
function openWater(spots: Spots, ratio: number): Array<{ x: number; y: number }> {
  const centres = [...spots.values()].map((spot) => {
    const place = placeFor(spot, ratio)
    return { x: place.left + place.width / 2, y: place.top + (place.width * ratio) / 2, r: place.width / 2 }
  })
  const chosen: Array<{ x: number; y: number }> = []
  for (let round = 0; round < 3; round += 1) {
    let best: { x: number; y: number; score: number } | null = null
    for (let x = 12; x <= 86; x += 4) {
      for (let y = 14; y <= 82; y += 4) {
        const clearance = Math.min(
          ...centres.map((centre) => Math.hypot(centre.x - x, (centre.y - y) / ratio) - centre.r),
          ...chosen.map((ship) => Math.hypot(ship.x - x, (ship.y - y) / ratio) - 14),
        )
        if (!best || clearance > best.score) best = { x, y, score: clearance }
      }
    }
    if (!best || best.score < 1.5) break
    chosen.push({ x: best.x, y: best.y })
  }
  return chosen
}

type Puff = { cx: number; cy: number; rx: number; ry: number; opacity: number }

function seeded(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

// A bank of cloud: overlapping soft puffs, flattened, denser at the middle.
function bank(cx: number, cy: number, radius: number, seed: number, density = 1): Puff[] {
  const next = seeded(seed)
  return Array.from({ length: 14 }, (_, index) => {
    const angle = next() * Math.PI * 2
    const reach = index === 0 ? 0 : radius * (0.25 + next() * 0.55)
    const rx = radius * (0.3 + next() * 0.28)
    return {
      cx: cx + Math.cos(angle) * reach,
      cy: cy + Math.sin(angle) * reach * 0.55,
      rx,
      ry: rx * (0.45 + next() * 0.2),
      opacity: (0.5 + next() * 0.35) * density,
    }
  })
}

function CloudLayer({ unknown, spots, ratio }: { unknown: AtlasUnknown[]; spots: Spots; ratio: number }) {
  const width = 100 * ratio
  const toView = (x: number, y: number) => ({ x: x * ratio, y })
  // Fog gathers only over the Unknown: lands you have charted sit in clear water.
  const puffs: Puff[] = []
  unknown.forEach((land, index) => {
    const place = placeFor(spots.get(land.id)!, ratio)
    const height = place.width * ratio
    const at = toView(place.left + place.width / 2, place.top + height * 0.7)
    puffs.push(...bank(at.x, at.y, place.width * ratio * 0.75, 503 + index * 61, 0.9))
  })
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[12]">
      <svg className="cloud-drift absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${width} 100`} preserveAspectRatio="none">
        <defs>
          {/* Lit from above: a pale crown fading to a blue-grey underside. */}
          <radialGradient id="cloud-fill" cx="50%" cy="55%" r="55%" fx="48%" fy="28%">
            <stop offset="0%" stopColor="#d9e0ea" stopOpacity="0.9" />
            <stop offset="45%" stopColor="#9eabbf" stopOpacity="0.62" />
            <stop offset="80%" stopColor="#56637c" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#3a465c" stopOpacity="0" />
          </radialGradient>
          <filter id="cloud-edge" x="-40%" y="-40%" width="180%" height="180%">
            <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="5" seed="11" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="11" xChannelSelector="R" yChannelSelector="G" result="billow" />
            <feGaussianBlur in="billow" stdDeviation="0.7" />
          </filter>
        </defs>
        <g filter="url(#cloud-edge)">
          {puffs.map((puff, index) => (
            <ellipse key={index} cx={puff.cx} cy={puff.cy} rx={puff.rx} ry={puff.ry} fill="url(#cloud-fill)" opacity={puff.opacity} />
          ))}
        </g>
      </svg>
    </div>
  )
}
