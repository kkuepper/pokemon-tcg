import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SUMMARY = { decks: [] }

function response(ok: boolean, body: unknown = SUMMARY) {
  return { ok, status: ok ? 200 : 503, json: async () => body } as Response
}

describe('meta deck summary loading', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => vi.unstubAllGlobals())

  it('a failed fetch can be retried by loadMetaDeckSummary and refresh', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(false))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response(true))
    vi.stubGlobal('fetch', fetchMock)
    const { loadMetaDeckSummary, useMetaDecks } = await import('./useMetaDecks')

    await loadMetaDeckSummary()
    const { payload, loadError, loading, refresh } = useMetaDecks()
    expect(loadError.value).toBe('Failed to load meta decks (503)')
    expect(payload.value).toBeNull()
    expect(loading.value).toBe(false)

    await loadMetaDeckSummary()
    expect(loadError.value).toBe('offline')

    await refresh()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/meta-decks-summary\.json\?v=\d+$/)
    expect(loadError.value).toBeNull()
    expect(payload.value).toEqual(SUMMARY)
  })

  it('shares one in-flight request and does not refetch after success', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(true))
    vi.stubGlobal('fetch', fetchMock)
    const { loadMetaDeckSummary } = await import('./useMetaDecks')
    await Promise.all([loadMetaDeckSummary(), loadMetaDeckSummary()])
    await loadMetaDeckSummary()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
