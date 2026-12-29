# Deck strength

`/meta-decks` ranks decks by **strength**: the chance the deck wins a match
against this week's field when an average player pilots it, with the luck of
who played it, who they faced and what they drew taken out as far as the data
allows. It learns from the last five weeks of results, not just this one.

Code: `scripts/deckStrength.js` (the model), `scripts/matchHistory.js` (older
weeks and their cache), called from `aggregateMetaDecks` in
`scripts/metaDeckStats.js`. Tests next to each.

## Why not raw win rate

Raw win rate (wins ÷ games per archetype) mixes the deck with:

- **Pilot skill.** A strong player wins with anything; one player going 8–0
  makes a niche deck look great.
- **Pairings.** A deck that happened to meet its good matchups, or weak
  players, looks better than it is.
- **Luck.** Draws, coin flips and bricks. A week gives a deck a few hundred
  games at most, so luck alone moves a win rate by several points.

Predicting deck-vs-deck results in tournaments it hadn't seen, raw win rate
did *worse* than a coin flip (see Validation).

## The model

Every Limitless match (standard play: every format but CUSTOM and NOEX, see
`NON_STANDARD_FORMATS`; a label we haven't seen is kept and logged; byes
skipped, a tie = half a win; in multi-deck events every game, see below):

```
logit P(player i with deck A beats player j with deck B)
  = deck[A] − deck[B] + player[i] − player[j] + matchup[A vs B]
```

A Bradley–Terry (logistic) model with three kinds of effects:

| Effect | Prior SD (logits) | What it soaks up |
|---|---|---|
| `deck` | 0.3 | how good the deck is overall |
| `player` | 0.3 | pilot skill; a player's events are tied together by username (hashed) |
| `matchup` | 0.4 | how this pair of decks plays out (rock–paper–scissors) |

Every effect starts at 0 (average) with a Gaussian prior and only moves as
far as the games justify (maximum a posteriori, i.e. ridge regression). A
deck with 30 games barely moves; a 3–0 start barely counts; a player who wins
with every deck gets the credit instead of the decks. Matches where one deck
has no label still teach us about the players. Fitted by coordinate-wise
Newton steps (~50 sweeps, under a second for five weeks).

**Multi-deck events** (about a quarter of the matches, Oct 24 – Dec 4): every
player registers two decks and picks one per game, so a match's result belongs
to neither deck. Limitless records each game's winner and the deck slot each
player used, so these events count game by game (`scripts/multiDeck.js`): each
game is one result with the decks played, and a match without per-game details
keeps its result with both decks unknown (players only). The same split feeds
play share (every registered deck is an entry), win rates, matchups and the
deck pages.

**Strength** = Σ over this week's decks B of share[B] · P(A beats B), with
average pilots on both sides, share[B] = B's share of this week's games (how
often you meet it), and the mirror at 50%. Field-weighted strengths average
50%.

**Likely range** = 10th–90th percentile of strength over 100 bootstrap refits
(tournaments resampled with replacement, fixed seed so builds are
reproducible). Whole tournaments, because a tournament's matches share players
and pairings: resampling single matches made the ranges ~8% narrower (4.05 vs
4.38 points on average, Oct 24 – Dec 4). Each refit starts from the full fit
and stops at a step of 1e-4 (`BOOTSTRAP_TOL`, ~15–20 sweeps); its range ends
match refits to 1e-7 within 0.01 points. ~10 s per build. Overlapping ranges
mean the data can't tell those decks apart.

Decks below the sample gate (25 games, 5 lists this week) get a strength too,
but the page only ranks the gated ones (`strengthRank`).

## Five weeks, not one

One week (~3,500 matches) separates only the extremes. Strength therefore
fits on the last `HISTORY_DAYS` = 35 days (~35,000 matches): what's known
about a deck and its matchups carries over, and this week's games refine it.
Play share, the sample gate, the deck pages and the field weights stay on the
last 7 days.

Every match counts the same (`HISTORY_HALF_LIFE_DAYS` = null): in testing,
down-weighting older weeks always predicted worse, and a model where each
deck's strength may drift week to week (a Gaussian random walk) did no better
than equal weights.

**Data and requests.** Limitless is the only public source of Pocket match
results with decklists. Its API allows 50 requests per 5 minutes (we
self-throttle at 40) and a tournament costs 2, so five weeks (~120
tournaments) can't be refetched every build. A finished tournament never
changes, so each is fetched once and cached as a compact record: date and
matches `[player, player, deck, deck, result]`, players as 12-character
SHA-256 hashes; multi-deck games add the slot each player used,
`[…, slot, slot]`. Locally the cache is `.cache/limitless-history/`
(gitignored); the deploy workflow keeps it with `actions/cache`.

- A tournament in the current window is cached once it is 36 hours old.
- A normal build fills gaps newest first, only with requests that are free
  right now (no rate-limit waits), at most 40.
- Backfill mode (`LIMITLESS_HISTORY_BACKFILL=1`, used by the Monday
  scheduled deploy and the manual `history_backfill` input, with a 40-minute
  budget) waits out the rate limit and fills a cold cache in one run.
- History is best effort: a failing request stops the backfill, never the
  refresh. The payload's `strengthHistory` says how much went in (`days`:
  back to the oldest tournament actually used, so a cold cache shows as such),
  and the page shows it.
- Deck labels can go stale: Limitless may recategorize a tournament's lists
  later. Requests left over refresh a record's labels once they are a week old
  (`RELABEL_AFTER_DAYS`; standings only, one request, players matched by
  hash, and multi-deck games by slot), stalest first. Daily runs do this with
  whatever request capacity is left, and the Monday backfill run catches the rest.
- Records more than a week older than the window are pruned, as are files
  that are no usable record and `.tmp` files from an interrupted write.
- Record version 2 keeps multi-deck games. A version 1 record still counts if
  it has deck labels; one without any is a multi-deck event cached before
  version 2 and is fetched again.

## Validation

Data: Limitless standard-format tournaments Oct 24 – Dec 4, 2026 (142
tournaments, ~38,400 matches). This ran before multi-deck events counted game
by game: their 37 tournaments (~9,400 matches) only taught player effects. For a target week, its tournaments are split
into 4 folds; the model trains on the other folds plus N older weeks and
predicts the held-out fold's deck-vs-deck results with deck and matchup
terms only (what strength uses). Log-loss per match; coin flip = 0.6931;
"edge" = coin flip − model, in millinats (higher is better).

Raw win rate (log5) on one week: 0.856, far worse than a coin flip; shrunk
with 100 phantom 50% games it reaches 0.693 at best.

History length, target weeks 0–2 (10,899 held-out matches):

| Training data | Edge |
|---|---|
| 1 week | 4.8 |
| 2 weeks | 9.7 |
| 3 weeks | 11.7 |
| 4 weeks | 13.6 (+8.8 ± 1.1 vs 1 week) |
| 4 weeks, half-life 7 / 14 / 28 days | 9.9 / 11.9 / 12.9 |
| 4 weeks, random walk (drift 0.03–0.1) | 12.9–13.6 |

Longer, latest week only (2,196 matches): 1 week 3.3, 4 weeks 14.3, 5 weeks
17.8, 6 weeks 18.1. Five weeks gets nearly all of it.

Priors with five weeks, target weeks 0–1 (6,442 matches): deck 0.2 / player
0.5 (the one-week choice) 15.1; deck 0.3 / player 0.3: 16.2 (+11.9 ± 1.6 vs
the shipped one-week model). Matchup 0.3–0.6 made little difference.

The weeks include a set release (Dual Fusion, Oct 29); the week straddling it
still helped. A bigger meta shift could make older weeks mislead for a while;
re-run this validation if that seems to happen.

## Limits and ideas

- Deck labels are Limitless's archetypes; variants within an archetype are
  pooled.
- Ties are rare (~3%) and count as half a win.
- Ranked-ladder data (far more games) isn't public; using a tracker's data
  would need its owner's permission.
