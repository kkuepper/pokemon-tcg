// What /meta-decks?retired=<slug> says. The slug comes from the URL, so it is
// only trusted as far as retiredParam (deckMatch.js) checks it: a deck slug,
// shown as text. Whether that deck really retired is looked up in
// deck-pages/retired.json, the accumulated list the build publishes
// (scripts/retiredPages.js); any other slug gets "couldn't find". If the list
// can't be loaded (network error, HTTP error, not the expected JSON), nothing
// is known either way, so the note only says the page isn't available.
import { displayNameForSlug } from './deckMatch.js'

export type RetiredNote = { kind: 'retired'; name: string } | { kind: 'unknown' } | { kind: 'unavailable' }

/** The retired list could not be loaded. */
export const RETIRED_LIST_UNAVAILABLE = 'unavailable'
export type RetiredList = ReadonlySet<string> | typeof RETIRED_LIST_UNAVAILABLE

/** Deck slugs of a parsed retired.json (rows without a string slug skipped); null if it has no decks list. */
export function retiredDeckSlugs(data: unknown): Set<string> | null {
  const decks = (data as { decks?: unknown } | null)?.decks
  if (!Array.isArray(decks)) return null
  const out = new Set<string>()
  for (const row of decks) {
    const slug = (row as { slug?: unknown } | null)?.slug
    if (typeof slug === 'string') out.add(slug)
  }
  return out
}

/** The note for `slug` (already checked by retiredParam), or null while there is none to show yet. */
export function retiredNote(slug: string | null, retired: RetiredList | null): RetiredNote | null {
  if (!slug || !retired) return null
  if (retired === RETIRED_LIST_UNAVAILABLE) return { kind: 'unavailable' }
  return retired.has(slug) ? { kind: 'retired', name: displayNameForSlug(slug) } : { kind: 'unknown' }
}

let loading: Promise<RetiredList> | null = null

/** deck-pages/retired.json's deck slugs, fetched once; RETIRED_LIST_UNAVAILABLE if it can't be loaded. */
export function loadRetiredDeckSlugs(): Promise<RetiredList> {
  loading ??= fetch(`${import.meta.env.BASE_URL}deck-pages/retired.json?v=${__BUILD_TIME__}`)
    .then((res) => (res.ok ? res.json() : null))
    .then(
      (data): RetiredList => retiredDeckSlugs(data) ?? RETIRED_LIST_UNAVAILABLE,
      (): RetiredList => RETIRED_LIST_UNAVAILABLE,
    )
  return loading
}
