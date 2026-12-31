export class ApiError extends Error {}

let session: Promise<void> | null = null

// A page sends several requests as it opens. For a new visitor each would arrive without a session and start its
// own guest library, so one request settles the session first and the rest wait for it. If it fails, they go
// ahead and report the problem themselves, and the next request tries again.
function ready(): Promise<void> {
  session ??= fetch('/api/session', { method: 'POST', cache: 'no-store', credentials: 'same-origin' }).then(
    (response) => {
      if (!response.ok) session = null
    },
    () => {
      session = null
    },
  )
  return session
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  // Reading the account or signing in must not start a guest library, so those requests do not wait for one.
  if (!path.startsWith('/api/account')) await ready()
  const response = await fetch(path, {
    ...init,
    cache: init?.cache ?? 'no-store',
    credentials: 'same-origin',
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
  })
  const body = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) {
    throw new ApiError(body.message ?? 'Something went wrong. Try again.')
  }
  return body as T
}
