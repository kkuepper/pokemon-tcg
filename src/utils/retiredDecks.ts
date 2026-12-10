// What /meta-decks?retired=<slug> says. The slug comes from the URL, so it is
// only trusted as far as retiredParam (deckMatch.js) checks it: a deck slug,
// shown as text. Whether that deck really retired is looked up in
// deck-pages/retired.json, the accumulated list the build publishes
// (scripts/retiredPages.js); any other slug, or a list that can't be loaded,
// gets the neutral "couldn't find" note.
import { displayNameForSlug } from './deckMatch.js'

export type RetiredNote = { kind: 'retired'; name: string } | { kind: 'unknown' }

/** Deck slugs of a parsed retired.json; anything unexpected gives an empty set. */
export function retiredDeckSlugs(data: unknown): Set<string> {
  const decks = (data as { decks?: unknown } | null)?.decks
  const out = new Set<string>()
  if (!Array.isArray(decks)) return out
  for (const row of decks) {
    const slug = (row as { slug?: unknown } | null)?.slug
    if (typeof slug === 'string') out.add(slug)
  }
  return out
}

/** The note for `slug` (already checked by retiredParam), or null while there is none to show yet. */
export function retiredNote(slug: string | null, retired: ReadonlySet<string> | null): RetiredNote | null {
  if (!slug || !retired) return null
  return retired.has(slug) ? { kind: 'retired', name: displayNameForSlug(slug) } : { kind: 'unknown' }
}

let loading: Promise<ReadonlySet<string>> | null = null

/** deck-pages/retired.json's deck slugs, fetched once; an empty set if it can't be loaded. */
export function loadRetiredDeckSlugs(): Promise<ReadonlySet<string>> {
  loading ??= fetch(`${import.meta.env.BASE_URL}deck-pages/retired.json?v=${__BUILD_TIME__}`)
    .then((res) => (res.ok ? res.json() : null))
    .then(retiredDeckSlugs, () => new Set<string>())
  return loading
}
