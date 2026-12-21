// Legend of the Silver Ocean (C2) Step-Up Battles: the Expert and Advanced
// battles, their mission tasks and opponent lists, and the custom mission
// decks /step-up-missions recommends (src/views/StepUpMissionsView.vue).
//
// Sources (checked Dec 17 2026): Game8 "Legend of the Silver Ocean Solo
// Battles" (battle tasks and opponent lists), Pokémon Zone (2026 schedule and
// C2 card data) and the official Pokémon Support FAQ (12+ C2 cards counts the
// expansion printing only). Rental decks come from src/data/freeCards.json.
//
// The six mission decks are our own budget builds, not tournament lists; the
// tournament counters link to /meta-decks/<slug>. Rules checks (20 cards, 2
// per name, type-only, no ex, no Stadium, 12+ C2 cards), deck codes and costs
// live in src/utils/stepUpMissions.ts.

export type PokemonType =
  | 'Grass' | 'Fire' | 'Water' | 'Lightning' | 'Psychic' | 'Fighting' | 'Darkness' | 'Metal' | 'Colorless'

/** In-game Energy values (src/vendor/tcgp-deck-qr/payload.js ENERGY_NAMES). */
export const ENERGY_VALUE: Partial<Record<PokemonType, number>> = {
  Grass: 1, Fire: 2, Water: 3, Lightning: 4, Psychic: 5, Fighting: 6, Darkness: 7, Metal: 8,
}

export const EVENT_NAME = 'Legend of the Silver Ocean'
export const EVENT_SET = 'C2'
/** Step-Up Battles run Dec 15 2026 – Jan 27 2027. */
export const EVENT_START = '2026-12-15'
export const EVENT_END = '2027-01-27'

// ---------------------------------------------------------------------------
// Cards the mission decks use

export interface MissionCard {
  /** Card id as this site prints it ("C2-007"); Promo-A shop cards are "PROMO-A-007". */
  id: string
  name: string
  /** Game image file: entityFromImage() turns it into the deck-code id. */
  image: string
  category: 'pokemon' | 'trainer'
  /** Pokémon only. */
  type?: PokemonType
  /** Trainer only: Stadium cards break "no Stadium cards". */
  stadium?: boolean
  /** Promo-A shop card: free for every player, not in any booster (no card page). */
  promo?: boolean
}

const pk = (id: string, name: string, type: PokemonType, image: string): MissionCard =>
  ({ id, name, image, category: 'pokemon', type })
const tr = (id: string, name: string, image: string, extra: Partial<MissionCard> = {}): MissionCard =>
  ({ id, name, image, category: 'trainer', ...extra })

export const MISSION_CARDS: Record<string, MissionCard> = Object.fromEntries([
  // Grass
  pk('C2-001', 'Oddish', 'Grass', 'cPK_10_023090_00_NAZONOKUSA_C.webp'),
  pk('C2-002', 'Gloom', 'Grass', 'cPK_10_023100_00_KUSAIHANA_C.webp'),
  pk('C2-003', 'Bellossom', 'Grass', 'cPK_10_023110_00_KIREIHANA_R.webp'),
  pk('C2-007', 'Wimpod', 'Grass', 'cPK_10_023140_00_KOSOKUMUSHI_C.webp'),
  pk('C2-008', 'Golisopod', 'Grass', 'cPK_10_023150_00_GUSOKUMUSHA_U.webp'),
  pk('C2-009', 'Dhelmise', 'Grass', 'cPK_10_023160_00_DADARIN_U.webp'),
  // Fire
  pk('C2-010', 'Larvesta', 'Fire', 'cPK_10_023170_00_MERLARVA_C.webp'),
  pk('C2-011', 'Volcarona', 'Fire', 'cPK_10_023180_00_ULGAMOTH_U.webp'),
  pk('C2-012', 'Fennekin', 'Fire', 'cPK_10_023060_00_FOKKO_C.webp'),
  pk('C2-013', 'Braixen', 'Fire', 'cPK_10_023190_00_TAIRENAR_U.webp'),
  pk('C2-015', 'Sizzlipede', 'Fire', 'cPK_10_023210_00_YAKUDE_C.webp'),
  pk('C2-016', 'Centiskorch', 'Fire', 'cPK_10_023220_00_MARUYAKUDE_C.webp'),
  // Water
  pk('C2-017', 'Horsea', 'Water', 'cPK_10_023230_00_TATTU_C.webp'),
  pk('C2-018', 'Seadra', 'Water', 'cPK_10_023240_00_SEADRA_U.webp'),
  pk('C2-019', 'Kingdra', 'Water', 'cPK_10_023250_00_KINGDRA_R.webp'),
  pk('C2-022', 'Lapras', 'Water', 'cPK_10_023280_00_LAPLACE_U.webp'),
  pk('C2-023', 'Wailmer', 'Water', 'cPK_10_023290_00_HOERUKO_C.webp'),
  pk('C2-024', 'Wailord', 'Water', 'cPK_10_023300_00_WHALOH_U.webp'),
  pk('C2-025', 'Piplup ex', 'Water', 'cPK_10_023310_00_POCHAMAex_RR.webp'),
  // Psychic
  pk('C2-039', 'Togepi', 'Psychic', 'cPK_10_022960_00_TOGEPY_C.webp'),
  pk('C2-040', 'Togetic', 'Psychic', 'cPK_10_023450_00_TOGECHICK_C.webp'),
  pk('C2-041', 'Togekiss', 'Psychic', 'cPK_10_023460_00_TOGEKISS_R.webp'),
  pk('C2-047', 'Hoopa', 'Psychic', 'cPK_10_023520_00_HOOPA_R.webp'),
  pk('C2-048', 'Sinistea', 'Psychic', 'cPK_10_023530_00_YABACHA_C.webp'),
  pk('C2-049', 'Polteageist', 'Psychic', 'cPK_10_023540_00_POTDEATH_U.webp'),
  // Colorless
  pk('C2-079', 'Lugia ex', 'Colorless', 'cPK_10_023840_00_LUGIAex_RR.webp'),
  // Lightning (older sets)
  pk('A3-066', 'Oricorio', 'Lightning', 'cPK_10_006470_00_ODORIDORIPACHIPACHISTYLE_R.webp'),
  pk('A2-051', 'Magnemite', 'Lightning', 'cPK_10_003320_00_COIL_C.webp'),
  pk('A1-098', 'Magneton', 'Lightning', 'cPK_10_000980_00_RARECOIL_R.webp'),
  pk('A2-053', 'Magnezone', 'Lightning', 'cPK_10_003340_00_JIBACOIL_R.webp'),
  // C2 Trainers
  tr('C2-083', 'Silver Feather', 'cTR_10_001810_00_GINIRONOHANE_U.webp'),
  tr('C2-084', 'Giant Bomb', 'cTR_10_001820_00_JAIANTOBOMU_U.webp'),
  tr('C2-085', 'Canari', 'cTR_10_001830_00_CANARI_U.webp'),
  tr('C2-087', 'Young Expeditioner', 'cTR_10_001850_00_WAKATECHOUSAIN_U.webp'),
  // Older Trainers
  tr('A1-219', 'Erika', 'cTR_10_000110_00_ERIKA_U.webp'),
  tr('A1-220', 'Misty', 'cTR_10_000120_00_KASUMI_U.webp'),
  tr('A1-225', 'Sabrina', 'cTR_10_000170_00_NATSUME_U.webp'),
  tr('A1a-068', 'Leaf', 'cTR_10_000230_00_LEAF_U.webp'),
  tr('A2-147', 'Giant Cape', 'cTR_10_000290_00_OOKINAMANTO_U.webp'),
  tr('A2-150', 'Cyrus', 'cTR_10_000320_00_AKAGI_U.webp'),
  tr('A2a-072', 'Irida', 'cTR_10_000380_00_KAI_U.webp'),
  tr('A2b-070', 'Pokémon Center Lady', 'cTR_10_000430_00_POKEMONCENTERNOONEESAN_U.webp'),
  tr('A3-144', 'Rare Candy', 'cTR_10_000480_00_FUSHIGINAAME_U.webp'),
  tr('B1-217', 'Flame Patch', 'cTR_10_000910_00_FUREIMUPACCHI_U.webp'),
  // Promo-A shop cards (free for every player)
  tr('PROMO-A-002', 'X Speed', 'cTR_90_000020_00_SPEEDER_C.webp', { promo: true }),
  tr('PROMO-A-005', 'Poké Ball', 'cTR_90_000030_00_MONSTERBALL_C.webp', { promo: true }),
  tr('PROMO-A-007', 'Professor’s Research', 'cTR_90_000040_00_HAKASENOKENKYU_C.webp', { promo: true }),
].map(c => [c.id, c]))

// ---------------------------------------------------------------------------
// Expert battles

export type TaskKind = 'noEx' | 'noStadium' | 'c2Cards' | 'noPoints' | 'typeOnly'

/** The order tasks are listed in for every Expert battle. */
export const TASK_KINDS: readonly TaskKind[] = ['typeOnly', 'noEx', 'noStadium', 'c2Cards', 'noPoints']

/** The four tasks every Expert battle shares. */
export const SHARED_TASK_TEXT: Record<Exclude<TaskKind, 'typeOnly'>, string> = {
  noEx: 'Win this battle without any Pokémon ex included in your deck',
  noStadium: 'Win this battle without any Stadium cards included in your deck',
  c2Cards: 'Win this battle with 12 or more Legend of the Silver Ocean cards included in your deck',
  noPoints: 'Win this battle without your opponent getting any points',
}

/** Short labels for badges and the progress grid. */
export const TASK_SHORT: Record<TaskKind, string> = {
  typeOnly: 'Type only',
  noEx: 'No ex',
  noStadium: 'No Stadium',
  c2Cards: '12+ C2 cards',
  noPoints: 'No points (3–0)',
}

/** "12 or more Legend of the Silver Ocean cards". */
export const C2_TASK_MIN = 12

export interface TournamentCounter {
  /** /meta-decks/<slug> */
  slug: string
  name: string
  type: PokemonType
}

export type OpponentList = readonly (readonly [name: string, copies: number])[]

export interface ExpertBattle {
  id: string
  boss: string
  bossType: PokemonType
  /** The battle-specific task: "a deck whose Pokémon are only <requiredType> type". */
  requiredType: PokemonType
  /** How the required type fares against the boss: weak to it, or no weakness either way. */
  matchup: 'disadvantage' | 'neutral'
  opponentList: OpponentList
  threat: string
  /** Fast ex deck for "no points" when the type-only deck struggles. */
  noPointsCounter: TournamentCounter
  /** Single-type tournament deck for the type-only task when ex are fine. */
  typeOnlyCounter: TournamentCounter
}

export const EXPERT_BATTLES: readonly ExpertBattle[] = [
  {
    id: 'mega-delphox-ex',
    boss: 'Mega Delphox ex',
    bossType: 'Fire',
    requiredType: 'Grass',
    matchup: 'disadvantage',
    opponentList: [
      ['Torkoal', 1], ['Fuecoco ex', 2], ['Fennekin', 2], ['Braixen', 1], ['Mega Delphox ex', 2],
      ['Cyrus', 1], ['Rare Candy', 2], ['Flame Patch', 2], ['Serena’s Choice', 2], ['X Speed', 1],
      ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
    threat: 'Mega Delphox ex (210 HP) hits for 110 and inflicts Burn and Confusion; Flame Patch speeds up its Energy.',
    noPointsCounter: { slug: 'suicune-ex-baxcalibur', name: 'Suicune ex Baxcalibur', type: 'Water' },
    typeOnlyCounter: { slug: 'vespiquen-ex-shuckle-ex', name: 'Vespiquen ex Shuckle ex', type: 'Grass' },
  },
  {
    id: 'mega-starmie-ex',
    boss: 'Mega Starmie ex',
    bossType: 'Water',
    requiredType: 'Fire',
    matchup: 'disadvantage',
    opponentList: [
      ['Keldeo', 1], ['Staryu', 2], ['Mega Starmie ex', 2], ['Piplup ex', 2], ['Sabrina', 2],
      ['Giant Cape', 2], ['Copycat', 1], ['Soothing Shore', 2], ['Serena’s Choice', 1], ['X Speed', 1],
      ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
    threat: 'Piplup ex moves Water Energy into Mega Starmie ex (190 HP); Soothing Shore and Giant Cape offset its recoil.',
    noPointsCounter: { slug: 'magnezone-miraidon-ex', name: 'Magnezone Miraidon ex', type: 'Lightning' },
    typeOnlyCounter: { slug: 'mega-charizard-y-ex-entei-ex', name: 'Mega Charizard Y ex Entei ex', type: 'Fire' },
  },
  {
    id: 'alolan-raichu',
    boss: 'Alolan Raichu',
    bossType: 'Lightning',
    requiredType: 'Water',
    matchup: 'disadvantage',
    opponentList: [
      ['Oricorio', 2], ['Pichu', 2], ['Miraidon ex', 1], ['Pikachu', 2], ['Alolan Raichu', 2],
      ['Cyrus', 1], ['Electrical Cord', 2], ['Copycat', 1], ['Skyla', 1], ['Serena’s Choice', 1],
      ['Canari', 1], ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
    threat: 'Alolan Raichu Paralyzes, Pom-Pom Oricorio walls Pokémon ex, and Miraidon ex sweeps late.',
    noPointsCounter: { slug: 'mega-lucario-ex-lucario', name: 'Mega Lucario ex Lucario', type: 'Fighting' },
    typeOnlyCounter: { slug: 'suicune-ex-baxcalibur', name: 'Suicune ex Baxcalibur', type: 'Water' },
  },
  {
    id: 'mega-eelektross-ex',
    boss: 'Mega Eelektross ex',
    bossType: 'Lightning',
    requiredType: 'Water',
    matchup: 'disadvantage',
    opponentList: [
      ['Oricorio', 1], ['Tynamo', 2], ['Pawmi', 2], ['Pawmot', 2], ['Eelektrik', 1],
      ['Mega Eelektross ex', 2], ['Cyrus', 1], ['Rare Candy', 2], ['Serena’s Choice', 2], ['Canari', 1],
      ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
    threat: 'Pawmot speeds Energy into Mega Eelektross ex (220 HP, 200 damage at 5+ Energy); Oricorio walls Pokémon ex.',
    noPointsCounter: { slug: 'mega-lucario-ex-lucario', name: 'Mega Lucario ex Lucario', type: 'Fighting' },
    typeOnlyCounter: { slug: 'suicune-ex-baxcalibur', name: 'Suicune ex Baxcalibur', type: 'Water' },
  },
  {
    id: 'galarian-perrserker-ex',
    boss: 'Galarian Perrserker ex',
    bossType: 'Metal',
    requiredType: 'Psychic',
    matchup: 'neutral',
    opponentList: [
      ['Magearna', 1], ['Team Rocket’s Rattata', 2], ['Team Rocket’s Raticate ex', 2], ['Galarian Meowth', 2],
      ['Galarian Perrserker ex', 2], ['Cyrus', 1], ['Dawn', 1], ['Team Rocket Grunt', 2], ['Copycat', 1],
      ['Serena’s Choice', 1], ['X Speed', 1], ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
    threat: 'Energy denial from Galarian Perrserker ex, Team Rocket’s Raticate ex and Team Rocket Grunt.',
    noPointsCounter: { slug: 'mega-charizard-y-ex-entei-ex', name: 'Mega Charizard Y ex Entei ex', type: 'Fire' },
    typeOnlyCounter: { slug: 'mega-mewtwo-x-ex-mega-diancie-ex', name: 'Mega Mewtwo X ex Mega Diancie ex', type: 'Psychic' },
  },
  {
    id: 'lugia-ex',
    boss: 'Lugia ex',
    bossType: 'Colorless',
    requiredType: 'Fire',
    matchup: 'neutral',
    opponentList: [
      ['Eiscue', 1], ['Piplup ex', 2], ['Lugia ex', 2], ['Leaf', 1], ['Cyrus', 1], ['Red', 1], ['Ilima', 1],
      ['Copycat', 1], ['Soothing Shore', 1], ['Eviolite', 2], ['Serena’s Choice', 1], ['Silver Feather', 2],
      ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
    threat: 'Lugia ex hits for 200 with Sea Guardian’s Storm, fueled by Piplup ex and Silver Feather.',
    noPointsCounter: { slug: 'magnezone-miraidon-ex', name: 'Magnezone Miraidon ex', type: 'Lightning' },
    typeOnlyCounter: { slug: 'mega-charizard-y-ex-entei-ex', name: 'Mega Charizard Y ex Entei ex', type: 'Fire' },
  },
]

/** The battle-specific task text. */
export function typeOnlyTaskText(type: PokemonType): string {
  return `Win this battle with a deck whose Pokémon are only ${type} type`
}

// ---------------------------------------------------------------------------
// Advanced battles (lighter tasks, reference only)

export interface AdvancedBattle {
  id: string
  boss: string
  bossType: PokemonType
  tasks: readonly string[]
  opponentList: OpponentList
}

const advancedTasks = (type: PokemonType) => [
  `Knock Out the opponent’s Active Pokémon with a ${type}-type attack`,
  '1 or more Mega Evolution Pokémon ex',
  'Deal 100 or more damage in one attack',
  '6 or more Legend of the Silver Ocean cards',
]

export const ADVANCED_BATTLES: readonly AdvancedBattle[] = [
  {
    id: 'advanced-mega-delphox-ex',
    boss: 'Mega Delphox ex',
    bossType: 'Fire',
    tasks: advancedTasks('Water'),
    opponentList: [
      ['Larvesta', 2], ['Volcarona', 2], ['Fennekin', 2], ['Braixen', 2], ['Mega Delphox ex', 1],
      ['Oranguru', 2], ['Shroodle', 2], ['Grafaiai', 1], ['X Speed', 2], ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
  },
  {
    id: 'advanced-mega-eelektross-ex',
    boss: 'Mega Eelektross ex',
    bossType: 'Lightning',
    tasks: advancedTasks('Fighting'),
    opponentList: [
      ['Pikachu', 1], ['Tynamo', 2], ['Eelektrik', 2], ['Mega Eelektross ex', 1], ['Stunfisk', 2], ['Morpeko', 2],
      ['Oranguru', 1], ['Shroodle', 2], ['Grafaiai', 1], ['X Speed', 2], ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
  },
  {
    id: 'advanced-lugia-ex',
    boss: 'Lugia ex',
    bossType: 'Colorless',
    tasks: advancedTasks('Lightning'),
    opponentList: [
      ['Lapras', 1], ['Wishiwashi', 2], ['Mareanie', 2], ['Toxapex', 2], ['Pidgey', 2], ['Pidgeotto', 2],
      ['Pidgeot', 1], ['Lugia ex', 1], ['Silver Feather', 2], ['X Speed', 1], ['Poké Ball', 2], ['Professor’s Research', 2],
    ],
  },
]

// ---------------------------------------------------------------------------
// Custom mission decks

/** Honest label on every deck below: our builds, not tournament results. */
export const CUSTOM_DECK_LABEL = 'Custom budget mission build'

export interface MissionDeck {
  id: string
  name: string
  /** core: one of the 4 single-type decks; optimizer: built for one task on every battle. */
  role: 'core' | 'optimizer'
  /** Short tab label. */
  short: string
  /** In-game Energy values for the deck code. */
  energy: readonly number[]
  cards: readonly (readonly [cardId: string, copies: number])[]
  summary: string
  strategy: string
}

export const MISSION_DECKS: readonly MissionDeck[] = [
  {
    id: 'grass-bellossom-golisopod',
    name: 'Bellossom & Golisopod (C2 Budget)',
    role: 'core',
    short: 'Grass',
    energy: [1],
    cards: [
      ['C2-007', 2], ['C2-008', 2], ['C2-001', 2], ['C2-002', 1], ['C2-003', 2], ['C2-009', 1],
      ['C2-085', 2], ['C2-087', 1],
      ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['A3-144', 1], ['A1-219', 1], ['A2b-070', 1],
    ],
    summary: 'Grass-only, no ex, no Stadium, 13 Silver Ocean cards.',
    strategy:
      'Golisopod’s Armor Press (60 damage, −30 damage taken) absorbs Fire hits while Bellossom spreads 40 to the whole board and Dhelmise disrupts Fennekin and Braixen. Pokémon Center Lady clears Mega Delphox ex’s Burn and Confusion.',
  },
  {
    id: 'fire-centiskorch-volcarona',
    name: 'Centiskorch & Volcarona (C2 Budget)',
    role: 'core',
    short: 'Fire',
    energy: [2],
    cards: [
      ['C2-015', 2], ['C2-016', 2], ['C2-010', 2], ['C2-011', 2], ['C2-012', 2], ['C2-013', 2],
      ['C2-084', 1], ['C2-085', 1],
      ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['B1-217', 1], ['A1-225', 1],
    ],
    summary: 'Fire-only, no ex, no Stadium, 14 Silver Ocean cards.',
    strategy:
      'An all Common/Uncommon build for two bosses. Braixen drags a Benched Staryu or Piplup ex forward for 40, Volcarona applies Burn, Centiskorch swings for 120, and Giant Bomb deals 80 back when Mega Starmie ex or Lugia ex hit with their big attacks.',
  },
  {
    id: 'water-kingdra-wailord',
    name: 'Kingdra & Wailord (C2 Budget)',
    role: 'core',
    short: 'Water',
    energy: [3],
    cards: [
      ['C2-017', 2], ['C2-018', 1], ['C2-019', 2], ['C2-023', 2], ['C2-024', 2], ['C2-022', 2],
      ['C2-085', 1], ['C2-084', 1],
      ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['A3-144', 1], ['A2a-072', 1], ['A1-220', 1],
    ],
    summary: 'Water-only, no ex, no Stadium, 13 Silver Ocean cards.',
    strategy:
      'Covers both Lightning bosses. Lapras hits for 40 and can discard an Energy to also do 30 to 1 Benched Pokémon, enough to finish off a damaged Bench target (not a fresh Tynamo or Pikachu), Wailord’s 200 HP tanks hits even through Weakness, and Kingdra scales 30 damage per Energy attached.',
  },
  {
    id: 'psychic-togekiss-hoopa',
    name: 'Togekiss & Hoopa (C2 Budget)',
    role: 'core',
    short: 'Psychic',
    energy: [5],
    cards: [
      ['C2-039', 2], ['C2-040', 1], ['C2-041', 2], ['C2-048', 2], ['C2-049', 2], ['C2-047', 2],
      ['C2-085', 2], ['C2-087', 1],
      ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['A3-144', 1], ['PROMO-A-002', 1],
    ],
    summary: 'Psychic-only, no ex, no Stadium, 14 Silver Ocean cards.',
    strategy:
      'A neutral matchup. Polteageist punishes Perrserker’s 11-Trainer list (40 per Trainer in hand), Togekiss gives Basics +30, Hoopa spreads 6×20, and X Speed lets you pivot cleanly after Energy denial.',
  },
  {
    id: 'no-ex-oricorio-magnezone',
    name: 'Pom-Pom Oricorio & Magnezone (No-ex Wall)',
    role: 'optimizer',
    short: 'No ex',
    energy: [4],
    cards: [
      ['A3-066', 2], ['A2-051', 2], ['A1-098', 2], ['A2-053', 2],
      ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['A2-150', 2], ['A1-225', 2], ['A2-147', 2], ['PROMO-A-002', 2],
    ],
    summary: 'No ex and no Stadium on all 6 Expert battles; Lightning also hits Mega Starmie ex and Lugia ex for Weakness.',
    strategy:
      'Pom-Pom Oricorio’s Safeguard walls every opposing Pokémon ex (Mega Delphox ex, Mega Starmie ex, Piplup ex, Miraidon ex, Mega Eelektross ex, Galarian Perrserker ex, Raticate ex, Lugia ex) while Magneton charges its own Energy and Magnezone Knocks Out the 1–2 non-ex Pokémon (Torkoal, Keldeo, Eiscue, Magearna, Pawmot).',
  },
  {
    id: 'c2-lugia-piplup',
    name: 'Lugia ex & Piplup ex (C2 Showcase)',
    role: 'optimizer',
    short: '12+ C2',
    energy: [3],
    cards: [
      ['C2-079', 2], ['C2-025', 2], ['C2-022', 2], ['C2-083', 2],
      ['C2-085', 2], ['C2-084', 2], ['C2-087', 2],
      ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['A2a-072', 1], ['A1a-068', 1],
    ],
    summary: '12+ Silver Ocean cards and no Stadium on all 6 Expert battles (14 C2 cards, ex allowed).',
    strategy:
      'A full-power deck with 14 Silver Ocean cards. Piplup ex and Silver Feather fuel Lugia ex’s 200-damage Sea Guardian’s Storm. Don’t own Lugia ex yet? Try the free Lugia ex or Mega Delphox ex rental decks.',
  },
]
