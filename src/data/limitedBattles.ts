// Data for /limited-battles (src/views/LimitedBattlesView.vue):
// Legend of the Silver Ocean (C2) & C1 Limited Battles rules, allowed card
// exceptions, curated legal decks and head-to-head deckgym-core simulation
// results (saved in tools/deckgym-core/results/limited-c2-c1.json).
//
// Helpers, legality checks, deck codes and F2P costs live in
// src/utils/limitedBattles.ts.

import type { PokemonType } from './stepUpMissions'

export type LimitedCardId = string

export interface LimitedCard {
  id: LimitedCardId
  name: string
  image: string
  category: 'pokemon' | 'trainer'
  type?: PokemonType
  isEx?: boolean
  /** Free Shop Promo-A card (not in cards.json). */
  promo?: boolean
}

export interface LimitedMatchup {
  id: string
  name: string
  winRate: number
}

export interface LimitedDeck {
  id: string
  name: string
  energy: PokemonType
  /** Short badge highlight, e.g. "C1 only" or "No-ex budget". */
  tag?: string
  /** 20 cards as [cardId, copies]. */
  cards: [LimitedCardId, number][]
  /** Head-to-head win rate across the 11-deck simulated Limited field (0..1). Draws count as non-wins. */
  winRate: number
  /** 95% confidence margin on winRate (e.g. 0.014 for ±1.4%). */
  ci95: number
  wins: number
  losses: number
  draws: number
  games: number
  /** Number of favorable matchups (win rate strictly >50%) out of 10 distinct field opponents. */
  favMatchups: number
  bestMatchups: LimitedMatchup[]
  worstMatchups: LimitedMatchup[]
  strategy: string
  variantsNote?: string
  credit?: {
    kind: 'inspired' | 'source'
    text: string
    links: { label: string; url: string }[]
    suffix: string
  }
}

export const LIMITED_EVENT = {
  title: 'Legend of the Silver Ocean (C2) & C1 Limited Battles',
  shortTitle: 'C2 & C1 Limited Battles',
  startsAt: '2027-01-01T06:00:00Z',
  // Last minute the event runs; the final minute counts in full.
  endsAt: '2027-01-15T05:59:00Z',
  dateLabel: 'Jan 1 – Jan 15, 2027',
  allowedSets: ['C1', 'C2'] as const,
  allowedSetNames: ['Dual Fusion (C1)', 'Legend of the Silver Ocean (C2)'] as const,
  winMilestones: [
    { wins: 1, reward: 'Noxious Nightmare?! (Cover)' },
    { wins: 3, reward: 'Mega Starmie (Pokémon Coin)' },
    { wins: 5, reward: 'Mega Starmie (Card Sleeve)' },
    { wins: 9, reward: 'Mega Starmie (Playmat)' },
  ],
  rentalDecks: [
    'Mega Delphox ex Deck',
    'Lugia ex Deck',
    'Grimsley Deck',
    'Pikachu ex Deck',
    'Mega Mewtwo X ex Deck',
    'Rabbit Jumping Deck',
  ],
  exceptionGroups: [
    {
      label: 'Basic Trainers (Promo-A & reprints)',
      cards: [
        { id: 'PROMO-A-001', name: 'Potion' },
        { id: 'PROMO-A-002', name: 'X Speed' },
        { id: 'PROMO-A-003', name: 'Hand Scope' },
        { id: 'PROMO-A-004', name: 'Pokédex' },
        { id: 'PROMO-A-005', name: 'Poké Ball' },
        { id: 'A2b-111', name: 'Poké Ball (Shining Revelry)' },
        { id: 'PROMO-A-006', name: 'Red Card' },
        { id: 'PROMO-A-007', name: 'Professor’s Research' },
        { id: 'A4b-373', name: 'Professor’s Research (Deluxe Pack: ex)' },
        { id: 'PROMO-A-008', name: 'Pokédex (Alt)' },
      ],
    },
    {
      label: 'Promo Pack C Series Vol. 1',
      cards: [
        { id: 'PROMO-C-002', name: 'Mega Mewtwo Y ex' },
        { id: 'PROMO-C-003', name: 'Deoxys' },
        { id: 'PROMO-C-004', name: 'Inkay' },
        { id: 'PROMO-C-005', name: 'Malamar' },
        { id: 'PROMO-C-006', name: 'Cosmog' },
        { id: 'PROMO-C-007', name: 'Cosmoem' },
        { id: 'PROMO-C-008', name: 'Lunala' },
        { id: 'PROMO-C-009', name: 'Genome Converter Y' },
      ],
    },
    {
      label: 'Promo Pack C Series Vol. 2',
      cards: [
        { id: 'PROMO-C-014', name: 'Venomoth' },
        { id: 'PROMO-C-015', name: 'Bellsprout' },
        { id: 'PROMO-C-016', name: 'Weepinbell' },
        { id: 'PROMO-C-017', name: 'Mega Victreebel ex' },
        { id: 'PROMO-C-018', name: 'Heracross' },
        { id: 'PROMO-C-019', name: 'Volcarona' },
        { id: 'PROMO-C-020', name: 'Fennekin' },
        { id: 'PROMO-C-021', name: 'Bouffalant' },
        { id: 'PROMO-C-022', name: 'Lechonk' },
        { id: 'PROMO-C-023', name: 'Alder' },
      ],
    },
  ],
  sources: [
    { label: 'Bulbapedia', url: 'https://bulbapedia.bulbagarden.net/wiki/Legend_of_the_Silver_Ocean_Limited_Battles' },
    { label: 'Serebii', url: 'https://www.serebii.net/tcgpocket/events/legendofthesilveroceanc2&c1limitedbattles.shtml' },
    { label: 'Pokémon Zone', url: 'https://www.pokemon-zone.com/schedule/' },
  ],
} as const

export const ALLOWED_EXCEPTION_IDS: ReadonlySet<string> = new Set(
  LIMITED_EVENT.exceptionGroups.flatMap((g) => g.cards.map((c) => c.id)),
)

export const LIMITED_SIMULATION = {
  engine: 'deckgym-core',
  player: 's:reply=1',
  screenedDecks: 74,
  gamesPerPair: 300,
  fieldSize: 11,
  opponentsPerDeck: 10,
  gamesPerDeck: 3000,
  totalGames: 16500,
  generatedAt: '2027-01-02',
} as const

function pk(
  id: LimitedCardId,
  name: string,
  image: string,
  type: PokemonType,
  isEx = false,
): [LimitedCardId, LimitedCard] {
  return [id, { id, name, image, category: 'pokemon', type, isEx }]
}

function tr(
  id: LimitedCardId,
  name: string,
  image: string,
  promo = false,
): [LimitedCardId, LimitedCard] {
  return [id, { id, name, image, category: 'trainer', promo }]
}

export const LIMITED_CARDS: Record<LimitedCardId, LimitedCard> = Object.fromEntries([
  // Pokémon
  pk('C1-022', 'Scorbunny', 'cPK_10_021990_00_HIBANNY_C.webp', 'Fire'),
  pk('C1-023', 'Raboot', 'cPK_10_022000_00_RABBIFUTO_U.webp', 'Fire'),
  pk('C1-025', 'Fuecoco ex', 'cPK_10_022020_00_HOGATORex_RR.webp', 'Fire', true),
  pk('C1-056', 'Mega Mewtwo X ex', 'cPK_10_022330_00_MEGAMEWTWOXex_RR.webp', 'Psychic', true),
  pk('C1-057', 'Mew ex', 'cPK_10_022340_00_MEWex_RR.webp', 'Psychic', true),
  pk('C1-058', 'Marill', 'cPK_10_022350_00_MARIL_C.webp', 'Psychic'),
  pk('C1-059', 'Azumarill', 'cPK_10_022360_00_MARILLI_U.webp', 'Psychic'),
  pk('C1-073', 'Paldean Wooper', 'cPK_10_022500_00_PALDEAUPAH_C.webp', 'Fighting'),
  pk('C1-074', 'Paldean Clodsire', 'cPK_10_022510_00_PALDEADOOH_R.webp', 'Fighting'),
  pk('C1-079', 'Rockruff', 'cPK_10_022560_00_IWANKO_C.webp', 'Fighting'),
  pk('C1-080', 'Lycanroc ex', 'cPK_10_022570_00_LUGARUGANex_RR.webp', 'Fighting', true),
  pk('C1-091', 'Mega Skarmory ex', 'cPK_10_022680_00_MEGAAIRMDex_RR.webp', 'Metal', true),
  pk('C1-115', 'Buneary', 'cPK_10_022920_00_MIMIROL_C.webp', 'Colorless'),
  pk('C1-116', 'Lopunny', 'cPK_10_022930_00_MIMILOP_U.webp', 'Colorless'),
  pk('C2-012', 'Fennekin', 'cPK_10_023060_00_FOKKO_C.webp', 'Fire'),
  pk('C2-013', 'Braixen', 'cPK_10_023190_00_TAIRENAR_U.webp', 'Fire'),
  pk('C2-014', 'Mega Delphox ex', 'cPK_10_023200_00_MEGAMAHOXYex_RR.webp', 'Fire', true),
  pk('C2-020', 'Staryu', 'cPK_10_023260_00_HITODEMAN_C.webp', 'Water'),
  pk('C2-021', 'Mega Starmie ex', 'cPK_10_023270_00_MEGASTARMIEex_RR.webp', 'Water', true),
  pk('C2-025', 'Piplup ex', 'cPK_10_023310_00_POCHAMAex_RR.webp', 'Water', true),
  pk('C2-053', 'Barboach', 'cPK_10_023580_00_DOJOACH_C.webp', 'Fighting'),
  pk('C2-054', 'Whiscash', 'cPK_10_023590_00_NAMAZUN_U.webp', 'Fighting'),
  pk('C2-069', 'Galarian Meowth', 'cPK_10_023740_00_GALARNYARTH_C.webp', 'Metal'),
  pk('C2-070', 'Galarian Perrserker ex', 'cPK_10_023750_00_GALARNYAIKINGex_RR.webp', 'Metal', true),
  pk('C2-079', 'Lugia ex', 'cPK_10_023840_00_LUGIAex_RR.webp', 'Colorless', true),

  // Trainers (C1, C2, and free Promo-A shop cards)
  tr('C1-123', 'Eviolite', 'cTR_10_001700_00_SHINKANOKISEKI_U.webp'),
  tr('C1-127', 'Serena’s Choice', 'cTR_10_001740_00_SERENANOSENTAKU_U.webp'),
  tr('C1-128', 'Rika', 'cTR_10_001750_00_CHILI_U.webp'),
  tr('C1-131', 'Abandoned Station', 'cTR_10_001780_00_SABIRETASUTANDO_U.webp'),
  tr('C2-083', 'Silver Feather', 'cTR_10_001810_00_GINIRONOHANE_U.webp'),
  tr('C2-087', 'Young Expeditioner', 'cTR_10_001850_00_WAKATECHOUSAIN_U.webp'),
  tr('C2-088', 'Sunken Temple', 'cTR_10_001860_00_SHIZUNDASHINDEN_U.webp'),
  tr('PROMO-A-001', 'Potion', 'cTR_90_000010_00_KIZUGUSURI_C.webp', true),
  tr('PROMO-A-002', 'X Speed', 'cTR_90_000020_00_SPEEDER_C.webp', true),
  tr('PROMO-A-005', 'Poké Ball', 'cTR_90_000030_00_MONSTERBALL_C.webp', true),
  tr('PROMO-A-006', 'Red Card', 'cTR_90_000070_00_REDCARD_C.webp', true),
  tr('PROMO-A-007', 'Professor’s Research', 'cTR_90_000040_00_HAKASENOKENKYU_C.webp', true),
])

export const LIMITED_DECKS: LimitedDeck[] = [
  {
    id: 'piplup-lugia',
    name: 'Piplup ex & Lugia ex',
    energy: 'Water',
    cards: [['C2-025', 2], ['C2-079', 2], ['C2-083', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['C1-127', 2], ['C1-123', 2], ['C2-087', 2], ['PROMO-A-001', 2], ['PROMO-A-002', 2]],
    winRate: 0.635,
    ci95: 0.01722775706043399,
    wins: 1905,
    losses: 1073,
    draws: 22,
    games: 3000,
    favMatchups: 8,
    bestMatchups: [{ id: 'community-game8-mewtwo-mimikyu', name: 'Game8 Mega Mewtwo X ex & Mimikyu', winRate: 0.8966666666666666 }, { id: 'mewtwo-mew-redcard', name: 'Mega Mewtwo X ex & Mew ex (Red Card)', winRate: 0.7766666666666666 }],
    worstMatchups: [{ id: 'community-game8-rabbit-jumping', name: 'Rabbit Jumping', winRate: 0.27 }, { id: 'community-whiscash-clodsire', name: 'Whiscash & Paldean Clodsire', winRate: 0.37666666666666665 }],
    strategy: 'The Mega Mewtwo X ex counter (77% head-to-head): Piplup ex feeds Water Energy to Lugia ex, and Silver Feather recovers 2 Water Energy from the discard pile so Lugia ex can fire 200-damage one-shots.'
  },
  {
    id: 'mega-mewtwo-x-mew',
    name: 'Mega Mewtwo X ex & Mew ex',
    energy: 'Psychic',
    cards: [['C1-056', 2], ['C1-057', 2], ['C1-131', 2], ['C2-088', 1], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['C1-127', 2], ['C1-123', 2], ['C2-087', 2], ['PROMO-A-001', 2], ['PROMO-A-002', 1]],
    winRate: 0.581,
    ci95: 0.01765592688400508,
    wins: 1743,
    losses: 1248,
    draws: 9,
    games: 3000,
    favMatchups: 7,
    bestMatchups: [{ id: 'community-whiscash-clodsire', name: 'Whiscash & Paldean Clodsire', winRate: 0.8166666666666667 }, { id: 'fuecoco-mega-delphox', name: 'Fuecoco ex & Mega Delphox ex', winRate: 0.7766666666666666 }],
    worstMatchups: [{ id: 'piplup-lugia', name: 'Piplup ex & Lugia ex', winRate: 0.22666666666666666 }, { id: 'mewtwo-mew-double-sunken', name: 'Mega Mewtwo X ex & Mew ex (double Sunken Temple)', winRate: 0.4866666666666667 }],
    strategy: 'All-Basic consistency with no evolutions to brick. Mew ex ramps Psychic Energy while Abandoned Station or Sunken Temple boosts Mega Mewtwo X ex to 140 damage; Eviolite and Young Expeditioner make its 180 HP hard to crack.',
    variantsNote: 'Two variants did about as well in the same simulation, within the margin. Red Card version (58.9%): replace Sunken Temple and both Potions with 2 Red Card and 1 more X Speed. Double Sunken Temple version (59.1%): replace both copies of Abandoned Station with 1 more Sunken Temple and 1 more X Speed.'
  },
  {
    id: 'piplup-mega-starmie',
    name: 'Piplup ex & Mega Starmie ex',
    energy: 'Water',
    cards: [['C2-025', 2], ['C2-020', 2], ['C2-021', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['C1-127', 2], ['C2-087', 2], ['PROMO-A-001', 2], ['PROMO-A-002', 2], ['PROMO-A-006', 2]],
    winRate: 0.541,
    ci95: 0.017832014939428462,
    wins: 1623,
    losses: 1366,
    draws: 11,
    games: 3000,
    favMatchups: 5,
    bestMatchups: [{ id: 'mega-skarmory-perrserker', name: 'Mega Skarmory ex & Galarian Perrserker ex', winRate: 0.7266666666666667 }, { id: 'lycanroc-clodsire-rika', name: 'Lycanroc ex & Paldean Clodsire', winRate: 0.72 }],
    worstMatchups: [{ id: 'mewtwo-mew-double-sunken', name: 'Mega Mewtwo X ex & Mew ex (double Sunken Temple)', winRate: 0.4 }, { id: 'mewtwo-mew-redcard', name: 'Mega Mewtwo X ex & Mew ex (Red Card)', winRate: 0.43333333333333335 }],
    strategy: 'Open Piplup ex to chip for 40 while accelerating Water Energy onto Staryu, then evolve into 190 HP Mega Starmie ex and sweep for 150 damage a turn. Use Red Card to disrupt the opponent’s hand.'
  },
  {
    id: 'community-whiscash-clodsire',
    name: 'Whiscash & Paldean Clodsire',
    energy: 'Fighting',
    tag: 'Community-inspired',
    cards: [['C2-053', 2], ['C2-054', 2], ['C1-073', 2], ['C1-074', 2], ['C1-128', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['C1-127', 2], ['PROMO-A-001', 2], ['PROMO-A-002', 2]],
    winRate: 0.4723333333333333,
    ci95: 0.0178648581356642,
    wins: 1417,
    losses: 1572,
    draws: 11,
    games: 3000,
    favMatchups: 5,
    bestMatchups: [{ id: 'community-game8-rabbit-jumping', name: 'Rabbit Jumping', winRate: 0.7866666666666666 }, { id: 'mega-skarmory-perrserker', name: 'Mega Skarmory ex & Galarian Perrserker ex', winRate: 0.7066666666666667 }],
    worstMatchups: [{ id: 'mega-mewtwo-x-mew', name: 'Mega Mewtwo X ex & Mew ex', winRate: 0.18333333333333332 }, { id: 'mewtwo-mew-double-sunken', name: 'Mega Mewtwo X ex & Mew ex (double Sunken Temple)', winRate: 0.21 }],
    strategy: 'Use Rika to attach 2 Fighting Energy at once to Whiscash or Paldean Clodsire. Whiscash deals 40 damage, or 100 if it is already damaged. Paldean Clodsire deals 130 damage, plus 20 to each of your Benched Pokémon.',
    credit: {
      kind: 'inspired',
      text: 'Inspired by the Whiscash and Paldean Clodsire pairing shared by',
      links: [{ label: 'PocketMads on YouTube', url: 'https://www.youtube.com/watch?v=2aq2jx04mto' }, { label: 'GameWith', url: 'https://gamewith.jp/pokemon-tcg-pocket/597501' }],
      suffix: '. We chose the Trainer cards ourselves; this is not a verbatim published list.'
    }
  },
  {
    id: 'community-game8-rabbit-jumping',
    name: 'Rabbit Jumping',
    energy: 'Psychic',
    tag: 'No-ex budget',
    cards: [['C1-022', 2], ['C1-023', 2], ['C1-058', 2], ['C1-059', 2], ['C1-115', 2], ['C1-116', 2], ['C1-127', 2], ['PROMO-A-002', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2]],
    winRate: 0.43166666666666664,
    ci95: 0.01772438867984095,
    wins: 1295,
    losses: 1703,
    draws: 2,
    games: 3000,
    favMatchups: 2,
    bestMatchups: [{ id: 'piplup-lugia', name: 'Piplup ex & Lugia ex', winRate: 0.73 }, { id: 'mega-skarmory-perrserker', name: 'Mega Skarmory ex & Galarian Perrserker ex', winRate: 0.6633333333333333 }],
    worstMatchups: [{ id: 'community-whiscash-clodsire', name: 'Whiscash & Paldean Clodsire', winRate: 0.21333333333333335 }, { id: 'mewtwo-mew-double-sunken', name: 'Mega Mewtwo X ex & Mew ex (double Sunken Temple)', winRate: 0.3 }],
    strategy: 'Put Raboot on the bench so each Rabbit Jumping attack flips 3 extra coins, then attack with Lopunny or Azumarill for more damage per heads. Psychic Energy pays for every attack in this deck, and Marill and Azumarill need it. This no-ex deck won 73% of its simulated games against Piplup ex & Lugia ex.',
    credit: {
      kind: 'source',
      text: 'Deck list from',
      links: [{ label: 'Game8', url: 'https://game8.co/games/Pokemon-TCG-Pocket/archives/651845' }],
      suffix: '. Only needs Dual Fusion (C1) packs plus free Shop cards.'
    }
  },
  {
    id: 'lycanroc-clodsire-rika',
    name: 'Lycanroc ex & Paldean Clodsire',
    energy: 'Fighting',
    tag: 'C1 only',
    cards: [['C1-079', 2], ['C1-080', 2], ['C1-073', 2], ['C1-074', 2], ['C1-128', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['C1-127', 2], ['PROMO-A-001', 2], ['PROMO-A-002', 2]],
    winRate: 0.42533333333333334,
    ci95: 0.017691642595262843,
    wins: 1276,
    losses: 1659,
    draws: 65,
    games: 3000,
    favMatchups: 3,
    bestMatchups: [{ id: 'community-game8-rabbit-jumping', name: 'Rabbit Jumping', winRate: 0.6933333333333334 }, { id: 'mega-skarmory-perrserker', name: 'Mega Skarmory ex & Galarian Perrserker ex', winRate: 0.6233333333333333 }],
    worstMatchups: [{ id: 'mewtwo-mew-double-sunken', name: 'Mega Mewtwo X ex & Mew ex (double Sunken Temple)', winRate: 0.24 }, { id: 'mega-mewtwo-x-mew', name: 'Mega Mewtwo X ex & Mew ex', winRate: 0.24666666666666667 }],
    strategy: 'Only needs Dual Fusion (C1) packs. Lycanroc ex punishes attackers for 30 retaliation damage while attacking for 70 on two Energy, then Rika powers up Paldean Clodsire in a single turn for 130-damage KOs.'
  },
  {
    id: 'fuecoco-mega-delphox',
    name: 'Fuecoco ex & Mega Delphox ex',
    energy: 'Fire',
    cards: [['C1-025', 2], ['C2-012', 2], ['C2-013', 2], ['C2-014', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['C1-127', 2], ['C2-087', 2], ['PROMO-A-001', 2], ['PROMO-A-002', 2]],
    winRate: 0.373,
    ci95: 0.017305479224800448,
    wins: 1119,
    losses: 1870,
    draws: 11,
    games: 3000,
    favMatchups: 2,
    bestMatchups: [{ id: 'mega-skarmory-perrserker', name: 'Mega Skarmory ex & Galarian Perrserker ex', winRate: 0.8566666666666667 }, { id: 'community-game8-rabbit-jumping', name: 'Rabbit Jumping', winRate: 0.5266666666666666 }],
    worstMatchups: [{ id: 'mewtwo-mew-double-sunken', name: 'Mega Mewtwo X ex & Mew ex (double Sunken Temple)', winRate: 0.19666666666666666 }, { id: 'mewtwo-mew-redcard', name: 'Mega Mewtwo X ex & Mew ex (Red Card)', winRate: 0.20333333333333334 }],
    strategy: 'Lead Fuecoco ex with Young Expeditioner so it survives a hit and swings back for 120, and use X Speed to retreat while building Mega Delphox ex on the bench to close games with 210 HP, 110 damage, Burn, and Confusion.'
  },
  {
    id: 'mega-skarmory-perrserker',
    name: 'Mega Skarmory ex & Galarian Perrserker ex',
    energy: 'Metal',
    cards: [['C1-091', 2], ['C2-069', 2], ['C2-070', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['C1-127', 2], ['C2-087', 2], ['PROMO-A-001', 2], ['PROMO-A-002', 2], ['PROMO-A-006', 2]],
    winRate: 0.3393333333333333,
    ci95: 0.01694337423388947,
    wins: 1018,
    losses: 1978,
    draws: 4,
    games: 3000,
    favMatchups: 0,
    bestMatchups: [{ id: 'community-game8-mewtwo-mimikyu', name: 'Game8 Mega Mewtwo X ex & Mimikyu', winRate: 0.4866666666666667 }, { id: 'mega-mewtwo-x-mew', name: 'Mega Mewtwo X ex & Mew ex', winRate: 0.4533333333333333 }],
    worstMatchups: [{ id: 'fuecoco-mega-delphox', name: 'Fuecoco ex & Mega Delphox ex', winRate: 0.14333333333333334 }, { id: 'piplup-lugia', name: 'Piplup ex & Lugia ex', winRate: 0.25333333333333335 }],
    strategy: 'Tank early hits with Mega Skarmory ex (170 HP), protected by Young Expeditioner, and swing for 90+ with coin-flip upside, or disrupt Energy-hungry opponents like Mega Mewtwo X ex and Mega Starmie ex with Galarian Perrserker ex. Use Red Card to disrupt the opponent’s hand.'
  }
]
