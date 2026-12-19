/** Today in the reader's own time zone, as YYYY-MM-DD. */
export function localToday(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** A YYYY-MM-DD day written out for reading, such as 3 Dec 2026. */
export function readableDay(day: string | null): string | null {
  if (!day) return null
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year!, month! - 1, date!).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}
