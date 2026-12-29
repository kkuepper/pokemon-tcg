# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Build card DB + start Vite dev server
npm run build        # Type-check (vue-tsc) + Vite build (runs prebuild automatically)
npm run test         # Run Vitest once
npm run test:watch   # Run Vitest in watch mode
npm run preview      # Preview production build locally
```

To run a single test file:
```bash
npx vitest run src/utils/odds.test.ts
```

There is no linter configured — TypeScript strict mode via `vue-tsc` is the code quality gate.

## Architecture

**Vue 3 SPA** deployed to GitHub Pages at `/pokemon-tcg/`.

### Data pipeline

At build time, `scripts/buildCardDb.js` reads card data from the `pokemon-tcg-pocket-database` npm package and computes per-card pull rates (accounting for slots 4/5, foil pools, and the 0.05% god pack). Output: `public/cards.json`.

At runtime, `src/composables/useCardDb.ts` fetches `cards.json` once (singleton pattern — subsequent calls return the same reactive state), builds a Fuse.js search index, and exposes reactive filters (set/pack/rarity).

### Component layout

`App.vue` is the shell: 3-column grid with `CardSearch` (left, sticky), `CardDetail` + `PackOdds` (center), and `MultiPackSimulator` + `CompleteThePack` (right). It owns `selectedCard` state and syncs it bidirectionally with the URL slug (`/{card-name}-{card-id}`).

### Probability math

`src/utils/odds.ts` — `atLeastOneIn(rate, n)` and `packsForProbability(rate, target)` (binary search). These are pure functions with unit tests. `CompleteThePack.vue` extends the logic to compute packs needed to collect all cards in a pack via ∏(1 - (1-rate)^n).

### Key types

`src/types/card.ts` defines the `Card` interface with precomputed fields: `slot4Rate`, `slot5Rate`, `perPackRate`, `rarePackContrib`. These are computed at build time, not at runtime.

### Related cards

`RelatedCards.vue` (under the odds in `App.vue` and `TrackerView.vue`) lists the selected card's other versions and its evolution line, from `src/utils/relatedCards.ts`. Evolutions go by exact card name through `evolvesFrom` in `cards.json`, which `scripts/evolutions.js` fills from upstream's `cards.extra.json`. A new set usually has no upstream evolution data yet: names printed in older sets resolve anyway, and the build logs the names it knows nothing about; add evolved Pokémon among them to `EVOLVES_FROM_FALLBACK`.

### URL routing

Single catch-all route `/:slug?`. Slug format: `{kebab-card-name}-{card-id}` (e.g., `charizard-ex-a1-025`). Slug conversion helpers live in `App.vue`.

### Meta decks

`scripts/buildMetaDecks.js` fetches the last 7 days of Limitless tournaments and writes `public/meta-decks.json` and `public/deck-pages/`. `scripts/multiDeck.js` splits multi-deck events (two decks per player, picked per game) into one entry per deck and one result per game; `scripts/metaDeckStats.js` aggregates them; `scripts/deckStrength.js` adds the luck-adjusted strength `/meta-decks` ranks by, fitted on five weeks of matches that `scripts/matchHistory.js` keeps in `.cache/limitless-history/` (method and validation: `docs/deck-strength.md`). `scripts/metaDeckSummary.js` slims that into `public/meta-decks-summary.json`, which `src/views/MetaDecksView.vue` renders.

### Step-Up missions

`/step-up-missions` (`src/views/StepUpMissionsView.vue`, data in `src/data/stepUpMissions.ts`) shows simulated win rates. `npm run rate-step-up` re-rates every deck in Docker (about two hours); `tools/deckgym-core/README.md` explains the settings, how to put new rates on the page and how to test a new deck. Never type a rate by hand: a test compares the page data with `tools/deckgym-core/results/step-up-c2.json`.

### Retired URLs

Deck slugs can change with every meta refresh. `scripts/retiredPages.js` (called from `prerender.js`) writes a static redirect page (canonical + meta refresh + `location.replace`, HTTP 200 — GitHub Pages can't 301) at every retired `/meta-decks/<slug>`, pointing at the best live deck from `src/utils/deckMatch.js`, or `/meta-decks`. Retired = the committed snapshot `scripts/retiredState.seed.json` (only slugs not live on the published site, with the date they left; a test checks it against `scripts/fixtures/liveDeckIndex.json`) ∪ the published `deck-pages/retired.json` ∪ the copy the deploy workflow caches (actions/cache, `RETIRED_STATE_CACHE`, saved from `dist/deck-pages/retired.json` after each successful build) ∪ decks live on the published site but not in this build (only if this build's `deck-pages/index.json` `fetchedAt` is shown to be the same as or later than the published one; if it is older those decks, and the earlier `retired.json` `live` list, count as live, get no redirect and are carried in `live`; if it can't be compared — index unreadable, a date missing — the same, except slugs already retired stay retired); the build publishes the new `retired.json`, so state carries over between uncommitted cron deploys. If the published `retired.json` can't be read (404 or any other failure, after retries) the build uses the cached copy; with no usable cache a 404 starts from the snapshot, and any other failure fails the build, so the live state is never replaced by a shorter one. A 500-entry cap may only evict the oldest entries (by `since`, seed entries first), and logs what it dropped. Redirects keep `?query`/`#hash`; with no close live deck they go to `/meta-decks?retired=<slug>`, which shows a note: "has retired" only for slugs in the published `retired.json` (`src/utils/retiredDecks.ts`), else "couldn't find that deck", and a neutral "isn't available" if that file can't be loaded. prerender adds `pokemon`/`strength` to `dist/deck-pages/index.json` so `404.html` matches like the build. The same file tracks card URLs renamed upstream (live sitemap vs current slugs, by card id) on top of `scripts/slugRedirects.js`. `RETIRED_PAGES_OFFLINE=1` skips the fetches (local builds only; refused in Actions; `LIMITLESS_OFFLINE` does not skip them). `deckMatch.js` is plain JS shared with `DeckPageView.vue` and inlined into `dist/404.html` at build, so an unknown deck slug also lands on the closest live deck.

### Analytics

PostHog is initialized in `main.ts`. Tracking calls are scattered across `CardSearch.vue` and `MultiPackSimulator.vue` — check existing event names before adding new ones.

## Deployment

GitHub Actions (`.github/workflows/deploy.yml`) runs `npm test` then `npm run build` on every push to `main`, then deploys to GitHub Pages.
