import { ref, shallowRef } from 'vue'
import type { MetaDeck, MetaDeckSummary, MetaDecksPayload } from '../types/metaDeck'

// Two files:
//   meta-decks-summary.json  the deck list (scripts/metaDeckSummary.js). On a
//                            prerendered /meta-decks, main.ts loads it before
//                            mounting (loadMetaDeckSummary) so the first render
//                            matches the static page. The build-time prerender
//                            passes it in as `initial`.
//   meta-decks.json          the full stats (every card in every list,
//                            matchups), only needed when a deck is expanded.
const payload = shallowRef<MetaDeckSummary | null>(null)
const loading = ref(true)
const loadError = ref<string | null>(null)
let loadPromise: Promise<void> | null = null

const fullDecks = shallowRef<Map<string, MetaDeck> | null>(null)
const fullError = ref<string | null>(null)
let fullPromise: Promise<void> | null = null

const base = import.meta.env.BASE_URL

async function fetchJson<T>(file: string): Promise<T> {
  const res = await fetch(`${base}${file}?v=${__BUILD_TIME__}`)
  if (!res.ok) throw new Error(`Failed to load meta decks (${res.status})`)
  return (await res.json()) as T
}

function fetchSummary() {
  if (loadPromise) return loadPromise
  loadPromise = (async () => {
    loading.value = true
    loadError.value = null
    try {
      payload.value = await fetchJson<MetaDeckSummary>('meta-decks-summary.json')
    } catch (e) {
      loadError.value = e instanceof Error ? e.message : 'Failed to load meta decks'
      payload.value = null
      // Forget the failed attempt so refresh() / a later load can try again.
      loadPromise = null
    } finally {
      loading.value = false
    }
  })()
  return loadPromise
}

/** Deck list; resolves when loaded or failed. Shared with useMetaDecks (one fetch). */
export function loadMetaDeckSummary(): Promise<void> {
  return payload.value ? Promise.resolve() : fetchSummary()
}

/** Full per-deck stats for the expanded view. Safe to call repeatedly. */
function loadFull() {
  if (fullPromise) return fullPromise
  fullPromise = (async () => {
    try {
      const full = await fetchJson<MetaDecksPayload>('meta-decks.json')
      fullDecks.value = new Map(full.decks.map((d) => [d.id, d]))
    } catch (e) {
      fullError.value = e instanceof Error ? e.message : 'Failed to load deck details'
      fullPromise = null
    }
  })()
  return fullPromise
}

export function useMetaDecks(initial: MetaDeckSummary | null = null) {
  if (!payload.value && initial) {
    payload.value = initial
    loading.value = false
  }
  // The build-time prerender always passes the summary; it never fetches.
  if (!payload.value && loading.value && !import.meta.env.SSR) void fetchSummary()
  return { payload, loading, loadError, fullDecks, fullError, loadFull, refresh: fetchSummary }
}
