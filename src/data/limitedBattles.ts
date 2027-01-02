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
  /** Head-to-head win rate across the 10-deck simulated Limited field (0..1). */
  winRate: number
  /** 95% confidence margin on winRate (e.g. 0.014 for ±1.4%). */
  ci95: number
  wins: number
  losses: number
  draws: number
  games: number
  /** Number of favorable matchups (win rate strictly >50%) out of 9 distinct field opponents. */
  favMatchups: number
  bestMatchups: LimitedMatchup[]
  worstMatchups: LimitedMatchup[]
  strategy: string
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
  player: 'e2',
  gamesPerPair: 500,
  fieldSize: 10,
  opponentsPerDeck: 9,
  gamesPerDeck: 4500,
  totalGames: 22500,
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
  pk('C1-025', 'Fuecoco ex', 'cPK_10_022020_00_HOGATORex_RR.webp', 'Fire', true),
  pk('C1-043', 'Pikachu ex', 'cPK_10_022200_00_PIKACHUex_RR.webp', 'Lightning', true),
  pk('C1-048', 'Pawmi', 'cPK_10_022250_00_PAMO_C.webp', 'Lightning'),
  pk('C1-049', 'Pawmo', 'cPK_10_022260_00_PAMOT_C.webp', 'Lightning'),
  pk('C1-050', 'Pawmot', 'cPK_10_022270_00_PARMOT_R.webp', 'Lightning'),
  pk('C1-056', 'Mega Mewtwo X ex', 'cPK_10_022330_00_MEGAMEWTWOXex_RR.webp', 'Psychic', true),
  pk('C1-057', 'Mew ex', 'cPK_10_022340_00_MEWex_RR.webp', 'Psychic', true),
  pk('C1-073', 'Paldean Wooper', 'cPK_10_022500_00_PALDEAUPAH_C.webp', 'Fighting'),
  pk('C1-074', 'Paldean Clodsire', 'cPK_10_022510_00_PALDEADOOH_R.webp', 'Fighting'),
  pk('C1-079', 'Rockruff', 'cPK_10_022560_00_IWANKO_C.webp', 'Fighting'),
  pk('C1-080', 'Lycanroc ex', 'cPK_10_022570_00_LUGARUGANex_RR.webp', 'Fighting', true),
  pk('C1-091', 'Mega Skarmory ex', 'cPK_10_022680_00_MEGAAIRMDex_RR.webp', 'Metal', true),
  pk('C2-012', 'Fennekin', 'cPK_10_023060_00_FOKKO_C.webp', 'Fire'),
  pk('C2-013', 'Braixen', 'cPK_10_023190_00_TAIRENAR_U.webp', 'Fire'),
  pk('C2-014', 'Mega Delphox ex', 'cPK_10_023200_00_MEGAMAHOXYex_RR.webp', 'Fire', true),
  pk('C2-020', 'Staryu', 'cPK_10_023260_00_HITODEMAN_C.webp', 'Water'),
  pk('C2-021', 'Mega Starmie ex', 'cPK_10_023270_00_MEGASTARMIEex_RR.webp', 'Water', true),
  pk('C2-025', 'Piplup ex', 'cPK_10_023310_00_POCHAMAex_RR.webp', 'Water', true),
  pk('C2-062', 'Purrloin', 'cPK_10_023670_00_CHORONEKO_C.webp', 'Darkness'),
  pk('C2-063', 'Liepard', 'cPK_10_023680_00_LEPARDAS_C.webp', 'Darkness'),
  pk('C2-064', 'Pawniard', 'cPK_10_023690_00_KOMATANA_C.webp', 'Darkness'),
  pk('C2-065', 'Bisharp', 'cPK_10_023700_00_KIRIKIZAN_U.webp', 'Darkness'),
  pk('C2-069', 'Galarian Meowth', 'cPK_10_023740_00_GALARNYARTH_C.webp', 'Metal'),
  pk('C2-070', 'Galarian Perrserker ex', 'cPK_10_023750_00_GALARNYAIKINGex_RR.webp', 'Metal', true),
  pk('C2-079', 'Lugia ex', 'cPK_10_023840_00_LUGIAex_RR.webp', 'Colorless', true),

  // Trainers (C1, C2, and free Promo-A shop cards)
  tr('C1-123', 'Eviolite', 'cTR_10_001700_00_SHINKANOKISEKI_U.webp'),
  tr('C1-124', 'Light Ball', 'cTR_10_001710_00_DENKIDAMA_U.webp'),
  tr('C1-127', 'Serena’s Choice', 'cTR_10_001740_00_SERENANOSENTAKU_U.webp'),
  tr('C1-128', 'Rika', 'cTR_10_001750_00_CHILI_U.webp'),
  tr('C1-131', 'Abandoned Station', 'cTR_10_001780_00_SABIRETASUTANDO_U.webp'),
  tr('C2-083', 'Silver Feather', 'cTR_10_001810_00_GINIRONOHANE_U.webp'),
  tr('C2-084', 'Giant Bomb', 'cTR_10_001820_00_JAIANTOBOMU_U.webp'),
  tr('C2-085', 'Canari', 'cTR_10_001830_00_CANARI_U.webp'),
  tr('C2-086', 'Grimsley', 'cTR_10_001840_00_GIMA_U.webp'),
  tr('C2-087', 'Young Expeditioner', 'cTR_10_001850_00_WAKATECHOUSAIN_U.webp'),
  tr('C2-088', 'Sunken Temple', 'cTR_10_001860_00_SHIZUNDASHINDEN_U.webp'),
  tr('PROMO-A-001', 'Potion', 'cTR_90_000010_00_KIZUGUSURI_C.webp', true),
  tr('PROMO-A-002', 'X Speed', 'cTR_90_000020_00_SPEEDER_C.webp', true),
  tr('PROMO-A-005', 'Poké Ball', 'cTR_90_000030_00_MONSTERBALL_C.webp', true),
  tr('PROMO-A-007', 'Professor’s Research', 'cTR_90_000040_00_HAKASENOKENKYU_C.webp', true),
])

export const LIMITED_DECKS: LimitedDeck[] = [
  {
    id: 'fuecoco-mega-delphox',
    name: 'Fuecoco ex & Mega Delphox ex',
    energy: 'Fire',
    cards: [
      ['C1-025', 2],
      ['C2-012', 2],
      ['C2-013', 2],
      ['C2-014', 2],
      ['PROMO-A-007', 2],
      ['PROMO-A-005', 2],
      ['C1-127', 2],
      ['C1-123', 2],
      ['C2-087', 2],
      ['PROMO-A-001', 2],
    ],
    winRate: 0.634,
    ci95: 0.014,
    wins: 2855,
    losses: 1629,
    draws: 16,
    games: 4500,
    favMatchups: 6,
    bestMatchups: [
      { id: 'alolan-exeggutor-victreebel', name: 'Alolan Exeggutor ex & Mega Victreebel ex', winRate: 0.884 },
      { id: 'pikachu-pawmot', name: 'Pikachu ex & Pawmot', winRate: 0.822 },
    ],
    worstMatchups: [
      { id: 'mega-mewtwo-x-mew', name: 'Mega Mewtwo X ex & Mew ex', winRate: 0.302 },
      { id: 'lycanroc-clodsire-rika', name: 'Lycanroc ex & Paldean Clodsire', winRate: 0.426 },
    ],
    strategy:
      'Lead Fuecoco ex with Eviolite or Young Expeditioner so it survives a hit and swings back for 120, while building Mega Delphox ex on the bench to close games with 210 HP, 110 damage, Burn, and Confusion.',
  },
  {
    id: 'mega-mewtwo-x-mew',
    name: 'Mega Mewtwo X ex & Mew ex',
    energy: 'Psychic',
    cards: [
      ['C1-056', 2],
      ['C1-057', 2],
      ['C1-131', 2],
      ['C2-088', 1],
      ['PROMO-A-007', 2],
      ['PROMO-A-005', 2],
      ['C1-127', 2],
      ['C1-123', 2],
      ['C2-087', 2],
      ['PROMO-A-001', 2],
      ['PROMO-A-002', 1],
    ],
    winRate: 0.625,
    ci95: 0.014,
    wins: 2811,
    losses: 1678,
    draws: 11,
    games: 4500,
    favMatchups: 7,
    bestMatchups: [
      { id: 'pikachu-pawmot', name: 'Pikachu ex & Pawmot', winRate: 0.936 },
      { id: 'lopunny-raboot', name: 'Lopunny & Raboot (No-ex)', winRate: 0.832 },
    ],
    worstMatchups: [
      { id: 'piplup-lugia', name: 'Piplup ex & Lugia ex', winRate: 0.14 },
      { id: 'mega-skarmory-perrserker', name: 'Mega Skarmory ex & Galarian Perrserker ex', winRate: 0.444 },
    ],
    strategy:
      'All-Basic consistency with no evolutions to brick. Mew ex ramps Psychic Energy while Abandoned Station or Sunken Temple boosts Mega Mewtwo X ex to 140 damage; Eviolite and Young Expeditioner make its 180 HP hard to crack.',
  },
  {
    id: 'lycanroc-clodsire-rika',
    name: 'Lycanroc ex & Paldean Clodsire',
    energy: 'Fighting',
    tag: 'C1 only',
    cards: [
      ['C1-079', 2],
      ['C1-080', 2],
      ['C1-073', 2],
      ['C1-074', 2],
      ['C1-128', 2],
      ['PROMO-A-007', 2],
      ['PROMO-A-005', 2],
      ['C1-127', 2],
      ['PROMO-A-001', 2],
      ['PROMO-A-002', 2],
    ],
    winRate: 0.609,
    ci95: 0.014,
    wins: 2742,
    losses: 1670,
    draws: 88,
    games: 4500,
    favMatchups: 6,
    bestMatchups: [
      { id: 'pikachu-pawmot', name: 'Pikachu ex & Pawmot', winRate: 0.862 },
      { id: 'lopunny-raboot', name: 'Lopunny & Raboot (No-ex)', winRate: 0.756 },
    ],
    worstMatchups: [
      { id: 'mega-mewtwo-x-mew', name: 'Mega Mewtwo X ex & Mew ex', winRate: 0.378 },
      { id: 'alolan-exeggutor-victreebel', name: 'Alolan Exeggutor ex & Mega Victreebel ex', winRate: 0.486 },
    ],
    strategy:
      'Only needs Dual Fusion (C1) packs. Lycanroc ex punishes attackers for 30 retaliation damage while attacking for 70 on two Energy, then Rika powers up Paldean Clodsire in a single turn for 130-damage KOs.',
  },
  {
    id: 'mega-skarmory-perrserker',
    name: 'Mega Skarmory ex & Galarian Perrserker ex',
    energy: 'Metal',
    cards: [
      ['C1-091', 2],
      ['C2-069', 2],
      ['C2-070', 2],
      ['PROMO-A-007', 2],
      ['PROMO-A-005', 2],
      ['C1-127', 2],
      ['C1-123', 2],
      ['C2-087', 2],
      ['PROMO-A-001', 2],
      ['PROMO-A-002', 2],
    ],
    winRate: 0.534,
    ci95: 0.015,
    wins: 2402,
    losses: 2081,
    draws: 17,
    games: 4500,
    favMatchups: 6,
    bestMatchups: [
      { id: 'grimsley-bisharp-liepard', name: 'Grimsley Bisharp & Liepard (No-ex)', winRate: 0.698 },
      { id: 'pikachu-pawmot', name: 'Pikachu ex & Pawmot', winRate: 0.662 },
    ],
    worstMatchups: [
      { id: 'fuecoco-mega-delphox', name: 'Fuecoco ex & Mega Delphox ex', winRate: 0.344 },
      { id: 'lycanroc-clodsire-rika', name: 'Lycanroc ex & Paldean Clodsire', winRate: 0.374 },
    ],
    strategy:
      'Tank early hits with Eviolite Mega Skarmory ex (170 HP) and swing for 90+ with coin-flip upside, or disrupt Energy-hungry opponents like Mega Mewtwo X ex and Mega Starmie ex with Galarian Perrserker ex.',
  },
  {
    id: 'piplup-mega-starmie',
    name: 'Piplup ex & Mega Starmie ex',
    energy: 'Water',
    cards: [
      ['C2-025', 2],
      ['C2-020', 2],
      ['C2-021', 2],
      ['PROMO-A-007', 2],
      ['PROMO-A-005', 2],
      ['C1-127', 2],
      ['C1-123', 2],
      ['C2-087', 2],
      ['PROMO-A-001', 2],
      ['PROMO-A-002', 2],
    ],
    winRate: 0.528,
    ci95: 0.015,
    wins: 2377,
    losses: 2113,
    draws: 10,
    games: 4500,
    favMatchups: 6,
    bestMatchups: [
      { id: 'lopunny-raboot', name: 'Lopunny & Raboot (No-ex)', winRate: 0.672 },
      { id: 'piplup-lugia', name: 'Piplup ex & Lugia ex', winRate: 0.62 },
    ],
    worstMatchups: [
      { id: 'mega-mewtwo-x-mew', name: 'Mega Mewtwo X ex & Mew ex', winRate: 0.334 },
      { id: 'mega-skarmory-perrserker', name: 'Mega Skarmory ex & Galarian Perrserker ex', winRate: 0.404 },
    ],
    strategy:
      'Open Piplup ex to chip for 40 while accelerating Water Energy onto Staryu, then evolve into 190 HP Mega Starmie ex and sweep for 150 damage a turn.',
  },
  {
    id: 'piplup-lugia',
    name: 'Piplup ex & Lugia ex',
    energy: 'Water',
    cards: [
      ['C2-025', 2],
      ['C2-079', 2],
      ['C2-083', 2],
      ['PROMO-A-007', 2],
      ['PROMO-A-005', 2],
      ['C1-127', 2],
      ['C1-123', 2],
      ['C2-087', 2],
      ['PROMO-A-001', 2],
      ['PROMO-A-002', 2],
    ],
    winRate: 0.518,
    ci95: 0.015,
    wins: 2330,
    losses: 2147,
    draws: 23,
    games: 4500,
    favMatchups: 5,
    bestMatchups: [
      { id: 'mega-mewtwo-x-mew', name: 'Mega Mewtwo X ex & Mew ex', winRate: 0.86 },
      { id: 'lopunny-raboot', name: 'Lopunny & Raboot (No-ex)', winRate: 0.678 },
    ],
    worstMatchups: [
      { id: 'lycanroc-clodsire-rika', name: 'Lycanroc ex & Paldean Clodsire', winRate: 0.334 },
      { id: 'pikachu-pawmot', name: 'Pikachu ex & Pawmot', winRate: 0.342 },
    ],
    strategy:
      'The Mega Mewtwo X ex counter (86% head-to-head): Piplup ex feeds Water Energy to Lugia ex, and Silver Feather recovers 2 Water Energy from the discard pile so Lugia ex can fire 200-damage one-shots.',
  },
  {
    id: 'grimsley-bisharp-liepard',
    name: 'Grimsley Bisharp & Liepard',
    energy: 'Darkness',
    tag: 'No-ex budget',
    cards: [
      ['C2-062', 2],
      ['C2-063', 2],
      ['C2-064', 2],
      ['C2-065', 2],
      ['C2-086', 2],
      ['PROMO-A-007', 2],
      ['PROMO-A-005', 2],
      ['C1-127', 2],
      ['C2-084', 2],
      ['PROMO-A-002', 2],
    ],
    winRate: 0.384,
    ci95: 0.014,
    wins: 1728,
    losses: 2748,
    draws: 24,
    games: 4500,
    favMatchups: 1,
    bestMatchups: [
      { id: 'lopunny-raboot', name: 'Lopunny & Raboot (No-ex)', winRate: 0.608 },
      { id: 'pikachu-pawmot', name: 'Pikachu ex & Pawmot', winRate: 0.486 },
    ],
    worstMatchups: [
      { id: 'lycanroc-clodsire-rika', name: 'Lycanroc ex & Paldean Clodsire', winRate: 0.248 },
      { id: 'mega-skarmory-perrserker', name: 'Mega Skarmory ex & Galarian Perrserker ex', winRate: 0.284 },
    ],
    strategy:
      'Zero Pokémon ex, so it is the cheapest deck to craft from scratch. Draw cards with Liepard, chip with Giant Bomb, and look for Grimsley coin flips (+100 damage) to steal KOs against big Mega ex Pokémon.',
  },
  {
    id: 'pikachu-pawmot',
    name: 'Pikachu ex & Pawmot',
    energy: 'Lightning',
    cards: [
      ['C1-043', 2],
      ['C1-124', 2],
      ['C1-048', 2],
      ['C1-049', 2],
      ['C1-050', 2],
      ['C2-085', 2],
      ['PROMO-A-007', 2],
      ['PROMO-A-005', 2],
      ['C1-127', 2],
      ['PROMO-A-002', 2],
    ],
    winRate: 0.383,
    ci95: 0.014,
    wins: 1725,
    losses: 2768,
    draws: 7,
    games: 4500,
    favMatchups: 4,
    bestMatchups: [
      { id: 'piplup-lugia', name: 'Piplup ex & Lugia ex', winRate: 0.658 },
      { id: 'lopunny-raboot', name: 'Lopunny & Raboot (No-ex)', winRate: 0.604 },
    ],
    worstMatchups: [
      { id: 'mega-mewtwo-x-mew', name: 'Mega Mewtwo X ex & Mew ex', winRate: 0.064 },
      { id: 'lycanroc-clodsire-rika', name: 'Lycanroc ex & Paldean Clodsire', winRate: 0.124 },
    ],
    strategy:
      'Use Canari to pull Pikachu ex and Pawmi, attach Light Ball so Pikachu ex hits 160, and use Pawmot’s Electrocreation to reload Energy after Thundertail. Strong against Water/Lugia, rough into Fighting and Mega Mewtwo X ex.',
  },
]
