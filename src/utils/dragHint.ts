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
}

export function emptyStreak(): TapStreak {
  return { setCode: null, lastAt: 0, count: 0 }
}

/**
 * Add one single-card mark. The streak restarts when the set changes or the
 * gap since the previous mark is over TOAST_STREAK_GAP_MS. `reached` is true
 * from the mark that brings the streak to TOAST_STREAK_TARGET onwards (so a
 * toast held back once can show on the next mark); the caller shows it once.
 */
export function recordSingleMark(streak: TapStreak, setCode: string, now: number): { streak: TapStreak; reached: boolean } {
  const continues = streak.count > 0
    && streak.setCode === setCode
    && now >= streak.lastAt
    && now - streak.lastAt <= TOAST_STREAK_GAP_MS
  const count = continues ? streak.count + 1 : 1
  return {
    streak: { setCode, lastAt: now, count },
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

export function toastMessage(coarsePointer: boolean): string {
  return coarsePointer ? TOAST_TOUCH_MESSAGE : TOAST_MOUSE_MESSAGE
}

/** True on touch-first devices. False on the server or when matchMedia is missing. */
export function hasCoarsePointer(): boolean {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(pointer: coarse)').matches
  } catch {
    return false
  }
}
