import { useState, type KeyboardEvent, type PointerEvent } from 'react'

const STAR = 'M12 2.8l2.75 5.9 6.45.8-4.75 4.45 1.2 6.4L12 17.2l-5.65 3.15 1.2-6.4L2.8 9.5l6.45-.8Z'

function Stars({ className }: { className: string }) {
  return (
    <span className={`flex ${className}`} aria-hidden="true">
      {Array.from({ length: 5 }, (_, index) => (
        <svg key={index} viewBox="0 0 24 24" className="h-[var(--star)] w-[var(--star)] shrink-0">
          <path d={STAR} fill="currentColor" />
        </svg>
      ))}
    </span>
  )
}

function words(value: number | null) {
  if (value === null) return 'Not rated'
  return `${value} ${value === 1 ? 'star' : 'stars'}`
}

/**
 * Five stars in half steps. Click the left or right half of a star; with the keyboard, arrow keys move half a star
 * and Backspace clears. One tab stop, so a long library is not hundreds of stops.
 */
export function StarRating({
  value,
  onChange,
  label,
  size = 22,
  disabled = false,
}: {
  value: number | null
  onChange: (value: number | null) => void
  label: string
  size?: number
  disabled?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover ?? value ?? 0

  function fromPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    return Math.max(0.5, Math.ceil(share * 10) / 2)
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const current = value ?? 0
    let next: number | null | undefined
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(5, current + 0.5)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = current <= 0.5 ? null : current - 0.5
    else if (event.key === 'Home') next = 0.5
    else if (event.key === 'End') next = 5
    else if (event.key === 'Backspace' || event.key === 'Delete' || event.key === '0') next = null
    else if (/^[1-5]$/.test(event.key)) next = Number(event.key)
    if (next === undefined) return
    event.preventDefault()
    if (next !== value) onChange(next)
  }

  return (
    <div className="flex items-center gap-3">
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={value ?? 0}
        aria-valuetext={words(value)}
        aria-disabled={disabled || undefined}
        style={{ ['--star' as string]: `${size}px` }}
        className={`relative cursor-pointer rounded-md ${disabled ? 'pointer-events-none opacity-50' : ''}`}
        onPointerMove={(event) => setHover(fromPointer(event))}
        onPointerLeave={() => setHover(null)}
        onClick={(event) => {
          const next = fromPointer(event as unknown as PointerEvent<HTMLDivElement>)
          // Clicking the rating it already has clears it, the way most star widgets work.
          onChange(next === value ? null : next)
        }}
        onKeyDown={onKey}
      >
        <Stars className="text-white/15" />
        <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${(shown / 5) * 100}%` }}>
          <Stars className={hover === null ? 'text-amber' : 'text-amber/75'} />
        </span>
      </div>
      <span className="min-w-[4.5rem] text-xs text-muted" aria-hidden="true">
        {hover !== null ? words(hover) : words(value)}
      </span>
    </div>
  )
}
