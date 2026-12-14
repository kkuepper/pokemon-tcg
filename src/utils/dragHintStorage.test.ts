import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  defaultDragHintState,
  DRAG_HINT_KEY,
  loadDragHintState,
  sanitizeDragHintState,
  saveDragHintState,
  withDragged,
  withHoldShown,
  withToast,
} from './dragHintStorage'
import { canOfferHoldHint, canOfferToast } from './dragHint'

function stubStorage(initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial }
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value },
    removeItem: (key: string) => { delete store[key] },
  })
  return store
}

describe('drag hint storage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('uses the single ptcgp-drag-hint key', () => {
    expect(DRAG_HINT_KEY).toBe('ptcgp-drag-hint')
  })

  it('round-trips state as JSON', () => {
    const store = stubStorage()
    const state = withDragged(withHoldShown(withToast(defaultDragHintState(), 'dismissed')))
    saveDragHintState(state)
    expect(JSON.parse(store[DRAG_HINT_KEY])).toEqual({ toast: 'dismissed', holds: 1, dragged: true })
    expect(loadDragHintState()).toEqual(state)
    expect(Object.keys(store)).toEqual([DRAG_HINT_KEY])
  })

  it('once shown, the toast stays off after a reload', () => {
    stubStorage()
    saveDragHintState(withToast(defaultDragHintState(), 'shown'))
    expect(canOfferToast(loadDragHintState())).toBe(false)
  })

  it('a stored drag suppresses both hints after a reload', () => {
    stubStorage()
    saveDragHintState(withDragged(defaultDragHintState()))
    const loaded = loadDragHintState()
    expect(canOfferToast(loaded)).toBe(false)
    expect(canOfferHoldHint(loaded)).toBe(false)
  })

  it('missing key gives the default', () => {
    stubStorage()
    expect(loadDragHintState()).toEqual({ holds: 0 })
  })

  it('corrupt JSON gives the default', () => {
    stubStorage({ [DRAG_HINT_KEY]: '{not json' })
    expect(loadDragHintState()).toEqual({ holds: 0 })
  })

  it('wrong shapes and values are dropped field by field', () => {
    for (const raw of [null, 3, 'x', [], [1, 2]]) expect(sanitizeDragHintState(raw)).toEqual({ holds: 0 })
    expect(sanitizeDragHintState({ toast: 'maybe', holds: 'two', dragged: 'yes' })).toEqual({ holds: 0 })
    expect(sanitizeDragHintState({ holds: 99 })).toEqual({ holds: 3 })
    expect(sanitizeDragHintState({ holds: -4 })).toEqual({ holds: 0 })
    expect(sanitizeDragHintState({ holds: 1.7 })).toEqual({ holds: 1 })
    expect(sanitizeDragHintState({ holds: Number.NaN })).toEqual({ holds: 0 })
    expect(sanitizeDragHintState({ toast: 'shown', holds: 2, dragged: true, extra: 1 })).toEqual({ toast: 'shown', holds: 2, dragged: true })
  })

  it('no localStorage (server / prerender): load gives the default, save is a no-op', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(loadDragHintState()).toEqual({ holds: 0 })
    expect(() => saveDragHintState({ holds: 1 })).not.toThrow()
  })

  it('throwing localStorage (blocked / quota) never throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('QuotaExceededError') },
    })
    expect(loadDragHintState()).toEqual({ holds: 0 })
    expect(() => saveDragHintState({ holds: 1 })).not.toThrow()
  })

  it('transitions do not mutate their input', () => {
    const base = defaultDragHintState()
    withHoldShown(base); withDragged(base); withToast(base, 'shown')
    expect(base).toEqual({ holds: 0 })
  })
})
