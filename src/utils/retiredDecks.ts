// What /meta-decks?retired=<slug> says. The slug comes from the URL, so it is
// only trusted as far as retiredParam (deckMatch.js) checks it: a deck slug,
// shown as text. Whether that deck really retired is looked up in
// deck-pages/retired.json, the accumulated list the build publishes
// (scripts/retiredPages.js); any other slug gets "couldn't find". A slug in
// the file's `live` list but not retired (a deck the build kept live because
// it couldn't show its data is as new as the site's, so it has no page here)
// gets the neutral "isn't available", as does every slug if the list can't be
// loaded (network error, HTTP error, not the expected JSON): nothing is known
// either way.
import { displayNameForSlug } from './deckMatch.js'

export type RetiredNote = { kind: 'retired'; name: string } | { kind: 'unknown' } | { kind: 'unavailable' }

/** The retired list could not be loaded. */
export const RETIRED_LIST_UNAVAILABLE = 'unavailable'
/** retired.json's deck slugs (`retired`) and its `live` list. */
export interface RetiredLists {
  retired: ReadonlySet<string>
  live: ReadonlySet<string>
}
export type RetiredList = RetiredLists | typeof RETIRED_LIST_UNAVAILABLE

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

/** Both lists of a parsed retired.json (a missing or odd `live` is empty); null if it has no decks list. */
export function parseRetiredList(data: unknown): RetiredLists | null {
  const retired = retiredDeckSlugs(data)
  if (!retired) return null
  const live = (data as { live?: unknown }).live
  return { retired, live: new Set(Array.isArray(live) ? live.filter((s): s is string => typeof s === 'string') : []) }
}

/**
 * True for a deck the build treats as live without a page here (in `live`,
 * not retired): it must not be sent to another deck by the matcher.
 */
export function isKeptLive(slug: string, list: RetiredList | null): boolean {
  return !!list && list !== RETIRED_LIST_UNAVAILABLE && list.live.has(slug) && !list.retired.has(slug)
}

/** The note for `slug` (already checked by retiredParam), or null while there is none to show yet. */
export function retiredNote(slug: string | null, list: RetiredList | null): RetiredNote | null {
  if (!slug || !list) return null
  if (list === RETIRED_LIST_UNAVAILABLE || isKeptLive(slug, list)) return { kind: 'unavailable' }
  return list.retired.has(slug) ? { kind: 'retired', name: displayNameForSlug(slug) } : { kind: 'unknown' }
}

let loading: Promise<RetiredList> | null = null

/** deck-pages/retired.json's lists, fetched once; RETIRED_LIST_UNAVAILABLE if it can't be loaded. */
export function loadRetiredList(): Promise<RetiredList> {
  loading ??= fetch(`${import.meta.env.BASE_URL}deck-pages/retired.json?v=${__BUILD_TIME__}`)
    .then((res) => (res.ok ? res.json() : null))
    .then(
      (data): RetiredList => parseRetiredList(data) ?? RETIRED_LIST_UNAVAILABLE,
      (): RetiredList => RETIRED_LIST_UNAVAILABLE,
    )
  return loading
}
