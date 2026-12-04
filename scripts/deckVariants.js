// Deck page statistics (pure, no I/O): variants of an archetype from its
// tournament decklists, their ranking, the diff between two lists, the
// matchup table and the Energy a list most likely runs.
//
// Card identity. Two printings count as the same card when the game treats
// them as the same playable card: the semantic entity id in the card
// database's asset name (cPK_10_000360_00_LIZARDONex_RR.webp → Pokémon
// 360), which is also what the in-game deck code stores. Alternate arts,
// full arts and same-card reprints in later sets share it (all printings of
// Charizard ex A1-036 / A1-253 / A1-280 / A4b-059 are one card), so a list
// with the full-art Charizard ex is the same list as one with the regular
// art. Cards with the same name but different attacks (Charizard ex A1 and
// A2b) are different entities and stay apart. A card the database can't
// resolve falls back to its category + name.
//
// Distance. A list is a multiset of card × copies. The distance between two
// lists is the number of copies that differ divided by 2:
//     d(A, B) = Σ_card |countA(card) − countB(card)| / 2
// For two 20-card lists that is "how many cards you'd swap to turn one into
// the other": one Sabrina in place of one Poké Ball is d = 1; −2 Poké Ball
// +1 Sabrina +1 Rocky Helmet is d = 2. Only exact 20-card lists are
// clustered (Pocket decks are always 20; anything else is a data error).
//
// Clustering (deterministic, greedy). Identical lists are merged first. Then,
// in order of most players (ties: more games, then the list's key), the
// first list not yet assigned becomes a centroid and every unassigned list
// within VARIANT_MAX_DISTANCE of it joins that variant. The variant's list
// is its centroid (the most-played exact list), and its record is the sum of
// its members'. Lists only join a centroid, never a member, so every list in
// a variant is at most 2 card swaps (4 copies changed) from the list it shows.
//
// Win rate. One definition site-wide, the same as /meta-decks
// (metaDeckStats.js): wins / games, where games = wins + losses + ties; a tie
// is a game that wasn't won. Variants with at least VARIANT_MIN_GAMES games
// are ranked by the Wilson 95% lower bound of wins over games, which prefers
// 60% over 200 games to 70% over 10. Variants below the threshold are "too
// little data": ranked after all others, by games played. The first variant
// is the recommended list.

export const DECK_SIZE = 20
export const VARIANT_MAX_DISTANCE = 2
export const VARIANT_MIN_GAMES = 30
/** Matchup rows below this many games are greyed out and never best / worst. */
export const MATCHUP_MIN_GAMES = 10
/** z for a two-sided 95% interval. */
export const WILSON_Z = 1.959964

/** @typedef {Map<string, number>} CardCounts card key → copies */

/** Canonical key of a list: sorted "card*copies" pairs. */
export function listKey(cards) {
  return [...cards.entries()]
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, n]) => `${k}*${n}`)
    .join('|')
}

export function listSize(cards) {
  let n = 0
  for (const c of cards.values()) n += c
  return n
}

/** Copies that differ / 2 (see the header). */
export function listDistance(a, b) {
  let diff = 0
  for (const [k, n] of a) diff += Math.abs(n - (b.get(k) ?? 0))
  for (const [k, n] of b) if (!a.has(k)) diff += n
  return diff / 2
}

function wilsonBounds(wins, n, z) {
  const p = wins / n
  const z2 = z * z
  const centre = p + z2 / (2 * n)
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)
  return [(centre - margin) / (1 + z2 / n), (centre + margin) / (1 + z2 / n)]
}

/** Wilson score interval lower bound for `wins` successes in `n` trials; 0 when n = 0. */
export function wilsonLowerBound(wins, n, z = WILSON_Z) {
  if (n <= 0) return 0
  return Math.max(0, wilsonBounds(wins, n, z)[0])
}

/** Wilson score interval upper bound for `wins` successes in `n` trials; 1 when n = 0. */
export function wilsonUpperBound(wins, n, z = WILSON_Z) {
  if (n <= 0) return 1
  return Math.min(1, wilsonBounds(wins, n, z)[1])
}

/** wins / games (ties count as games, not wins), null without a game. Same as /meta-decks. */
export function matchWinRate({ wins, losses, ties = 0 }) {
  const n = wins + losses + ties
  return n > 0 ? wins / n : null
}

/**
 * @param {Array<{ cards: CardCounts, wins: number, losses: number, ties: number }>} entries one per decklist
 * @returns clusters, most-played first: { key, cards, lists, wins, losses, ties, games }
 */
export function clusterLists(entries, maxDistance = VARIANT_MAX_DISTANCE) {
  /** @type {Map<string, { key: string, cards: CardCounts, lists: number, wins: number, losses: number, ties: number }>} */
  const unique = new Map()
  for (const e of entries) {
    const key = listKey(e.cards)
    let u = unique.get(key)
    if (!u) {
      u = { key, cards: new Map([...e.cards].filter(([, n]) => n > 0)), lists: 0, wins: 0, losses: 0, ties: 0 }
      unique.set(key, u)
    }
    u.lists += 1
    u.wins += e.wins
    u.losses += e.losses
    u.ties += e.ties
  }
  const games = (u) => u.wins + u.losses + u.ties
  const order = [...unique.values()].sort(
    (a, b) => b.lists - a.lists || games(b) - games(a) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  )
  const assigned = new Set()
  const clusters = []
  for (const centroid of order) {
    if (assigned.has(centroid.key)) continue
    const cluster = { key: centroid.key, cards: centroid.cards, lists: 0, wins: 0, losses: 0, ties: 0, games: 0 }
    for (const u of order) {
      if (assigned.has(u.key)) continue
      if (u !== centroid && listDistance(centroid.cards, u.cards) > maxDistance) continue
      assigned.add(u.key)
      cluster.lists += u.lists
      cluster.wins += u.wins
      cluster.losses += u.losses
      cluster.ties += u.ties
    }
    cluster.games = cluster.wins + cluster.losses + cluster.ties
    clusters.push(cluster)
  }
  return clusters
}

/**
 * Adds winRate, wilson and enoughData; returns a new array, recommended first.
 * @template {{ key: string, wins: number, losses: number, ties: number, games: number, lists: number }} T
 * @param {T[]} clusters
 * @returns {Array<T & { winRate: number | null, wilson: number, enoughData: boolean }>}
 */
export function rankVariants(clusters, minGames = VARIANT_MIN_GAMES) {
  const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  const rated = clusters.map((c) => ({
    ...c,
    winRate: matchWinRate(c),
    wilson: wilsonLowerBound(c.wins, c.wins + c.losses + c.ties),
    enoughData: c.games >= minGames,
  }))
  const enough = rated.filter((c) => c.enoughData).sort((a, b) => b.wilson - a.wilson || b.games - a.games || byKey(a, b))
  const thin = rated.filter((c) => !c.enoughData).sort((a, b) => b.games - a.games || b.lists - a.lists || byKey(a, b))
  return [...enough, ...thin]
}

/**
 * What `other` changes relative to `base`, card by card.
 * @returns {{ added: Array<[string, number]>, removed: Array<[string, number]> }} sorted by copies, then key
 */
export function diffLists(base, other) {
  const added = []
  const removed = []
  const keys = new Set([...base.keys(), ...other.keys()])
  for (const k of keys) {
    const d = (other.get(k) ?? 0) - (base.get(k) ?? 0)
    if (d > 0) added.push([k, d])
    else if (d < 0) removed.push([k, -d])
  }
  const order = (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)
  return { added: added.sort(order), removed: removed.sort(order) }
}

/**
 * One archetype's matchup rows against the given opponents (popular decks).
 * Best matchup: the highest Wilson 95% lower bound of its win rate (a sure
 * good matchup beats a lucky small sample); worst: the lowest upper bound.
 * Only rows with at least `minGames` games are candidates.
 * @param {Map<string, { wins: number, losses: number, ties: number }> | undefined} row this deck's results by opponent id
 * @param {Array<{ id: string, name: string, slug: string }>} opponents
 * @returns {{ rows: Array<{ opponentId: string, opponentName: string, opponentSlug: string, wins: number, losses: number, ties: number, games: number, winRate: number | null, enoughData: boolean }>, bestId: string | null, worstId: string | null }}
 */
export function buildMatchupTable(row, opponents, minGames = MATCHUP_MIN_GAMES) {
  const rows = []
  for (const o of opponents) {
    const rec = row?.get(o.id)
    if (!rec) continue
    const games = rec.wins + rec.losses + rec.ties
    if (games === 0) continue
    rows.push({
      opponentId: o.id,
      opponentName: o.name,
      opponentSlug: o.slug,
      wins: rec.wins,
      losses: rec.losses,
      ties: rec.ties,
      games,
      winRate: matchWinRate(rec),
      enoughData: games >= minGames,
    })
  }
  rows.sort((a, b) => Number(b.enoughData) - Number(a.enoughData) || b.games - a.games || (a.opponentName < b.opponentName ? -1 : 1))
  const ranked = rows.filter((r) => r.enoughData)
  let best = null
  let worst = null
  let bestLb = -1
  let worstUb = 2
  for (const r of ranked) {
    const lb = wilsonLowerBound(r.wins, r.games)
    const ub = wilsonUpperBound(r.wins, r.games)
    if (lb > bestLb || (lb === bestLb && r.games > best.games)) [best, bestLb] = [r, lb]
    if (ub < worstUb || (ub === worstUb && r.games > worst.games)) [worst, worstUb] = [r, ub]
  }
  // One qualifying row is both; show it only as best.
  if (best && worst && best === worst) worst = null
  return { rows, bestId: best?.opponentId ?? null, worstId: worst?.opponentId ?? null }
}

// Energy

/** Pokémon element (card database) → in-game Energy value (tcgp-deck-qr docs/format.md). */
export const ELEMENT_ENERGY = {
  grass: 1,
  fire: 2,
  water: 3,
  lightning: 4,
  psychic: 5,
  fighting: 6,
  darkness: 7,
  metal: 8,
}

export const ENERGY_LABELS = { 1: 'Grass', 2: 'Fire', 3: 'Water', 4: 'Lightning', 5: 'Psychic', 6: 'Fighting', 7: 'Darkness', 8: 'Metal' }

/** Main attackers: ex and Mega Pokémon. */
export function isAttackerName(name) {
  return / ex$/i.test(name.trim()) || /^mega /i.test(name.trim())
}

/** Energy types kept: the top one, plus any with at least this share of the total type weight… */
export const ENERGY_MIN_SHARE = 1 / 3
/** …and never more than this many. */
export const ENERGY_MAX_TYPES = 2

/**
 * The Energy a list most likely selects. Limitless decklists don't record
 * it, so: the types of the list's ex / Mega Pokémon (all its Pokémon if it
 * has none), each weighted by copies. The heaviest type is always kept;
 * another type only when it has at least ENERGY_MIN_SHARE of the total
 * weight (a single splashed ex in a list of 2-ofs doesn't add an Energy),
 * at most ENERGY_MAX_TYPES, heaviest first. Colourless Pokémon need no
 * Energy of their own. Dragon Pokémon have no Dragon Energy (the game
 * offers none); their attack costs come from `dragonEnergy` (card entity →
 * Energy values, hand-checked) and without an entry the Energy is unknown.
 *
 * @param {Array<{ name: string, count: number, element?: string | null, entityId?: number | null }>} pokemon
 * @param {Record<string, number[]>} dragonEnergy entity id → Energy values
 * @returns {number[] | null} null when it can't be worked out
 */
export function inferEnergy(pokemon, dragonEnergy = {}) {
  const pick = (rows) => {
    const weight = new Map()
    for (const p of rows) {
      let values
      if (p.element === 'dragon') {
        values = p.entityId != null ? dragonEnergy[String(p.entityId)] : undefined
        if (!values) return null
      } else if (p.element && ELEMENT_ENERGY[p.element]) {
        values = [ELEMENT_ENERGY[p.element]]
      } else {
        values = []
      }
      for (const v of values) weight.set(v, (weight.get(v) ?? 0) + p.count)
    }
    const total = [...weight.values()].reduce((s, w) => s + w, 0)
    return [...weight.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .filter(([, w], i) => i === 0 || w >= total * ENERGY_MIN_SHARE)
      .slice(0, ENERGY_MAX_TYPES)
      .map(([v]) => v)
  }
  const attackers = pokemon.filter((p) => isAttackerName(p.name))
  let energy = attackers.length ? pick(attackers) : []
  if (energy === null) return null
  if (energy.length === 0) energy = pick(pokemon)
  return energy && energy.length ? energy : null
}

// Slugs

/** "Entei ex Charizard" → "entei-ex-charizard" (same rule as card slugs). */
export function kebab(name) {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Page slugs for archetypes: kebab-case of the Limitless label; when two
 * labels give the same slug, each of them uses its Limitless deck id instead.
 * Any slug still taken (a deck id that kebab-cases to another deck's name,
 * two ids that differ only in punctuation) gets -2, -3, … in list order, so
 * every deck has its own page.
 * @param {Array<{ id: string, name: string }>} decks
 * @returns {Map<string, string>} deck id → slug
 */
export function deckSlugs(decks) {
  const byName = new Map()
  for (const d of decks) {
    const s = kebab(d.name) || kebab(d.id) || 'deck'
    if (!byName.has(s)) byName.set(s, [])
    byName.get(s).push(d)
  }
  const wanted = new Map()
  for (const [s, group] of byName) {
    for (const d of group) wanted.set(d.id, group.length > 1 ? kebab(d.id) || s : s)
  }
  // Names that kept their own slug claim it first; fallbacks and repeats get a suffix.
  const taken = new Set()
  for (const [s, group] of byName) if (group.length === 1) taken.add(s)
  const out = new Map()
  for (const d of decks) {
    if (out.has(d.id)) continue
    const base = wanted.get(d.id)
    const own = byName.get(base)?.length === 1 && byName.get(base)[0] === d
    let slug = base
    if (!own) {
      for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
      taken.add(slug)
    }
    out.set(d.id, slug)
  }
  return out
}
