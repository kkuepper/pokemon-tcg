// The one localStorage record for the /tracker drag-select hints.
// Read only from onMounted / event handlers, never at import or setup time.
// Every access tolerates a missing, blocked or corrupt store.

export const DRAG_HINT_KEY = 'ptcgp-drag-hint'

export interface DragHintState {
  /** 'shown' once the toast has appeared, 'dismissed' after its close button. */
  toast?: 'shown' | 'dismissed'
  /** How many holds showed the hold hint (capped at HOLD_HINT_MAX). */
  holds: number
  /** Set after the first multi-card drag select; both hints stop for good. */
  dragged?: true
}

const HOLDS_CAP = 3

export function defaultDragHintState(): DragHintState {
  return { holds: 0 }
}

/** Accepts anything JSON.parse returned; keeps only well-formed fields. */
export function sanitizeDragHintState(raw: unknown): DragHintState {
  const state = defaultDragHintState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return state
  const r = raw as Record<string, unknown>
  if (r.toast === 'shown' || r.toast === 'dismissed') state.toast = r.toast
  if (typeof r.holds === 'number' && Number.isFinite(r.holds)) {
    state.holds = Math.min(HOLDS_CAP, Math.max(0, Math.floor(r.holds)))
  }
  if (r.dragged === true) state.dragged = true
  return state
}

export function loadDragHintState(): DragHintState {
  try {
    if (typeof localStorage === 'undefined') return defaultDragHintState()
    const raw = localStorage.getItem(DRAG_HINT_KEY)
    if (raw === null) return defaultDragHintState()
    return sanitizeDragHintState(JSON.parse(raw))
  } catch {
    return defaultDragHintState()
  }
}

export function saveDragHintState(state: DragHintState): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(DRAG_HINT_KEY, JSON.stringify(state))
  } catch {
    // Private mode / quota: the hints just fall back to this page view.
  }
}

// Pure transitions; the caller keeps the result and saves it.

export function withToast(state: DragHintState, toast: 'shown' | 'dismissed'): DragHintState {
  return { ...state, toast }
}

export function withHoldShown(state: DragHintState): DragHintState {
  return { ...state, holds: Math.min(HOLDS_CAP, state.holds + 1) }
}

export function withDragged(state: DragHintState): DragHintState {
  return { ...state, dragged: true }
}
