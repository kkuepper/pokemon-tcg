// Count-only Palmeta events for the /tracker drag-select hints. Same path as
// metaDeckEvents.ts: trackPalmetaEvent stores { name, count } and nothing else,
// no visitor id, no card ids. If a.js is still missing, the count is retried
// briefly, then dropped.

import { cardTrackedAwaitingScript, trackPalmetaEvent } from '../analytics'

/** The "Marking a lot?" toast appeared. */
export const DRAG_HINT_TOAST_SHOWN = 'drag_hint_toast_shown'
/** The toast's close button was pressed. */
export const DRAG_HINT_TOAST_CLOSED = 'drag_hint_toast_closed'
/** A multi-card drag select within 10 minutes of the toast (once). */
export const DRAG_HINT_TOAST_USED = 'drag_hint_toast_used'
/** The "Slide/Drag to mark more" hold label appeared. */
export const DRAG_HINT_HOLD_SHOWN = 'drag_hint_hold_shown'
/** The selection grew past one card while the hold label was showing. */
export const DRAG_HINT_HOLD_USED = 'drag_hint_hold_used'

export const DRAG_HINT_EVENT_NAMES = [
  DRAG_HINT_TOAST_SHOWN,
  DRAG_HINT_TOAST_CLOSED,
  DRAG_HINT_TOAST_USED,
  DRAG_HINT_HOLD_SHOWN,
  DRAG_HINT_HOLD_USED,
] as const

export type DragHintEventName = (typeof DRAG_HINT_EVENT_NAMES)[number]

const RETRY_MS = 1000
const MAX_RETRIES = 15
const pending = new Map<DragHintEventName, number>()
let retries = 0
let timerSet = false

function flush() {
  for (const [name, count] of [...pending]) {
    let sent = false
    try {
      sent = trackPalmetaEvent(name, count)
    } catch {
      sent = false
    }
    if (sent) pending.delete(name)
  }
  if (pending.size === 0) {
    retries = 0
    return
  }
  if (!cardTrackedAwaitingScript() || retries >= MAX_RETRIES) {
    pending.clear()
    retries = 0
    return
  }
  if (!timerSet && typeof window !== 'undefined') {
    timerSet = true
    retries++
    window.setTimeout(() => {
      timerSet = false
      flush()
    }, RETRY_MS)
  }
}

/** One anonymous count. Safe to call from any handler; never throws. */
export function trackDragHintCount(name: DragHintEventName): void {
  try {
    pending.set(name, (pending.get(name) ?? 0) + 1)
    flush()
  } catch {
    // Analytics must never break the page.
  }
}
