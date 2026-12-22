# Simulating the Step-Up mission decks

The win rates on `/step-up-missions` come from
[deckgym-core](https://github.com/bcollazo/deckgym-core), an open-source simulator of the game's
rules in which two computer players play the decks against each other. This folder holds everything
needed to run it again:

| File | What it is |
|---|---|
| `rate-step-up-decks.mjs` | Plays every mission deck against the 6 Expert bosses and names the best deck per mission |
| `results/step-up-c2.json` | The last full run: settings, date and every rate |
| `Dockerfile` | Builds the simulator, pinned to deckgym-core commit `ea78f22` |
| `search-player.patch` | Our additions to it: a stronger computer player (`s`), `matchups`, `player_arena` |

`search-player.patch` changes AGPL-3.0 code, so it is under that license too.

## Re-rate the decks

You need Docker running and `npm ci` done. The first run builds the simulator, which takes a few
minutes.

```bash
npm run rate-step-up -- --save
```

A full run takes about an hour on a 10-core laptop. It has two rounds:

1. 200 games for every deck and boss, to find the contenders for each mission.
2. 1,000 new games for each contender, and for every matchup the page shows. Only these games count
   towards the rates, so a deck that got lucky in round 1 doesn't keep that luck.

It prints the best deck per mission next to what the page shows now, and `--save` writes
`results/step-up-c2.json`. A deck on the page is only replaced when another is ahead by more than
chance explains; otherwise the line says "too close to call: kept". A rate from 1,000 games is
within about ±3 points.

Useful options:

| Option | Effect |
|---|---|
| `--deck <id>`, `--boss <id>` | Only these (repeatable). Much faster, but can't be combined with `--save` |
| `--games 4000` | More games in round 2: ±1.5 points, 4 times as long |
| `--screen-games 200` | Games per matchup in round 1 |
| `--player e2` | Another computer player for both sides (see below) |
| `--boss-player e2` | Another computer player for the boss only |
| `--printing "Magearna=B3 121"` | Another version of a boss's card |
| `--seed 2` | Different shuffles |
| `--threads 4` | Fewer CPU cores (default: all but 2) |

### Put the new rates on the page

1. In `src/data/stepUpMissions.ts`, copy `picks` from the results file into `BEST_DECKS`. Where decks
   are too close to call, you can pick any of them, for example one that clears two missions at once.
   Then update `START_STEPS`: together its decks clear every mission at `START_MIN_RATE` or better.
2. If the settings changed, update the comment at the top of that file and the "Win rates are from a
   simulator" note in `src/views/StepUpMissionsView.vue`.
3. Run `npm test`. The tests compare the page data with `results/step-up-c2.json`, and check that
   every deck meets its mission's conditions.

### Test a new deck

Add it to `MISSION_DECKS` (and its cards to `MISSION_CARDS`), then compare it with the current one:

```bash
npm run rate-step-up -- --deck my-new-deck --deck mega-sceptile-genesect --boss mega-delphox-ex
```

Only keep it if it wins the mission: `npm test` fails on decks no mission uses.

### A new event

Replace the battles, decks and `EVENT_SET` in `src/data/stepUpMissions.ts`, then check
`BOSS_PRINTINGS` and `BOSS_ENERGY` at the top of the script. Deck lists on the web name a boss's
cards but not their version, and versions can differ a lot. If the simulator doesn't know the new
cards, move to a newer deckgym-core (below). A line starting with `warning:` means a card's effect is
missing from the simulator, so that deck's rate can't be trusted.

## What the numbers can and can't tell you

- They rank decks. They are not the odds in the real game: the boss there is played by the game's own
  AI, and you are not a computer player.
- The computer players can see hidden cards (both hands and the order of the decks).
- The bosses' card versions are our best reading, not checked in the game. With `--player e2` they
  reproduce all 30 of the first published rates within 3 points.
- How well the boss plays matters a lot. Oricorio & Heliolisk beats Lugia ex in 96% of games when the
  boss plays as `e2`, and in 52% when it plays as `s:reply=1`. If real battles turn out easier than
  the page says, that is the likely reason; try `--boss-player e2`.

## Computer players

| Code | How it plays | Time per decision |
|---|---|---|
| `e2` | Looks 2 of its own actions ahead. Used for the first published rates | fastest |
| `e3` | The same, 3 actions. The simulator's default | 1x |
| `s:reply=1` | 3 actions, finishes the turn, then checks the opponent's best first answer. **Used for the page** | about 4x |
| `s` | The same, but checks 3 opponent actions | about 15-19x |

Playing the same decks and shuffles from both sides, `e2` won 39% of its games against `e3`,
`s:reply=1` 56%, and `s` 58%. Looking further ahead alone hardly helps: `e4` won 53% and `e5` 51%.

More options for `s`, joined with `+` (`s:depth=4+reply=2`): `depth`, `reply`, `top`, `settle`,
`table`, `threat`, `cost`, `next`. They are explained in `src/players/search_player.rs` in the patch.

To compare two players:

```bash
docker run --rm step-up-simulator player_arena /example_decks --a s:reply=1 --b e3 --pairs 200
```

(Run `docker build -t step-up-simulator tools/deckgym-core` first: the script names its own image
after the contents of this folder, so it rebuilds when the patch or Dockerfile changes.)

## Changing the simulator

```bash
git clone https://github.com/bcollazo/deckgym-core && cd deckgym-core
git checkout ea78f223f9c40c06685022108a36553bf40440d2
git apply path/to/tools/deckgym-core/search-player.patch
```

Edit it, run its tests with `cargo test --no-fail-fast`, then write the patch again:

```bash
git add -N . && git diff > path/to/tools/deckgym-core/search-player.patch
```

For a newer deckgym-core, check out that commit instead, fix what no longer applies, and put the
commit in the `Dockerfile` and in this file.
