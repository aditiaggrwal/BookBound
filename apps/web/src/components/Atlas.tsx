import { useEffect, useRef, useState } from 'react'

const STAGE_RATIO = 6 / 5

const ANCHORS: Record<string, { x: number; y: number; size: number }> = {
  romance: { x: 14, y: 26, size: 26 },
  wonder: { x: 40, y: 32, size: 28 },
  'fog-north': { x: 63, y: 12, size: 13 },
  isolation: { x: 90, y: 22, size: 24 },
  longing: { x: 14, y: 64, size: 26 },
  home: { x: 42, y: 64, size: 24 },
  mystery: { x: 66, y: 42, size: 20 },
  dread: { x: 88, y: 66, size: 22 },
  history: { x: 20, y: 88, size: 22 },
  'fog-south': { x: 46, y: 90, size: 13 },
  summer: { x: 74, y: 88, size: 22 },
}

const FOGS = ['fog-north', 'fog-south'] as const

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
  count: number
  unread: number
}

// Fog density is the share of a land's books still unread, capped so a land is never fully hidden.
const MAX_MIST = 0.9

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
  selectedIds,
  onSelect,
  onClear,
  links,
  selectedLinkId,
  onSelectLink,
}: {
  lands: AtlasLand[]
  selectedIds: string[]
  onSelect: (id: string) => void
  onClear: () => void
  links: AtlasLink[]
  selectedLinkId: string | null
  onSelectLink: (id: string) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(STAGE_RATIO)
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const update = () => {
      const width = el.clientWidth
      const height = el.clientHeight
      if (width > 0 && height > 0) setRatio(width / height)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const selectedLink = links.find((link) => link.id === selectedLinkId) ?? null
  const fogOf = assignFogs(links, ratio)
  const drawn = links
    .map((link) => {
      const endId = link.unknown ? fogOf.get(link.id) ?? fogFor(link.fromId, link.toId, ratio) : link.toId
      const d = pathBetween(link.fromId, endId, ratio)
      if (!d) return null
      return { ...link, endId, d, emphasis: emphasisFor(link, selectedLink) }
    })
    .filter((link): link is NonNullable<typeof link> => link !== null)
    .sort((a, b) => EMPHASIS_RANK[a.emphasis] - EMPHASIS_RANK[b.emphasis])
  const highlighted = new Set(selectedIds)

  return (
    <div className="h-full w-full">
      <div className="relative h-full w-full overflow-hidden bg-[#0c1424]">
        <img src="/atlas/sea.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div ref={frame} onClick={onClear} className="absolute inset-[3%]">
        <ul className="absolute inset-0 m-0 list-none p-0">
          {lands.map((land) => (
            <Island
              key={land.id}
              id={land.id}
              name={land.name}
              count={land.count}
              unread={land.unread}
              selected={highlighted.has(land.id)}
              ratio={ratio}
              onSelect={onSelect}
            />
          ))}
          {FOGS.map((id) => {
            const shore = drawn.find((link) => link.unknown && link.endId === id)
            if (!shore) return null
            return (
              <FogLand
                key={id}
                id={id}
                name={shore.toName}
                active={shore.emphasis !== 'dim'}
                ratio={ratio}
                onSelect={() => onSelectLink(shore.id)}
              />
            )
          })}
        </ul>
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
        <Ship src="/atlas/ship-a.png" top={18} left={28} width={1.7} delay="-8s" duration="96s" />
        <Ship src="/atlas/ship-b.png" top={48} left={54} width={1.9} delay="-40s" duration="110s" />
        <Ship src="/atlas/ship-a.png" top={74} left={58} width={1.4} delay="-20s" duration="84s" />
        </div>
        <Rose />
      </div>
    </div>
  )
}

function Island({
  id,
  name,
  count,
  unread,
  selected,
  ratio,
  onSelect,
}: {
  id: string
  name: string
  count: number
  unread: number
  selected: boolean
  ratio: number
  onSelect: (id: string) => void
}) {
  const place = placeFor(id, ratio)
  const label = count === 1 ? '1 book' : `${count} books`
  // Fog builds slowly at first, so a land with a few unread books stays clear and a mostly-unread land is shrouded.
  const share = Math.min(MAX_MIST, unread / Math.max(1, count + unread))
  const mist = share ** 1.6 * 1.1
  return (
    <li className="absolute" style={{ top: `${place.top}%`, left: `${place.left}%`, width: `${place.width}%` }}>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${name}, ${count === 1 ? '1 book read' : `${count} books read`}, ${unread} unread`}
        onClick={(event) => {
          event.stopPropagation()
          onSelect(id)
        }}
        className={`group relative block w-full ${selected ? 'z-20' : 'z-10'}`}
      >
        <span className="relative block aspect-square w-full">
          <span
            className={`relative block h-full w-full transition duration-200 ${
              selected ? 'scale-105' : 'group-hover:scale-[1.03]'
            }`}
          >
            <img src={`/atlas/${id}.png?v=shore`} alt="" className="h-full w-full object-contain" />
            <img
              src={`/atlas/${id}.png?v=shore`}
              alt=""
              aria-hidden="true"
              className="island-lights absolute inset-0 h-full w-full object-contain"
              style={{ animationDelay: LIGHT_DELAY[id] ?? '-1s', animationDuration: LIGHT_DURATION[id] ?? '4.2s' }}
            />
            {mist > 0.02 ? (
              <span
                aria-hidden="true"
                className={`island-mist ${selected ? 'island-mist-thin' : ''}`}
                style={{ opacity: mist, animationDelay: LIGHT_DELAY[id] ?? '-1s' }}
              />
            ) : null}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={`absolute top-[6%] ${selected ? 'flex' : 'hidden sm:flex'} flex-col items-start gap-1 whitespace-nowrap rounded-2xl border px-4 py-2 text-left backdrop-blur-md transition ${
            (ANCHORS[id]?.x ?? 50) > 70 ? 'right-[58%]' : 'left-[58%]'
          } ${selected ? 'border-[#e9c48c]/70 bg-[#0e1726]/90' : 'border-[#c9d2dc]/35 bg-[#0e1726]/70 group-hover:border-[#c9d2dc]/60'}`}
        >
          <span className="font-serif text-[15px] leading-none text-[#f4f7fb] xl:text-[17px]">{name}</span>
          <span className="flex items-center gap-1.5 text-[12px] leading-none text-[#c9d2dc] xl:text-[13px]">
            <OpenBook />
            {label}
          </span>
        </span>
      </button>
    </li>
  )
}

function FogLand({ id, name, active, ratio, onSelect }: { id: string; name: string; active: boolean; ratio: number; onSelect: () => void }) {
  const place = placeFor(id, ratio)
  return (
    <li className="absolute z-10" style={{ top: `${place.top}%`, left: `${place.left}%`, width: `${place.width}%` }}>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onSelect()
        }}
        aria-label={`The Unknown, toward ${name}`}
        className="group relative block w-full"
      >
        <span className="relative block">
          <img
            src="/atlas/fog.png?v=shore"
            alt=""
            className={`aspect-square w-full object-contain brightness-[0.62] saturate-[0.6] transition ${active ? '' : 'opacity-80'} group-hover:brightness-75`}
          />
          <span className={`fog-roll ${id === 'fog-south' ? 'fog-roll-south' : ''}`} aria-hidden="true" />
          <span className="unknown-cloud" aria-hidden="true" />
        </span>
        <span aria-hidden="true" className="unknown-label absolute inset-x-0 top-[22%] flex flex-col items-center text-center font-serif text-[#c9d2dc]">
          <span className="text-[2.6rem] leading-none text-[#b5bfcc]/90">?</span>
          <span className="mt-3 hidden whitespace-nowrap text-[14px] sm:block xl:text-[15px]">The Unknown</span>
          <span className="mt-1 hidden text-[13px] tracking-[0.2em] sm:block">???</span>
        </span>
      </button>
    </li>
  )
}

function assignFogs(links: AtlasLink[], ratio: number) {
  const assigned = new Map<string, string>()
  const used = new Set<string>()
  for (const link of links) {
    if (!link.unknown) continue
    const preferred = (FOGS as readonly string[]).includes(link.toId) ? link.toId : fogFor(link.fromId, link.toId, ratio)
    const fog = used.has(preferred) ? FOGS.find((id) => !used.has(id)) ?? preferred : preferred
    used.add(fog)
    assigned.set(link.id, fog)
  }
  return assigned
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
    <span className={`pointer-events-none absolute z-[5] ${flip ? '-scale-x-100' : ''}`} style={{ top: `${top}%`, left: `${left}%`, width: `${width}%` }}>
      <img src={src} alt="" aria-hidden="true" className="ship-float w-full" style={{ animationDelay: delay, animationDuration: duration }} />
    </span>
  )
}

function fogFor(fromId: string, avoidId: string, ratio: number) {
  const from = center(fromId, ratio)
  const avoid = center(avoidId, ratio)
  const ranked = FOGS.map((id) => {
    const spot = center(id, ratio)
    return {
      id,
      near: (spot.x - from.x) ** 2 + (spot.y - from.y) ** 2,
      away: (spot.x - avoid.x) ** 2 + (spot.y - avoid.y) ** 2,
    }
  }).sort((a, b) => a.near - b.near)
  const [nearest, other] = ranked
  return nearest.away < 900 ? other.id : nearest.id
}

function placeFor(id: string, ratio: number) {
  const anchor = ANCHORS[id] ?? { x: 50, y: 78, size: 14 }
  const width = Math.min(anchor.size / Math.max(ratio, 0.75), 22)
  const height = width * ratio
  return {
    top: clamp(anchor.y - height / 2, 0, 100 - height),
    left: clamp(anchor.x - width / 2, 0, 100 - width),
    width,
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function pathBetween(fromId: string, toId: string | null, ratio: number): string | null {
  if (!toId) return null
  const start = edgeToward(fromId, toId, ratio)
  const end = edgeToward(toId, fromId, ratio)
  if (!start || !end) return null
  const midY = (start.y + end.y) / 2
  const bow = Math.min(14, Math.hypot(end.x - start.x, end.y - start.y) * 0.2)
  const bend = midY < 48 ? bow : -bow
  const cx = (start.x + end.x) / 2
  const cy = midY + bend
  return `M ${start.x} ${start.y} Q ${cx} ${cy} ${end.x} ${end.y}`
}

function edgeToward(fromId: string, toId: string, ratio: number): { x: number; y: number } | null {
  const from = center(fromId, ratio)
  const to = center(toId, ratio)
  const place = placeFor(fromId, ratio)
  if (!from || !to || !place) return null
  const dx = to.x - from.x
  const dy = to.y - from.y
  const halfX = place.width / 2
  const halfY = (place.width * ratio) / 2
  const scaleX = dx === 0 ? Number.POSITIVE_INFINITY : halfX / Math.abs(dx)
  const scaleY = dy === 0 ? Number.POSITIVE_INFINITY : halfY / Math.abs(dy)
  const scale = Math.min(scaleX, scaleY) * 0.82
  return { x: from.x + dx * scale, y: from.y + dy * scale }
}

function center(id: string, ratio: number): { x: number; y: number } {
  const place = placeFor(id, ratio)
  return {
    x: place.left + place.width / 2,
    y: place.top + (place.width * ratio) / 2,
  }
}

function Rose() {
  const points = 'M60 8 66 54 60 60 54 54Z M60 112 54 66 60 60 66 66Z M8 60 54 54 60 60 54 66Z M112 60 66 66 60 60 66 54Z'
  const shade = 'M60 8 60 60 54 54Z M60 112 60 60 66 66Z M8 60 60 60 54 66Z M112 60 60 60 66 54Z'
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" className="pointer-events-none absolute bottom-[3%] right-[3%] z-20 h-14 w-14 sm:h-24 sm:w-24 opacity-90 xl:h-32 xl:w-32">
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

function OpenBook() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z" />
      <path d="M12 6.5v13" />
    </svg>
  )
}
