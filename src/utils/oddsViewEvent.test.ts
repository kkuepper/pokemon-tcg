import { describe, expect, it, vi } from 'vitest'
import { createDisplayDedupe, createOddsViewReporter, type OddsViewDeps } from './oddsViewEvent'

describe('createDisplayDedupe', () => {
  it('reports a card once per display', () => {
    const d = createDisplayDedupe()
    expect(d.shouldReport('A1-035')).toBe(true)
    // re-render, cards.json load replacing the object, route sync re-selecting it
    expect(d.shouldReport('A1-035')).toBe(false)
    expect(d.shouldReport('A1-035')).toBe(false)
    expect(d.shouldReport('A1-036')).toBe(true)
    expect(d.shouldReport('A1-035')).toBe(true) // switching back is a new display
    d.reset() // panel closed / unmounted
    expect(d.shouldReport('A1-035')).toBe(true)
  })
})

function setup(overrides: Partial<OddsViewDeps> = {}) {
  const timers: Array<() => void> = []
  const deps = {
    sendCount: vi.fn(() => true),
    awaitingScript: vi.fn(() => false),
    capture: vi.fn(),
    setTimer: vi.fn((fn: () => void) => { timers.push(fn) }),
    ...overrides,
  }
  return { deps, timers, reporter: createOddsViewReporter(deps) }
}

describe('createOddsViewReporter', () => {
  it('sends one anonymous Palmeta count and the PostHog props', () => {
    const sendCount = vi.fn((_name: string, _count: number) => true)
    const { deps, reporter } = setup({ sendCount })
    reporter.report({ id: 'A1-035', set: 'A1' })
    expect(sendCount.mock.calls).toEqual([['card_odds_viewed', 1]])
    expect(deps.capture).toHaveBeenCalledWith('card_odds_viewed', { card_id: 'A1-035', set: 'A1' })
    expect(reporter.pending().size).toBe(0)
  })

  it('waits for a.js while the queue stub is installed, then sends the summed counts', () => {
    let ready = false
    const sendCount = vi.fn((_name: string, _count: number) => ready)
    const { timers, reporter } = setup({
      sendCount,
      awaitingScript: vi.fn(() => !ready),
    })
    reporter.report({ id: 'A1-035', set: 'A1' })
    reporter.report({ id: 'B2a-094', set: 'B2a' })
    expect([...reporter.pending()]).toEqual([['card_odds_viewed', 2]])
    expect(timers).toHaveLength(1) // one retry timer, not one per report
    ready = true
    sendCount.mockClear()
    timers.shift()!()
    expect(sendCount.mock.calls).toEqual([['card_odds_viewed', 2]])
    expect(reporter.pending().size).toBe(0)
  })

  it('drops the counts when Palmeta is blocked or never arrives', () => {
    const blocked = setup({ sendCount: vi.fn(() => false), awaitingScript: vi.fn(() => false) })
    blocked.reporter.report({ id: 'A1-035', set: 'A1' })
    expect(blocked.reporter.pending().size).toBe(0)
    expect(blocked.timers).toHaveLength(0)

    const stuck = setup({ sendCount: vi.fn(() => false), awaitingScript: vi.fn(() => true), maxRetries: 2 })
    stuck.reporter.report({ id: 'A1-035', set: 'A1' })
    stuck.timers.shift()!()
    stuck.timers.shift()!()
    expect(stuck.reporter.pending().size).toBe(0)
    expect(stuck.timers).toHaveLength(0)
  })

  it('a throwing PostHog or Palmeta never breaks the panel', () => {
    const { reporter } = setup({
      capture: vi.fn(() => { throw new Error('x') }),
      sendCount: vi.fn(() => { throw new Error('y') }),
    })
    expect(() => reporter.report({ id: 'A1-035', set: 'A1' })).not.toThrow()
  })
})

describe('with the real Palmeta gating (analytics.ts)', () => {
  it('holds the count while the index.html queue stub is installed, then sends { name, count } only', async () => {
    vi.resetModules()
    // Same shape as the stub in index.html: every call is pushed onto .q.
    const stub = Object.assign(
      (name: string, value?: unknown) => { stub.q.push([name, value]) },
      { q: [] as unknown[] },
    )
    const win: Record<string, unknown> = { palmetaAnalytics: stub }
    vi.stubGlobal('window', win)
    const { trackPalmetaEvent, cardTrackedAwaitingScript } = await import('../analytics')
    const timers: Array<() => void> = []
    const capture = vi.fn()
    const reporter = createOddsViewReporter({
      sendCount: trackPalmetaEvent,
      awaitingScript: cardTrackedAwaitingScript,
      capture,
      setTimer: (fn) => { timers.push(fn) },
    })

    reporter.report({ id: 'A1-035', set: 'A1' })
    reporter.report({ id: 'A1-036', set: 'A1' })
    expect(stub.q).toEqual([]) // nothing written into the stub
    expect([...reporter.pending()]).toEqual([['card_odds_viewed', 2]])
    expect(capture.mock.calls).toEqual([
      ['card_odds_viewed', { card_id: 'A1-035', set: 'A1' }],
      ['card_odds_viewed', { card_id: 'A1-036', set: 'A1' }],
    ])

    // a.js takes over
    const send = vi.fn()
    win.palmetaAnalytics = send
    timers.shift()!()
    expect(send.mock.calls).toEqual([['event', { name: 'card_odds_viewed', count: 2 }]])
    expect(reporter.pending().size).toBe(0)
    vi.unstubAllGlobals()
  })
})
