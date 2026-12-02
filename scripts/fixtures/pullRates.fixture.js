// Small upstream-format pull-rate fixtures (pullRates.json / sets.json shape),
// copied from pokemon-tcg-pocket-database 2.11.0 so unit tests don't depend on
// whichever version is installed. B4b is not here: its estimated table lives in
// scripts/estimatedPullRates.js and is merged in as an estimate by the tests.

const STD4 = { UR: 0.04, IM: 0.222, SR: 0.5, AR: 2.572, RR: 1.667, R: 5, U: 89.999 }
const STD5 = { UR: 0.16, IM: 0.889, SR: 2, AR: 10.286, RR: 6.667, R: 20, U: 59.998 }
const five = slot => Object.fromEntries([1, 2, 3, 4, 5].map(k => [k, slot]))
const fiveFrom0 = slot => Object.fromEntries([0, 1, 2, 3, 4].map(k => [k, slot]))

export const FIXTURE_PULL_RATES = {
  // 1-based, two pack types
  A1: {
    'Regular Pack': {
      appearance_rate: 99.95, cards: 5,
      slots: {
        1: { C: 100 }, 2: { C: 100 }, 3: { C: 100 },
        4: { UR: 0.04, IM: 0.222, SR: 0.5, AR: 2.572, RR: 1.666, R: 5, U: 90 },
        5: { UR: 0.16, IM: 0.888, SR: 2, AR: 10.288, RR: 6.664, R: 20, U: 60 },
      },
    },
    'Rare Pack': { appearance_rate: 0.05, cards: 5, slots: five({ UR: 5, IM: 5, SR: 50, AR: 40 }) },
  },
  // 0-based upstream keys, Regular Pack +1 with a shiny 6th card
  B2a: {
    'Regular Pack': { appearance_rate: 94.711, cards: 5, slots: { 0: { C: 100 }, 1: { C: 100 }, 2: { C: 100 }, 3: STD4, 4: STD5 } },
    'Rare Pack': { appearance_rate: 0.05, cards: 5, slots: fiveFrom0({ UR: 8.333, IM: 4.166, SR: 62.5, AR: 25 }) },
    'Regular Pack +1': {
      appearance_rate: 5.238, cards: 6,
      slots: { 0: { C: 100 }, 1: { C: 100 }, 2: { C: 100 }, 3: STD4, 4: STD5, 5: { SSR: 31.82, S: 68.18 } },
    },
  },
  // 0-based, plus a Themed Rare Pack
  B2b: {
    'Regular Pack': { appearance_rate: 94.706, cards: 5, slots: { 0: { C: 100 }, 1: { C: 100 }, 2: { C: 100 }, 3: STD4, 4: STD5 } },
    'Rare Pack': { appearance_rate: 0.05, cards: 5, slots: fiveFrom0({ UR: 11.111, IM: 5.555, SR: 50, AR: 33.333 }) },
    'Regular Pack +1': {
      appearance_rate: 5.238, cards: 6,
      slots: { 0: { C: 100 }, 1: { C: 100 }, 2: { C: 100 }, 3: STD4, 4: STD5, 5: { SSR: 25.42, S: 68.18, IM: 6.4 } },
    },
    'Themed Rare Pack': { appearance_rate: 0.005, cards: 5, slots: fiveFrom0({ SSR: 100 }) },
  },
  // Deluxe: 4 cards, hit slot is card 3, foil pools
  A4b: {
    'Regular Pack': {
      appearance_rate: 99.95, cards: 4,
      slots: {
        1: { C: 100 },
        2: { C: 17.73, U: 82.27 },
        3: { UR: 0.198, SSR: 1.667, IM: 1.111, SR: 2.5, AR: 12.858, R: 20.3295, RF: 20.3295, UF: 17.985, CF: 23.021 },
        4: { RR: 100 },
      },
    },
    'Rare Pack': { appearance_rate: 0.05, cards: 5, slots: five({ UR: 3.846, SSR: 7.692, IM: 3.846, SR: 61.538, AR: 23.076 }) },
  },
}

export const FIXTURE_SETS = {
  A: [
    { code: 'A1', name: { en: 'Genetic Apex' }, packs: ['Charizard', 'Mewtwo', 'Pikachu'], releaseDate: '2024-10-30' },
    { code: 'A4b', name: { en: 'Deluxe Pack: ex' }, packs: ['Deluxe'], releaseDate: '2025-09-30' },
  ],
  B: [
    { code: 'B2a', name: { en: 'Paldean Wonders' }, packs: ['Paldean'], releaseDate: '2026-02-26' },
    { code: 'B2b', name: { en: 'Mega Shine' }, packs: ['Mega Shine'], releaseDate: '2026-03-26' },
    { code: 'B4b', name: { en: 'Deluxe Pack: Mega' }, packs: ['Deluxe Pack Mega'], releaseDate: '2026-09-30' },
  ],
}
