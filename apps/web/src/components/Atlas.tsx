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
        <div ref={frame} onClick={onClear} className="absolute inset-x-0 top-0 bottom-[46%] lg:inset-y-0 lg:right-[22rem] lg:bottom-0">
        <ul className="absolute inset-0 m-0 list-none p-0">
          {lands.map((land) => (
            <Island
              key={land.id}
              id={land.id}
              name={land.name}
              count={land.count}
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
            <Rose />
        </div>
          </div>
    </div>
  )
}

function Island({
  id,
  name,
  count,
  selected,
  ratio,
  onSelect,
}: {
  id: string
  name: string
  count: number
  selected: boolean
  ratio: number
  onSelect: (id: string) => void
}) {
  const place = placeFor(id, ratio)
  const label = count === 1 ? '1 book' : `${count} books`
  return (
    <li className="absolute" style={{ top: `${place.top}%`, left: `${place.left}%`, width: `${place.width}%` }}>
      <button
        type="button"
        aria-pressed={selected}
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
          </span>
        </span>
        <span
          className={`absolute top-[8%] inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1 text-[13px] text-[#f4f7fb] backdrop-blur-md ${
            (ANCHORS[id]?.x ?? 50) > 70 ? 'right-[62%]' : 'left-[62%]'
          } ${selected ? 'border-white/25 bg-[#101824]/80' : 'border-white/10 bg-[#101824]/55'}`}
        >
          <span className="font-medium leading-none">{name}</span>
          <span className="text-[11px] leading-none text-[#93a3b5]">{label}</span>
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
        aria-label={`Toward ${name}`}
        className="relative block w-full"
      >
        <span className="relative block">
          <img
            src="/atlas/fog.png?v=shore"
            alt=""
            className={`aspect-square w-full object-contain ${active ? '' : 'opacity-80'}`}
          />
          <span className={`fog-roll ${id === 'fog-south' ? 'fog-roll-south' : ''}`} aria-hidden="true" />
        </span>
        <span className="absolute bottom-[4%] left-1/2 inline-flex -translate-x-1/2 flex-col items-center whitespace-nowrap rounded-2xl border border-white/10 bg-[#101824]/55 px-2.5 py-1 text-center text-[11px] leading-tight text-[#f4f7fb] backdrop-blur-md">
          {name}
          <span className="text-muted">Unread</span>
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
  return (
    <svg viewBox="0 0 80 80" aria-hidden="true" className="pointer-events-none absolute bottom-4 right-4 h-16 w-16 opacity-80">
      <circle cx="40" cy="40" r="30" fill="#121b2e" fillOpacity="0.72" stroke="#e2a85a" strokeWidth="1.2" />
      <circle cx="40" cy="40" r="4" fill="#e2a85a" />
      <path d="M40 14 L44 36 L40 32 L36 36 Z" fill="#f6efe2" />
      <path d="M40 66 L36 44 L40 48 L44 44 Z" fill="#8ea0b8" />
      <path d="M14 40 L36 36 L32 40 L36 44 Z" fill="#8ea0b8" />
      <path d="M66 40 L44 44 L48 40 L44 36 Z" fill="#8ea0b8" />
      <text x="40" y="12" textAnchor="middle" fill="#f6efe2" fontSize="7" fontFamily="serif">
        N
      </text>
    </svg>
  )
}
