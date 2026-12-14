<script setup lang="ts">
// One-time tip for the drag-select gesture on /tracker. Purely presentational:
// TrackerView decides when it shows, where it sits and handles close. Never
// takes focus; no touch listeners, so scrolling is untouched.
//
// Taps and clicks go through the tip to the cards under it: the wrapper and
// the box are pointer-events-none and only the close button takes input.
// The countdown pauses while the close button is hovered or focused.
//
// placement: 'bottom' normally; 'top' while the analytics banner owns the
// bottom edge, so the two never overlap. The top variant sits just below the
// site <header> (it isn't sticky, so the offset follows it as it scrolls
// away) and never covers its nav links. Measured only in the browser while
// shown, so the prerender never touches window.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { TOAST_TOP_GAP_PX, toastTopOffset } from '../utils/dragHint'

const props = withDefaults(
  defineProps<{ visible: boolean; message: string; placement?: 'top' | 'bottom' }>(),
  { placement: 'bottom' },
)
const emit = defineEmits<{ close: []; pause: []; resume: [] }>()

// ── Top offset below the header ──────────────────────────────────────────────
const topOffset = ref(TOAST_TOP_GAP_PX)
let tracking = false
let frame = 0

function measure() {
  frame = 0
  const header = document.querySelector('header')
  topOffset.value = toastTopOffset(header ? header.getBoundingClientRect().bottom : null)
}

function onViewportChange() {
  if (!frame) frame = requestAnimationFrame(measure)
}

function syncTracking() {
  if (typeof window === 'undefined') return
  const want = props.visible && props.placement === 'top'
  if (want === tracking) return
  tracking = want
  if (want) {
    measure()
    window.addEventListener('scroll', onViewportChange, { passive: true })
    window.addEventListener('resize', onViewportChange, { passive: true })
  } else {
    window.removeEventListener('scroll', onViewportChange)
    window.removeEventListener('resize', onViewportChange)
    if (frame) { cancelAnimationFrame(frame); frame = 0 }
  }
}

onMounted(syncTracking)
watch(() => [props.visible, props.placement], syncTracking)
onBeforeUnmount(() => {
  if (!tracking) return
  tracking = false
  window.removeEventListener('scroll', onViewportChange)
  window.removeEventListener('resize', onViewportChange)
  if (frame) { cancelAnimationFrame(frame); frame = 0 }
})

const wrapperStyle = computed(() => (props.placement === 'top'
  ? `padding-top: max(${topOffset.value}px, calc(${TOAST_TOP_GAP_PX}px + env(safe-area-inset-top, 0px)))`
  : 'padding-bottom: calc(1rem + env(safe-area-inset-bottom, 0px))'))

const hovered = ref(false)
const focused = ref(false)

function update(next: { hovered?: boolean; focused?: boolean }) {
  const wasActive = hovered.value || focused.value
  if (next.hovered !== undefined) hovered.value = next.hovered
  if (next.focused !== undefined) focused.value = next.focused
  const active = hovered.value || focused.value
  if (active && !wasActive) emit('pause')
  else if (!active && wasActive) emit('resume')
}

function onFocusOut(event: FocusEvent) {
  const box = event.currentTarget as HTMLElement | null
  const to = event.relatedTarget as Node | null
  if (box && to && box.contains(to)) return
  update({ focused: false })
}

// A hidden box gets no mouseleave/focusout; start clean next time.
watch(() => props.visible, v => { if (!v) { hovered.value = false; focused.value = false } })
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4"
    :class="placement === 'top' ? 'top-0' : 'bottom-0'"
    :style="wrapperStyle"
    role="status"
    aria-live="polite"
  >
    <Transition
      enter-active-class="motion-safe:transition motion-safe:duration-200 motion-safe:ease-out"
      :enter-from-class="placement === 'top' ? 'opacity-0 -translate-y-2' : 'opacity-0 translate-y-2'"
      leave-active-class="motion-safe:transition motion-safe:duration-150 motion-safe:ease-in"
      :leave-to-class="placement === 'top' ? 'opacity-0 -translate-y-2' : 'opacity-0 translate-y-2'"
    >
      <div
        v-if="visible"
        class="drag-hint-box pointer-events-none flex max-w-md items-center gap-1 rounded-xl border border-gray-200 bg-white py-1 pl-4 pr-1 text-sm text-gray-800 shadow-lg"
        @focusin="update({ focused: true })"
        @focusout="onFocusOut"
      >
        <p class="py-2">{{ message }}</p>
        <button
          type="button"
          class="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
          aria-label="Dismiss tip"
          @mouseenter="update({ hovered: true })"
          @mouseleave="update({ hovered: false })"
          @click="emit('close')"
        >
          <svg class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"/>
          </svg>
        </button>
      </div>
    </Transition>
  </div>
</template>

