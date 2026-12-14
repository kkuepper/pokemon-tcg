<script setup lang="ts">
// One-time tip for the drag-select gesture on /tracker. Purely presentational:
// TrackerView decides when it shows and handles close. Never takes focus, and
// the full-width wrapper is pointer-events-none so only the box itself
// receives taps; no touch listeners, so scrolling is untouched.
defineProps<{ visible: boolean; message: string }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4"
    style="padding-bottom: calc(1rem + env(safe-area-inset-bottom, 0px))"
    role="status"
    aria-live="polite"
  >
    <Transition
      enter-active-class="motion-safe:transition motion-safe:duration-200 motion-safe:ease-out"
      enter-from-class="opacity-0 translate-y-2"
      leave-active-class="motion-safe:transition motion-safe:duration-150 motion-safe:ease-in"
      leave-to-class="opacity-0 translate-y-2"
    >
      <div
        v-if="visible"
        class="pointer-events-auto flex max-w-md items-center gap-1 rounded-xl border border-gray-200 bg-white py-1 pl-4 pr-1 text-sm text-gray-800 shadow-lg"
      >
        <p class="py-2">{{ message }}</p>
        <button
          type="button"
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
          aria-label="Dismiss tip"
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
