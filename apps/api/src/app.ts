import { Hono } from 'hono'
import type { Database } from '@bookbound/db'
import { HttpError, limit } from './http'
import {
  addFavorite,
  batchSummary,
  completeBatch,
  createBatch,
  importRowsForBatch,
  resolveImportRow,
  reviewRows,
  searchCatalog,
} from './import/service'
import type { ReviewAction } from './import/match'
import { getUser } from './session'
import { changePassword, readAccount, signIn, signOut, signUp } from './account/service'
import { addLibraryBook, exportLibrary, markBookRead, removeLibraryBook, updateLibraryBook } from './library/service'
import { isBridgeSource, isDismissReason, libraryCsv } from '@bookbound/shared'
import { bookDetail } from './books/service'
import { readMap } from './atlas/service'
import { bridgeAnchors, bridgeSource, bridgeSteering, dismissBridge, generateBridge, keptBridges, listBridges, nextBridge, openBridge, removeBridge, saveBridge, setBridgeSource, waitingBridge } from './bridges/service'
import { judgeTags, librarySummary, listLibrary, loadReviewSeed, retryTagging, reviewSet } from './review/service'

export function createApp(state: { db: Database | null }) {
  const app = new Hono()

  app.onError((error, c) => {
    if (error instanceof HttpError) return c.json({ message: error.message }, error.status as 400)
    console.error(error)
    return c.json({ message: 'Something went wrong. Try again.' }, 500)
  })

  app.use('*', async (c, next) => {
    const length = Number(c.req.header('content-length') ?? 0)
    if (length > 2_000_000) return c.json({ message: 'That upload is too large. Send a smaller batch.' }, 413)
    await next()
  })

  app.get('/api/health', (c) => c.json({ ok: state.db !== null }))

  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health') return next()
    if (!state.db) return c.json({ message: 'BookBound is still connecting to its database.' }, 503)
    await next()
  })

  // Requests that change something must come from BookBound's own pages, not from a form on another site.
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('sec-fetch-site') === 'cross-site') {
      return c.json({ message: 'That request came from another site.' }, 403)
    }
    await next()
  })

  const db = () => {
    if (!state.db) throw new HttpError('BookBound is still connecting to its database.', 503)
    return state.db
  }

  // Settles whose library this browser has, starting a guest one if needed, before a page asks for the rest.
  app.post('/api/session', async (c) => {
    await getUser(c, db())
    return c.json({ ok: true })
  })

  app.post('/api/import/batches', async (c) => {
    const user = await getUser(c, db())
    limit(`import:${user.id}`, 30, 60 * 60 * 1000)
    const body = await c.req.json().catch(() => null)
    const totalRows = body && typeof body === 'object' && 'totalRows' in body ? Number(body.totalRows) : NaN
    const useReviewText = Boolean(body && typeof body === 'object' && 'useReviewText' in body && body.useReviewText)
    const id = await createBatch(db(), user.id, totalRows, useReviewText)
    return c.json({ batchId: id })
  })

  app.post('/api/import/batches/:id/rows', async (c) => {
    const user = await getUser(c, db())
    limit(`rows:${user.id}`, 400, 60 * 60 * 1000)
    const body = await c.req.json().catch(() => null)
    const rows = body && typeof body === 'object' && 'rows' in body && Array.isArray(body.rows) ? body.rows : null
    if (!rows) throw new HttpError('Send the books as a list.', 400)
    const results = await importRowsForBatch(db(), user.id, c.req.param('id'), rows)
    return c.json({ results })
  })

  app.get('/api/import/batches/:id', async (c) => {
    const user = await getUser(c, db())
    return c.json(await batchSummary(db(), user.id, c.req.param('id')))
  })

  app.get('/api/import/batches/:id/rows', async (c) => {
    const user = await getUser(c, db())
    return c.json({ rows: await reviewRows(db(), user.id, c.req.param('id')) })
  })

  app.post('/api/import/batches/:id/complete', async (c) => {
    const user = await getUser(c, db())
    return c.json(await completeBatch(db(), user.id, c.req.param('id')))
  })

  app.post('/api/import/rows/:id/:action', async (c) => {
    const user = await getUser(c, db())
    const action = c.req.param('action')
    if (action !== 'accept' && action !== 'skip' && action !== 'choose') {
      throw new HttpError('That action is not available.', 404)
    }
    const body = action === 'choose' ? await c.req.json().catch(() => null) : null
    const chosen = body && typeof body === 'object' && 'candidate' in body ? body.candidate : undefined
    const result = await resolveImportRow(db(), user.id, c.req.param('id'), action as ReviewAction, chosen)
    return c.json(result)
  })

  app.get('/api/books/search', async (c) => {
    const user = await getUser(c, db())
    limit(`search:${user.id}`, 40, 60 * 1000)
    const query = c.req.query('q') ?? ''
    return c.json({ results: await searchCatalog(db(), query) })
  })

  app.get('/api/books/:id', async (c) => {
    const user = await getUser(c, db())
    return c.json({ book: await bookDetail(db(), user.id, c.req.param('id')) })
  })

  app.put('/api/books/:id/read', async (c) => {
    const user = await getUser(c, db())
    return c.json(await markBookRead(db(), user.id, c.req.param('id'), await c.req.json().catch(() => null)))
  })

  app.get('/api/library/summary', async (c) => {
    const user = await getUser(c, db())
    return c.json(await librarySummary(db(), user.id))
  })

  app.get('/api/library', async (c) => {
    const user = await getUser(c, db())
    const offset = Math.max(0, Number(c.req.query('offset') ?? 0) || 0)
    const limitCount = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 100) || 100))
    const shelf = c.req.query('shelf') || undefined
    const query = c.req.query('q')?.slice(0, 120) || undefined
    return c.json(await listLibrary(db(), user.id, offset, limitCount, { shelf, query }))
  })

  app.post('/api/library/favorites', async (c) => {
    const user = await getUser(c, db())
    const body = await c.req.json().catch(() => null)
    if (!body || typeof body !== 'object' || !('candidate' in body)) {
      throw new HttpError('Choose a book from the search results.', 400)
    }
    const rating = 'rating' in body && typeof body.rating === 'number' ? body.rating : 5
    if (rating !== null && (rating < 0.5 || rating > 5)) throw new HttpError('Choose a rating from 1 to 5.', 400)
    return c.json(await addFavorite(db(), user.id, body.candidate, rating))
  })

  app.get('/api/account', async (c) => c.json(await readAccount(c, db())))

  app.post('/api/account/signup', async (c) => c.json(await signUp(c, db(), await c.req.json().catch(() => null))))

  app.post('/api/account/signin', async (c) => c.json(await signIn(c, db(), await c.req.json().catch(() => null))))

  app.post('/api/account/signout', async (c) => c.json(await signOut(c, db())))

  app.post('/api/account/password', async (c) => c.json(await changePassword(c, db(), await c.req.json().catch(() => null))))

  app.get('/api/library/export', async (c) => {
    const user = await getUser(c, db())
    limit(`export:${user.id}`, 30, 60 * 60 * 1000)
    const rows = await exportLibrary(db(), user.id)
    const day = new Date().toISOString().slice(0, 10)
    if (c.req.query('format') === 'json') {
      c.header('content-disposition', `attachment; filename="bookbound-library-${day}.json"`)
      return c.json({ exportedAt: new Date().toISOString(), books: rows })
    }
    c.header('content-type', 'text/csv; charset=utf-8')
    c.header('content-disposition', `attachment; filename="bookbound-library-${day}.csv"`)
    return c.body(libraryCsv(rows))
  })

  app.post('/api/library/books', async (c) => {
    const user = await getUser(c, db())
    limit(`add:${user.id}`, 120, 60 * 60 * 1000)
    return c.json(await addLibraryBook(db(), user.id, await c.req.json().catch(() => null)))
  })

  app.patch('/api/library/:userBookId', async (c) => {
    const user = await getUser(c, db())
    const body = await c.req.json().catch(() => null)
    return c.json(await updateLibraryBook(db(), user.id, c.req.param('userBookId'), body))
  })

  app.delete('/api/library/:userBookId', async (c) => {
    const user = await getUser(c, db())
    await removeLibraryBook(db(), user.id, c.req.param('userBookId'))
    return c.json({ ok: true })
  })

  app.post('/api/library/:bookId/retry', async (c) => {
    const user = await getUser(c, db())
    await retryTagging(db(), user.id, c.req.param('bookId'))
    return c.json({ ok: true })
  })

  app.post('/api/review/seed', async (c) => {
    await getUser(c, db())
    return c.json(await loadReviewSeed(db()))
  })

  app.get('/api/map', async (c) => {
    const user = await getUser(c, db())
    return c.json(await readMap(db(), user.id))
  })

  app.get('/api/bridges/anchors', async (c) => {
    const user = await getUser(c, db())
    return c.json({ anchors: await bridgeAnchors(db(), user.id) })
  })

  app.get('/api/bridges/source', async (c) => {
    const user = await getUser(c, db())
    return c.json({ source: await bridgeSource(db(), user.id) })
  })

  app.get('/api/bridges/steering', async (c) => {
    const user = await getUser(c, db())
    return c.json(await bridgeSteering(db(), user.id))
  })

  app.put('/api/bridges/source', async (c) => {
    const user = await getUser(c, db())
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown> | null
    if (!isBridgeSource(body?.source)) throw new HttpError('Choose discover or shelf.', 400)
    return c.json({ source: await setBridgeSource(db(), user.id, body.source) })
  })

  app.get('/api/bridges/waiting', async (c) => {
    const user = await getUser(c, db())
    limit(`bridge:${user.id}`, 60, 60 * 60 * 1000)
    return c.json(await waitingBridge(db(), user.id))
  })

  app.get('/api/bridges', async (c) => {
    const user = await getUser(c, db())
    if (c.req.query('kept')) return c.json({ bridges: await keptBridges(db(), user.id) })
    return c.json({ bridges: await listBridges(db(), user.id, c.req.query('anchor') || undefined) })
  })

  app.post('/api/bridges', async (c) => {
    const user = await getUser(c, db())
    limit(`bridge:${user.id}`, 60, 60 * 60 * 1000)
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown> | null
    const anchorBookId = typeof body?.anchorBookId === 'string' ? body.anchorBookId : undefined
    const skip = Array.isArray(body?.skip) ? body.skip.filter((id): id is string => typeof id === 'string').slice(0, 100) : []
    const source = isBridgeSource(body?.source) ? body.source : undefined
    return c.json(await generateBridge(db(), user.id, { anchorBookId, skip, source }))
  })

  app.get('/api/bridges/:id', async (c) => {
    const user = await getUser(c, db())
    return c.json({ bridge: await openBridge(db(), user.id, c.req.param('id')) })
  })

  app.post('/api/bridges/:id/save', async (c) => {
    const user = await getUser(c, db())
    return c.json({ bridge: await saveBridge(db(), user.id, c.req.param('id')) })
  })

  app.post('/api/bridges/:id/next', async (c) => {
    const user = await getUser(c, db())
    return c.json(await nextBridge(db(), user.id, c.req.param('id')))
  })

  app.post('/api/bridges/:id/dismiss', async (c) => {
    const user = await getUser(c, db())
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown> | null
    const reason = body?.reason ?? null
    if (reason !== null && !isDismissReason(reason)) throw new HttpError('Choose too slow, too dark, not this author or not right now.', 400)
    return c.json({ bridge: await dismissBridge(db(), user.id, c.req.param('id'), reason) })
  })

  app.delete('/api/bridges/:id', async (c) => {
    const user = await getUser(c, db())
    await removeBridge(db(), user.id, c.req.param('id'))
    return c.json({ ok: true })
  })

  app.get('/api/review/tags', async (c) => {
    await getUser(c, db())
    return c.json(await reviewSet(db()))
  })

  app.post('/api/review/tags', async (c) => {
    const user = await getUser(c, db())
    const body = await c.req.json().catch(() => null)
    if (!body || typeof body !== 'object' || typeof body.bookId !== 'string' || typeof body.accurate !== 'boolean') {
      throw new HttpError('Mark the tags accurate or not.', 400)
    }
    await judgeTags(db(), user.id, body.bookId, body.accurate)
    return c.json({ ok: true })
  })

  return app
}
