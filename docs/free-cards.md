# Free cards and rental decks (`src/data/freeCards.json`)

The /meta-decks page prices each deck **net of cards you can get without
opening packs** (how the packs are counted: [cost-model.md](cost-model.md)). That list is maintained by hand in `src/data/freeCards.json`.
Entries outside their `[start, end)` window stop counting on their own, at build
time (the prerender uses the build date) and in the browser (the visitor's
clock after the page mounts). You don't need to delete expired entries; keep
them as history.

## When to update

| When | What | Where to check |
| --- | --- | --- |
| About every 3 months, when the **Handy Card Collection** solo battle missions rotate (last: Oct 30 2026 – Jan 27 2027, next rotation due late Jan 2027) | Add the new block of `mission` entries | [Bulbapedia: Mission (TCG Pocket)](https://bulbapedia.bulbagarden.net/wiki/Mission_(TCG_Pocket)), section "Handy Card Collection Missions" |
| Same rotation: an **Elite Deck Gift** (reach player level 3) may come back | Add `elite_gift` entries with the exact quantities (×1 / ×2) | Same page, section "Elite Deck Gift Missions". None after Oct 27 2026 (checked Dec 16 2026) |
| Each event with card rewards you keep | Add `mission` entries for cards that are in the card DB | Same page, the event's mission section |
| Each new set | Add its `rentals` (deck name, set code, key card name / id, start = set launch, end = next set launch; Dual Fusion: 2026-10-30T00:00:00Z – 2026-12-16T01:00:00Z) and end the previous set's rentals | The set's Bulbapedia page, section "Rental Decks", and the launch news on [pokemon.com](https://www.pokemon.com/us/news) (exact launch time) |
| Shop changes | `shop` entries | [Bulbapedia: Promo-A](https://bulbapedia.bulbagarden.net/wiki/Promo-A_(TCG_Pocket)) and [Promo-B](https://bulbapedia.bulbagarden.net/wiki/Promo-B_(TCG_Pocket)). Only Shop **Ticket** cards; Premium Ticket cards are paid, leave them out |

Bump `checked` (shown on the page in "How we count") whenever you review the
list, even if nothing changed.

## Fields

`freeCards[]` (cards you keep):

- `id`: the card DB id (`A3-144`, three-digit number). Promo-A cards use
  `P-A-005`; the card DB has no Promo-A set, so they are matched by name.
  Check that every other id exists in `public/cards.json` with the same name.
- `name`: the card name. Trainer cards are matched **by name in any
  printing** (every printing of a Trainer is the same card); Pokémon only by id.
- `quantity`: copies granted (Handy Card missions give ×1 each, so a deck
  running 2 Rare Candy still pulls one). `null` = bought per copy (shop): covers
  every copy a deck runs.
- `sourceType`: `mission` | `elite_gift` | `shop` (counted). `promo_pack`
  and `rental` exist for completeness and are never subtracted: promo packs give
  a random card, rental cards aren't yours.
- `source`: short label shown on the page, e.g. `Solo battle missions`.
- `start` / `end`: ISO UTC; start inclusive, end exclusive, `null` = no limit.
  Bulbapedia gives dates only: use `00:00Z` of the first day and `00:00Z` of the
  day **after** the last day. When an official time is announced (usually 4:59 PM
  PT = 00:59Z next day), use it.
- `url`: the page the entry was checked against.

`rentals[]` ("Try it free", never subtracted from the cost):

- `deck`, `set`, `setName`, `highlightCardIds` (may be empty before the set's
  card numbers are published), `highlightNames`, `start`, `end`, `url`.
- A meta deck gets the marker when one of its key cards has a rental's id, or
  a rental's name **within the rental's set** (so an older printing of
  "Lugia ex" never matches).
- Since Dual Fusion, rentals are granted with each set; deck missions (collect
  key cards to unlock a rental) were discontinued. Never write that collecting
  cards unlocks a rental.

## After editing

```bash
npx vitest run src/utils/deckCost.test.ts   # expiry, cost math, the shipped list
npm run build                               # re-simulates every deck (costCache) and prints the /meta-decks description
```

`npm run build` regenerates `public/meta-decks-summary.json`, including the
precomputed costs for the free cards live at build time; commit it with the
data change (`scripts/metaDeckSummary.test.js` checks it matches).

The `deckCost.test.ts` "shipped list" test pins which entries are live on
Dec 16 2026; update it alongside the data.
