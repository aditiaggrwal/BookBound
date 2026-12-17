export class ApiError extends Error {}

const ADMIN_KEY = 'bookbound-review-admin'

/**
 * Tag review is admin-only when BookBound is hosted. Open /review/tags?admin=<REVIEW_ADMIN_TOKEN> once and the
 * token is kept in this browser and sent with review requests.
 */
function reviewAdminToken(): string | null {
  if (typeof window === 'undefined') return null
  const url = new URL(window.location.href)
  const fromUrl = url.searchParams.get('admin')
  if (fromUrl) {
    window.localStorage.setItem(ADMIN_KEY, fromUrl)
    url.searchParams.delete('admin')
    window.history.replaceState(window.history.state, '', url)
  }
  return window.localStorage.getItem(ADMIN_KEY)
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const admin = path.startsWith('/api/review/') ? reviewAdminToken() : null
  const response = await fetch(path, {
    ...init,
    cache: init?.cache ?? 'no-store',
    credentials: 'same-origin',
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...(admin ? { 'x-review-admin': admin } : {}),
      ...init?.headers,
    },
  })
  const body = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) {
    const fallback =
      response.status === 503
        ? 'BookBound is still starting. Wait a moment and try again.'
        : response.status === 429
          ? 'Too many requests. Wait a moment and try again.'
          : 'Something went wrong. Try again.'
    throw new ApiError(body.message ?? fallback)
  }
  return body as T
}
