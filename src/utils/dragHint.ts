// Pure helpers that help people discover the drag-select gesture on /tracker.
// No window or storage access at import time, so the prerender stays safe.

import type { DragHintState } from './dragHintStorage'

/** Single-card marks in a row (same set, each within the gap) that show the toast. */
export const TOAST_STREAK_TARGET = 3
/** A longer pause between two single-card marks starts a new streak. */
export const TOAST_STREAK_GAP_MS = 6000
export const TOAST_AUTO_HIDE_MS = 8000
/** A drag select this soon after the toast counts as drag_hint_toast_used. */
export const TOAST_USED_WINDOW_MS = 10 * 60 * 1000
/** The hold hint is shown for this many holds, then never again. */
export const HOLD_HINT_MAX = 3
/** Mouse: how long the button must stay down on one card before the hint shows. */
export const MOUSE_HOLD_HINT_MS = 300
/**
 * Touch: how long the finger must stay down (from touchstart) before the hold
 * label shows, vibrates and counts. The drag itself may start earlier; a slow
 * tap that lifts before this never uses up one of the HOLD_HINT_MAX holds.
 */
export const TOUCH_HOLD_HINT_MS = 300

/** Wait left, once the drag has started, before the touch hold label may show. */
export function touchHoldHintDelay(touchStartedAt: number, now: number): number {
  return Math.min(TOUCH_HOLD_HINT_MS, Math.max(0, touchStartedAt + TOUCH_HOLD_HINT_MS - now))
}

export const TOAST_TOUCH_MESSAGE = 'Marking a lot? Hold a card for a moment, then slide across the others to mark them all at once.'
export const TOAST_MOUSE_MESSAGE = 'Marking a lot? Click and drag across cards to mark them all at once.'
export const HOLD_HINT_TOUCH_LABEL = 'Slide to mark more →'
export const HOLD_HINT_MOUSE_LABEL = 'Drag to mark more'

export type HintInput = 'mouse' | 'touch'

export interface TapStreak {
  setCode: string | null
  /** Time of the last single-card mark in the streak (ms). */
  lastAt: number
  count: number
  /** Cards already counted in this streak; tapping one again doesn't add to it. */
  cardIds: readonly string[]
}

export function emptyStreak(): TapStreak {
  return { setCode: null, lastAt: 0, count: 0, cardIds: [] }
}

/**
 * Add one single-card mark. The streak restarts when the set changes or the
 * gap since the previous mark is over TOAST_STREAK_GAP_MS. A card already
 * counted in the running streak (e.g. the same card tapped on and off again)
 * is not counted twice and leaves the streak unchanged. `reached` is true from
 * the mark that brings the streak to TOAST_STREAK_TARGET onwards (so a toast
 * held back once can show on the next new card); the caller shows it once.
 */
export function recordSingleMark(
  streak: TapStreak, setCode: string, now: number, cardId: string,
): { streak: TapStreak; reached: boolean } {
  const continues = streak.count > 0
    && streak.setCode === setCode
    && now >= streak.lastAt
    && now - streak.lastAt <= TOAST_STREAK_GAP_MS
  if (continues && streak.cardIds.includes(cardId)) return { streak, reached: false }
  const count = continues ? streak.count + 1 : 1
  return {
    streak: { setCode, lastAt: now, count, cardIds: continues ? [...streak.cardIds, cardId] : [cardId] },
    reached: count >= TOAST_STREAK_TARGET,
  }
}

/** Toast is shown at most once ever, and never after a successful drag select. */
export function canOfferToast(state: DragHintState): boolean {
  return !state.dragged && state.toast === undefined
}

/** Hold hint is shown for the first HOLD_HINT_MAX holds, and never after a drag select. */
export function canOfferHoldHint(state: DragHintState): boolean {
  return !state.dragged && state.holds < HOLD_HINT_MAX
}

export function isToastUse(toastShownAt: number | null, now: number): boolean {
  return toastShownAt !== null && now >= toastShownAt && now - toastShownAt <= TOAST_USED_WINDOW_MS
}

/** Wording follows the input that triggered the toast, not the device type. */
export function toastMessage(input: HintInput): string {
  return input === 'touch' ? TOAST_TOUCH_MESSAGE : TOAST_MOUSE_MESSAGE
}

/** Browsers send compatibility mouse events this long after a touch, at most. */
export const TOUCH_MOUSE_COMPAT_MS = 1000

/** The part of MouseEvent.sourceCapabilities (Chromium only) this needs. */
export interface MaybeTouchSourced {
  sourceCapabilities?: { firesTouchEvents?: boolean } | null
}

/**
 * A mousedown/mouseup the browser synthesised after a tap (the "ghost" click),
 * as opposed to a real mouse. Where the event has sourceCapabilities
 * (Chromium) that alone decides, so a real mouse used right after a touch on a
 * hybrid device still works. Only without it (Safari, Firefox) does the timing
 * fallback apply: anything within TOUCH_MOUSE_COMPAT_MS of the last touch.
 */
export function isGhostMouseEvent(
  event: MaybeTouchSourced | null | undefined,
  lastTouchAt: number,
  now: number,
): boolean {
  const caps = event?.sourceCapabilities
  if (caps !== undefined && caps !== null && typeof caps === 'object') return caps.firesTouchEvents === true
  return now >= lastTouchAt && now - lastTouchAt < TOUCH_MOUSE_COMPAT_MS
}

/** Space between the site header (or the viewport top) and the top toast, px. */
export const TOAST_TOP_GAP_PX = 12

/**
 * Top offset (px) for the top-placed toast: just below the header while any
 * of it is on screen, else TOAST_TOP_GAP_PX from the viewport top. The header
 * isn't sticky, so this shrinks as it scrolls away. `headerBottom` is
 * header.getBoundingClientRect().bottom, or null when there is no header.
 */
export function toastTopOffset(headerBottom: number | null | undefined): number {
  const bottom = typeof headerBottom === 'number' && Number.isFinite(headerBottom) ? headerBottom : 0
  return Math.max(0, Math.ceil(bottom)) + TOAST_TOP_GAP_PX
}
