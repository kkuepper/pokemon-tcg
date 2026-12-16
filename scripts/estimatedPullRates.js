// Stopgap pull rate tables for sets that ship in pokemon-tcg-pocket-database
// *before* their pull rate data does. Upstream publishes the card list at set
// announcement and pullRates.json only once the pack goes live, so a brand-new
// set would otherwise be dropped entirely by buildCardDb.js.
//
// buildCardDb.js prefers upstream `pullRates.json` and only falls back to this
// file. Cards priced from here are flagged `ratesEstimated: true` so the UI can
// label them. DELETE a set's entry once upstream ships its real rates — the
// build warns while any entry is still in use.
//
// Track record: the B4 and B4a estimates previously kept here matched the
// rates upstream later shipped exactly (B4a IM differed only by 3-decimal
// rounding, 4.167 vs 4.166).
//
// ---------------------------------------------------------------------------
// B4b "Deluxe Pack: Mega" (released 2026-09-30, 429 cards, 1 pack)
//
// Built from screenshots of the in-game "Offering Rates" screen; every slot
// is read or pinned by a read tier total. Remaining assumption: the +1 pack's
// cards 1-3 match the Regular pack's (its card 4 and 5 were read). The screen
// truncates to 3 decimals (82.27/65 = 1.2657 shows as 1.265), so a displayed
// 0.301 means [0.301, 0.302).
//
//   Pack selection (read): Regular 98.283%, Regular +1 card 1.666%, Rare 0.050%
//
// Same 4-card shape as A4b "Deluxe Pack: ex" — cards 1-2 plain C/U, card 3 the
// hit slot, card 4 an ex slot — with the +1 pack adding a 5th card.
//
// SR is split into two pools (ESTIMATED_POOL_SPLITS): 'SRex' for the 12 Mega
// ex SRs and 'SR' for the 4 trainer SRs, because card 4 draws only the former
// (its SR 0.375% = 12 x 0.03125%, Mega Venusaur ex 0.031%). Every RR, UR, IM
// and SSR in B4b is an ex.
//
// Card 3 (read): UR 0.158 (0.079 each), IM 0.889, SR 2.125 (12 SR ex at
// 0.125 + 4 trainer SRs at 0.156 — the trainers appear nowhere else in a
// regular pack), AR 12.858 (2.143 each). Every parallel foil — C, U and R
// alike — shows 0.301%, and the foil-U tier header reads 19.578% = 65 x
// 0.3012, so all three foil pools use that per-card weight and plain U is
// absent. Plain R is the remaining 33.971% (1.132 each): the 3-diamond
// header reads 43.006% vs R + RF = 43.007 here, a truncation difference, which
// confirms nothing else (e.g. SSR) is in this slot.
//
// Cards 1-2 (read): identical to A4b. Card 1 is 71 plain C at 1.408% each;
// card 2 is C 17.73% (0.249% each) / U 82.27% (1.265% each), no foils.
//
// Rare pack (read): cards 1-3 are a uniform 4% draw over AR 6 + SR 16 + IM 1
// + UR 2 (no SSR); card 4 is 6.666% each over the 15 ex rares.
// ---------------------------------------------------------------------------

const B4B_CARDS_1_TO_4 = {
  1: { C: 100 }, // read
  2: { C: 17.73, U: 82.27 }, // read
  3: {
    UR: 0.158, IM: 0.889, SRex: 1.5, SR: 0.625, AR: 12.858, // read
    UF: 19.578, CF: 21.385, RF: 9.036, // read: 0.3012% per foil card
    R: 33.971, // remainder; confirmed by the R+RF tier header (43.006)
  },
  4: { UR: 0.04, IM: 0.222, SRex: 0.375, RR: 99.363 }, // read
}

// read: 4% per card over AR 6 + SR 4 + SRex 12 + IM 1 + UR 2.
const B4B_RARE_CARDS_1_TO_3 = { AR: 24, SR: 16, SRex: 48, IM: 4, UR: 8 }

// ---------------------------------------------------------------------------
// C1 "Dual Fusion" (released 2026-10-29, 217 cards, 2 packs)
//
// Read from the in-game Offering Rates screen for the Mega Mewtwo X pack
// (the Pikachu pack has the same rarity counts, so one set table covers
// both — same as every other multi-pack set). The screen truncates to 3
// decimals. Three pack types, and they sum to 100%:
//
//   Pack selection (read): Regular 94.711%, Regular +1 card 5.238%, Rare 0.050%
//
// That is the B-series main-set split (B1-B4), and every slot that was on
// screen matches that table card-for-card once the tier total is divided by
// this pack's pool. Slots 1-3 are 31 commons (100/31 = 3.2258% -> 3.225%,
// Pinsir / Combee / Foongus / Stufful). Slot 4 / slot 5, all read:
//
//   rarity   slot4    slot5    pool   per card (shown)
//   UR       0.040    0.160    3      0.013 / 0.053   Fuecoco ex, Pawmot, Giratina ex
//   IM       0.222    0.889    1      0.222 / 0.889   Umbreon
//   SR+SAR   0.500    2.000    15     0.033 / 0.133   Giratina ex, Bewear ex
//   AR       2.572    10.286   10     0.257 / 1.028   Ribombee, Charizard, ...
//   RR       1.667    6.667    6      0.277 / 1.111   1.667/6 truncates to 0.277
//   R        5.000    20.000   10     0.500 / 2.000
//   U        89.999   59.998   23     3.913 on slot 4 (Abandoned Station)
//
// SAR folds into SR (poolKey). The +1 pack's cards 1-3 were read identical
// to Regular, and a scroll of that tab shows slot 4's crown tier at 0.040%
// too. Slot 5 of the +1 pack was not on screen; it uses the Regular table,
// which is how every B-series set with these appearance rates is built.
// Slot 6 was not on the screenshots either — those sets all use the same
// shiny 6th card, so that slot is carried over.
//
// Rare pack (read): cards 1-5 share one table. Crown 10.344% = 3 x 3.448%,
// i.e. a uniform draw over this pack's 29-card rare pool
// (AR 10 + SR 9 + SAR 6 + IM 1 + UR 3). S and SSR are not in it — they are
// the +1 shiny slot. The table below is the set-wide version of that draw
// (what this build divides by the whole-set pool, and what upstream ships
// for multi-pack sets), rounded to 3 decimals:
//
//   AR 20 | SR 18 + SAR 12 = 30 | IM 2 | UR 3  ->  55
//   20/55 = 36.364%   30/55 = 54.545%   2/55 = 3.636%   3/55 = 5.455%
//
// The three C1 cards that ship with no `packs` array (Sweet Honey AR,
// Pikachu ex IM, Mega Mewtwo X ex IM) are not in that pool. The Mewtwo
// screen's IM tier is Umbreon alone, and its AR tier is 10 cards, so those
// three are not in the booster. buildCardDb.js keeps them out of estimated
// sets' pack fallback so they don't dilute these pools.
// ---------------------------------------------------------------------------

// Shared by Regular Pack and Regular Pack +1. Slots 1-5 read (slot 5 of the
// +1 pack assumed, matching every B-series set with these appearance rates).
const C1_SLOTS_1_TO_5 = {
  1: { C: 100 }, // read
  2: { C: 100 }, // read
  3: { C: 100 }, // read
  4: { UR: 0.04, IM: 0.222, SR: 0.5, AR: 2.572, RR: 1.667, R: 5, U: 89.999 }, // read
  5: { UR: 0.16, IM: 0.889, SR: 2, AR: 10.286, RR: 6.667, R: 20, U: 59.998 }, // read
}

const C1_RARE_SLOT = { AR: 36.364, SR: 54.545, IM: 3.636, UR: 5.455 }

// ---------------------------------------------------------------------------
// C2 "Legend of the Silver Ocean" (released 2026-12-16, 132 cards, 1 pack)
//
// Read from 16 screenshots of the in-game Offering Rates screen (Regular,
// Rare and Regular +1 card tabs), ordered by capture time. The screen
// truncates to 3 decimals. Same pack split as the B-series main sets and C1:
//
//   Pack selection (read): Regular 94.711%, Regular +1 card 5.238%, Rare 0.050%
//
// Every tier total that was on screen is identical to C1's. Per-card values
// differ only where the pool differs (UR 2 vs 3, U 28 vs 23). Read:
//   slots 1-3   C 100, 2.272% each (100/44 = 2.2727)
//   slot 4      UR 0.040 (0.020 each, Piplup ex / Jirachi), IM 0.222
//               (Alolan Raichu alone), SR+SAR 0.500 (0.033 each; the tier
//               ends on SAR Lugia ex), AR 2.572 (0.257 each)
//   slot 5      UR 0.160 (0.080 each), IM 0.889, SR+SAR 2.000 (tier ends on
//               SAR Perrserker ex / SAR Lugia ex at 0.133), AR 10.286 (1.028
//               each), R 20.000 (2.000 each)
//   slot 4 RR   per card 0.277 read; slot 4 R per card 0.500 read;
//   slot 4 U    per card 3.214 read (Sunken Temple); slot 5 RR per card
//               1.111 read; slot 5 U 2.142 read (Grafaiai ... Sunken Temple)
// Inferred (tier headers scrolled past): RR 1.667 / 6.667 (6 cards, same as
// C1; 1.667/6 = 0.2778 -> 0.277, 6.667/6 = 1.1112 -> 1.111), R slot 4 5.000
// (10 x 0.500), U 89.999 / 59.998 (28 x 3.21425 -> 3.214, 28 x 2.14279 ->
// 2.142). Both slots then sum to 100.000.
//
// The AR tier is 10 cards (2.572/0.257, 10.286/1.028) and the IM tier is
// Alolan Raichu alone, although the set has 11 AR and 2 IM. Silver Feather
// AR (C2-099) and Lugia ex IM (C2-116) are mission rewards and not in the
// booster. Unlike C1's mission cards they ship WITH a packs array, so they
// are added to MISSION_SOURCE_IDS in buildCardDb.js to keep them out of the
// pools. Without that, AR would be divided by 11 and IM by 2.
//
// SAR folds into SR (poolKey). The +1 pack's slots 1-3 and slot 4 were read
// identical to Regular, and its slot 5 ends on the same U cards at 2.142%.
// Slot 6 (read): SSR 31.820 (4 x 7.955), S 68.180 (10 x 6.818).
//
// Rare pack (read): cards 1-5 share one table, a uniform draw over the
// 28-card rare pool (AR 10 + SR 9 + SAR 6 + IM 1 + UR 2): crown 7.142% =
// 2 x 3.571, IM 3.571, AR 35.714 = 10 x 3.571. One pack, so the set-wide
// table equals the pack table, rounded to 3 decimals:
//   UR 2/28 = 7.143   IM 1/28 = 3.571   SR 15/28 = 53.571   AR 10/28 = 35.714
// ---------------------------------------------------------------------------

const C2_SLOTS_1_TO_5 = {
  1: { C: 100 }, // read
  2: { C: 100 }, // read
  3: { C: 100 }, // read
  4: { UR: 0.04, IM: 0.222, SR: 0.5, AR: 2.572, RR: 1.667, R: 5, U: 89.999 }, // tier totals read except RR (inferred)
  5: { UR: 0.16, IM: 0.889, SR: 2, AR: 10.286, RR: 6.667, R: 20, U: 59.998 }, // tier totals read except RR and U (inferred from per-card values)
}

// read per card (3.571%); rarity totals rounded to 3 decimals
const C2_RARE_SLOT = { AR: 35.714, SR: 53.571, IM: 3.571, UR: 7.143 }

export const ESTIMATED_PULL_RATES = {
  B4b: {
    'Regular Pack': {
      appearance_rate: 98.283,
      cards: 4,
      slots: { ...B4B_CARDS_1_TO_4 },
    },
    'Rare Pack': {
      appearance_rate: 0.05,
      cards: 4,
      slots: {
        1: { ...B4B_RARE_CARDS_1_TO_3 },
        2: { ...B4B_RARE_CARDS_1_TO_3 },
        3: { ...B4B_RARE_CARDS_1_TO_3 },
        4: { UR: 13.333, IM: 6.667, SRex: 80 }, // read (IM shows 6.666, truncated)
      },
    },
    'Regular Pack +1': {
      appearance_rate: 1.666,
      cards: 5,
      slots: {
        ...B4B_CARDS_1_TO_4, // read for card 4; cards 1-3 assumed same as Regular
        5: { SSR: 100 }, // read: Dedenne ex / Mega Diancie ex 50% each
      },
    },
  },
  C1: {
    'Regular Pack': {
      appearance_rate: 94.711,
      cards: 5,
      slots: { ...C1_SLOTS_1_TO_5 },
    },
    'Rare Pack': {
      appearance_rate: 0.05,
      cards: 5,
      slots: {
        1: { ...C1_RARE_SLOT },
        2: { ...C1_RARE_SLOT },
        3: { ...C1_RARE_SLOT },
        4: { ...C1_RARE_SLOT },
        5: { ...C1_RARE_SLOT },
      },
    },
    'Regular Pack +1': {
      appearance_rate: 5.238,
      cards: 6,
      slots: {
        ...C1_SLOTS_1_TO_5,
        6: { SSR: 31.82, S: 68.18 }, // B-series shiny slot; not on the screenshots
      },
    },
  },
  C2: {
    'Regular Pack': {
      appearance_rate: 94.711,
      cards: 5,
      slots: { ...C2_SLOTS_1_TO_5 },
    },
    'Rare Pack': {
      appearance_rate: 0.05,
      cards: 5,
      slots: {
        1: { ...C2_RARE_SLOT },
        2: { ...C2_RARE_SLOT },
        3: { ...C2_RARE_SLOT },
        4: { ...C2_RARE_SLOT },
        5: { ...C2_RARE_SLOT },
      },
    },
    'Regular Pack +1': {
      appearance_rate: 5.238,
      cards: 6,
      slots: {
        ...C2_SLOTS_1_TO_5,
        6: { SSR: 31.82, S: 68.18 }, // slot 6 read
      },
    },
  },
}

// Sub-pools for estimated sets whose slots draw only part of a rarity. Return
// a pool key to override the default, or null to keep it.
export const ESTIMATED_POOL_SPLITS = {
  B4b: card => (card.rarity === 'SR' && / ex$/.test(card.name) ? 'SRex' : null),
}
