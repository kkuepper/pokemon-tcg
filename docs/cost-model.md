# How /meta-decks prices a deck (`src/utils/deckCost.ts`)

The headline is **"about N packs"**: the median (P50) number of packs a
free-to-play player opens to build the deck, after the free cards in
`src/data/freeCards.json` (see [free-cards.md](free-cards.md)). The page also
shows **P90** ("9 in 10 players need at most …"), the same count as
**weeks of free daily packs**, and the raw count **without free cards**.

## Strategy priced: open packs, then buy the rest with pack points

Game rules (sources below, checked Dec 2 2026):

- Every booster pack opened with **pack stamina** earns **5 pack points** for
  **that expansion**. Packs from gifts etc. earn none.
- Points are **per expansion** and only buy cards of that expansion; they are
  **never pooled** across expansions. At most **2,500** per expansion at a time;
  no expiry.
- The exchange sells only that expansion's **booster** cards: **no promo,
  mission or shop cards**.
- Exchange cost by rarity (`src/utils/packPoints.ts`): ◇ 35, ◇◇ 70, ◇◇◇ 150,
  ◇◇◇◇ (RR) 500, ☆ (AR) 400, ☆☆ (SR, SAR) 1,250, ☆☆☆ (IM) 1,500,
  shiny ☆ (S) 1,000, shiny ☆☆ (SSR) 1,350, crown (UR) 2,500.
- One free pack every 12 hours = 2 a day = **14 a week**.

Model, per expansion *e* the deck needs cards from:

1. **Which cards**: the deck's core list (cards in ≥ 50% of tournament lists,
   usual copy count), minus live free copies (per copy; rentals are never
   subtracted). With a tracker collection (over 60 cards on the list, over 100 on
   deck pages), each distinct owned
   printing counts as one copy, capped at the deck's count; the copies still
   missing stay priced.
2. **Pull chance** counts **all printings** of the card in that expansion
   (same-set reprints with the same stats; any printing of a Trainer):
   per booster, P = 1 − ∏(1 − pᵢ). Example: Giratina ex in Shining Revelry is
   0.0111 with the best printing alone, 0.0218 with all three.
3. **Buying** uses the **cheapest** printing in that expansion.
4. A card printed in several expansions is only priced in a set where it
   can be bought at its cheapest exchange cost (Elesa is 70 points as a
   B3b uncommon, not 1,250 as a B4b special-art rare). Among those cheapest
   sets, it joins one the deck already opens packs in (best pull chance,
   then set code). If several cards could open new cheapest sets, the set
   the most of them can use at that cheapest cost is opened first. The
   deck list's order doesn't change the result.
5. **Stopping time** T_e = the first n (packs opened in *e*) where
   `cost of the copies still missing ≤ min(5·n − spent, 2,500)`:
   the saved points buy the rest. If more than 2,500 points' worth is missing
   when the balance hits the cap, the player buys the priciest missing card
   then (no points are wasted). Below the cap this is exactly
   `missing ≤ min(5·n, 2,500)`.
6. Each pack goes to the booster of *e* with the most points' worth still to
   pull: max over boosters of Σ cost · P(pull) over missing cards.
7. **Total** T = Σ_e T_e. Expansions are independent (separate points,
   separate packs), so each is simulated on its own and run *i* of every
   expansion is added into run *i* of T. Headline = P50 of T, plus P90.
   (Per-expansion medians are shown in "Per expansion"; they don't add up
   exactly to the deck median.)

### Simulation

Seeded Monte Carlo: `mulberry32`, 5,000 runs per expansion, seed = hash of the
expansion's needs (so two decks needing the same cards from an expansion get
identical numbers, and different expansions are independent). Runs jump from
pull to pull with geometric waiting times, so a whole deck takes a few ms.

`scripts/metaDeckSummary.js` runs it at build time for every deck, with and
without free cards, and stores the results in `public/meta-decks-summary.json`
(`costCache`, keyed by a hash of the needs; `costsAt` = the "now" used). The
page's first render (and the prerender) only looks them up. When the visitor's
clock makes a free card start or end, or a tracker collection is present, the
page simulates only the decks that changed, in ≤ 25 ms slices, ranked decks
first.

### Raw cost ("Without free cards")

Same model with the **live mission / gift cards not subtracted**. **Shop cards
stay free** (Poké Ball, Professor's Research, X Speed…: Promo-A cards bought
with shop tickets, never from packs; their only booster printings are crown or
☆☆ cards, which would inflate the number). "Free cards save about N packs" =
raw − true, never negative.

### Not counted

Cards with no booster printing (promo-only, mission-only, shop-only that the
free list doesn't cover) can't be pulled or bought with points; they're listed
under the deck as "Not counted (promo or mission only)" instead of being
priced.

### Caveats

- P50/P90 are over simulated players; cards in one pack are treated as
  independent (per-pack rates from `public/cards.json`).
- **Estimated pull rates**: sets without datamined rates (currently
  Dual Fusion, C1) use rates estimated from the in-game offering rates
  (`scripts/estimatedPullRates.js`); the page flags them.
- Weeks assume only the free timer: no hourglasses, paid packs, event or
  mission packs.

## Reviewer check (Dec 2 2026 data)

An independent 20k-run Monte Carlo gave P50 / P90: Greninja Giratina ex
188 / 249, Mega Tyranitar ex about 160 / 200 (Larvitar has two Dual Fusion
printings, C1, which this model counts together), Vespiquen ex Shuckle ex
329 / 427. `src/utils/deckCost.test.ts` checks the built data stays within
±15%.

## Sources

- Bulbapedia, [Pack point](https://bulbapedia.bulbagarden.net/wiki/Pack_point)
  and [Rarity (TCG Pocket)](https://bulbapedia.bulbagarden.net/wiki/Rarity_(TCG_Pocket))
- Polygon, [Pack points: how to get them, exchange rates](https://www.polygon.com/pokemon-tcg-pocket-guides/498088/pack-points-how-to-get-exchange-rates/)
- Pokémon, [TCG Pocket gameplay FAQ](https://support.pokemon.com/hc/en-us/articles/30330309361172-Pok%C3%A9mon-TCG-Pocket-Gameplay-FAQ)
- Pokémon, [A guide to collecting cards and using Wonder Picks](https://www.pokemon.com/us/features/a-guide-to-collecting-cards-and-using-wonder-picks-in-pokemon-trading-card-game-pocket)
