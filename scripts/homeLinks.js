// Picks the card pages the home page links to, so crawlers (and visitors) can
// reach card odds pages from the page that ranks. Deterministic: the same
// cards.json always gives the same links. Pure, see homeLinks.test.js.

import { cardToSlug, uniqueCards } from './seoMeta.js'

/**
 * Card ids with known search traffic (Search Console). Always listed first
 * when the card exists. Add ids here as new pages start getting impressions.
 */
export const KNOWN_TRAFFIC_IDS = ['A1-035']

/** How many of the newest sets the "popular" list draws chase cards from. */
const POPULAR_SET_COUNT = 4
/** Chase ex cards and Art Rares picked per newest set. */
const POPULAR_EX_PER_SET = 2
const POPULAR_AR_PER_SET = 1
/** ex cards linked per set in the collapsed per-set list. */
const PER_SET_LINKS = 2

/** Higher = rarer. Used to pick the showiest version of an ex card. */
const CHASE_RANK = { UR: 5, IM: 4, SAR: 3, SR: 2 }

function link(card) {
  return {
    id: card.id,
    name: card.name,
    path: `/${cardToSlug(card)}`,
    rarity: card.rarity,
    setName: card.setName,
  }
}

const isEx = card => / ex$/.test(card.name)

/**
 * @param cards     public/cards.json entries
 * @param packRates output of buildPackRates (its set order is newest first)
 * @returns {{ popular: Link[], sets: { code, name, cards: Link[] }[] }}
 */
export function buildHomeLinks(cards, packRates) {
  const pullable = uniqueCards(cards).filter(c => c.obtainable !== 'mission' && c.perPackRate > 0)
  const byId = new Map(pullable.map(c => [c.id, c]))
  const bySet = new Map()
  for (const c of pullable) {
    if (!bySet.has(c.set)) bySet.set(c.set, [])
    bySet.get(c.set).push(c)
  }
  const num = c => parseInt(c.id.split('-').pop(), 10)
  const byNumber = (a, b) => num(a) - num(b)

  const popular = []
  const used = new Set()
  const usedNames = new Set()
  const take = c => {
    popular.push(link(c))
    used.add(c.id)
    usedNames.add(c.name)
  }

  for (const id of KNOWN_TRAFFIC_IDS) {
    const card = byId.get(id)
    if (card) take(card)
  }

  for (const set of packRates.sets.slice(0, POPULAR_SET_COUNT)) {
    const setCards = [...(bySet.get(set.code) ?? [])].sort(byNumber)
    // Chase ex: the rarest printing of each ex name, rarest first, then by number.
    const chase = setCards
      .filter(c => isEx(c) && CHASE_RANK[c.rarity])
      .sort((a, b) => CHASE_RANK[b.rarity] - CHASE_RANK[a.rarity] || byNumber(a, b))
    let picked = 0
    for (const c of chase) {
      if (picked >= POPULAR_EX_PER_SET) break
      if (used.has(c.id) || usedNames.has(c.name)) continue
      take(c)
      picked++
    }
    picked = 0
    for (const c of setCards) {
      if (picked >= POPULAR_AR_PER_SET) break
      if (c.rarity !== 'AR' || used.has(c.id) || usedNames.has(c.name)) continue
      take(c)
      picked++
    }
  }

  // Per set: its headline ex cards, as the Double Rare printing people search
  // for. Headliners are the ex names that also get a chase printing (SR/SAR/
  // IM/UR) in that set, rarest chase first; then by card number.
  const sets = packRates.sets.map(set => {
    const setCards = bySet.get(set.code) ?? []
    const chaseOf = new Map()
    for (const c of setCards) {
      const rank = CHASE_RANK[c.rarity] ?? 0
      if (rank > (chaseOf.get(c.name) ?? 0)) chaseOf.set(c.name, rank)
    }
    const ranked = setCards
      .filter(c => c.rarity === 'RR' && isEx(c))
      .sort((a, b) => (chaseOf.get(b.name) ?? 0) - (chaseOf.get(a.name) ?? 0) || byNumber(a, b))
    const names = new Set()
    const picks = []
    for (const c of ranked) {
      if (picks.length >= PER_SET_LINKS) break
      if (used.has(c.id) || names.has(c.name)) continue
      names.add(c.name)
      picks.push(link(c))
    }
    return { code: set.code, name: set.name, cards: picks }
  })

  return { popular, sets }
}
