import { describe, expect, it } from 'vitest'
import { retryKind } from '@bookbound/shared/llm'

const failed = (status: number, detail = '') => new Error(`The language model returned ${status}. ${detail}`)

describe('retryKind', () => {
  it('waits out a per-minute rate limit but gives up on the daily quota', () => {
    expect(retryKind(failed(429, '"quotaId": "EmbedContentRequestsPerMinutePerUserPerProjectPerModel-FreeTier"'))).toBe('rate-limit')
    expect(retryKind(failed(429, '"quotaId": "EmbedContentRequestsPerDayPerUserPerProjectPerModel-FreeTier"'))).toBeNull()
  })

  it('retries a hung request, a dropped connection and server errors', () => {
    expect(retryKind(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))).toBe('transient')
    expect(retryKind(new TypeError('fetch failed'))).toBe('transient')
    expect(retryKind(failed(503))).toBe('transient')
  })

  it('does not retry a bad request', () => {
    expect(retryKind(failed(400, 'API key not valid'))).toBeNull()
  })
})
