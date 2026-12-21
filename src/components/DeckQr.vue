<script setup lang="ts">
// A deck code as a QR the game's scanner reads (Build New > Scan Code),
// styled like the in-game code (utils/deckQrStyle.ts). The SVG is built from
// the payload in render, so the prerendered HTML already has the code;
// "Save QR image" draws the same geometry, with the caption, to a PNG.
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { drawStyledQrCard, QR_CAPTION, styledQrSvg } from '../utils/deckQrStyle'

const props = defineProps<{
  payload: string
  label: string
  fileName: string
  /** Smaller at lg (12rem: all 24 deck codes read in zbar and zxing at 1x desktop), for the deck-code card in the summary strip. */
  compact?: boolean
}>()
const emit = defineEmits<{ visible: []; save: [] }>()

const id = useId()
const svg = computed(() => styledQrSvg(props.payload, { id, title: props.label }))

const root = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null

onMounted(() => {
  if (!root.value) return
  if (typeof IntersectionObserver === 'undefined') {
    emit('visible')
    return
  }
  observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      emit('visible')
      observer?.disconnect()
      observer = null
    }
  }, { threshold: 0.5 })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())

function save() {
  const canvas = document.createElement('canvas')
  if (!drawStyledQrCard(canvas, props.payload)) return
  canvas.toBlob((blob) => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = props.fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, 'image/png')
  emit('save')
}
</script>

<template>
  <div ref="root" class="flex flex-col items-center gap-2">
    <figure
      class="w-full max-w-[16rem] rounded-2xl bg-[#eff6fa] ring-1 ring-[#d8e8f2] pb-2.5 overflow-hidden"
      :class="{ 'lg:max-w-[12rem]': compact }"
      data-testid="deck-qr"
    >
      <div class="aspect-square [&>svg]:block [&>svg]:w-full [&>svg]:h-full" v-html="svg" />
      <!-- Compact at lg: one line in the 12rem card. -->
      <figcaption
        class="-mt-1 px-2 text-center text-[13px] font-semibold text-[#0b5db8]"
        :class="{ 'lg:text-[11px] lg:whitespace-nowrap': compact }"
      >{{ QR_CAPTION }}</figcaption>
    </figure>
    <button
      type="button"
      class="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 min-h-11 text-sm font-medium text-gray-800 hover:bg-gray-50"
      @click="save"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" class="w-4 h-4 fill-current"><path d="M10 13.5 5.5 9l1.06-1.06 2.69 2.69V3h1.5v7.63l2.69-2.69L14.5 9 10 13.5ZM4 15.5h12V17H4v-1.5Z" /></svg>
      Save QR image
    </button>
  </div>
</template>
