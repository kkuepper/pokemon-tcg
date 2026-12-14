import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  canOfferHoldHint,
  canOfferToast,
  emptyStreak,
  hasCoarsePointer,
  HOLD_HINT_MAX,
  isToastUse,
  recordSingleMark,
  TOAST_MOUSE_MESSAGE,
  TOAST_STREAK_GAP_MS,
  TOAST_TOUCH_MESSAGE,
  TOAST_USED_WINDOW_MS,
  toastMessage,
  type TapStreak,
} from './dragHint'
import { defaultDragHintState, withDragged, withHoldShown, withToast } from './dragHintStorage'

function marks(times: number[], sets: string[] | string = 'A1'): boolean[] {
  let streak: TapStreak = emptyStreak()
  return times.map((t, i) => {
    const set = Array.isArray(sets) ? sets[i] : sets
    const r = recordSingleMark(streak, set, t)
    streak = r.streak
    return r.reached
  })
}

describe('toast trigger: 3 single marks in a row', () => {
  it('fires on exactly the third mark, not before', () => {
    expect(marks([0, 1000])).toEqual([false, false])
    expect(marks([0, 1000, 2000])).toEqual([false, false, true])
  })

  it('a gap of exactly 6 s still continues the streak', () => {
    expect(marks([0, TOAST_STREAK_GAP_MS, 2 * TOAST_STREAK_GAP_MS])).toEqual([false, false, true])
  })

  it('a gap over 6 s starts a new streak', () => {
    expect(marks([0, 1000, 1000 + TOAST_STREAK_GAP_MS + 1])).toEqual([false, false, false])
    expect(marks([0, 1000, 8000, 9000, 10000])).toEqual([false, false, false, false, true])
  })

  it('a different set starts a new streak', () => {
    expect(marks([0, 1000, 2000], ['A1', 'A1', 'A2'])).toEqual([false, false, false])
    expect(marks([0, 1000, 2000, 3000], ['A1', 'A2', 'A2', 'A2'])).toEqual([false, false, false, true])
  })

  it('a clock that goes backwards restarts instead of firing', () => {
    expect(marks([5000, 4000, 4500])).toEqual([false, false, false])
  })

  it('stays reached after 3 so a held-back toast can show on the next mark', () => {
    expect(marks([0, 1000, 2000, 3000])).toEqual([false, false, true, true])
  })
})

describe('hint gating', () => {
  it('toast is offered once ever', () => {
    const fresh = defaultDragHintState()
    expect(canOfferToast(fresh)).toBe(true)
    expect(canOfferToast(withToast(fresh, 'shown'))).toBe(false)
    expect(canOfferToast(withToast(fresh, 'dismissed'))).toBe(false)
  })

  it('a successful drag suppresses both hints', () => {
    const dragged = withDragged(defaultDragHintState())
    expect(canOfferToast(dragged)).toBe(false)
    expect(canOfferHoldHint(dragged)).toBe(false)
  })

  it('hold hint shows for the first 3 holds and the counter caps at 3', () => {
    let state = defaultDragHintState()
    for (let i = 0; i < HOLD_HINT_MAX; i++) {
      expect(canOfferHoldHint(state)).toBe(true)
      state = withHoldShown(state)
    }
    expect(state.holds).toBe(3)
    expect(canOfferHoldHint(state)).toBe(false)
    state = withHoldShown(withHoldShown(state))
    expect(state.holds).toBe(3)
  })

  it('toast use counts within 10 minutes of showing it', () => {
    expect(isToastUse(null, 1000)).toBe(false)
    expect(isToastUse(1000, 1000 + TOAST_USED_WINDOW_MS)).toBe(true)
    expect(isToastUse(1000, 1001 + TOAST_USED_WINDOW_MS)).toBe(false)
    expect(isToastUse(1000, 999)).toBe(false)
  })
})

describe('toast wording', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('touch and mouse texts', () => {
    expect(toastMessage(true)).toBe(TOAST_TOUCH_MESSAGE)
    expect(toastMessage(false)).toBe(TOAST_MOUSE_MESSAGE)
    expect(TOAST_TOUCH_MESSAGE).toBe('Marking a lot? Hold a card for a moment, then slide across the others to mark them all at once.')
    expect(TOAST_MOUSE_MESSAGE).toBe('Marking a lot? Click and drag across cards to mark them all at once.')
  })

  it('hasCoarsePointer is false on the server and when matchMedia is missing or throws', () => {
    expect(hasCoarsePointer()).toBe(false)
    vi.stubGlobal('window', {})
    expect(hasCoarsePointer()).toBe(false)
    vi.stubGlobal('window', { matchMedia: () => { throw new Error('nope') } })
    expect(hasCoarsePointer()).toBe(false)
    vi.stubGlobal('window', { matchMedia: (q: string) => ({ matches: q === '(pointer: coarse)' }) })
    expect(hasCoarsePointer()).toBe(true)
  })
})

describe('TrackerView wiring', () => {
  const tracker = readFileSync(resolve('src/views/TrackerView.vue'), 'utf8')

  it('keeps exactly 3 bulk calls and marks dragged next to each of them', () => {
    expect(tracker.match(/setTrackedSource\(dragRangeIds\.value, 'bulk'\)/g)).toHaveLength(3)
    expect(tracker.match(/onMultiCardDragDone\('(mouse|touch)'\)|onMultiCardDragDone\(mouseGestureHeld/g)).toHaveLength(3)
  })

  it('counts single marks from the three one-card branches only', () => {
    expect(tracker.match(/noteSingleCardMark\(/g)).toHaveLength(4) // definition + 3 calls
  })

  it('loads stored hint state on mount, not at setup', () => {
    expect(tracker).toContain('let hintState = defaultDragHintState()')
    expect(tracker).toMatch(/onMounted\(\(\) => \{[^}]*hintState = loadDragHintState\(\)/)
  })

  it('clears the mouse hint timer on gesture end and unmount', () => {
    expect(tracker).toMatch(/function endGesture\(\) \{[^}]*hideHoldHint\(\)/)
    expect(tracker).toMatch(/function hideHoldHint\(\) \{\s*cancelMouseHoldHint\(\)/)
    expect(tracker).toMatch(/onUnmounted\(\(\) => \{[\s\S]*hideHoldHint\(\)[\s\S]*hideToast\(\)/)
  })

  it('the hold label never takes pointer events', () => {
    expect(tracker).toMatch(/v-if="holdHint"\s+class="pointer-events-none fixed/)
  })
})
