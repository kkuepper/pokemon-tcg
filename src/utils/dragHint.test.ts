import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  canOfferHoldHint,
  canOfferToast,
  emptyStreak,
  HOLD_HINT_MAX,
  isGhostMouseEvent,
  isToastUse,
  recordSingleMark,
  TOAST_MOUSE_MESSAGE,
  TOAST_STREAK_GAP_MS,
  TOAST_TOP_GAP_PX,
  TOAST_TOUCH_MESSAGE,
  toastTopOffset,
  TOAST_USED_WINDOW_MS,
  toastMessage,
  TOUCH_HOLD_HINT_MS,
  touchHoldHintDelay,
  TOUCH_MOUSE_COMPAT_MS,
  type TapStreak,
} from './dragHint'
import { defaultDragHintState, withDragged, withHoldShown, withToast } from './dragHintStorage'

/** Each mark is a different card unless `ids` says otherwise. */
function marks(times: number[], sets: string[] | string = 'A1', ids?: string[]): boolean[] {
  let streak: TapStreak = emptyStreak()
  return times.map((t, i) => {
    const set = Array.isArray(sets) ? sets[i] : sets
    const r = recordSingleMark(streak, set, t, ids ? ids[i] : `card-${i}`)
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

  it('tapping the same card again does not count', () => {
    expect(marks([0, 1000, 2000], 'A1', ['x', 'x', 'x'])).toEqual([false, false, false])
    expect(marks([0, 1000, 2000, 3000], 'A1', ['x', 'y', 'x', 'y'])).toEqual([false, false, false, false])
    expect(marks([0, 1000, 2000, 3000], 'A1', ['x', 'x', 'y', 'z'])).toEqual([false, false, false, true])
  })

  it('a repeat tap leaves the streak untouched (no count, no new gap start)', () => {
    const first = recordSingleMark(emptyStreak(), 'A1', 0, 'x').streak
    const repeat = recordSingleMark(first, 'A1', 5000, 'x')
    expect(repeat.reached).toBe(false)
    expect(repeat.streak).toBe(first)
  })

  it('a card counted in an earlier streak counts again in a new one', () => {
    expect(marks([0, 1000, 1000 + TOAST_STREAK_GAP_MS + 1, 9000, 10000], 'A1', ['x', 'y', 'x', 'y', 'z']))
      .toEqual([false, false, false, false, true])
    expect(marks([0, 1000, 2000, 3000], ['A1', 'A2', 'A2', 'A2'], ['x', 'x', 'y', 'z']))
      .toEqual([false, false, false, true])
  })
})

describe('ghost mouse events after a tap', () => {
  it('(a) sourceCapabilities with firesTouchEvents true is a ghost, even long after any touch', () => {
    expect(isGhostMouseEvent({ sourceCapabilities: { firesTouchEvents: true } }, Number.NEGATIVE_INFINITY, 1e9)).toBe(true)
    expect(isGhostMouseEvent({ sourceCapabilities: { firesTouchEvents: true } }, 1000, 1000 + 60_000)).toBe(true)
  })

  it('(b) sourceCapabilities with firesTouchEvents false is a real mouse, even within 1 s of a touch', () => {
    const mouse = { sourceCapabilities: { firesTouchEvents: false } }
    expect(isGhostMouseEvent(mouse, 1000, 1000)).toBe(false)
    expect(isGhostMouseEvent(mouse, 1000, 1150)).toBe(false)
    expect(isGhostMouseEvent(mouse, 1000, 1000 + TOUCH_MOUSE_COMPAT_MS - 1)).toBe(false)
    expect(isGhostMouseEvent(mouse, Number.NEGATIVE_INFINITY, 1e9)).toBe(false)
    // Present without the flag: still decided by the object, not the clock.
    expect(isGhostMouseEvent({ sourceCapabilities: {} }, 1000, 1150)).toBe(false)
  })

  it('(c) without sourceCapabilities (Safari, Firefox), anything within 1 s of the last touch is a ghost', () => {
    expect(isGhostMouseEvent({}, 1000, 1150)).toBe(true)
    expect(isGhostMouseEvent({ sourceCapabilities: null }, 1000, 1300)).toBe(true)
    expect(isGhostMouseEvent({ sourceCapabilities: undefined }, 1000, 1300)).toBe(true)
    expect(isGhostMouseEvent(undefined, 1000, 1000 + TOUCH_MOUSE_COMPAT_MS - 1)).toBe(true)
    expect(isGhostMouseEvent(undefined, 1000, 1000 + TOUCH_MOUSE_COMPAT_MS)).toBe(false)
    expect(isGhostMouseEvent({ sourceCapabilities: null }, 0, TOUCH_MOUSE_COMPAT_MS)).toBe(false)
    expect(isGhostMouseEvent(undefined, Number.NEGATIVE_INFINITY, 0)).toBe(false)
  })

  it('a clock that went backwards is not treated as a recent touch', () => {
    expect(isGhostMouseEvent({}, 5000, 4000)).toBe(false)
  })
})

describe('top toast offset below the site header', () => {
  it('sits the gap below the header bottom while the header is on screen', () => {
    expect(toastTopOffset(73)).toBe(73 + TOAST_TOP_GAP_PX)
    expect(toastTopOffset(72.4)).toBe(73 + TOAST_TOP_GAP_PX)
    expect(toastTopOffset(118)).toBe(118 + TOAST_TOP_GAP_PX) // wrapped nav on phones
  })

  it('follows the header as it scrolls away, down to the gap from the viewport top', () => {
    expect(toastTopOffset(20)).toBe(20 + TOAST_TOP_GAP_PX)
    expect(toastTopOffset(0)).toBe(TOAST_TOP_GAP_PX)
    expect(toastTopOffset(-400)).toBe(TOAST_TOP_GAP_PX)
  })

  it('no header (or an unusable measurement) falls back to the gap', () => {
    expect(toastTopOffset(null)).toBe(TOAST_TOP_GAP_PX)
    expect(toastTopOffset(undefined)).toBe(TOAST_TOP_GAP_PX)
    expect(toastTopOffset(Number.NaN)).toBe(TOAST_TOP_GAP_PX)
  })
})

describe('touch hold label timing', () => {
  it('waits until the finger has been down 300 ms in total', () => {
    expect(TOUCH_HOLD_HINT_MS).toBe(300)
    // The drag starts at 150 ms, the label 150 ms later.
    expect(touchHoldHintDelay(1000, 1150)).toBe(150)
    expect(touchHoldHintDelay(1000, 1300)).toBe(0)
    expect(touchHoldHintDelay(1000, 2000)).toBe(0)
  })

  it('never waits longer than 300 ms, even if the clock went backwards', () => {
    expect(touchHoldHintDelay(1000, 500)).toBe(TOUCH_HOLD_HINT_MS)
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
  it('follows the input that triggered the toast', () => {
    expect(toastMessage('touch')).toBe(TOAST_TOUCH_MESSAGE)
    expect(toastMessage('mouse')).toBe(TOAST_MOUSE_MESSAGE)
    expect(TOAST_TOUCH_MESSAGE).toBe('Marking a lot? Hold a card for a moment, then slide across the others to mark them all at once.')
    expect(TOAST_MOUSE_MESSAGE).toBe('Marking a lot? Click and drag across cards to mark them all at once.')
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

  it('clears the hold hint timer on gesture end and unmount', () => {
    expect(tracker).toMatch(/function endGesture\(\) \{[^}]*hideHoldHint\(\)/)
    expect(tracker).toMatch(/function hideHoldHint\(\) \{\s*cancelHoldHintTimer\(\)/)
    expect(tracker).toMatch(/onUnmounted\(\(\) => \{[\s\S]*hideHoldHint\(\)[\s\S]*hideToast\(\)/)
  })

  it('the hold label never takes pointer events', () => {
    expect(tracker).toMatch(/v-if="holdHint"\s+class="pointer-events-none fixed/)
  })

  function fnBody(name: string): string {
    const start = tracker.indexOf(`function ${name}(`)
    expect(start).toBeGreaterThan(-1)
    const next = tracker.indexOf('\nfunction ', start + 1)
    const end = tracker.indexOf('\n}\n', start)
    return tracker.slice(start, next === -1 ? end : Math.min(next, end))
  }

  it('ignores the ghost mousedown after a tap before anything else', () => {
    const body = fnBody('onCardMouseDown')
    const ghost = body.indexOf('isGhostMouseEvent(')
    expect(ghost).toBeGreaterThan(-1)
    expect(body.slice(ghost)).toMatch(/^isGhostMouseEvent\([^\n]*lastTouchAt, Date\.now\(\)\)\) return/)
    for (const later of ['gestureState.value = ', 'setOwned(', 'holdCardTrackedFlush(']) {
      expect(body.indexOf(later)).toBeGreaterThan(ghost)
    }
  })

  it('the ghost check is the only mouse-vs-touch timing rule (real mouse near a touch still counts)', () => {
    expect(tracker).not.toContain('TOUCH_MOUSE_COMPAT_MS')
    expect(tracker.match(/lastTouchAt/g)?.length).toBeGreaterThan(0)
    expect(fnBody('noteSingleCardMark')).not.toMatch(/lastTouchAt/)
    expect(fnBody('onWindowMouseUp')).not.toMatch(/lastTouchAt/)
    expect(tracker.match(/isGhostMouseEvent\(/g)).toHaveLength(1)
  })

  it('a mouseup without a mouse gesture (e.g. the ghost after a tap) does nothing', () => {
    expect(fnBody('onWindowMouseUp')).toMatch(/^function onWindowMouseUp\(\) \{\n(\s*\/\/[^\n]*\n)*\s*if \(!mouseGestureHeld\) return\n/)
  })

  it('touchcancel ends the gesture, undoes its marks and releases its own flush hold once', () => {
    expect(tracker).toContain("window.addEventListener('touchcancel', onWindowTouchCancel")
    expect(tracker).toContain("window.removeEventListener('touchcancel', onWindowTouchCancel)")
    const body = fnBody('onWindowTouchCancel')
    expect(body).toMatch(/if \(!touchGestureHeld\) \{ hideHoldHint\(\); return \}/)
    expect(body).toMatch(/'pending'[\s\S]*setOwned\(pendingCard\.id, !touchOptimisticState\)/)
    expect(body).toMatch(/'dragging'[\s\S]*setOwned\(id, preDragSnapshot\.get\(id\) \?\? false\)/)
    expect(body).toContain('endGesture()')
    expect(body).toContain('releaseTouchFlush(false)')
    expect(body).not.toContain('setTrackedSource')
    const release = fnBody('releaseTouchFlush')
    expect(release).toMatch(/if \(!touchGestureHeld\) return\s*touchGestureHeld = false\s*releaseCardTrackedFlush\(shouldFlush\)/)
  })

  it('every touch path releases through releaseTouchFlush, one hold per touchstart', () => {
    expect(fnBody('onCardTouchStart')).toMatch(/holdCardTrackedFlush\(\)\s*touchGestureHeld = true/)
    expect(fnBody('onGridTouchMove')).toContain('releaseTouchFlush()')
    expect(fnBody('onWindowTouchEnd')).toContain('releaseTouchFlush()')
    expect(tracker.match(/holdCardTrackedFlush\(\)/g)).toHaveLength(2)
    // Bare releases: only the mouse gesture's (mouseup + unmount) and the one inside releaseTouchFlush.
    expect(tracker.match(/releaseCardTrackedFlush\(/g)).toHaveLength(3)
  })

  it('the touch hold label waits for TOUCH_HOLD_HINT_MS, not the 150 ms drag start', () => {
    const longPress = fnBody('startLongPress')
    expect(longPress).not.toMatch(/showHoldHint\('touch', holdTargetEl\)\s*\}, LONG_PRESS_MS\)/)
    expect(longPress).toMatch(/holdHintTimer = setTimeout\([\s\S]*showHoldHint\('touch', el\)[\s\S]*touchHoldHintDelay\(touchStartedAt, Date\.now\(\)\)\)/)
    expect(longPress).toMatch(/gestureState\.value === 'dragging' && touchGestureHeld && dragRangeIds\.value\.size === 1/)
  })

  it('toast wording follows the triggering input and no longer waits for the cookie banner', () => {
    expect(tracker).toContain('toastText.value = toastMessage(input)')
    expect(fnBody('noteSingleCardMark')).toMatch(/if \(reached\) showToast\(input\)/)
    expect(tracker).toMatch(/toastPlacement = computed[^\n]*analyticsChoice\.value === 'unknown' \? 'top' : 'bottom'/)
    expect(tracker).toMatch(/<DragHintToast[\s\S]*:placement="toastPlacement"[\s\S]*@pause="onToastPause"[\s\S]*@resume="onToastResume"/)
  })
})
