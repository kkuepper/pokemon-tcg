import { describe, expect, it, vi } from 'vitest'
import { createDisplayDedupe, createOddsViewReporter, setEventName, type OddsViewDeps } from './oddsViewEvent'

describe('setEventName', () => {
  it('builds a valid Palmeta counter name', () => {
    expect(setEventName('A1')).toBe('card_odds_viewed_a1')
    expect(setEventName('B4b')).toBe('card_odds_viewed_b4b')
    expect(setEventName('PROMO-A')).toBe('card_odds_viewed_promo_a')
    expect(setEventName('X'.repeat(20))).toBeNull() // > 32 chars
  })
})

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
  it('sends the total and per-set Palmeta counts and the PostHog props', () => {
    const sendCount = vi.fn((_name: string, _count: number) => true)
    const { deps, reporter } = setup({ sendCount })
    reporter.report({ id: 'A1-035', set: 'A1' })
    expect(sendCount.mock.calls).toEqual([['card_odds_viewed', 1], ['card_odds_viewed_a1', 1]])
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
    expect([...reporter.pending()]).toEqual([['card_odds_viewed', 2], ['card_odds_viewed_a1', 1], ['card_odds_viewed_b2a', 1]])
    expect(timers).toHaveLength(1) // one retry timer, not one per report
    ready = true
    sendCount.mockClear()
    timers.shift()!()
    expect(sendCount.mock.calls).toEqual([['card_odds_viewed', 2], ['card_odds_viewed_a1', 1], ['card_odds_viewed_b2a', 1]])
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
