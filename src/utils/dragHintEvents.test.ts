import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DRAG_HINT_EVENT_NAMES,
  DRAG_HINT_HOLD_SHOWN,
  DRAG_HINT_HOLD_USED,
  DRAG_HINT_TOAST_CLOSED,
  DRAG_HINT_TOAST_SHOWN,
  DRAG_HINT_TOAST_USED,
  trackDragHintCount,
} from './dragHintEvents'
import { PALMETA_EVENT_NAME } from './metaDeckEvents'

describe('drag hint Palmeta events', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('names are count-only Palmeta names (pattern, ≤ 32 chars)', () => {
    expect(DRAG_HINT_EVENT_NAMES).toEqual([
      'drag_hint_toast_shown',
      'drag_hint_toast_closed',
      'drag_hint_toast_used',
      'drag_hint_hold_shown',
      'drag_hint_hold_used',
    ])
    expect([DRAG_HINT_TOAST_SHOWN, DRAG_HINT_TOAST_CLOSED, DRAG_HINT_TOAST_USED, DRAG_HINT_HOLD_SHOWN, DRAG_HINT_HOLD_USED])
      .toEqual([...DRAG_HINT_EVENT_NAMES])
    for (const name of DRAG_HINT_EVENT_NAMES) {
      expect(name).toMatch(PALMETA_EVENT_NAME)
      expect(name.length).toBeLessThanOrEqual(32)
    }
    expect(new Set(DRAG_HINT_EVENT_NAMES).size).toBe(DRAG_HINT_EVENT_NAMES.length)
  })

  it('sends only { name, count }', () => {
    const send = vi.fn()
    vi.stubGlobal('window', { palmetaAnalytics: send })
    trackDragHintCount(DRAG_HINT_HOLD_SHOWN)
    expect(send).toHaveBeenCalledWith('event', { name: 'drag_hint_hold_shown', count: 1 })
    expect(Object.keys(send.mock.calls[0][1] as object).sort()).toEqual(['count', 'name'])
  })

  it('never throws without a window (server)', () => {
    expect(() => trackDragHintCount(DRAG_HINT_TOAST_SHOWN)).not.toThrow()
  })
})
