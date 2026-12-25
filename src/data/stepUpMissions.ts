// Legend of the Silver Ocean (C2) Step-Up Battles: the Expert and Advanced
// battles, their mission tasks and opponent lists, the mission decks
// /step-up-missions recommends (src/views/StepUpMissionsView.vue), the best
// deck we found for each of the 30 Expert missions and the 7-deck starting path.
//
// Sources (checked Dec 17 2026): Game8 "Legend of the Silver Ocean Solo
// Battles" (battle tasks and opponent lists), Pokémon Zone (2026 schedule and
// C2 card data) and the official Pokémon Support FAQ (12+ C2 cards counts the
// expansion printing only). Rental decks come from src/data/freeCards.json.
//
// The mission decks are our picks from simulator tests (some adapted from
// tournament lists). Win rates: 1,000 simulated games per deck and boss (500
// per seat, ±3 points) against the boss's list, rounded to whole percent; for
// "No points" the rate is how often the deck wins 3–0. They come from
// `npm run rate-step-up`: tools/deckgym-core/README.md says how to run it and
// update this file, and results/step-up-c2.json there has every rate. A test
// checks the rates below against it. Rules checks (20
// cards, 2 per name, type-only, no ex, no Stadium, 12+ C2 cards), deck codes
// and costs live in src/utils/stepUpMissions.ts.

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
  pk('A4-021', 'Shuckle ex', 'Grass', 'cPK_10_008770_00_TSUBOTSUBOex_RR.webp'),
  pk('B2-017', 'Teal Mask Ogerpon ex', 'Grass', 'cPK_10_013830_00_OGERPONMIDORINOMENex_RR.webp'),
  pk('B4-010', 'Combee', 'Grass', 'cPK_10_019710_00_MITSUHONEY_C.webp'),
  pk('B4-011', 'Vespiquen ex', 'Grass', 'cPK_10_019720_00_BEEQUENex_RR.webp'),
  // Fire
  pk('B1-033', 'Torchic', 'Fire', 'cPK_10_011150_00_ACHAMO_C.webp'),
  pk('B1-034', 'Combusken', 'Fire', 'cPK_10_011160_00_WAKASYAMO_U.webp'),
  pk('B1-036', 'Mega Blaziken ex', 'Fire', 'cPK_10_011180_00_MEGABURSYAMOex_RR.webp'),
  pk('B2b-007', 'Charmander', 'Fire', 'cPK_10_016130_00_HITOKAGE_C.webp'),
  pk('B2b-008', 'Charmeleon', 'Fire', 'cPK_10_016140_00_LIZARDO_U.webp'),
  pk('C1-018', 'Charizard', 'Fire', 'cPK_10_021950_00_LIZARDON_R.webp'),
  pk('A4a-010', 'Entei ex', 'Fire', 'cPK_10_010210_00_ENTEIex_RR.webp'),
  // Water
  pk('B2a-034', 'Frigibax', 'Water', 'cPK_10_015430_00_SEBIE_C.webp'),
  pk('B2a-036', 'Baxcalibur', 'Water', 'cPK_10_015450_00_SEGLAIVE_R.webp'),
  pk('A4a-020', 'Suicune ex', 'Water', 'cPK_10_010400_00_SUICUNEex_RR.webp'),
  pk('B4-034', 'Carvanha', 'Water', 'cPK_10_019950_00_KIBANHA_C.webp'),
  pk('B4-035', 'Mega Sharpedo ex', 'Water', 'cPK_10_019960_00_MEGASAMEHADERex_RR.webp'),
  pk('B2a-037', 'Chien-Pao ex', 'Water', 'cPK_10_015460_00_PAOJIANex_RR.webp'),
  pk('B2-037', 'Vanillite', 'Water', 'cPK_10_014030_00_VANIPETI_C.webp'),
  pk('B2-038', 'Vanillish', 'Water', 'cPK_10_014040_00_VANIRICH_C.webp'),
  pk('B2-039', 'Vanilluxe', 'Water', 'cPK_10_014050_00_BAIVANILLA_U.webp'),
  pk('C2-020', 'Staryu', 'Water', 'cPK_10_023260_00_HITODEMAN_C.webp'),
  pk('C2-021', 'Mega Starmie ex', 'Water', 'cPK_10_023270_00_MEGASTARMIEex_RR.webp'),
  pk('C2-025', 'Piplup ex', 'Water', 'cPK_10_023310_00_POCHAMAex_RR.webp'),
  // Lightning
  pk('A3-066', 'Oricorio', 'Lightning', 'cPK_10_006470_00_ODORIDORIPACHIPACHISTYLE_R.webp'),
  pk('B1a-028', 'Helioptile', 'Lightning', 'cPK_10_013330_00_ERIKITERU_C.webp'),
  pk('B4-061', 'Heliolisk', 'Lightning', 'cPK_10_020220_00_ELEZARD_U.webp'),
  pk('B2b-026', 'Electrike', 'Lightning', 'cPK_10_016310_00_RAKURAI_C.webp'),
  pk('B2b-027', 'Mega Manectric ex', 'Lightning', 'cPK_10_016320_00_MEGALIVOLTex_RR.webp'),
  pk('B3b-024', 'Dedenne ex', 'Lightning', 'cPK_10_019220_00_DEDENNEex_RR.webp'),
  pk('A4a-027', 'Eelektrik', 'Lightning', 'cPK_10_010460_00_SHIBIBEEL_C.webp'),
  pk('B4-056', 'Tynamo', 'Lightning', 'cPK_10_020170_00_SHIBISHIRASU_C.webp'),
  pk('B4-058', 'Eelektross', 'Lightning', 'cPK_10_020190_00_SHIBIRUDON_U.webp'),
  pk('C2-034', 'Tynamo', 'Lightning', 'cPK_10_023400_00_SHIBISHIRASU_C.webp'),
  pk('C2-035', 'Eelektrik', 'Lightning', 'cPK_10_023410_00_SHIBIBEEL_U.webp'),
  pk('C2-036', 'Mega Eelektross ex', 'Lightning', 'cPK_10_023420_00_MEGASHIBIRUDONex_RR.webp'),
  // Psychic
  pk('A1-131', 'Kirlia', 'Psychic', 'cPK_10_001310_00_KIRLIA_U.webp'),
  pk('B2-066', 'Mega Gardevoir ex', 'Psychic', 'cPK_10_014320_00_MEGASIRNIGHTex_RR.webp'),
  pk('B1-121', 'Indeedee ex', 'Psychic', 'cPK_10_012030_00_YESSANMESUNOSUGATA_RR.webp'),
  pk('B3-063', 'Ralts', 'Psychic', 'cPK_10_017280_00_RALTS_C.webp'),
  // Fighting
  pk('C2-053', 'Barboach', 'Fighting', 'cPK_10_023580_00_DOJOACH_C.webp'),
  pk('C2-054', 'Whiscash', 'Fighting', 'cPK_10_023590_00_NAMAZUN_U.webp'),
  pk('C2-057', 'Relicanth', 'Fighting', 'cPK_10_023620_00_GLANTH_U.webp'),
  // Darkness
  pk('B3b-041', 'Mega Sableye ex', 'Darkness', 'cPK_10_019390_00_MEGAYAMIRAMIex_RR.webp'),
  pk('B4-103', 'Hoopa ex', 'Darkness', 'cPK_10_020640_00_HOOPAex_RR.webp'),
  // Colorless
  pk('C2-076', 'Pidgey', 'Colorless', 'cPK_10_023810_00_POPPO_C.webp'),
  pk('C2-077', 'Pidgeotto', 'Colorless', 'cPK_10_023820_00_PIGEON_C.webp'),
  pk('C2-078', 'Pidgeot', 'Colorless', 'cPK_10_023830_00_PIGEOT_U.webp'),
  pk('C2-079', 'Lugia ex', 'Colorless', 'cPK_10_023840_00_LUGIAex_RR.webp'),
  // C2 Trainers
  tr('C2-083', 'Silver Feather', 'cTR_10_001810_00_GINIRONOHANE_U.webp'),
  tr('C2-084', 'Giant Bomb', 'cTR_10_001820_00_JAIANTOBOMU_U.webp'),
  tr('C2-085', 'Canari', 'cTR_10_001830_00_CANARI_U.webp'),
  tr('C2-087', 'Young Expeditioner', 'cTR_10_001850_00_WAKATECHOUSAIN_U.webp'),
  tr('C2-088', 'Sunken Temple', 'cTR_10_001860_00_SHIZUNDASHINDEN_U.webp', { stadium: true }),
  // Older Trainers
  tr('A1-225', 'Sabrina', 'cTR_10_000170_00_NATSUME_U.webp'),
  tr('A2-147', 'Giant Cape', 'cTR_10_000290_00_OOKINAMANTO_U.webp'),
  tr('A2-150', 'Cyrus', 'cTR_10_000320_00_AKAGI_U.webp'),
  tr('A2a-072', 'Irida', 'cTR_10_000380_00_KAI_U.webp'),
  tr('A2b-070', 'Pokémon Center Lady', 'cTR_10_000430_00_POKEMONCENTERNOONEESAN_U.webp'),
  tr('A2b-111', 'Poké Ball', 'cTR_20_000030_00_MONSTERBALL_UR.webp'),
  tr('A3-144', 'Rare Candy', 'cTR_10_000480_00_FUSHIGINAAME_U.webp'),
  tr('A4a-067', 'Inflatable Boat', 'cTR_10_000820_00_WHOTABOTO_U.webp'),
  tr('A4b-373', 'Professor’s Research', 'cTR_20_000040_00_HAKASENOKENKYU_SR.webp'),
  tr('B1-217', 'Flame Patch', 'cTR_10_000910_00_FUREIMUPACCHI_U.webp'),
  tr('B1-225', 'Copycat', 'cTR_10_000990_00_MONOMANEMUSUME_U.webp'),
  tr('B1a-066', 'Clemont’s Backpack', 'cTR_10_001010_00_CITRONNORYUKKU_U.webp'),
  tr('B1a-068', 'Clemont', 'cTR_10_001030_00_CITRON_U.webp'),
  tr('B3b-065', 'Elegant Cape', 'cTR_10_001440_00_YUUGANAMANTO_U.webp'),
  tr('B3b-068', 'Wallace', 'cTR_10_001470_00_MIKURI_U.webp'),
  tr('B4-154', 'Soothing Shore', 'cTR_10_001580_00_IYASHINOUMIBE_U.webp', { stadium: true }),
  tr('C1-123', 'Eviolite', 'cTR_10_001700_00_SHINKANOKISEKI_U.webp'),
  tr('C1-127', 'Serena’s Choice', 'cTR_10_001740_00_SERENANOSENTAKU_U.webp'),
  tr('A2-155', 'Mars', 'cTR_10_000370_00_MARS_U.webp'),
  tr('A3-147', 'Leaf Cape', 'cTR_10_000510_00_LEAFMANTO_U.webp'),
  tr('A3a-064', 'Repel', 'cTR_10_000610_00_MUSHIYOKESUPUREI_U.webp'),
  tr('B2-145', 'Lucky Ice Pop', 'cTR_10_001060_00_ATARITSUKIAISU_U.webp'),
  tr('B2-147', 'Protective Poncho', 'cTR_10_001080_00_MAMORINOPONCHO_U.webp'),
  tr('B3-147', 'Field Blower', 'cTR_10_001280_00_FIELDBLOWER_U.webp'),
  tr('B3-153', 'Fragrant Forest', 'cTR_10_001340_00_AMAKUKAORUMORI_U.webp', { stadium: true }),
  tr('B3b-064', 'Small Balloon', 'cTR_10_001430_00_CHIISANAFUUSEN_U.webp'),
  tr('B4-148', 'Deceptive Needle', 'cTR_10_001520_00_INCHIKIBARI_U.webp'),
  tr('B4-155', 'Rainbow Cave', 'cTR_10_001590_00_NIJIIRONODOUKUTSU_U.webp', { stadium: true }),
  tr('C1-126', 'Blue’s Provocation', 'cTR_10_001730_00_GREENNOCHOUHATSU_U.webp'),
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

/** Short labels for badges, pickers and the progress grid. */
export const TASK_SHORT: Record<TaskKind, string> = {
  typeOnly: 'Type only',
  noEx: 'No ex',
  noStadium: 'No Stadium',
  c2Cards: '12+ C2 cards',
  noPoints: 'No points (3–0)',
}

/** "12 or more Legend of the Silver Ocean cards". */
export const C2_TASK_MIN = 12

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
// Mission decks

/** Honest label on every deck below: our picks, tested in the simulator. */
export const CUSTOM_DECK_LABEL = 'Simulator-tested mission deck'

export interface MissionDeck {
  id: string
  name: string
  /** start: one of the 7 starting-path decks; mission: the best deck for one or more other missions. */
  role: 'start' | 'mission'
  /** In-game Energy values for the deck code. */
  energy: readonly number[]
  cards: readonly (readonly [cardId: string, copies: number])[]
  summary: string
  strategy: string
}

export const MISSION_DECKS: readonly MissionDeck[] = [
  {
    id: 'oricorio-heliolisk',
    name: 'Oricorio & Heliolisk',
    role: 'start',
    energy: [4],
    cards: [
      ['A3-066', 2], ['B1a-028', 2], ['B4-061', 2],
      ['A1-225', 1], ['A2-147', 2], ['A2-150', 2], ['B1a-066', 2], ['B1a-068', 2], ['C1-127', 1], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Lightning only, no Pokémon ex, no Stadium: meets No ex and No Stadium on all 6 bosses.',
    strategy:
      'Pom-Pom Oricorio’s Safeguard prevents all damage from attacks by the opponent’s Pokémon ex, and every boss deck leans on ex. Heliolisk’s Electrispark does 40 plus 10 to each of the opponent’s Benched Pokémon; Clemont puts 2 random cards from Heliolisk and Clemont’s Backpack into your hand, and the Backpack adds +20 to Heliolisk’s attacks that turn. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon. Giant Cape gives +20 HP. Serena’s Choice picks 1 of the top 3 cards of your deck.',
  },
  {
    id: 'oricorio-eelektross',
    name: 'Oricorio & Eelektross',
    role: 'start',
    energy: [4],
    cards: [
      ['A3-066', 2], ['B4-056', 2], ['A4a-027', 1], ['B4-058', 2],
      ['A1-225', 2], ['A2-147', 1], ['A2-150', 2], ['A3-144', 2], ['C1-127', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Lightning only, no Pokémon ex, no Stadium; Lightning also hits Lugia ex for Weakness.',
    strategy:
      'Pom-Pom Oricorio’s Safeguard prevents all damage from attacks by the opponent’s Pokémon ex, which walls Mega Starmie ex, Piplup ex and Lugia ex while Tynamo evolves on the Bench. Rare Candy takes Tynamo straight to Eelektross (140 HP), whose Energy Crush costs 2 Energy and does 50 plus 20 for each Energy attached to all of the opponent’s Pokémon: these bosses load up on Energy, so it hits hard. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon. Serena’s Choice picks 1 of the top 3 cards of your deck.',
  },
  {
    id: 'mega-sableye-indeedee',
    name: 'Mega Sableye ex & Hoopa ex',
    role: 'start',
    energy: [7],
    cards: [
      ['B1-121', 2], ['B3b-041', 1], ['B4-103', 1],
      ['A2-150', 2], ['A2-155', 1], ['A2b-070', 1], ['A3a-064', 1], ['B2-145', 2], ['B3-147', 1], ['B4-148', 2], ['C1-127', 1], ['PROMO-A-002', 1], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Darkness and Psychic Pokémon with Darkness Energy only, has Pokémon ex, no Stadium: wears bosses down without giving up points.',
    strategy:
      'Everything here is a Basic Pokémon. Each Indeedee ex heals 20 from your Active Pokémon once a turn, even from the Bench, and Lucky Ice Pop and Pokémon Center Lady heal more. Mega Sableye ex (170 HP) hits for 80 with Cursed Jewel and does 40 back when it’s attacked during the next turn. Hoopa ex’s Shadow Bullet does 30 plus 20 to a Benched Pokémon for 1 Darkness Energy. Deceptive Needle does 10 to the opponent’s Active Pokémon at the end of your turn. Cyrus pulls up a damaged Benched Pokémon, Repel switches out the opponent’s Active Pokémon if it’s a Basic, Mars shrinks the opponent’s hand late in the game, and Field Blower discards a Tool or Stadium. Indeedee ex can’t attack with Darkness Energy: it’s there to heal.',
  },
  {
    id: 'mega-sharpedo-sabrina',
    name: 'Mega Sharpedo ex & Chien-Pao ex',
    role: 'start',
    energy: [3],
    cards: [
      ['B2a-037', 1], ['B4-034', 2], ['B4-035', 2],
      ['A1-225', 2], ['A2-147', 1], ['A2-150', 1], ['A2a-072', 2], ['B1-225', 1], ['B3b-068', 2], ['C1-127', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Water only, has Pokémon ex, no Stadium: attacks for 1 Energy and wins fast for No points.',
    strategy:
      'Mega Sharpedo ex (190 HP, free retreat) hits for 70 with Turbo Shark for just 1 Water Energy and attaches another from your Energy Zone to a Benched Water Pokémon. Wallace evolves Carvanha straight from the deck. The Energy on the Bench powers up Chien-Pao ex, whose Diving Icicles discards its Water Energy to do 130 to any opposing Pokémon. Irida heals 40 from each of your Pokémon with Water Energy, and Giant Cape gives +20 HP. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon. Serena’s Choice picks 1 of the top 3 cards of your deck.',
  },
  {
    id: 'mega-gardevoir-indeedee',
    name: 'Mega Gardevoir ex & Indeedee ex',
    role: 'start',
    energy: [5],
    cards: [
      ['A1-131', 2], ['B1-121', 2], ['B2-066', 2], ['B3-063', 2],
      ['A1-225', 1], ['A2-147', 2], ['A2-150', 1], ['A2b-070', 2], ['B1-225', 1], ['PROMO-A-002', 1], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Psychic only (has Pokémon ex, no Stadium): for the Psychic task on Galarian Perrserker ex.',
    strategy:
      'Mega Gardevoir ex (210 HP, evolve Ralts through Kirlia) hits for 110 with Fantasia Force and attaches 3 Psychic Energy from your Energy Zone to your Psychic Pokémon in any way you like, so the boss’s Energy denial can’t keep up. Each Indeedee ex heals 20 from your Active Pokémon once a turn, even from the Bench, and its own attack does 30 plus 30 for each Energy on the opponent’s Active Pokémon. Pokémon Center Lady heals 30 and Giant Cape gives +20 HP. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon.',
  },
  {
    id: 'baxcalibur-suicune-chien-pao',
    name: 'Baxcalibur, Suicune ex & Chien-Pao ex',
    role: 'start',
    energy: [3],
    cards: [
      ['A4a-020', 2], ['B2a-034', 2], ['B2a-036', 2], ['B2a-037', 1],
      ['A2b-070', 1], ['A3-144', 2], ['A4a-067', 1], ['B4-154', 1], ['C1-123', 2], ['C1-127', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Water only, has Pokémon ex and a Stadium (Soothing Shore): for the Water task on Alolan Raichu.',
    strategy:
      'Rare Candy evolves Frigibax straight into Baxcalibur, whose Ice Maker attaches a Water Energy from your Energy Zone to your Active Water Pokémon each turn. Suicune ex’s Crystal Waltz does 20 for each Benched Pokémon on both sides, and it draws a card at the end of your turn while Active. Chien-Pao ex’s Diving Icicles discards its Water Energy to do 130 to any opposing Pokémon. Eviolite makes a Basic Pokémon take −20 damage, and Soothing Shore heals 20 from each Pokémon with Water Energy at the end of its player’s turn. Serena’s Choice picks 1 of the top 3 cards of your deck.',
  },
  {
    id: 'c2-whiscash-pidgeot',
    name: 'C2 Whiscash & Pidgeot',
    role: 'start',
    energy: [6],
    cards: [
      ['C2-053', 2], ['C2-054', 2], ['C2-076', 2], ['C2-077', 2], ['C2-078', 2],
      ['A3-144', 2], ['B1-225', 1], ['C1-127', 1], ['C2-084', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: '12 Silver Ocean cards (Whiscash, the Pidgeot line and Giant Bomb): Fighting and Colorless Pokémon, no Pokémon ex, no Stadium.',
    strategy:
      'Whiscash (120 HP) does 40 with Fight Back, or 100 if it has damage on it, for 2 Fighting Energy; Alolan Raichu is weak to Fighting. Barboach’s Slight Intrusion damages itself, and that damage stays when it evolves. Pidgeot draws an extra card every turn; Rare Candy evolves Pidgey straight into it. Giant Bomb does 80 back to an attacker when the Active Pokémon it’s on takes 120 or more. Serena’s Choice picks 1 of the top 3 cards of your deck.',
  },
  {
    id: 'mega-manectric-nostadium',
    name: 'Mega Manectric ex & Heliolisk (no Stadium)',
    role: 'mission',
    energy: [4],
    cards: [
      ['B4-061', 2], ['B1a-028', 2], ['B2b-027', 2], ['B2b-026', 1],
      ['B1a-068', 2], ['B1a-066', 2], ['A2b-111', 2], ['A4b-373', 2], ['B1-225', 1], ['A2-150', 1], ['B3b-065', 1], ['A1-225', 1], ['A2-147', 1],
    ],
    summary: 'Lightning only, has Pokémon ex, no Stadium: wins fast for No points.',
    strategy:
      'Mega Manectric ex (180 HP) hits for 80 with Lightning Accelerator, plus 30 for each point you have. Heliolisk’s Electrispark does 40 plus 10 to each Benched Pokémon, and Clemont and Clemont’s Backpack find it and add +20 to its attacks. Elegant Cape (+30 HP on a Stage 1) and Giant Cape (+20 HP) keep the attackers up; Cyrus and Sabrina move the opponent’s Pokémon around.',
  },
  {
    id: 'vespiquen-shuckle',
    name: 'Vespiquen ex & Shuckle ex',
    role: 'mission',
    energy: [1],
    cards: [
      ['A4-021', 2], ['B2-017', 1], ['B4-010', 2], ['B4-011', 2],
      ['A1-225', 2], ['A2-150', 2], ['A3-147', 2], ['B3-153', 2], ['C1-127', 2], ['PROMO-A-002', 1], ['PROMO-A-007', 2],
    ],
    summary: 'Grass only (has Pokémon ex and a Stadium, Fragrant Forest): for the Grass task on Mega Delphox ex, a type disadvantage.',
    strategy:
      'Vespiquen ex (140 HP) hits for 70 with Chase Order, or 140 if you discard a Benched Basic Grass Pokémon. Fragrant Forest puts a random Basic Grass Pokémon from your deck into your hand each turn, so there is usually another one to discard. Shuckle ex takes −20 damage from attacks and holds the Active Spot while Combee evolves; Leaf Cape gives a Grass Pokémon +30 HP. Teal Mask Ogerpon ex keeps your Pokémon with Energy free of Mega Delphox ex’s Burn and Confusion. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon. Serena’s Choice picks 1 of the top 3 cards of your deck.',
  },
  {
    id: 'mega-blaziken-charizard',
    name: 'Mega Blaziken ex & Charizard',
    role: 'mission',
    energy: [2],
    cards: [
      ['B1-033', 2], ['B1-034', 2], ['B1-036', 2], ['B2b-007', 2], ['B2b-008', 2], ['C1-018', 2],
      ['A3-144', 2], ['B1-217', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2],
    ],
    summary: 'Fire only (has Pokémon ex, no Stadium): for the Fire task on Mega Starmie ex.',
    strategy:
      'Two Stage 2 lines with Rare Candy to skip the Stage 1. Mega Blaziken ex (210 HP) hits for 120 with Mega Burning, discarding Fire Energy and Burning the opponent’s Active Pokémon. Charmeleon’s Ignition attaches a Fire Energy to your Active Fire Pokémon when it evolves, Charizard’s Flame Aura does 30 to the opponent’s Active Pokémon whenever you attach a Fire Energy from your Energy Zone to it, and its Fire Wing hits for 90. Flame Patch puts a Fire Energy from your discard pile back on your Active Fire Pokémon.',
  },
  {
    id: 'entei-charizard',
    name: 'Entei ex & Charizard',
    role: 'mission',
    energy: [2],
    cards: [
      ['A4a-010', 2], ['B2b-007', 2], ['B2b-008', 2], ['C1-018', 2],
      ['A2-150', 1], ['B1-217', 2], ['B3-147', 1], ['B4-155', 1], ['C1-126', 2], ['C1-127', 1], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Fire only, has Pokémon ex and a Stadium (Rainbow Cave): for the Fire task on Lugia ex.',
    strategy:
      'Entei ex (140 HP) draws a card at the end of your turn while Active, and Blazing Beatdown does 60, or 120 with 2 extra Fire Energy. Charmeleon’s Ignition attaches a Fire Energy to your Active Fire Pokémon when it evolves. Charizard’s Flame Aura does 30 to the opponent’s Active Pokémon whenever you attach a Fire Energy from your Energy Zone to it, and its Fire Wing hits for 90. Blue’s Provocation, playable once you have Charizard, pulls up a Benched Pokémon. Flame Patch gets a Fire Energy back from the discard pile, and Field Blower discards the boss’s Eviolite or Soothing Shore.',
  },
  {
    id: 'vanilluxe',
    name: 'Vanilluxe',
    role: 'mission',
    energy: [3],
    cards: [
      ['B2-037', 2], ['B2-038', 2], ['B2-039', 2],
      ['A2b-070', 1], ['A3-144', 2], ['A4a-067', 2], ['B4-154', 1], ['C1-123', 2], ['C1-127', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Water only, no Pokémon ex, has a Stadium (Soothing Shore): for the Water task on Mega Eelektross ex.',
    strategy:
      'Vanilluxe (140 HP) does 60 with Sweets Relay for 2 Water Energy, and 120 if one of your Pokémon used Sweets Relay during your last turn, so keep attacking with it every turn. As it isn’t a Pokémon ex, the boss’s Oricorio can’t wall it and a Knock Out gives up only 1 point. Rare Candy evolves Vanillite straight into it, and Eviolite makes Vanillite take −20 damage until then. Soothing Shore and Pokémon Center Lady heal, and Inflatable Boat cuts the Retreat Cost by 1. Serena’s Choice picks 1 of the top 3 cards of your deck.',
  },
  {
    id: 'dedenne-indeedee',
    name: 'Dedenne ex & Indeedee ex',
    role: 'mission',
    energy: [4],
    cards: [
      ['A3-066', 1], ['B1-121', 1], ['B3b-024', 2],
      ['A1-225', 2], ['A2-150', 1], ['B1-225', 2], ['B2-147', 2], ['B3b-064', 2], ['C1-123', 1], ['C1-127', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: 'Lightning and Psychic Pokémon with Lightning Energy only, has Pokémon ex, no Stadium: the best chance at No points against Lugia ex.',
    strategy:
      'Dedenne ex’s Dede-Circuit does 40 for each Pokémon Tool attached to all of your Pokémon for 2 Lightning Energy, and Lightning hits Lugia ex for Weakness. Put Small Balloon, Eviolite and Protective Poncho on everything you have. Pom-Pom Oricorio takes no damage from attacks by Pokémon ex, so it can hold the Active Spot while you set up. Indeedee ex heals 20 from your Active Pokémon once a turn, even from the Bench, and carries a Tool. Copycat refills your hand once the Tools are down. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon.',
  },
  {
    id: 'c2-suicune-lugia',
    name: 'C2 Suicune ex, Piplup ex & Lugia ex',
    role: 'mission',
    energy: [3],
    cards: [
      ['A4a-020', 2], ['C2-025', 2], ['C2-079', 1],
      ['A2-150', 1], ['C2-083', 2], ['C2-084', 2], ['C2-085', 1], ['C2-087', 2], ['C2-088', 2], ['PROMO-A-002', 1], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: '12 Silver Ocean cards: Water and Colorless Pokémon, has Pokémon ex and a Stadium (Sunken Temple).',
    strategy:
      'Piplup ex does 40 for 1 Water Energy and attaches another from your Energy Zone to a Benched Pokémon. Suicune ex’s Crystal Waltz does 20 for each Benched Pokémon on both sides, and it draws a card at the end of your turn while Active. Lugia ex hits for 200 with Sea Guardian’s Storm, discarding all its Energy, and Silver Feather puts 2 Water Energy back on it from the discard pile. Giant Bomb does 80 back to an attacker when the Active Pokémon it’s on takes 120 or more, Young Expeditioner makes your Basic Pokémon (all of them here) take −20 damage for a turn, and Sunken Temple protects both Benches. Canari does nothing here: it’s in the deck to reach 12 Silver Ocean cards.',
  },
  {
    id: 'c2-mega-eelektross',
    name: 'C2 Mega Eelektross ex & Oricorio',
    role: 'mission',
    energy: [4],
    cards: [
      ['A3-066', 2], ['C2-034', 2], ['C2-035', 2], ['C2-036', 2],
      ['A1-225', 1], ['A2-147', 1], ['C2-084', 2], ['C2-085', 2], ['C2-087', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: '12 Silver Ocean cards (the Mega Eelektross ex line, Giant Bomb, Canari and Young Expeditioner): Lightning only, has Pokémon ex, no Stadium.',
    strategy:
      'Mega Eelektross ex (220 HP) hits for 120 with Thunderstrike Cannon, or 200 with 2 extra Lightning Energy, and Lightning hits Mega Starmie ex for Weakness. Pom-Pom Oricorio takes no damage from attacks by Pokémon ex, so it holds the Active Spot while Tynamo evolves. Canari puts 2 random Basic Lightning Pokémon into your hand. Giant Bomb does 80 back to an attacker when the Active Pokémon it’s on takes 120 or more, and Young Expeditioner makes your Basic Pokémon take −20 damage for a turn. Sabrina switches out the opponent’s Active Pokémon and Giant Cape gives +20 HP.',
  },
  {
    id: 'c2-whiscash',
    name: 'C2 Whiscash',
    role: 'mission',
    energy: [6],
    cards: [
      ['C2-053', 2], ['C2-054', 2],
      ['A1-225', 1], ['A2-147', 1], ['A2-150', 1], ['B1-225', 1], ['C2-084', 2], ['C2-085', 2], ['C2-087', 2], ['C2-088', 2], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: '12 Silver Ocean cards: Fighting only, no Pokémon ex, has a Stadium (Sunken Temple).',
    strategy:
      'Whiscash (120 HP) does 40 with Fight Back, or 100 if it has damage on it, for 2 Fighting Energy; Mega Eelektross ex is weak to Fighting. Barboach’s Slight Intrusion damages itself, and that damage stays when it evolves. Giant Bomb does 80 back to an attacker when the Active Pokémon it’s on takes 120 or more, Young Expeditioner makes Barboach take −20 damage for a turn, and Sunken Temple protects both Benches. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon. Canari does nothing here: it’s in the deck to reach 12 Silver Ocean cards.',
  },
  {
    id: 'c2-mega-starmie-lugia',
    name: 'C2 Mega Starmie ex & Lugia ex',
    role: 'mission',
    energy: [3],
    cards: [
      ['C2-020', 2], ['C2-021', 2], ['C2-057', 1], ['C2-079', 2],
      ['A1-225', 1], ['A2-147', 1], ['A2-150', 1], ['C2-083', 2], ['C2-084', 1], ['C2-087', 2], ['PROMO-A-002', 1], ['PROMO-A-005', 2], ['PROMO-A-007', 2],
    ],
    summary: '12 Silver Ocean cards: Water, Fighting and Colorless Pokémon, has Pokémon ex, no Stadium.',
    strategy:
      'Mega Starmie ex (190 HP) hits for 150 with Galaxy Knuckle and does 20 to itself. Lugia ex hits for 200 with Sea Guardian’s Storm, discarding all its Energy, and Silver Feather puts 2 Water Energy back on it from the discard pile: a good answer to the boss’s Energy denial. Relicanth’s Dive does 50, and on heads nothing touches it during the opponent’s next turn. Giant Bomb does 80 back to an attacker when the Active Pokémon it’s on takes 120 or more, and Young Expeditioner makes your Basic Pokémon take −20 damage for a turn. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon.',
  },
]

// ---------------------------------------------------------------------------
// Simulated results: the best deck per mission and the starting path

/** A deck's simulated rate on one mission: win rate, or the 3–0 rate for "No points" (whole percent). */
export interface MissionPick {
  deck: string
  rate: number
}

/**
 * The best deck we found for each of the 30 missions (by battle id, then task).
 * Where the simulator can't tell the top decks apart, we picked one that was
 * here before, is in the starting path or clears more of that boss's missions.
 */
export const BEST_DECKS: Record<string, Record<TaskKind, MissionPick>> = {
  'mega-delphox-ex': {
    typeOnly: { deck: 'vespiquen-shuckle', rate: 66 },
    noEx: { deck: 'oricorio-heliolisk', rate: 85 },
    noStadium: { deck: 'mega-sharpedo-sabrina', rate: 92 },
    c2Cards: { deck: 'c2-suicune-lugia', rate: 70 },
    noPoints: { deck: 'mega-sharpedo-sabrina', rate: 83 },
  },
  'mega-starmie-ex': {
    typeOnly: { deck: 'mega-blaziken-charizard', rate: 56 },
    noEx: { deck: 'oricorio-eelektross', rate: 82 },
    noStadium: { deck: 'oricorio-eelektross', rate: 82 },
    c2Cards: { deck: 'c2-mega-eelektross', rate: 57 },
    noPoints: { deck: 'mega-sharpedo-sabrina', rate: 57 },
  },
  'alolan-raichu': {
    typeOnly: { deck: 'baxcalibur-suicune-chien-pao', rate: 86 },
    noEx: { deck: 'oricorio-heliolisk', rate: 94 },
    noStadium: { deck: 'oricorio-heliolisk', rate: 94 },
    c2Cards: { deck: 'c2-whiscash-pidgeot', rate: 85 },
    noPoints: { deck: 'mega-sableye-indeedee', rate: 83 },
  },
  'mega-eelektross-ex': {
    typeOnly: { deck: 'vanilluxe', rate: 65 },
    noEx: { deck: 'oricorio-heliolisk', rate: 89 },
    noStadium: { deck: 'oricorio-heliolisk', rate: 89 },
    c2Cards: { deck: 'c2-whiscash', rate: 59 },
    noPoints: { deck: 'mega-manectric-nostadium', rate: 72 },
  },
  'galarian-perrserker-ex': {
    typeOnly: { deck: 'mega-gardevoir-indeedee', rate: 90 },
    noEx: { deck: 'oricorio-heliolisk', rate: 84 },
    noStadium: { deck: 'mega-sableye-indeedee', rate: 95 },
    c2Cards: { deck: 'c2-mega-starmie-lugia', rate: 62 },
    noPoints: { deck: 'mega-sableye-indeedee', rate: 77 },
  },
  'lugia-ex': {
    typeOnly: { deck: 'entei-charizard', rate: 56 },
    noEx: { deck: 'oricorio-eelektross', rate: 84 },
    noStadium: { deck: 'oricorio-eelektross', rate: 84 },
    c2Cards: { deck: 'c2-suicune-lugia', rate: 56 },
    noPoints: { deck: 'dedenne-indeedee', rate: 44 },
  },
}

/** Missions a starting step aims at, with that deck's own simulated rate (3–0 wins for "No points"). */
export interface StartTarget {
  battle: string
  kind: TaskKind
  rate: number
}

export interface StartStep {
  step: number
  deck: string
  targets: readonly StartTarget[]
}

/** Both list tasks of a boss that one win clears at the same rate. */
const both = (battle: string, rate: number): StartTarget[] =>
  [{ battle, kind: 'noEx', rate }, { battle, kind: 'noStadium', rate }]

/** Rate a starting-path mission needs (with the best deck we found). */
export const START_MIN_RATE = 75

/**
 * The starting path: 7 decks in this order clear all 18 missions that the best
 * deck we found clears in at least 75% of simulated games.
 */
export const START_STEPS: readonly StartStep[] = [
  {
    step: 1,
    deck: 'oricorio-heliolisk',
    targets: [
      ...both('mega-delphox-ex', 85), ...both('mega-starmie-ex', 77), ...both('alolan-raichu', 94),
      ...both('mega-eelektross-ex', 89), ...both('galarian-perrserker-ex', 84),
    ],
  },
  {
    step: 2,
    deck: 'oricorio-eelektross',
    targets: both('lugia-ex', 84),
  },
  {
    step: 3,
    deck: 'mega-sableye-indeedee',
    targets: [{ battle: 'alolan-raichu', kind: 'noPoints', rate: 83 }, { battle: 'galarian-perrserker-ex', kind: 'noPoints', rate: 77 }],
  },
  {
    step: 4,
    deck: 'mega-sharpedo-sabrina',
    targets: [{ battle: 'mega-delphox-ex', kind: 'noPoints', rate: 83 }],
  },
  {
    step: 5,
    deck: 'mega-gardevoir-indeedee',
    targets: [{ battle: 'galarian-perrserker-ex', kind: 'typeOnly', rate: 90 }],
  },
  {
    step: 6,
    deck: 'baxcalibur-suicune-chien-pao',
    targets: [{ battle: 'alolan-raichu', kind: 'typeOnly', rate: 86 }],
  },
  {
    step: 7,
    deck: 'c2-whiscash-pidgeot',
    targets: [{ battle: 'alolan-raichu', kind: 'c2Cards', rate: 85 }],
  },
]
