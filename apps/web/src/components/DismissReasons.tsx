import { DISMISS_REASONS, type DismissReason } from '@bookbound/shared'

const REASON_LABEL: Record<DismissReason, string> = {
  slow: 'Too slow',
  dark: 'Too dark',
  author: 'Not this author',
  'not-now': 'Not right now',
}

export function dismissedLabel(reason: DismissReason | null): string {
  if (reason === 'not-now') return REASON_LABEL['not-now']
  return reason ? `Not for me · ${REASON_LABEL[reason]}` : 'Not for me'
}

/** What turning this book down will change, so the reader knows before they leave it at that. */
export function dismissedEffect(reason: DismissReason | null, title: string, author: string | undefined): string {
  if (reason === 'not-now') return `${title} can come back in about three months. Books like it are not affected.`
  const gone = `${title} will not be suggested again.`
  if (reason === 'slow') return `${gone} Later bridges will lean away from slow books.`
  if (reason === 'dark') return `${gone} Later bridges will lean away from dark books.`
  if (reason === 'author') return `${gone} Bridges will stop leading to books by ${author ?? 'this author'}.`
  return `${gone} Later bridges will lean a little away from books like it.`
}

export function DismissReasons({
  selected,
  disabled,
  onPick,
}: {
  selected: DismissReason | null
  disabled: boolean
  onPick: (reason: DismissReason) => void
}) {
  return (
    <div role="group" aria-label="Why it is not for you, optional" className="flex flex-wrap gap-2">
      {DISMISS_REASONS.map((reason) => (
        <button
          key={reason}
          type="button"
          aria-pressed={selected === reason}
          disabled={disabled}
          onClick={() => onPick(reason)}
          className={`min-h-10 rounded-full border px-4 text-sm disabled:opacity-60 ${selected === reason ? 'border-amber text-cream' : 'border-control text-muted hover:border-amber hover:text-cream'}`}
        >
          {REASON_LABEL[reason]}
        </button>
      ))}
    </div>
  )
}
