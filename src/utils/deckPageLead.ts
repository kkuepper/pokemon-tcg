// The summary strip at the top of a deck page (/meta-decks/<slug>): the
// free-to-play cost of the recommended list, the rental decks live right now,
// and (in the view) the deck code. Pure: "now" is always passed in, so the
// prerender (build date) and the browser (visitor's clock) each decide what's
// live, and tests can pin it.
//
// Cost: the same computation /meta-decks shows for each deck
// (deckCost(list, costTable, { free: liveFreeCards(FREE_CARDS.freeCards, now) }),
// formatF2pWeeks, "about N packs", the "estimated pull rates" rule). A deck
// page's buildList is its recommended list (scripts/deckPages.js), i.e. the
// cards its QR encodes; /meta-decks prices the deck's core list with the
// summary's cost table (printings the lists use), the page with its own table
// (every printing of each card), so the two numbers can differ. The same
// priced needs always give the same number on any load path (deckCost.ts
// canonicalGroup).
//
// Rentals (docs/free-cards.md): decks the game lends you to try for a limited
// time. You don't keep their cards, so they never lower the cost, and
// collecting cards doesn't unlock them.
import type { DeckKeyCard, DeckPageData } from '../types/deckPage'
import {
  deckCost,
  formatF2pWeeks,
  liveFreeCards,
  liveRentals,
  rentalForDeck,
  showsEstimatedRates,
  type DeckCost,
  type FreeCardEntry,
  type RentalEntry,
  type RentalMatchCard,
} from './deckCost'
import { roundPacks } from './metaDecksMeta'

export interface DeckPageCostLead {
  cost: DeckCost
  /** "F2P: about 13 weeks" */
  weeks: string
  /** "about 190 packs"; null when no packs are needed. */
  packs: string | null
  estimated: boolean
}

/** Free-to-play cost of the recommended list, priced like /meta-decks; null without a list. */
export function deckPageCost(
  page: Pick<DeckPageData, 'buildList' | 'costTable' | 'highlightCards'>,
  freeCards: readonly FreeCardEntry[],
  now: Date,
): DeckPageCostLead | null {
  if (!page.buildList?.length || !page.costTable) return null
  const cost = deckCost(page.buildList, page.costTable, { free: liveFreeCards(freeCards, now) })
  return {
    cost,
    weeks: formatF2pWeeks(cost.packs),
    packs: cost.packs > 0 && isFinite(cost.packs) ? `about ${roundPacks(cost.packs).toLocaleString('en-US')} packs` : null,
    estimated: showsEstimatedRates(cost, page.highlightCards ?? []),
  }
}

/** Deck page key cards ({ img: "C2/12" }) in the shape rentalForDeck matches on. */
export function rentalMatchCards(cards: readonly DeckKeyCard[]): RentalMatchCard[] {
  return cards.map((c) => {
    const m = c.img ? /^([A-Za-z0-9-]+)\/(\d+)$/.exec(c.img) : null
    return m ? { name: c.name, imageSet: m[1], imageNum: Number(m[2]) } : { name: c.name }
  })
}

/** The game's day ends at 4:59 PM Pacific: dates are shown in that zone (fixed, so the prerender and the browser agree). */
export const RENTAL_TIME_ZONE = 'America/Los_Angeles'

/** Last day a rental is live, "Jan 27" (end is exclusive, so the last moment is end − 1 ms). Null = no end. */
export function rentalLastDay(end: string | null): string | null {
  if (!end) return null
  const t = Date.parse(end)
  if (Number.isNaN(t)) return null
  return new Date(t - 1).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: RENTAL_TIME_ZONE })
}

export interface RentalGroup {
  setName: string
  /** "Jan 27"; null = no announced end. */
  until: string | null
  decks: string[]
}

export interface DeckPageRentals {
  /** Live rentals grouped by set and last day, in the data's order. Empty = show nothing. */
  groups: RentalGroup[]
  /** The live rental featuring one of this deck's key cards (id, or name within the rental's set). */
  match: RentalEntry | null
  /** "You can try a Lugia ex deck as a rental until Jan 27." */
  matchText: string | null
}

/** "a Lugia ex deck", "an Eevee deck" */
function aDeck(rental: RentalEntry): string {
  const name = rental.deck.replace(/\s+deck$/i, '')
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name} deck`
}

export function deckPageRentals(
  highlightCards: readonly DeckKeyCard[],
  rentals: readonly RentalEntry[],
  now: Date,
): DeckPageRentals {
  const live = liveRentals(rentals, now)
  const groups: RentalGroup[] = []
  for (const r of live) {
    const until = rentalLastDay(r.end)
    let g = groups.find((x) => x.setName === r.setName && x.until === until)
    if (!g) groups.push((g = { setName: r.setName, until, decks: [] }))
    g.decks.push(r.deck)
  }
  const match = rentalForDeck(rentalMatchCards(highlightCards), live)
  let matchText: string | null = null
  if (match) {
    const until = rentalLastDay(match.end)
    matchText = `You can try ${aDeck(match)} as a rental${until ? ` until ${until}` : ''}.`
  }
  return { groups, match, matchText }
}
