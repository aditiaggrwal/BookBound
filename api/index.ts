// Vercel function entry. `pnpm build` bundles apps/api/src/hosted.ts into api/app.bundle.mjs,
// so the function does not have to resolve the workspace's TypeScript packages at runtime.

export const config = { runtime: 'nodejs', maxDuration: 60 }

type App = { fetch: (request: Request) => Response | Promise<Response> }

let appPromise: Promise<App> | null = null

function loadApp(): Promise<App> {
  appPromise ??= import('./app.bundle.mjs')
    .then((mod: { default: App }) => mod.default)
    .catch((error: unknown) => {
      appPromise = null
      throw error
    })
  return appPromise
}

/** vercel.json rewrites /api/:path* to /api?__bb_path=:path*; put the original path back for the router. */
function restorePath(request: Request): Request {
  const url = new URL(request.url)
  const path = url.searchParams.get('__bb_path')
  if (path === null) return request
  url.pathname = `/api/${path.replace(/^\/+/, '')}`
  url.searchParams.delete('__bb_path')
  return new Request(url, request)
}

async function handler(request: Request): Promise<Response> {
  try {
    const app = await loadApp()
    return await app.fetch(restorePath(request))
  } catch (error) {
    console.error('API handler crashed.', error)
    return Response.json({ message: 'Something went wrong. Try again.' }, { status: 500 })
  }
}

export default handler
export const GET = handler
export const POST = handler
export const PUT = handler
export const PATCH = handler
export const DELETE = handler
export const OPTIONS = handler
