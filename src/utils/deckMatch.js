// Best live deck page for a deck slug that has no page (any more): a retired
// /meta-decks/<slug> URL, or a mistyped one.
//
// Shared by scripts/retiredPages.js (build time: static redirect pages for
// retired slugs), src/views/DeckPageView.vue (SPA: unknown deckSlug) and
// public/404.html, into which scripts/prerender.js inlines this file at build
// time (inlineDeckMatch in scripts/retiredPages.js). So: plain JS, no imports,
// only `export function` / `export const` at the start of a line, and no
// closing script tag anywhere, not even in a comment (types: deckMatch.d.ts).
//
// Matching is on Pokémon species read from the kebab slugs
// ('mega-charizard-y-ex-entei-ex' → charizard (Mega), entei (ex)). A live deck
// is a candidate only if its slug has the retired slug's lead (first) species,
// or shares at least two of its species: one shared partner is not the same
// deck ('hoopa-ex-greninja' is no Mega Altaria / Greninja deck), and no
// candidate means /meta-decks. Candidates are ranked by, in order:
//   1. the slug's lead (first) species is also the candidate's lead
//   2. the lead species appears anywhere in the candidate's slug
//   3. more species shared with the candidate's slug
//   4. more of those with the same form (Mega / ex)
//   5. more species shared with the candidate's Pokémon list (`pokemon`, optional)
//   6. more games, 7. higher strength, 8. slug (alphabetical) — deterministic.

/**
 * Explicit targets, used only while the target is a live deck (else the
 * matcher decides). entei-ex had the most search traffic of the retired pages;
 * pin it to the Entei-led deck even if another Entei deck overtakes it.
 */
export const DECK_MATCH_OVERRIDES = { 'entei-ex': 'entei-ex-charizard' }

/**
 * Species whose slug spans several tokens (joined back together when parsing),
 * with how the name is written.
 */
export const MULTI_TOKEN_SPECIES = {
  'ho-oh': 'Ho-Oh', 'chien-pao': 'Chien-Pao', 'chi-yu': 'Chi-Yu', 'ting-lu': 'Ting-Lu', 'wo-chien': 'Wo-Chien',
  'porygon-z': 'Porygon-Z', 'mr-mime': 'Mr. Mime', 'mr-rime': 'Mr. Rime', 'mime-jr': 'Mime Jr.', 'type-null': 'Type: Null',
  'jangmo-o': 'Jangmo-o', 'hakamo-o': 'Hakamo-o', 'kommo-o': 'Kommo-o',
  'tapu-koko': 'Tapu Koko', 'tapu-lele': 'Tapu Lele', 'tapu-bulu': 'Tapu Bulu', 'tapu-fini': 'Tapu Fini',
}
const MULTI_TOKEN_SLUGS = Object.keys(MULTI_TOKEN_SPECIES)

/** The multi-token species `t` starts with at index `i`, or undefined. */
function multiTokenAt(t, i) {
  return MULTI_TOKEN_SLUGS.find((m) => t.slice(i, i + m.split('-').length).join('-') === m)
}
/** Regional prefixes: part of the species ('alolan-raichu' is not 'raichu'). */
const REGIONS = ['alolan', 'galarian', 'hisuian', 'paldean']

/** 'Flabébé', "Farfetch'd", 'Chien-Pao ex' → kebab tokens. */
function tokens(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/**
 * Pokémon in a deck slug or name, in order: [{ species, mega, ex }].
 * 'mega' marks the next species, 'ex' the previous one; the X / Y after a Mega
 * species ('mega-mewtwo-x-ex') is dropped.
 */
export function parseDeckPokemon(value) {
  const t = tokens(value)
  const out = []
  let mega = false
  for (let i = 0; i < t.length; ) {
    const tok = t[i]
    const last = out[out.length - 1]
    if (tok === 'mega') {
      mega = true
      i++
      continue
    }
    if (tok === 'ex') {
      if (last) last.ex = true
      i++
      continue
    }
    if ((tok === 'x' || tok === 'y') && last && last.mega && !last.ex) {
      i++
      continue
    }
    let species = tok
    let used = 1
    const multi = multiTokenAt(t, i)
    if (multi) {
      species = multi
      used = multi.split('-').length
    } else if (REGIONS.indexOf(tok) >= 0 && i + 1 < t.length && t[i + 1] !== 'ex' && t[i + 1] !== 'mega') {
      species = `${tok}-${t[i + 1]}`
      used = 2
    }
    out.push({ species, mega, ex: false })
    mega = false
    i += used
  }
  return out
}

function speciesSet(units) {
  const set = new Set()
  for (const u of units) set.add(u.species)
  return set
}

/**
 * Ranking key of `deck` for the retired slug's Pokémon (larger is better),
 * or null when they share no species.
 */
function matchKey(wanted, deck) {
  const own = parseDeckPokemon(deck.slug)
  const ownSet = speciesSet(own)
  const listSet = new Set(ownSet)
  for (const name of Array.isArray(deck.pokemon) ? deck.pokemon : []) {
    for (const u of parseDeckPokemon(name)) listSet.add(u.species)
  }
  const wantedSet = speciesSet(wanted)
  let shared = 0
  let listShared = 0
  for (const s of wantedSet) {
    if (ownSet.has(s)) shared++
    if (listSet.has(s)) listShared++
  }
  const lead = wanted[0].species
  // Its Pokémon list only ranks candidates, it never makes one: a deck that
  // runs a Giratina is no Giratina / Darkrai deck.
  if (!ownSet.has(lead) && shared < 2) return null
  let sameForm = 0
  for (const w of wanted) {
    if (own.some((o) => o.species === w.species && o.mega === w.mega && o.ex === w.ex)) sameForm++
  }
  return [
    own.length > 0 && own[0].species === lead ? 1 : 0,
    ownSet.has(lead) ? 1 : 0,
    shared,
    sameForm,
    listShared,
    Number(deck.games) || 0,
    Number(deck.strength) || 0,
  ]
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Slug of the best live deck for `slug`, or null when no live deck is close
 * enough (callers then send the visitor to /meta-decks). Never
 * returns a slug that is not in `decks`, and never `slug` itself.
 * @param {string} slug
 * @param {Array<{ slug: string, games?: number, strength?: number | null, pokemon?: string[] }>} decks live decks
 * @param {Record<string, string>} [overrides] explicit targets (DECK_MATCH_OVERRIDES)
 */
export function bestDeckMatch(slug, decks, overrides = DECK_MATCH_OVERRIDES) {
  const from = String(slug).toLowerCase()
  const live = []
  const seen = new Set()
  for (const d of Array.isArray(decks) ? decks : []) {
    if (!d || typeof d.slug !== 'string' || !SLUG.test(d.slug) || d.slug === from || seen.has(d.slug)) continue
    seen.add(d.slug)
    live.push(d)
  }
  const pinned = overrides && Object.prototype.hasOwnProperty.call(overrides, from) ? overrides[from] : null
  if (pinned && seen.has(pinned)) return pinned
  const wanted = parseDeckPokemon(from)
  if (wanted.length === 0) return null
  let best = null
  let bestKey = null
  for (const d of live) {
    const key = matchKey(wanted, d)
    if (!key) continue
    let better = bestKey === null
    for (let i = 0; !better && i < key.length; i++) {
      if (key[i] !== bestKey[i]) {
        better = key[i] > bestKey[i]
        break
      }
    }
    // Equal keys: the alphabetically first slug wins, whatever the input order.
    if (!better && bestKey && key.every((v, i) => v === bestKey[i]) && d.slug < best.slug) better = true
    if (better) {
      best = d
      bestKey = key
    }
  }
  return best ? best.slug : null
}

/**
 * `url` plus the visitor's query and hash (location.search, location.hash),
 * so ?utm_… and #… survive a redirect. The query is merged into one `url`
 * may already have ('/meta-decks?retired=x' + '?utm_source=y').
 * @param {string} url without a hash
 * @param {string} [search] '' or '?…'
 * @param {string} [hash] '' or '#…'
 */
export function withSearch(url, search, hash) {
  const q = typeof search === 'string' && search.length > 1 ? search.slice(1) : ''
  const h = typeof hash === 'string' && hash.length > 1 ? hash : ''
  return url + (q ? (url.indexOf('?') < 0 ? '?' : '&') + q : '') + h
}

const RETIRED_PARAM_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Where a redirect for retired deck `slug` goes: the matched deck page, or
 * /meta-decks?retired=<slug> (which then says the deck has retired), under
 * `base` ('/pokemon-tcg/' or a full site URL with a trailing slash).
 * @param {string} base
 * @param {string} slug
 * @param {string | null} target bestDeckMatch's result
 */
export function deckRedirectTarget(base, slug, target) {
  if (target) return base + 'meta-decks/' + target
  const from = String(slug).toLowerCase()
  return base + 'meta-decks' + (RETIRED_PARAM_SLUG.test(from) && from.length <= 100 ? '?retired=' + from : '')
}

/**
 * A readable deck name from its slug, for when only the slug is known:
 * 'mega-charizard-y-ex' → 'Mega Charizard Y ex', 'ho-oh-ex-charizard' →
 * 'Ho-Oh ex Charizard'. 'ex' stays lowercase, multi-token species are written
 * as in MULTI_TOKEN_SPECIES, every other token is capitalised.
 * @param {string} slug
 */
export function displayNameForSlug(slug) {
  const t = String(slug).toLowerCase().split('-').filter(Boolean)
  const out = []
  for (let i = 0; i < t.length; ) {
    const multi = multiTokenAt(t, i)
    if (multi) {
      out.push(MULTI_TOKEN_SPECIES[multi])
      i += multi.split('-').length
      continue
    }
    out.push(t[i] === 'ex' ? 'ex' : t[i].charAt(0).toUpperCase() + t[i].slice(1))
    i++
  }
  return out.join(' ')
}

/** The ?retired= value /meta-decks may show, or null (not a deck slug: ignore it). */
export function retiredParam(value) {
  const v = Array.isArray(value) ? value[0] : value
  return typeof v === 'string' && v.length <= 100 && RETIRED_PARAM_SLUG.test(v) ? v : null
}
