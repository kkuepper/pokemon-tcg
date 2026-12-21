<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, triggerRef, watch, type Directive } from 'vue'
import { useCardDb } from '../composables/useCardDb'
import { holdCardTrackedFlush, releaseCardTrackedFlush, setTrackedSource, useTracker } from '../composables/useTracker'
import CardDetail from '../components/CardDetail.vue'
import SiteHeader from '../components/SiteHeader.vue'
import TrackerIntro from '../components/TrackerIntro.vue'
import SiteFooter from '../components/SiteFooter.vue'
import PackOdds from '../components/PackOdds.vue'
import RelatedCards from '../components/RelatedCards.vue'
import BestPackPanel from '../components/BestPackPanel.vue'
import TwoStarEventPanel from '../components/TwoStarEventPanel.vue'
import DiamondIcon from '../components/icons/DiamondIcon.vue'
import StarIcon from '../components/icons/StarIcon.vue'
import ShinyIcon from '../components/icons/ShinyIcon.vue'
import CrownIcon from '../components/icons/CrownIcon.vue'
import { formatPacks } from '../utils/odds'
import { rankBestPacks } from '../utils/bestPacks'
import { GUARANTEED_TWO_STAR_PACK_ALLOWLIST, isGuaranteedTwoStarEventActive, ownedIdsFromCardIdList, rankPacksForNewTwoStar, twoStarEventRecheckDelay } from '../utils/twoStarEvent'
import posthog from 'posthog-js'
import { computeSetCompletion, DIAMOND_RARITIES, STAR_RARITIES, SHINY_RARITIES } from '../utils/easiestSet'
import { slotMemoKey, trackerSlots, type TrackerSlot } from '../utils/trackerGrid'
import { isMissionReward, type Card } from '../types/card'
import { applyPageMeta, TRACKER_META } from '../utils/pageMeta'
import { cardImagePath } from '../utils/cardImage'
import DragHintToast from '../components/DragHintToast.vue'
import { useAnalyticsChoice } from '../composables/useAnalyticsChoice'
import {
  canOfferHoldHint, canOfferToast, emptyStreak, HOLD_HINT_MOUSE_LABEL, HOLD_HINT_TOUCH_LABEL, isGhostMouseEvent,
  isToastUse, type MaybeTouchSourced, MOUSE_HOLD_HINT_MS, recordSingleMark, TOAST_AUTO_HIDE_MS, toastMessage,
  touchHoldHintDelay, type HintInput,
} from '../utils/dragHint'
import { defaultDragHintState, loadDragHintState, saveDragHintState, withDragged, withHoldShown, withToast } from '../utils/dragHintStorage'
import {
  DRAG_HINT_HOLD_SHOWN, DRAG_HINT_HOLD_USED, DRAG_HINT_TOAST_CLOSED, DRAG_HINT_TOAST_SHOWN, DRAG_HINT_TOAST_USED,
  trackDragHintCount,
} from '../utils/dragHintEvents'

// ── Lazy-src directive: sets src only when the image nears the viewport ───────

const vLazySrc: Directive<HTMLImageElement, string> = {
  mounted(el, { value }) {
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { el.src = value; io.disconnect() }
    }, { rootMargin: '400px' })
    io.observe(el)
  },
}

// ── Image / number helpers ────────────────────────────────────────────────────

function cardImageUrl(card: Card): string {
  return `${import.meta.env.BASE_URL}${cardImagePath(card.id)}`
}

function cardNumber(card: Card): string {
  return String(parseInt(card.id.split('-')[1], 10))
}

// ── Rarity groups ─────────────────────────────────────────────────────────────

// DIAMOND_RARITIES, STAR_RARITIES, SHINY_RARITIES imported from easiestSet.ts

// ── Core data ─────────────────────────────────────────────────────────────────

const { cards, loading } = useCardDb()
const { ownedIds, toggle, setOwned, isOwned } = useTracker()

const showMissingOnly = ref(false)
const navExpanded = ref(false)
const selectedCard = ref<Card | null>(null)
const loadedCards = shallowRef(new Set<string>())
function onCardImageLoaded(cardId: string) {
  loadedCards.value.add(cardId)
  triggerRef(loadedCards)
}

// Debounced snapshot so bestPacks / twoStarPacks / easiestSets don't recompute on every click.
// Copy into a new Set. Toggles mutate the live set in place, and a cloud sync
// replaces it. triggerRef would keep the Set captured at page load, so ★★ cards
// that arrive with that sync still look missing and a pack shows 100%.
const ownedIdsForAnalysis = shallowRef(ownedIdsFromCardIdList(ownedIds.value))
let _analysisTimer: ReturnType<typeof setTimeout> | null = null
watch(ownedIds, () => {
  if (_analysisTimer) clearTimeout(_analysisTimer)
  _analysisTimer = setTimeout(() => {
    ownedIdsForAnalysis.value = ownedIdsFromCardIdList(ownedIds.value)
  }, 500)
})

const sets = computed(() => {
  const seen = new Set<string>()
  const result: { code: string; name: string }[] = []
  for (const card of cards.value) {
    if (!seen.has(card.set)) {
      seen.add(card.set)
      result.push({ code: card.set, name: card.setName })
    }
  }
  return result.reverse()
})

const cardsBySet = computed(() => {
  const seen = new Set<string>()
  const groups = new Map<string, Card[]>()
  for (const card of cards.value) {
    if (seen.has(card.id)) continue
    seen.add(card.id)
    if (!groups.has(card.set)) groups.set(card.set, [])
    groups.get(card.set)!.push(card)
  }
  return groups
})

function cardsForSet(setCode: string): Card[] {
  const all = cardsBySet.value.get(setCode) ?? []
  return showMissingOnly.value ? all.filter(c => !isOwned(c.id)) : all
}

function slotsForSet(setCode: string): TrackerSlot[] {
  return trackerSlots(cardsBySet.value.get(setCode) ?? [], {
    missingOnly: showMissingOnly.value,
    isOwned,
  })
}

interface GroupCount { owned: number; total: number }
interface SetStats { diamonds: GroupCount; stars: GroupCount; shinies: GroupCount }

// ── Best pack recommendation ──────────────────────────────────────────────────

// Deluxe packs are limited-time, so once one can no longer be opened it is kept
// out of the "best pack" / "easiest set" recommendations — telling someone to
// open it is advice they can't act on. Until its cutoff it competes with every
// other pack as normal. Cutoffs carry an explicit offset (Ontario time).
//
// Read once at module load rather than in a computed: Date.now() is not a
// reactive dependency, so a computed would cache its first value anyway and
// only mislead about being live. A tab left open across a cutoff keeps
// showing that pack until reload, which is acceptable for a multi-day window.
const LIMITED_SET_AVAILABLE_UNTIL: Record<string, number> = {
  'Deluxe Pack: ex': Date.parse('2026-08-21T02:00:00-04:00'),
  'Deluxe Pack: Mega': Date.parse('2026-10-28T20:59:00-04:00'),
}

const EXCLUDED_SET_NAMES: Set<string> = new Set(
  Object.entries(LIMITED_SET_AVAILABLE_UNTIL)
    .filter(([, until]) => Date.now() >= until)
    .map(([name]) => name)
)

const bestPacks = computed(() => {
  const snapshot = ownedIdsForAnalysis.value
  return rankBestPacks(cards.value, id => snapshot.has(id), {
    excludedSetNames: EXCLUDED_SET_NAMES,
  })
})

// Guaranteed-★★ event. Date.now() is not reactive, so the flag is refreshed
// when the tab becomes visible again and on a timer capped by
// twoStarEventRecheckDelay (a single wait until 22 Dec 2026 would overflow
// setTimeout). After GUARANTEED_TWO_STAR_EVENT_ENDS_AT the card does not
// render, with no redeploy.
const guaranteedTwoStarEventActive = ref(isGuaranteedTwoStarEventActive())
let twoStarEventTimer: ReturnType<typeof setTimeout> | null = null

function refreshTwoStarEventVisibility() {
  guaranteedTwoStarEventActive.value = isGuaranteedTwoStarEventActive()
  if (twoStarEventTimer) clearTimeout(twoStarEventTimer)
  twoStarEventTimer = null
  const delay = twoStarEventRecheckDelay()
  if (delay === null) return
  twoStarEventTimer = setTimeout(refreshTwoStarEventVisibility, delay)
}

function onTwoStarEventTabVisible() {
  if (document.visibilityState === 'visible') refreshTwoStarEventVisibility()
}

const twoStarPacks = computed(() => {
  if (!guaranteedTwoStarEventActive.value) return []
  const snapshot = ownedIdsForAnalysis.value
  return rankPacksForNewTwoStar(cards.value, id => snapshot.has(id), {
    excludedSetNames: EXCLUDED_SET_NAMES,
    packAllowlist: GUARANTEED_TWO_STAR_PACK_ALLOWLIST,
  })
})

// The right column sticks. Both recommendation cards plus a selected card are
// taller than a short desktop viewport, so the column scrolls internally
// (same idea as the set list) instead of trapping the card detail below the fold.
const detailColumnEl = ref<HTMLElement | null>(null)
const selectedPanelEl = ref<HTMLElement | null>(null)
// The card and its odds, without the related cards below them: that list is
// often taller than the column, and this is the part to bring into view.
const selectedOddsEl = ref<HTMLElement | null>(null)

function scrollSelectedCardIntoColumn() {
  const column = detailColumnEl.value
  const panel = selectedOddsEl.value
  if (!column || !panel) return
  if (!window.matchMedia('(min-width: 1024px)').matches) {
    // Full-screen overlay: a related card is picked from the bottom of it.
    if (selectedPanelEl.value) selectedPanelEl.value.scrollTop = 0
    return
  }
  const columnRect = column.getBoundingClientRect()
  const panelRect = panel.getBoundingClientRect()
  const fits = panelRect.height <= columnRect.height
  const fullyVisible = panelRect.top >= columnRect.top - 1 && panelRect.bottom <= columnRect.bottom + 1
  if (fits && fullyVisible) return
  if (!fits || panelRect.top < columnRect.top) {
    column.scrollTop += panelRect.top - columnRect.top
    return
  }
  column.scrollTop += panelRect.bottom - columnRect.bottom
}

watch(selectedCard, async (card) => {
  if (!card) return
  await nextTick()
  scrollSelectedCardIntoColumn()
})

function statsForSet(setCode: string, ownedFn: (id: string) => boolean = isOwned): SetStats {
  const stats: SetStats = {
    diamonds: { owned: 0, total: 0 },
    stars:    { owned: 0, total: 0 },
    shinies:  { owned: 0, total: 0 },
  }
  for (const card of cardsBySet.value.get(setCode) ?? []) {
    const owned = ownedFn(card.id)
    if (DIAMOND_RARITIES.has(card.rarity)) {
      stats.diamonds.total++; if (owned) stats.diamonds.owned++
    } else if (STAR_RARITIES.has(card.rarity)) {
      stats.stars.total++; if (owned) stats.stars.owned++
    } else if (SHINY_RARITIES.has(card.rarity)) {
      stats.shinies.total++; if (owned) stats.shinies.owned++
    }
  }
  return stats
}

function noneCollected(setCode: string, ownedFn: (id: string) => boolean = isOwned): boolean {
  const s = statsForSet(setCode, ownedFn)
  return s.diamonds.owned + s.stars.owned + s.shinies.owned === 0
}

// Pre-computes all set stats once per render — template reads from here
// instead of calling statsForSet() 6× per set.
const setStatsMap = computed(() => {
  const m = new Map<string, SetStats>()
  for (const set of sets.value) m.set(set.code, statsForSet(set.code))
  return m
})

// ── Easiest set to complete ───────────────────────────────────────────────────

const targetPct = ref(50)
const rarityGroups = reactive({ diamond: true, star12: true, shiny: true, hard: true, packPoints: true })

const easiestSets = computed(() => {
  const snapshot = ownedIdsForAnalysis.value
  const isOwnedFn = (id: string) => snapshot.has(id)
  const results: { label: string; cardsLeft: number; packsNeeded: number; pointCost: number }[] = []
  const target = targetPct.value / 100

  for (const set of sets.value) {
    if (EXCLUDED_SET_NAMES.has(set.name)) continue
    if (noneCollected(set.code, isOwnedFn)) continue

    const unowned = cards.value
      .filter(c => c.set === set.code && !isOwnedFn(c.id) && !isMissionReward(c))
      .map(c => ({ id: c.id, rate: c.perPackRate, rarity: c.rarity }))

    const result = computeSetCompletion(unowned, target, rarityGroups)
    if (!result) continue

    results.push({ label: set.name, ...result })
  }

  return results.sort((a, b) => {
    if (!isFinite(a.packsNeeded) && !isFinite(b.packsNeeded)) return 0
    if (!isFinite(a.packsNeeded)) return 1
    if (!isFinite(b.packsNeeded)) return -1
    return a.packsNeeded - b.packsNeeded
  }).slice(0, 5)
})

const hasTrackedSets = computed(() =>
  sets.value.filter(s => !EXCLUDED_SET_NAMES.has(s.name) && !noneCollected(s.code)).length >= 3
)

// ── Scroll-spy (which set is in view) ────────────────────────────────────────

const activeSetCode = ref('')

let intersectionObserver: IntersectionObserver | null = null

function setupObserver() {
  intersectionObserver?.disconnect()
  intersectionObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          activeSetCode.value = (entry.target as HTMLElement).dataset.setCode ?? ''
        }
      }
    },
    { rootMargin: '0px 0px -80% 0px', threshold: 0 }
  )
  for (const set of sets.value) {
    const el = document.getElementById(`set-${set.code}`)
    if (el) intersectionObserver.observe(el)
  }
}

watch(loading, async (isLoading) => {
  if (!isLoading) {
    await nextTick()
    setupObserver()
    if (sets.value.length) activeSetCode.value = sets.value[0].code
  }
})

function scrollToSet(code: string) {
  document.getElementById(`set-${code}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

onUnmounted(() => intersectionObserver?.disconnect())

// ── Gesture state ─────────────────────────────────────────────────────────────

type GestureState = 'idle' | 'pending' | 'dragging'
const gestureState = ref<GestureState>('idle')

let pendingCard: Card | null = null
let pendingSetCards: TrackerSlot[] = []
let longPressTimer: ReturnType<typeof setTimeout> | null = null
const LONG_PRESS_MS = 150
let touchStartX = 0
let touchStartY = 0
const TOUCH_MOVE_THRESHOLD = 8

let dragStartIdx = -1
let dragCurrentIdx = -1
let dragTargetState = false
let preDragSnapshot = new Map<string, boolean>()
let touchOptimisticState: boolean | null = null

const dragRangeIds = shallowRef(new Set<string>())
const pendingCardId = ref<string | null>(null)
let mouseGestureHeld = false
// The current touch gesture holds the card_tracked flush (one hold per touchstart).
let touchGestureHeld = false
let touchStartedAt = 0

// ── Drag-select hints (toast after 3 single marks, label while holding) ──────
// The page is prerendered: stored state is loaded in onMounted, and nothing
// below touches window/localStorage outside event handlers and timers.

let hintState = defaultDragHintState()
const { choice: analyticsChoice } = useAnalyticsChoice()

function updateHintState(next: typeof hintState) {
  hintState = next
  saveDragHintState(next)
}

let tapStreak = emptyStreak()
// Browsers send compatibility mouse events after a tap; see isGhostMouseEvent.
let lastTouchAt = Number.NEGATIVE_INFINITY
// Set once the current gesture's selection went past one card, so a drag that
// shrinks back to its start card isn't counted as a one-at-a-time mark.
let gestureGrew = false

const toastVisible = ref(false)
const toastText = ref('')
let toastInput: HintInput = 'mouse'
let toastShownAt: number | null = null
let toastUseCounted = false
let toastTimer: ReturnType<typeof setTimeout> | null = null
// Auto-hide time left; the countdown pauses while the toast is hovered or focused.
let toastRemainingMs = 0
let toastTimerStartedAt = 0
let toastPaused = false
// While the analytics banner is undecided it owns the bottom edge, so the toast goes on top.
const toastPlacement = computed<'top' | 'bottom'>(() => (analyticsChoice.value === 'unknown' ? 'top' : 'bottom'))

function clearToastTimer() {
  if (toastTimer) { clearTimeout(toastTimer); toastTimer = null }
}

function startToastTimer(ms: number) {
  clearToastTimer()
  toastRemainingMs = ms
  toastTimerStartedAt = Date.now()
  toastTimer = setTimeout(hideToast, ms)
}

function hideToast() {
  clearToastTimer()
  toastPaused = false
  toastVisible.value = false
}

function showToast(input: HintInput) {
  toastText.value = toastMessage(input)
  toastVisible.value = true
  toastInput = input
  toastShownAt = Date.now()
  toastPaused = false
  updateHintState(withToast(hintState, 'shown'))
  trackDragHintCount(DRAG_HINT_TOAST_SHOWN)
  posthog.capture('drag_hint_shown', { kind: 'toast', input })
  startToastTimer(TOAST_AUTO_HIDE_MS)
}

function onToastPause() {
  if (!toastVisible.value || toastPaused) return
  toastPaused = true
  if (toastTimer) {
    clearToastTimer()
    toastRemainingMs = Math.max(0, toastRemainingMs - (Date.now() - toastTimerStartedAt))
  }
}

function onToastResume() {
  if (!toastVisible.value || !toastPaused) return
  toastPaused = false
  // Leave a moment to finish reading after the pointer or focus moves away.
  startToastTimer(Math.max(toastRemainingMs, 2000))
}

function onToastClose() {
  if (!toastVisible.value) return
  hideToast()
  updateHintState(withToast(hintState, 'dismissed'))
  trackDragHintCount(DRAG_HINT_TOAST_CLOSED)
  posthog.capture('drag_hint_closed', { kind: 'toast', input: toastInput })
}

/** A card was marked on its own (tap/click, not a drag). */
function noteSingleCardMark(cardId: string | undefined, input: HintInput) {
  // No time-since-touch check here: a 'mouse' mark only comes from a mouse
  // gesture whose mousedown already passed isGhostMouseEvent.
  if (!cardId || gestureGrew) return
  if (!canOfferToast(hintState)) return
  const setCode = pendingSetCards.find(s => s.card?.id === cardId)?.card?.set
  if (!setCode) return
  const { streak, reached } = recordSingleMark(tapStreak, setCode, Date.now(), cardId)
  tapStreak = streak
  // An undecided analytics banner doesn't hold it back: the toast then sits at the top.
  if (reached) showToast(input)
}

const holdHint = ref<{ text: string; left: number; top: number } | null>(null)
let holdHintInput: HintInput = 'touch'
let holdTargetEl: HTMLElement | null = null
// Delays the hold label (mouse: MOUSE_HOLD_HINT_MS; touch: TOUCH_HOLD_HINT_MS from touchstart).
let holdHintTimer: ReturnType<typeof setTimeout> | null = null
const HOLD_HINT_EDGE_PX = 80
const HOLD_HINT_MIN_TOP_PX = 36

function cancelHoldHintTimer() {
  if (holdHintTimer !== null) { clearTimeout(holdHintTimer); holdHintTimer = null }
}

function hideHoldHint() {
  cancelHoldHintTimer()
  holdHint.value = null
}

function showHoldHint(input: HintInput, el: HTMLElement | null) {
  if (!el || !canOfferHoldHint(hintState)) return
  // Above the held card, so the finger doesn't cover it; kept on screen.
  const rect = el.getBoundingClientRect()
  const maxLeft = Math.max(HOLD_HINT_EDGE_PX, window.innerWidth - HOLD_HINT_EDGE_PX)
  const left = Math.min(Math.max(rect.left + rect.width / 2, HOLD_HINT_EDGE_PX), maxLeft)
  const top = Math.max(rect.top - 6, HOLD_HINT_MIN_TOP_PX)
  holdHint.value = { text: input === 'touch' ? HOLD_HINT_TOUCH_LABEL : HOLD_HINT_MOUSE_LABEL, left, top }
  holdHintInput = input
  updateHintState(withHoldShown(hintState))
  trackDragHintCount(DRAG_HINT_HOLD_SHOWN)
  posthog.capture('drag_hint_shown', { kind: 'hold', input })
  if (input === 'touch') {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(10)
    } catch {
      // Haptics are optional.
    }
  }
}

/** The drag selection just went past one card. */
function onSelectionGrew() {
  gestureGrew = true
  if (holdHint.value) {
    trackDragHintCount(DRAG_HINT_HOLD_USED)
    posthog.capture('drag_hint_used', { kind: 'hold', input: holdHintInput })
  }
  hideHoldHint()
  if (toastVisible.value) hideToast()
}

/** A multi-card drag select finished (same branches that mark it bulk). */
function onMultiCardDragDone(input: HintInput) {
  if (!hintState.dragged) updateHintState(withDragged(hintState))
  if (!toastUseCounted && isToastUse(toastShownAt, Date.now())) {
    toastUseCounted = true
    trackDragHintCount(DRAG_HINT_TOAST_USED)
    posthog.capture('drag_hint_used', { kind: 'toast', input })
  }
}

function cardIndexInSet(slots: TrackerSlot[], cardId: string): number {
  return slots.findIndex(s => s.card?.id === cardId)
}

function applyRange(slots: TrackerSlot[], fromIdx: number, toIdx: number) {
  const lo = Math.min(fromIdx, toIdx)
  const hi = Math.max(fromIdx, toIdx)
  const newRange = new Set<string>()
  for (let i = lo; i <= hi; i++) {
    const id = slots[i]?.card?.id
    if (!id) continue
    newRange.add(id)
    setOwned(id, dragTargetState, 'tracker')
  }
  for (const id of dragRangeIds.value) {
    if (!newRange.has(id)) setOwned(id, preDragSnapshot.get(id) ?? false)
  }
  dragRangeIds.value = newRange
  if (newRange.size > 1) onSelectionGrew()
}

function ownedSnapshot(slots: TrackerSlot[]): Map<string, boolean> {
  const snap = new Map<string, boolean>()
  for (const slot of slots) {
    if (slot.card) snap.set(slot.card.id, isOwned(slot.card.id))
  }
  return snap
}

function startLongPress(card: Card, slots: TrackerSlot[]) {
  pendingCard = card
  pendingCardId.value = card.id
  pendingSetCards = slots
  longPressTimer = setTimeout(() => {
    longPressTimer = null
    if (gestureState.value !== 'pending') return
    gestureState.value = 'dragging'
    dragTargetState = touchOptimisticState!  // already applied on touchstart
    dragStartIdx = cardIndexInSet(slots, card.id)
    dragCurrentIdx = dragStartIdx
    preDragSnapshot = ownedSnapshot(slots)
    preDragSnapshot.set(card.id, !touchOptimisticState!)  // restore pre-tap state for rollback
    dragRangeIds.value = new Set([card.id])
    // setOwned already called optimistically — no-op here
    // The drag starts now, but the label (and its vibration and hold count)
    // waits until the finger has been down TOUCH_HOLD_HINT_MS, so slow taps
    // don't use it up. endGesture/onSelectionGrew cancel the timer.
    if (canOfferHoldHint(hintState)) {
      cancelHoldHintTimer()
      const el = holdTargetEl
      holdHintTimer = setTimeout(() => {
        holdHintTimer = null
        if (gestureState.value === 'dragging' && touchGestureHeld && dragRangeIds.value.size === 1) {
          showHoldHint('touch', el)
        }
      }, touchHoldHintDelay(touchStartedAt, Date.now()))
    }
  }, LONG_PRESS_MS)
}

function cancelLongPress() {
  if (longPressTimer !== null) { clearTimeout(longPressTimer); longPressTimer = null }
}

function endGesture() {
  cancelLongPress()
  gestureState.value = 'idle'
  dragRangeIds.value = new Set()
  pendingCardId.value = null
  dragStartIdx = -1; dragCurrentIdx = -1
  pendingCard = null; pendingSetCards = []
  hideHoldHint()
  holdTargetEl = null
  gestureGrew = false
}

// ── Mouse handlers ────────────────────────────────────────────────────────────

// Logs perceived toggle latency for one card, measured from `startedAt` through
// layout + paint (two rAFs), so the number reflects what the user actually feels.
function logCollectTiming(startedAt: number, card: Card, owned: boolean) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const ms = (performance.now() - startedAt).toFixed(1)
    console.log(`[collect] ${owned ? 'added' : 'removed'} ${card.name} (${card.id}) — ${ms}ms`)
  }))
}

function onCardMouseDown(card: Card, slots: TrackerSlot[], event?: MouseEvent) {
  // The compatibility mousedown after a tap would toggle the card straight back.
  if (isGhostMouseEvent(event as (MouseEvent & MaybeTouchSourced) | undefined, lastTouchAt, Date.now())) return
  if (gestureState.value !== 'idle') return
  const cardEl = (event?.currentTarget as HTMLElement | null | undefined) ?? null
  const startedAt = performance.now()
  pendingSetCards = slots
  gestureState.value = 'dragging'
  dragTargetState = !isOwned(card.id)
  dragStartIdx = cardIndexInSet(slots, card.id)
  dragCurrentIdx = dragStartIdx
  preDragSnapshot = ownedSnapshot(slots)
  dragRangeIds.value = new Set([card.id])
  // Hold until mouseup so a drag that grows past one card can be marked bulk
  // before any of it is sent. A one-card click still waits for the save debounce.
  holdCardTrackedFlush()
  mouseGestureHeld = true
  setOwned(card.id, dragTargetState, 'tracker')
  logCollectTiming(startedAt, card, dragTargetState)
  if (canOfferHoldHint(hintState)) {
    cancelHoldHintTimer()
    holdHintTimer = setTimeout(() => {
      holdHintTimer = null
      if (gestureState.value === 'dragging' && mouseGestureHeld && dragRangeIds.value.size === 1) {
        showHoldHint('mouse', cardEl)
      }
    }, MOUSE_HOLD_HINT_MS)
  }
}

function onCardMouseEnter(card: Card) {
  if (gestureState.value !== 'dragging') return
  const idx = cardIndexInSet(pendingSetCards, card.id)
  if (idx === -1 || idx === dragCurrentIdx) return
  dragCurrentIdx = idx
  applyRange(pendingSetCards, dragStartIdx, dragCurrentIdx)
}

function selectCard(card: Card) {
  selectedCard.value = selectedCard.value?.id === card.id ? null : card
}

function toggleFromPanel(card: Card) {
  const newOwned = !isOwned(card.id)
  toggle(card.id, 'panel')
  posthog.capture('card_collected_toggled', { card_id: card.id, owned: newOwned, source: 'panel' })
}

function onWindowMouseUp() {
  // Only a mouse gesture ends here. A ghost mouseup after a tap (or a mouseup
  // that started outside the grid) must not end a touch gesture in progress.
  if (!mouseGestureHeld) return
  const count = dragRangeIds.value.size
  try {
    if (count === 1) {
      posthog.capture('card_collected_toggled', { card_id: [...dragRangeIds.value][0], owned: dragTargetState })
      noteSingleCardMark([...dragRangeIds.value][0], 'mouse')
    } else if (count > 1) {
      setTrackedSource(dragRangeIds.value, 'bulk')
      posthog.capture('cards_bulk_collected_toggled', { count, owned: dragTargetState })
      onMultiCardDragDone('mouse')
    }
  } finally {
    endGesture()
    if (mouseGestureHeld) {
      mouseGestureHeld = false
      releaseCardTrackedFlush(count > 1)
    }
  }
}

// ── Touch handlers ────────────────────────────────────────────────────────────

function onCardTouchStart(event: TouchEvent, card: Card, slots: TrackerSlot[]) {
  if (gestureState.value !== 'idle') return
  const startedAt = performance.now()
  const touch = event.touches[0]
  touchStartX = touch.clientX; touchStartY = touch.clientY
  lastTouchAt = Date.now()
  touchStartedAt = lastTouchAt
  holdTargetEl = event.currentTarget as HTMLElement | null
  gestureState.value = 'pending'
  touchOptimisticState = !isOwned(card.id)
  holdCardTrackedFlush()
  touchGestureHeld = true
  setOwned(card.id, touchOptimisticState, 'tracker')
  logCollectTiming(startedAt, card, touchOptimisticState)
  startLongPress(card, slots)
}

function onGridTouchMove(event: TouchEvent) {
  const touch = event.touches[0]
  if (gestureState.value === 'pending') {
    if (Math.abs(touch.clientX - touchStartX) > TOUCH_MOVE_THRESHOLD ||
        Math.abs(touch.clientY - touchStartY) > TOUCH_MOVE_THRESHOLD) {
      cancelLongPress()
      if (pendingCard && touchOptimisticState !== null) setOwned(pendingCard.id, !touchOptimisticState)
      touchOptimisticState = null
      gestureState.value = 'idle'
      releaseTouchFlush()
    }
    return
  }
  if (gestureState.value === 'dragging') {
    event.preventDefault()
    const el = document.elementFromPoint(touch.clientX, touch.clientY)
    const btn = el?.closest<HTMLElement>('[data-card-id]')
    if (!btn?.dataset.cardId) return
    const idx = cardIndexInSet(pendingSetCards, btn.dataset.cardId)
    if (idx === -1 || idx === dragCurrentIdx) return
    dragCurrentIdx = idx
    applyRange(pendingSetCards, dragStartIdx, dragCurrentIdx)
  }
}

function onWindowTouchEnd() {
  lastTouchAt = Date.now()
  try {
    // A tap that a scroll undid already went back to 'idle' in onGridTouchMove,
    // so it never reaches these branches and never counts toward the toast.
    if (gestureState.value === 'pending') {
      cancelLongPress()
      const card = pendingCard
      const owned = touchOptimisticState
      touchOptimisticState = null
      if (card && owned !== null) {
        posthog.capture('card_collected_toggled', { card_id: card.id, owned })
        noteSingleCardMark(card.id, 'touch')
      }
    } else if (gestureState.value === 'dragging') {
      const count = dragRangeIds.value.size
      if (count === 1) {
        posthog.capture('card_collected_toggled', { card_id: [...dragRangeIds.value][0], owned: dragTargetState })
        noteSingleCardMark([...dragRangeIds.value][0], 'touch')
      } else if (count > 1) {
        setTrackedSource(dragRangeIds.value, 'bulk')
        posthog.capture('cards_bulk_collected_toggled', { count, owned: dragTargetState })
        onMultiCardDragDone('touch')
      }
    }
  } finally {
    endGesture()
    releaseTouchFlush()
  }
}

/** Releases this touch gesture's flush hold, once (never another gesture's). */
function releaseTouchFlush(shouldFlush = true) {
  if (!touchGestureHeld) return
  touchGestureHeld = false
  releaseCardTrackedFlush(shouldFlush)
}

/**
 * The browser took the touch away (system gesture, alert, scroll takeover).
 * Undo what the gesture marked and end it, so the next touchend isn't read as
 * its end. A mouse gesture in progress is left alone.
 */
function onWindowTouchCancel() {
  lastTouchAt = Date.now()
  if (!touchGestureHeld) { hideHoldHint(); return }
  if (gestureState.value === 'pending') {
    if (pendingCard && touchOptimisticState !== null) setOwned(pendingCard.id, !touchOptimisticState)
  } else if (gestureState.value === 'dragging') {
    for (const id of dragRangeIds.value) setOwned(id, preDragSnapshot.get(id) ?? false)
  }
  touchOptimisticState = null
  endGesture()
  // Nothing new to send; still flushes if something else was waiting on this hold.
  releaseTouchFlush(false)
}

// ── Global listeners ──────────────────────────────────────────────────────────

onMounted(() => {
  applyPageMeta(TRACKER_META)
  hintState = loadDragHintState()
  window.addEventListener('mouseup', onWindowMouseUp)
  window.addEventListener('touchend', onWindowTouchEnd)
  window.addEventListener('touchcancel', onWindowTouchCancel, { passive: true })
  document.addEventListener('visibilitychange', onTwoStarEventTabVisible)
  window.addEventListener('focus', refreshTwoStarEventVisibility)
  refreshTwoStarEventVisibility()
})
onUnmounted(() => {
  window.removeEventListener('mouseup', onWindowMouseUp)
  window.removeEventListener('touchend', onWindowTouchEnd)
  window.removeEventListener('touchcancel', onWindowTouchCancel)
  document.removeEventListener('visibilitychange', onTwoStarEventTabVisible)
  window.removeEventListener('focus', refreshTwoStarEventVisibility)
  if (twoStarEventTimer) clearTimeout(twoStarEventTimer)
  cancelLongPress()
  hideHoldHint()
  hideToast()
  if (dragRangeIds.value.size > 1) {
    setTrackedSource(dragRangeIds.value, 'bulk')
    onMultiCardDragDone(mouseGestureHeld ? 'mouse' : 'touch')
  }
  if (mouseGestureHeld) {
    mouseGestureHeld = false
    releaseCardTrackedFlush(dragRangeIds.value.size > 1)
  }
  releaseTouchFlush()
})
</script>

<template>
  <div class="min-h-screen bg-gray-50" :class="{ 'select-none': gestureState !== 'idle' }">

    <SiteHeader active="tracker" subtitle="Track which cards you've already pulled." />

    <main class="max-w-6xl mx-auto px-4 py-6">
      <!-- Page H1 and crawlable intro. Built-in data only, so it is the same in
           the prerendered HTML and before/after cards.json loads. -->
      <TrackerIntro class="mb-6" />

      <div v-if="loading" class="flex items-center justify-center h-40 text-gray-400 text-sm">
        Loading cards…
      </div>

      <div v-else class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

        <!-- ── Col 1: Set navigation (sticky) ── -->
        <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto">
          <h2 class="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Sets</h2>

          <label class="hidden lg:hidden items-center gap-2 text-sm text-gray-600 cursor-pointer select-none mb-3">
            <input type="checkbox" v-model="showMissingOnly" class="rounded accent-blue-600" />
            Missing only
          </label>

          <div class="w-full px-1">
            <table class="text-sm border-separate border-spacing-y-0.5 -mx-4" style="width: calc(100% + 2rem)">
              <tr
                v-for="(set, i) in sets"
                :key="set.code"
                @click="scrollToSet(set.code)"
                class="cursor-pointer transition-colors"
                :class="[
                  i >= 5 && !navExpanded ? 'hidden lg:table-row' : '',
                  activeSetCode === set.code ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'
                ]"
              >
                <!-- Set name: truncates when narrow -->
                <td class="py-1.5 ml-1 pl-3 pr-1 rounded-l-lg max-w-0 w-full overflow-hidden text-ellipsis whitespace-nowrap" :class="activeSetCode === set.code ? 'font-semibold' : ''"  >
                  {{ set.name }}
                </td>
                <template v-if="noneCollected(set.code)">
                  <td colspan="3" class="py-1.5 pl-1 pr-3 rounded-r-lg text-xs text-center opacity-40">—</td>
                </template>
                <template v-else>
                  <!-- Diamond count -->
                  <td class="py-1.5 px-1 whitespace-nowrap text-xs">
                    <span class="flex items-center gap-0.5">
                      <DiamondIcon :size="9" />
                      {{ setStatsMap.get(set.code)!.diamonds.owned }}/{{ setStatsMap.get(set.code)!.diamonds.total }}
                    </span>
                  </td>
                  <!-- Star count -->
                  <td class="py-1.5 px-1 whitespace-nowrap text-xs">
                    <span v-if="setStatsMap.get(set.code)!.stars.total > 0" class="flex items-center gap-0.5">
                      <StarIcon :size="11" />
                      {{ setStatsMap.get(set.code)!.stars.owned }}/{{ setStatsMap.get(set.code)!.stars.total }}
                    </span>
                  </td>
                  <!-- Shiny count -->
                  <td class="py-1.5 pl-1 pr-3 rounded-r-lg whitespace-nowrap text-xs">
                    <span v-if="setStatsMap.get(set.code)!.shinies.total > 0" class="flex items-center gap-0.5">
                      <ShinyIcon :size="11" />
                      {{ setStatsMap.get(set.code)!.shinies.owned }}/{{ setStatsMap.get(set.code)!.shinies.total }}
                    </span>
                  </td>
                </template>
              </tr>
            </table>
          </div>

          <button
            v-if="!navExpanded && sets.length > 5"
            @click="navExpanded = true"
            class="lg:hidden mt-1 w-full text-xs text-blue-600 hover:text-blue-700 py-1.5 text-center"
          >Show {{ sets.length - 5 }} more sets…</button>

          <div class="hidden lg:block mt-4 pt-3 border-t border-gray-100 text-xs text-gray-400">
            {{ ownedIds.size }} cards collected
          </div>
        </div>

        <!-- ── Col 2: Easiest set + card grids ── -->
        <div class="space-y-4">

          <!-- Easiest set to complete -->
          <div v-if="hasTrackedSets" class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
            <h2 class="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-1">Easiest Set to Complete</h2>
            <p class="text-xs text-gray-400 mb-3">Fewest packs to collect all remaining cards</p>

            <div class="flex gap-1.5 flex-wrap mb-3">
              <!-- Diamond: C U R RR -->
              <button
                @click="rarityGroups.diamond = !rarityGroups.diamond"
                class="flex items-center gap-0.5 px-2 py-1 rounded-lg border text-xs font-medium transition-colors"
                :class="rarityGroups.diamond ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-400'"
              >
                <DiamondIcon :size="8" :color="rarityGroups.diamond ? 'white' : '#94a3b8'" />
                <span class="mx-0.5">–</span>
                <DiamondIcon :size="8" :color="rarityGroups.diamond ? 'white' : '#94a3b8'" />
                <DiamondIcon :size="8" :color="rarityGroups.diamond ? 'white' : '#94a3b8'" />
                <DiamondIcon :size="8" :color="rarityGroups.diamond ? 'white' : '#94a3b8'" />
                <DiamondIcon :size="8" :color="rarityGroups.diamond ? 'white' : '#94a3b8'" />
              </button>
              <!-- 1★ 2★: AR SR -->
              <button
                @click="rarityGroups.star12 = !rarityGroups.star12"
                class="flex items-center gap-0.5 px-2 py-1 rounded-lg border text-xs font-medium transition-colors"
                :class="rarityGroups.star12 ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-400'"
              >
                <StarIcon :size="10" :color="rarityGroups.star12 ? 'white' : '#94a3b8'" />
                <span class="mx-0.5">–</span>
                <StarIcon :size="10" :color="rarityGroups.star12 ? 'white' : '#94a3b8'" />
                <StarIcon :size="10" :color="rarityGroups.star12 ? 'white' : '#94a3b8'" />
              </button>
              <!-- Shiny: S SSR -->
              <button
                @click="rarityGroups.shiny = !rarityGroups.shiny"
                class="flex items-center gap-0.5 px-2 py-1 rounded-lg border text-xs font-medium transition-colors"
                :class="rarityGroups.shiny ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-400'"
              >
                <ShinyIcon :size="10" />
                <span class="mx-0.5">–</span>
                <ShinyIcon :size="10" />
                <ShinyIcon :size="10" />
              </button>
              <!-- Immersive + Crown: IM UR -->
              <button
                @click="rarityGroups.hard = !rarityGroups.hard"
                class="flex items-center gap-0.5 px-2 py-1 rounded-lg border text-xs font-medium transition-colors"
                :class="rarityGroups.hard ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-400'"
              >
                <StarIcon :size="10" :color="rarityGroups.hard ? 'white' : '#94a3b8'" />
                <StarIcon :size="10" :color="rarityGroups.hard ? 'white' : '#94a3b8'" />
                <StarIcon :size="10" :color="rarityGroups.hard ? 'white' : '#94a3b8'" />
                <span class="mx-0.5">+</span>
                <CrownIcon :color="rarityGroups.hard ? 'white' : '#94a3b8'" />
              </button>
              <!-- Pack points -->
              <button
                @click="rarityGroups.packPoints = !rarityGroups.packPoints"
                class="flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium transition-colors"
                :class="rarityGroups.packPoints ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-gray-300 text-gray-400'"
              >
                pts
              </button>
            </div>

            <div class="flex items-center gap-2 text-xs text-gray-500 mb-3">
              <span class="shrink-0">At</span>
              <input type="range" min="10" max="99" v-model.number="targetPct" class="flex-1 accent-blue-600" />
              <span class="w-8 text-right font-medium text-gray-700 shrink-0 tabular-nums">{{ targetPct }}%</span>
            </div>

            <p v-if="easiestSets.length === 0" class="text-xs text-green-600 italic">All sets complete!</p>
            <ol v-else class="space-y-2.5">
              <li
                v-for="(entry, i) in easiestSets"
                :key="entry.label"
                class="flex items-start gap-2 text-sm"
              >
                <span class="text-xs text-gray-400 w-4 shrink-0 text-right mt-0.5">{{ i + 1 }}.</span>
                <span class="flex-1 min-w-0">
                  <span class="truncate block text-gray-700">{{ entry.label }}</span>
                  <span class="text-xs text-gray-400">{{ entry.cardsLeft }} card{{ entry.cardsLeft !== 1 ? 's' : '' }} left</span>
                </span>
                <span class="shrink-0 text-right" :class="i === 0 ? 'text-blue-600' : 'text-gray-500'">
                  <span class="font-medium tabular-nums">{{ formatPacks(entry.packsNeeded) }} packs</span>
                  <span v-if="entry.pointCost > 0" class="block text-xs text-amber-600 tabular-nums">+ {{ entry.pointCost.toLocaleString() }} pts</span>
                </span>
              </li>
            </ol>
          </div>

          <!-- Best pack: mobile only (shown here between easiest set and card grids) -->
          <BestPackPanel v-if="bestPacks.length" :entries="bestPacks" class="lg:hidden" />
          <TwoStarEventPanel
            v-if="guaranteedTwoStarEventActive && twoStarPacks.length"
            :entries="twoStarPacks"
            class="lg:hidden"
          />

          <div
            v-for="set in sets"
            :key="set.code"
            :id="`set-${set.code}`"
            :data-set-code="set.code"
            class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden scroll-mt-6"
            style="content-visibility: auto; contain-intrinsic-size: auto 600px"
          >
            <!-- Set header -->
            <div class="px-3 pt-3 pb-2 border-b border-gray-100">
              <div class="flex items-start justify-between mb-1.5">
                <div class="w-5" />
                <h2 class="text-sm font-bold text-gray-800 text-center">{{ set.name }}</h2>
                <button
                  @click="scrollToTop"
                  class="text-gray-400 hover:text-gray-600 transition-colors"
                  title="Back to top"
                >
                  <svg class="w-4 h-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 10 8 5 13 10"/>
                  </svg>
                </button>
              </div>
              <div class="flex items-center justify-center gap-4 text-xs">
                <span v-if="noneCollected(set.code)" class="text-gray-400">—</span>
                <template v-else>
                  <span class="flex items-center gap-1">
                    <DiamondIcon :size="10" color="#94a3b8" />
                    <span :class="setStatsMap.get(set.code)!.diamonds.owned === setStatsMap.get(set.code)!.diamonds.total ? 'text-blue-600' : 'text-gray-600'">
                      {{ setStatsMap.get(set.code)!.diamonds.owned }}/{{ setStatsMap.get(set.code)!.diamonds.total }}
                    </span>
                  </span>
                  <span v-if="setStatsMap.get(set.code)!.stars.total > 0" class="flex items-center gap-1">
                    <StarIcon :size="12" color="#fbbf24" />
                    <span :class="setStatsMap.get(set.code)!.stars.owned === setStatsMap.get(set.code)!.stars.total ? 'text-blue-600' : 'text-gray-600'">
                      {{ setStatsMap.get(set.code)!.stars.owned }}/{{ setStatsMap.get(set.code)!.stars.total }}
                    </span>
                  </span>
                  <span v-if="setStatsMap.get(set.code)!.shinies.total > 0" class="flex items-center gap-1">
                    <ShinyIcon :size="12" />
                    <span :class="setStatsMap.get(set.code)!.shinies.owned === setStatsMap.get(set.code)!.shinies.total ? 'text-blue-600' : 'text-gray-600'">
                      {{ setStatsMap.get(set.code)!.shinies.owned }}/{{ setStatsMap.get(set.code)!.shinies.total }}
                    </span>
                  </span>
                </template>
              </div>
            </div>

            <p v-if="showMissingOnly && cardsForSet(set.code).length === 0"
               class="text-xs text-green-600 italic px-3 py-3">
              All cards collected!
            </p>

            <!-- Card grid: 5 fixed columns, one slot per card number -->
            <div
              v-else
              class="grid grid-cols-5 gap-0.5 p-1"
              @touchmove="onGridTouchMove"
            >
              <div
                v-for="slot in slotsForSet(set.code)"
                :key="set.code + '-' + slot.number"
                v-memo="slotMemoKey(slot, {
                  owned: !!(slot.card && isOwned(slot.card.id)),
                  loaded: !!(slot.card && loadedCards.has(slot.card.id)),
                  inDrag: !!(slot.card && dragRangeIds.has(slot.card.id)),
                  pending: !!(slot.card && pendingCardId === slot.card.id),
                  selected: !!(slot.card && selectedCard?.id === slot.card.id),
                })"
                :data-card-id="slot.card?.id"
                :title="slot.card ? `${slot.card.name} — tap to mark owned, hold to mark more` : undefined"
                class="relative aspect-[2/3] rounded overflow-hidden"
                :class="slot.card && gestureState === 'idle' ? 'cursor-pointer' : slot.card ? 'cursor-grabbing' : ''"
                :style="slot.card && isOwned(slot.card.id) ? 'touch-action: manipulation; background: linear-gradient(135deg, #5f7067, #625b6e)' : 'touch-action: manipulation'"
                @mousedown.prevent="slot.card && onCardMouseDown(slot.card, slotsForSet(set.code), $event)"
                @mouseenter="slot.card && onCardMouseEnter(slot.card)"
                @touchstart="slot.card && onCardTouchStart($event, slot.card, slotsForSet(set.code))"
              >
                <div
                  v-if="!slot.card"
                  class="w-full h-full rounded border border-dashed border-gray-200 bg-gray-50"
                  aria-hidden="true"
                />
                <template v-else-if="isOwned(slot.card.id)">
                  <div
                    v-if="!loadedCards.has(slot.card.id)"
                    class="absolute inset-0 flex items-center justify-center pointer-events-none"
                  >
                    <div class="w-4 h-4 rounded-full border-2 border-purple-200 border-t-green-300 animate-spin" />
                  </div>

                  <img
                    v-lazy-src="cardImageUrl(slot.card)"
                    :alt="slot.card.name"
                    class="w-full h-full object-cover block pointer-events-none transition-opacity duration-200"
                    :class="loadedCards.has(slot.card.id) ? 'opacity-100' : 'opacity-0'"
                    @load="onCardImageLoaded(slot.card.id)"
                  />
                </template>
                <div
                  v-else
                  class="w-full h-full bg-gray-100 border border-gray-200 flex items-center justify-center rounded pointer-events-none"
                >
                  <span class="text-gray-400 font-medium leading-none">{{ cardNumber(slot.card) }}</span>
                </div>

                <!-- Blue ring: drag range or pending -->
                <div
                  v-if="slot.card && (dragRangeIds.has(slot.card.id) || pendingCardId === slot.card.id)"
                  class="absolute inset-0 rounded ring-2 ring-blue-500 ring-inset pointer-events-none z-10"
                />
                <!-- Amber ring: selected card -->
                <div
                  v-else-if="slot.card && selectedCard?.id === slot.card.id"
                  class="absolute inset-0 rounded ring-2 ring-amber-400 ring-inset pointer-events-none z-10"
                />

                <!-- Select corner: triangle with magnifying glass -->
                <div
                  v-if="slot.card && gestureState === 'idle'"
                  class="absolute inset-0 z-20 cursor-pointer"
                  style="clip-path: polygon(50% 0%, 100% 0%, 100% 33.33%); background: rgba(59,130,246,0.55);"
                  @mousedown.stop.prevent="selectCard(slot.card)"
                  @touchstart.stop.prevent="selectCard(slot.card)"
                  title="View card odds"
                >
                  <svg class="absolute top-1 right-1 w-4 h-4 text-white drop-shadow" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                    <circle cx="6.5" cy="6.5" r="4"/>
                    <line x1="10" y1="10" x2="14" y2="14"/>
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ── Col 3: Best pack + selected card (sticky, scrolls when taller than the viewport) ── -->
        <div ref="detailColumnEl" class="space-y-4 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:overscroll-contain">

          <!-- Best pack: desktop only -->
          <BestPackPanel v-if="bestPacks.length" :entries="bestPacks" class="hidden lg:block" />
          <TwoStarEventPanel
            v-if="guaranteedTwoStarEventActive && twoStarPacks.length"
            :entries="twoStarPacks"
            class="hidden lg:block"
          />

          <!-- fixed overlay on mobile, normal flow on desktop -->
          <div
            v-if="selectedCard"
            ref="selectedPanelEl"
            class="fixed inset-0 z-50 bg-white/80 backdrop-blur-xs overflow-y-auto lg:static lg:inset-auto lg:z-auto lg:bg-transparent lg:backdrop-blur-none lg:overflow-visible"
            @click.self="selectedCard = null"
          >
            <div class="max-w-lg mx-auto p-4 space-y-4 lg:max-w-none lg:p-0">
              <!-- Close button: mobile only -->
              <div class="flex justify-end lg:hidden">
                <button
                  @click="selectedCard = null"
                  class="p-2 rounded-full bg-white border border-gray-200 shadow-sm text-gray-500 hover:text-gray-800 transition-colors"
                  aria-label="Close"
                >
                  <svg class="w-5 h-5" viewBox="0 0 20 20" fill="currentColor">
                    <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"/>
                  </svg>
                </button>
              </div>
              <div ref="selectedOddsEl" class="space-y-4">
                <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
                  <h2 class="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Selected Card</h2>
                  <CardDetail :card="selectedCard" :collected="isOwned(selectedCard.id)" @toggle-collected="toggleFromPanel(selectedCard)" />
                </div>
                <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
                  <PackOdds :card="selectedCard" />
                </div>
              </div>
              <RelatedCards :card="selectedCard" :cards="cards" :is-owned="isOwned" @select="selectedCard = $event" />
            </div>
          </div>
          <div v-else class="hidden lg:flex items-center justify-center h-40 rounded-xl border border-dashed border-gray-200 text-gray-400 text-sm">
            ← Click the magnifying glass on a card to see its odds
          </div>

        </div>

      </div>
    </main>

    <SiteFooter />

    <!-- Drag-select hints. The hold label never takes pointer events, so it
         can't get in the way of the drag, scrolling or elementFromPoint. -->
    <div
      v-if="holdHint"
      class="pointer-events-none fixed z-40 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-full bg-blue-600 px-2.5 py-1 text-xs font-medium text-white shadow-md"
      :style="{ left: `${holdHint.left}px`, top: `${holdHint.top}px` }"
      aria-hidden="true"
    >{{ holdHint.text }}</div>
    <DragHintToast
      :visible="toastVisible"
      :message="toastText"
      :placement="toastPlacement"
      @close="onToastClose"
      @pause="onToastPause"
      @resume="onToastResume"
    />
  </div>
</template>
