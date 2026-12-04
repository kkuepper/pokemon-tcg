import { ref, shallowRef, watch, type Ref } from 'vue'
import type { DeckPageData } from '../types/deckPage'

// One deck page's data (public/deck-pages/<slug>.json). A prerendered page
// inlines it (INITIAL_DECK_PAGE_KEY), so the first render needs no fetch;
// client navigation between deck pages fetches the file.
const cache = new Map<string, DeckPageData>()

export type DeckPageState = 'loading' | 'ready' | 'not-found' | 'error'

export function useDeckPage(slug: Ref<string>, initial: DeckPageData | null) {
  if (initial) cache.set(initial.slug, initial)
  const page = shallowRef<DeckPageData | null>(cache.get(slug.value) ?? null)
  const state = ref<DeckPageState>(page.value ? 'ready' : 'loading')
  let request = 0

  async function load(s: string) {
    const hit = cache.get(s)
    if (hit) {
      page.value = hit
      state.value = 'ready'
      return
    }
    // The build-time prerender never fetches: unknown there means not found.
    if (import.meta.env.SSR || !/^[a-z0-9-]+$/.test(s)) {
      page.value = null
      state.value = 'not-found'
      return
    }
    const id = ++request
    state.value = 'loading'
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}deck-pages/${s}.json?v=${__BUILD_TIME__}`)
      if (id !== request) return
      // Dev and preview servers answer a missing file with index.html (200).
      if (res.status === 404 || !(res.headers.get('content-type') ?? '').includes('json')) {
        page.value = null
        state.value = 'not-found'
        return
      }
      if (!res.ok) throw new Error(String(res.status))
      const data = (await res.json()) as DeckPageData
      if (id !== request) return
      cache.set(s, data)
      page.value = data
      state.value = 'ready'
    } catch {
      if (id !== request) return
      page.value = null
      state.value = 'error'
    }
  }

  if (!page.value) void load(slug.value)
  watch(slug, (s) => void load(s))
  return { page, state, reload: () => load(slug.value) }
}
