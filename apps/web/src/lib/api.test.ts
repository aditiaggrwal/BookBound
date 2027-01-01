import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const reply = (status = 200) => new Response('{}', { status })

describe('api', () => {
  let calls: string[]
  let settle: (response: Response) => void
  let api: typeof import('./api').api

  beforeEach(async () => {
    calls = []
    vi.stubGlobal('fetch', (path: string) => {
      calls.push(path)
      return path === '/api/session' ? new Promise<Response>((resolve) => (settle = resolve)) : Promise.resolve(reply())
    })
    vi.resetModules()
    api = (await import('./api')).api
  })
  afterEach(() => vi.unstubAllGlobals())

  it('settles one session before the requests a page opens with', async () => {
    const opening = Promise.all([api('/api/map'), api('/api/bridges'), api('/api/library')])
    await Promise.resolve()
    expect(calls).toEqual(['/api/session'])
    settle(reply())
    await opening
    await api('/api/map')
    expect(calls).toEqual(['/api/session', '/api/map', '/api/bridges', '/api/library', '/api/map'])
  })

  it('does not start a session to read the account or sign in', async () => {
    await api('/api/account')
    await api('/api/account/signin', { method: 'POST' })
    expect(calls).not.toContain('/api/session')
  })

  it('goes ahead when the session request fails, and tries again next time', async () => {
    const first = api('/api/map')
    settle(reply(503))
    await first
    const second = api('/api/map')
    settle(reply())
    await second
    expect(calls).toEqual(['/api/session', '/api/map', '/api/session', '/api/map'])
  })
})
