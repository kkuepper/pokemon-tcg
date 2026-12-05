import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DECK_PAGE_TRACKER_BUILD,
  DECK_PAGE_TRACKER_MISSING,
  META_DECK_MATCHUP_CLICK,
  META_DECK_QR_SAVE,
  META_DECK_QR_VIEW,
  META_DECK_VARIANT_OPEN,
  META_DECK_CLICK_CARD,
  META_DECK_CLICK_LIMITLESS,
  META_DECK_CLICK_TRACKER,
  META_DECK_EVENT_NAMES,
  META_SORT_COST,
  META_SORT_PLAYED,
  META_DECK_OPEN,
  PALMETA_EVENT_NAME,
  trackMetaDeckCount,
} from './metaDeckEvents'
import { GA_DISABLE_KEY } from '../analytics'

function stubPalmeta(send: unknown) {
  const store: Record<string, string> = {}
  const cookies = new Map<string, string>()
  const loc = {
    pathname: '/pokemon-tcg/meta-decks',
    search: '',
    hash: '',
    href: 'https://kkuepper.github.io/pokemon-tcg/meta-decks',
  }
  const win: Record<string, unknown> = { palmetaAnalytics: send }
  vi.stubGlobal('window', win)
  vi.stubGlobal('location', loc)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value },
    removeItem: (key: string) => { delete store[key] },
  })
  vi.stubGlobal('document', {
    createElement: () => ({}),
    head: { appendChild: () => {} },
    get cookie() {
      return [...cookies.entries()].map(([key, value]) => `${key}=${value}`).join('; ')
    },
    set cookie(value: string) {
      const [pair, ...attrs] = value.split(';').map((part) => part.trim())
      const eq = pair.indexOf('=')
      const name = pair.slice(0, eq)
      const stored = pair.slice(eq + 1)
      const maxAge = attrs.find((attr) => attr.toLowerCase().startsWith('max-age='))
      if (maxAge && Number(maxAge.split('=')[1]) <= 0) cookies.delete(name)
      else cookies.set(name, stored)
    },
  })
  return win
}

describe('meta-decks Palmeta events', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('names are count-only Palmeta names (pattern, ≤ 32 chars)', () => {
    expect(META_DECK_EVENT_NAMES).toEqual([
      META_DECK_CLICK_TRACKER,
      META_DECK_CLICK_CARD,
      META_DECK_CLICK_LIMITLESS,
      META_SORT_COST,
      META_SORT_PLAYED,
      META_DECK_OPEN,
      META_DECK_QR_VIEW,
      META_DECK_QR_SAVE,
      META_DECK_VARIANT_OPEN,
      META_DECK_MATCHUP_CLICK,
      DECK_PAGE_TRACKER_BUILD,
      DECK_PAGE_TRACKER_MISSING,
    ])
    for (const name of META_DECK_EVENT_NAMES) {
      expect(name).toMatch(PALMETA_EVENT_NAME)
      expect(name.length).toBeLessThanOrEqual(32)
    }
    expect(META_DECK_CLICK_TRACKER).toBe('meta_deck_click_tracker')
    expect(META_DECK_CLICK_CARD).toBe('meta_deck_click_card')
    expect(META_DECK_CLICK_LIMITLESS).toBe('meta_deck_click_limitless')
    expect(META_SORT_COST).toBe('meta_sort_cost')
    expect(META_SORT_PLAYED).toBe('meta_sort_played')
    expect(META_DECK_OPEN).toBe('meta_deck_open')
    expect([META_DECK_QR_VIEW, META_DECK_QR_SAVE, META_DECK_VARIANT_OPEN, META_DECK_MATCHUP_CLICK, DECK_PAGE_TRACKER_BUILD, DECK_PAGE_TRACKER_MISSING]).toEqual([
      'meta_deck_qr_view',
      'meta_deck_qr_save',
      'meta_deck_variant_open',
      'meta_deck_matchup_click',
      'deck_page_tracker_build',
      'deck_page_tracker_missing',
    ])
    expect(new Set(META_DECK_EVENT_NAMES).size).toBe(META_DECK_EVENT_NAMES.length)
  })

  it('sends { name, count } after a decline and after Off, with no other properties', async () => {
    const setVisitors = vi.fn()
    const send = Object.assign(vi.fn(), { setVisitors })
    const win = stubPalmeta(send)
    const { declineAnalytics, trackPageView, withdrawAnalytics } = await import('../analytics')

    declineAnalytics()
    trackPageView()
    trackMetaDeckCount(META_DECK_CLICK_TRACKER)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('event', { name: 'meta_deck_click_tracker', count: 1 })
    expect(Object.keys(send.mock.calls[0][1] as object).sort()).toEqual(['count', 'name'])

    send.mockClear()
    withdrawAnalytics()
    trackPageView()
    trackMetaDeckCount(META_DECK_CLICK_LIMITLESS)
    expect(send).toHaveBeenCalledWith('event', { name: 'meta_deck_click_limitless', count: 1 })
    expect(win[GA_DISABLE_KEY]).toBe(true)
  })

  it('does not write an event into the index.html queue stub', () => {
    const q: unknown[] = []
    const stub = Object.assign((...args: unknown[]) => { q.push(args) }, { q })
    stubPalmeta(stub)
    trackMetaDeckCount(META_DECK_CLICK_CARD)
    expect(q.some((entry) => Array.isArray(entry) && entry[0] === 'event')).toBe(false)
  })
})
