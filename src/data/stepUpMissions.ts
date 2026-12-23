// Legend of the Silver Ocean (C2) Step-Up Battles: the Expert and Advanced
// battles, their mission tasks and opponent lists, the mission decks
// /step-up-missions recommends (src/views/StepUpMissionsView.vue), the best
// deck we found for each of the 30 Expert missions and the 5-deck starting path.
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
  pk('B3-005', 'Treecko', 'Grass', 'cPK_10_016700_00_KIMORI_C.webp'),
  pk('B3-006', 'Grovyle', 'Grass', 'cPK_10_016710_00_JUPTILE_U.webp'),
  pk('B3-008', 'Mega Sceptile ex', 'Grass', 'cPK_10_016730_00_MEGAJUKAINex_RR.webp'),
  pk('C1-013', 'Genesect', 'Grass', 'cPK_10_021900_00_GENESECT_U.webp'),
  // Fire
  pk('B1-033', 'Torchic', 'Fire', 'cPK_10_011150_00_ACHAMO_C.webp'),
  pk('B1-034', 'Combusken', 'Fire', 'cPK_10_011160_00_WAKASYAMO_U.webp'),
  pk('B1-036', 'Mega Blaziken ex', 'Fire', 'cPK_10_011180_00_MEGABURSYAMOex_RR.webp'),
  pk('B2b-007', 'Charmander', 'Fire', 'cPK_10_016130_00_HITOKAGE_C.webp'),
  pk('B2b-008', 'Charmeleon', 'Fire', 'cPK_10_016140_00_LIZARDO_U.webp'),
  pk('C1-018', 'Charizard', 'Fire', 'cPK_10_021950_00_LIZARDON_R.webp'),
  // Water
  pk('B2a-034', 'Frigibax', 'Water', 'cPK_10_015430_00_SEBIE_C.webp'),
  pk('B2a-036', 'Baxcalibur', 'Water', 'cPK_10_015450_00_SEGLAIVE_R.webp'),
  pk('A4a-020', 'Suicune ex', 'Water', 'cPK_10_010400_00_SUICUNEex_RR.webp'),
  pk('A1-087', 'Froakie', 'Water', 'cPK_10_000870_00_KEROMATSU_C.webp'),
  pk('A1-088', 'Frogadier', 'Water', 'cPK_10_000880_00_GEKOGASHIRA_U.webp'),
  pk('A1-089', 'Greninja', 'Water', 'cPK_10_000890_00_GEKKOUGA_R.webp'),
  pk('B4-034', 'Carvanha', 'Water', 'cPK_10_019950_00_KIBANHA_C.webp'),
  pk('B4-035', 'Mega Sharpedo ex', 'Water', 'cPK_10_019960_00_MEGASAMEHADERex_RR.webp'),
  pk('B2a-037', 'Chien-Pao ex', 'Water', 'cPK_10_015460_00_PAOJIANex_RR.webp'),
  pk('B1-080', 'Eiscue', 'Water', 'cPK_10_011620_00_KORIPPO_R.webp'),
  // Lightning
  pk('A3-066', 'Oricorio', 'Lightning', 'cPK_10_006470_00_ODORIDORIPACHIPACHISTYLE_R.webp'),
  pk('A2-051', 'Magnemite', 'Lightning', 'cPK_10_003320_00_COIL_C.webp'),
  pk('A1-098', 'Magneton', 'Lightning', 'cPK_10_000980_00_RARECOIL_R.webp'),
  pk('A2-053', 'Magnezone', 'Lightning', 'cPK_10_003340_00_JIBACOIL_R.webp'),
  pk('B1a-028', 'Helioptile', 'Lightning', 'cPK_10_013330_00_ERIKITERU_C.webp'),
  pk('B4-061', 'Heliolisk', 'Lightning', 'cPK_10_020220_00_ELEZARD_U.webp'),
  pk('B2b-026', 'Electrike', 'Lightning', 'cPK_10_016310_00_RAKURAI_C.webp'),
  pk('A2a-028', 'Manectric', 'Lightning', 'cPK_10_004520_00_LIVOLT_U.webp'),
  pk('B2b-027', 'Mega Manectric ex', 'Lightning', 'cPK_10_016320_00_MEGALIVOLTex_RR.webp'),
  // Psychic
  pk('B1-102', 'Mega Altaria ex', 'Psychic', 'cPK_10_011840_00_MEGATYLTALISex_RR.webp'),
  pk('A1-130', 'Ralts', 'Psychic', 'cPK_10_001300_00_RALTS_C.webp'),
  pk('A1-131', 'Kirlia', 'Psychic', 'cPK_10_001310_00_KIRLIA_U.webp'),
  pk('B2-066', 'Mega Gardevoir ex', 'Psychic', 'cPK_10_014320_00_MEGASIRNIGHTex_RR.webp'),
  pk('C2-039', 'Togepi', 'Psychic', 'cPK_10_022960_00_TOGEPY_C.webp'),
  pk('C2-040', 'Togetic', 'Psychic', 'cPK_10_023450_00_TOGECHICK_C.webp'),
  pk('C2-041', 'Togekiss', 'Psychic', 'cPK_10_023460_00_TOGEKISS_R.webp'),
  pk('C2-047', 'Hoopa', 'Psychic', 'cPK_10_023520_00_HOOPA_R.webp'),
  pk('C2-048', 'Sinistea', 'Psychic', 'cPK_10_023530_00_YABACHA_C.webp'),
  pk('C2-049', 'Polteageist', 'Psychic', 'cPK_10_023540_00_POTDEATH_U.webp'),
  pk('A4-077', 'Cleffa', 'Psychic', 'cPK_10_009330_00_PY_R.webp'),
  // Colorless
  pk('B1-196', 'Swablu', 'Colorless', 'cPK_10_012780_00_TYLTTO_C.webp'),
  // C2 Trainers
  tr('C2-083', 'Silver Feather', 'cTR_10_001810_00_GINIRONOHANE_U.webp'),
  tr('C2-084', 'Giant Bomb', 'cTR_10_001820_00_JAIANTOBOMU_U.webp'),
  tr('C2-085', 'Canari', 'cTR_10_001830_00_CANARI_U.webp'),
  tr('C2-086', 'Grimsley', 'cTR_10_001840_00_GIMA_U.webp'),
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
  tr('A4-151', 'Elemental Switch', 'cTR_10_000710_00_EREMENTARUTSUKEKAE_U.webp'),
  tr('A4a-067', 'Inflatable Boat', 'cTR_10_000820_00_WHOTABOTO_U.webp'),
  tr('A4b-373', 'Professor’s Research', 'cTR_20_000040_00_HAKASENOKENKYU_SR.webp'),
  tr('B1-217', 'Flame Patch', 'cTR_10_000910_00_FUREIMUPACCHI_U.webp'),
  tr('B1-225', 'Copycat', 'cTR_10_000990_00_MONOMANEMUSUME_U.webp'),
  tr('B1-226', 'Lisia', 'cTR_10_001000_00_RUCHIA_U.webp'),
  tr('B1a-066', 'Clemont’s Backpack', 'cTR_10_001010_00_CITRONNORYUKKU_U.webp'),
  tr('B1a-067', 'Quick-Grow Extract', 'cTR_10_001020_00_SOUJYUKUEKISU_U.webp'),
  tr('B1a-068', 'Clemont', 'cTR_10_001030_00_CITRON_U.webp'),
  tr('B2-153', 'Training Area', 'cTR_10_001140_00_TORENINGUERIA_U.webp', { stadium: true }),
  tr('B3a-071', 'Juliana', 'cTR_10_001390_00_AOI_U.webp'),
  tr('B3b-065', 'Elegant Cape', 'cTR_10_001440_00_YUUGANAMANTO_U.webp'),
  tr('B3b-068', 'Wallace', 'cTR_10_001470_00_MIKURI_U.webp'),
  tr('B4-154', 'Soothing Shore', 'cTR_10_001580_00_IYASHINOUMIBE_U.webp', { stadium: true }),
  tr('C1-122', 'Full Heal', 'cTR_10_001690_00_NANDEMONAOSHI_U.webp'),
  tr('C1-123', 'Eviolite', 'cTR_10_001700_00_SHINKANOKISEKI_U.webp'),
  tr('C1-127', 'Serena’s Choice', 'cTR_10_001740_00_SERENANOSENTAKU_U.webp'),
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
  /** start: one of the 5 starting-path decks; mission: the best deck for one or more other missions. */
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
      ['B1a-068', 2], ['B1a-066', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['A2-150', 2], ['A1-225', 2], ['A2-147', 2],
    ],
    summary: 'Lightning only, no Pokémon ex, no Stadium: meets No ex and No Stadium on all 6 bosses.',
    strategy:
      'Pom-Pom Oricorio’s Safeguard prevents all damage from attacks by the opponent’s Pokémon ex, and every boss deck leans on ex. Heliolisk’s Electrispark does 40 plus 10 to each of the opponent’s Benched Pokémon; Clemont puts 2 random cards from Heliolisk and Clemont’s Backpack into your hand, and the Backpack adds +20 to Heliolisk’s attacks that turn. Cyrus pulls up a damaged Benched Pokémon, Sabrina switches out the opponent’s Active Pokémon and Giant Cape gives +20 HP.',
  },
  {
    id: 'no-ex-oricorio-magnezone',
    name: 'Oricorio & Magnezone',
    role: 'start',
    energy: [4],
    cards: [
      ['A3-066', 2], ['A2-051', 2], ['A1-098', 2], ['A2-053', 2],
      ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['A2-150', 2], ['A1-225', 2], ['A2-147', 2], ['PROMO-A-002', 2],
    ],
    summary: 'Lightning only, no Pokémon ex, no Stadium; Lightning also hits Lugia ex for Weakness.',
    strategy:
      'Pom-Pom Oricorio’s Safeguard prevents all damage from attacks by the opponent’s Pokémon ex, which walls Lugia ex and Piplup ex, while Magneton’s Volt Charge attaches its own Lightning Energy and Magnezone hits for 110 with Thunder Blast. Eiscue is the boss’s only non-ex Pokémon. Cyrus, Sabrina and X Speed control who is Active.',
  },
  {
    id: 'mega-manectric-nostadium',
    name: 'Mega Manectric ex & Heliolisk (no Stadium)',
    role: 'start',
    energy: [4],
    cards: [
      ['B4-061', 2], ['B1a-028', 2], ['B2b-027', 2], ['B2b-026', 1],
      ['B1a-068', 2], ['B1a-066', 2], ['A2b-111', 2], ['A4b-373', 2], ['B1-225', 1], ['A2-150', 1], ['B3b-065', 1], ['A1-225', 1], ['A2-147', 1],
    ],
    summary: 'Lightning only, has Pokémon ex, no Stadium: the Mega Manectric ex deck with Giant Cape instead of Training Area. Wins fast for No points.',
    strategy:
      'Mega Manectric ex (180 HP) hits for 80 with Lightning Accelerator, plus 30 for each point you have. Heliolisk’s Electrispark does 40 plus 10 to each Benched Pokémon, and Clemont and Clemont’s Backpack find it and add +20 to its attacks. Elegant Cape (+30 HP on a Stage 1) and Giant Cape (+20 HP) keep the attackers up; Cyrus and Sabrina move the opponent’s Pokémon around.',
  },
  {
    id: 'mega-sharpedo-chien-pao',
    name: 'Mega Sharpedo ex & Chien-Pao ex',
    role: 'start',
    energy: [3],
    cards: [
      ['B4-034', 2], ['B2a-037', 2], ['B4-035', 2], ['B1-080', 1],
      ['A2b-111', 2], ['A4b-373', 2], ['B3b-068', 2], ['B1-225', 1], ['A2-150', 1], ['A4-151', 1], ['A2-147', 1], ['A4a-067', 1], ['A2b-070', 1], ['B4-154', 1],
    ],
    summary: 'Water only, has Pokémon ex and a Stadium (Soothing Shore): wins fast for No points, and clears the Water task on Alolan Raichu.',
    strategy:
      'Mega Sharpedo ex (190 HP) hits for 70 with Turbo Shark and attaches a Water Energy from your Energy Zone to a Benched Water Pokémon, powering up Chien-Pao ex, whose Diving Icicles discards its Water Energy to do 130 to any opposing Pokémon. Wallace evolves Carvanha straight from the deck. Eiscue takes −40 damage while at full HP, Soothing Shore heals 20 from Pokémon with Water Energy at the end of each turn, and Elemental Switch moves Energy from the Bench to the Active Pokémon.',
  },
  {
    id: 'mega-sceptile-genesect',
    name: 'Mega Sceptile ex & Genesect',
    role: 'start',
    energy: [1],
    cards: [
      ['B3-005', 2], ['B3-006', 1], ['B3-008', 2], ['C1-013', 2],
      ['A3-144', 2], ['B1a-067', 1], ['C1-122', 1], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['PROMO-A-002', 1],
      ['A1-225', 2], ['B3a-071', 1], ['C1-127', 1],
    ],
    summary: 'Grass only (has Pokémon ex, no Stadium): for the Grass task on Mega Delphox ex, a type disadvantage.',
    strategy:
      'Mega Sceptile ex (210 HP) hits for 130 with Terminating Tail for 2 Grass Energy, discarding one of them and Poisoning the opponent’s Active Pokémon. Get it out fast: Rare Candy evolves Treecko straight into it, Quick-Grow Extract evolves a Grass Pokémon from your deck, and Juliana puts a random Stage 2 Pokémon from your deck into your hand. Genesect (110 HP) holds the Active Spot meanwhile; its Signal Beam does 60 and Confuses the opponent’s Active Pokémon. Full Heal removes Mega Delphox ex’s Burn and Confusion, and Sabrina switches out the opponent’s Active Pokémon.',
  },
  {
    id: 'mega-gardevoir-polteageist',
    name: 'Mega Gardevoir ex & Polteageist',
    role: 'start',
    energy: [5],
    cards: [
      ['A1-130', 2], ['A1-131', 2], ['B2-066', 2], ['C2-048', 2], ['C2-049', 2],
      ['A3-144', 2], ['PROMO-A-007', 2], ['A4-077', 2], ['PROMO-A-005', 2], ['A2-147', 1], ['B1-226', 1],
    ],
    summary: 'Psychic only (has Pokémon ex, no Stadium): for the Psychic task on Galarian Perrserker ex.',
    strategy:
      'Mega Gardevoir ex (210 HP; evolve Ralts through Kirlia, or skip Kirlia with Rare Candy) hits for 110 with Fantasia Force and attaches 3 Psychic Energy from your Energy Zone to your Psychic Pokémon in any way you like. Polteageist (from Sinistea) does 40 for each Trainer in the opponent’s hand for just 1 Psychic Energy, and the Perrserker deck plays a lot of Trainers. Sinistea’s Dual Draw has each player draw a card. Cleffa’s Twinkly Call puts a random Pokémon from your deck into your hand for no Energy, and Lisia puts 2 random Basic Pokémon with 50 HP or less from your deck into your hand. Giant Cape gives a Pokémon +20 HP.',
  },
  {
    id: 'c2-oricorio-magnezone',
    name: 'C2 Oricorio & Magnezone',
    role: 'mission',
    energy: [4],
    cards: [
      ['A3-066', 2], ['A2-051', 2], ['A1-098', 2], ['A2-053', 2],
      ['C2-085', 2], ['C2-084', 2], ['C2-087', 2], ['C2-086', 2], ['C2-083', 2], ['C2-088', 2],
    ],
    summary: 'Pom-Pom Oricorio & Magnezone with 12 Silver Ocean cards: Lightning only, no Pokémon ex, has a Stadium (Sunken Temple).',
    strategy:
      'Oricorio’s Safeguard walls the boss’s Pokémon ex. Magneton’s Volt Charge attaches a Lightning Energy from your Energy Zone to itself, and Magnezone hits for 110 with Thunder Blast (discarding a Lightning Energy). Canari puts 2 random Basic Lightning Pokémon into your hand, Giant Bomb does 80 back to an attacker when the Active Pokémon it’s on takes 120 or more, Young Expeditioner makes your Basic Pokémon take −20 damage for a turn, and Sunken Temple prevents damage to Benched Pokémon on both sides from the opponent’s attacks and Abilities. Grimsley (it only boosts Liepard or Bisharp) and Silver Feather (it only works on Lugia ex) don’t help here: they are in the deck to reach 12 Silver Ocean cards.',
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
    summary: 'Fire only (has Pokémon ex, no Stadium): for the Fire task on Mega Starmie ex and Lugia ex.',
    strategy:
      'Two Stage 2 lines with Rare Candy to skip the Stage 1. Mega Blaziken ex (210 HP) hits for 120 with Mega Burning, discarding Fire Energy and Burning the opponent’s Active Pokémon. Charmeleon’s Ignition attaches a Fire Energy to your Active Fire Pokémon when it evolves, Charizard’s Flame Aura does 30 to the opponent’s Active Pokémon whenever you attach a Fire Energy from your Energy Zone to it, and its Fire Wing hits for 90. Flame Patch puts a Fire Energy from your discard pile back on your Active Fire Pokémon.',
  },
  {
    id: 'suicune-baxcalibur-greninja',
    name: 'Suicune ex, Baxcalibur & Greninja',
    role: 'mission',
    energy: [3],
    cards: [
      ['B2a-034', 2], ['B2a-036', 2], ['A4a-020', 2], ['A1-087', 2], ['A1-088', 1], ['A1-089', 2],
      ['A3-144', 2], ['C1-123', 2], ['A2a-072', 1], ['PROMO-A-007', 2], ['PROMO-A-005', 2],
    ],
    summary: 'Water only (has Pokémon ex, no Stadium): for the Water task on Mega Eelektross ex.',
    strategy:
      'Rare Candy evolves Frigibax straight into Baxcalibur, whose Ice Maker attaches a Water Energy from your Energy Zone to your Active Water Pokémon each turn. Suicune ex’s Crystal Waltz does 20 for each Benched Pokémon on both sides, and it draws a card at the end of your turn while Active. Greninja’s Water Shuriken does 20 to any opposing Pokémon once a turn. Eviolite makes a Basic Pokémon take −20 damage, and Irida heals 40 from each of your Pokémon with Water Energy.',
  },
  {
    id: 'mega-manectric-heliolisk-v1',
    name: 'Mega Manectric ex & Heliolisk',
    role: 'mission',
    energy: [4],
    cards: [
      ['B4-061', 2], ['B1a-028', 2], ['B2b-027', 2], ['B2b-026', 1],
      ['B1a-068', 2], ['B1a-066', 2], ['A2b-111', 2], ['A4b-373', 2], ['B1-225', 1], ['A2-150', 1], ['B3b-065', 1], ['A1-225', 1], ['B2-153', 1],
    ],
    summary: 'Lightning only, has Pokémon ex and a Stadium (Training Area): built to win fast for No points.',
    strategy:
      'Mega Manectric ex (180 HP) hits for 80 with Lightning Accelerator, plus 30 for each point you have. Heliolisk’s Electrispark does 40 plus 10 to each Benched Pokémon, and Clemont and Clemont’s Backpack find it and add +20 to its attacks. Training Area gives attacks by Stage 1 Pokémon +10 against the Active Pokémon (the opponent’s too), and both attackers here are Stage 1. Elegant Cape gives a Stage 1 Pokémon +30 HP.',
  },
  {
    id: 'heliolisk-manectric',
    name: 'Heliolisk & Manectric',
    role: 'mission',
    energy: [4],
    cards: [
      ['B1a-028', 2], ['B4-061', 2], ['B2b-026', 2], ['A2a-028', 2],
      ['B1a-068', 2], ['B1a-066', 2], ['PROMO-A-007', 2], ['PROMO-A-005', 2], ['A2-150', 2], ['A1-225', 1], ['A2-147', 1],
    ],
    summary: 'Lightning only, no Pokémon ex, no Stadium.',
    strategy:
      'Heliolisk’s Electrispark does 40 plus 10 to each of the opponent’s Benched Pokémon, and Clemont and Clemont’s Backpack find it and add +20 to its attacks. Manectric’s Flash does 40, and during the opponent’s next turn the Defending Pokémon has to flip a coin to attack: on tails the attack doesn’t happen. Cyrus pulls up a damaged Benched Pokémon and Sabrina switches out the opponent’s Active Pokémon.',
  },
  {
    id: 'mega-altaria-12-c2',
    name: 'Mega Altaria ex (12 Silver Ocean cards)',
    role: 'mission',
    energy: [5],
    cards: [
      ['B1-196', 2], ['B1-102', 2], ['C2-048', 2], ['C2-049', 2], ['C2-039', 2], ['C2-040', 2], ['C2-041', 2], ['C2-047', 2],
      ['PROMO-A-007', 2], ['PROMO-A-005', 2],
    ],
    summary: '12 Silver Ocean cards (Togepi line, Sinistea, Polteageist and Hoopa); Psychic and Colorless Pokémon, has Pokémon ex, no Stadium.',
    strategy:
      'Mega Altaria ex (190 HP, from Swablu) does 40 plus 30 for each of your Benched Pokémon with Mega Harmony, so fill the Bench. Togekiss’s Cheering Tailwind gives your Basic Pokémon’s attacks +30 against the Active Pokémon, Hoopa’s Devilish Hands does 20 damage 6 times to random opposing Pokémon, and Polteageist does 40 for each Trainer in the opponent’s hand. Swablu’s Sing makes the opponent’s Active Pokémon Asleep.',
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
    typeOnly: { deck: 'mega-sceptile-genesect', rate: 64 },
    noEx: { deck: 'oricorio-heliolisk', rate: 85 },
    noStadium: { deck: 'oricorio-heliolisk', rate: 85 },
    c2Cards: { deck: 'mega-altaria-12-c2', rate: 42 },
    noPoints: { deck: 'mega-sharpedo-chien-pao', rate: 71 },
  },
  'mega-starmie-ex': {
    typeOnly: { deck: 'mega-blaziken-charizard', rate: 54 },
    noEx: { deck: 'no-ex-oricorio-magnezone', rate: 84 },
    noStadium: { deck: 'no-ex-oricorio-magnezone', rate: 84 },
    c2Cards: { deck: 'c2-oricorio-magnezone', rate: 47 },
    noPoints: { deck: 'no-ex-oricorio-magnezone', rate: 51 },
  },
  'alolan-raichu': {
    typeOnly: { deck: 'mega-sharpedo-chien-pao', rate: 79 },
    noEx: { deck: 'heliolisk-manectric', rate: 95 },
    noStadium: { deck: 'mega-manectric-nostadium', rate: 93 },
    c2Cards: { deck: 'mega-altaria-12-c2', rate: 51 },
    noPoints: { deck: 'mega-manectric-nostadium', rate: 77 },
  },
  'mega-eelektross-ex': {
    typeOnly: { deck: 'suicune-baxcalibur-greninja', rate: 53 },
    noEx: { deck: 'oricorio-heliolisk', rate: 86 },
    noStadium: { deck: 'mega-manectric-nostadium', rate: 86 },
    c2Cards: { deck: 'c2-oricorio-magnezone', rate: 36 },
    noPoints: { deck: 'mega-manectric-nostadium', rate: 73 },
  },
  'galarian-perrserker-ex': {
    typeOnly: { deck: 'mega-gardevoir-polteageist', rate: 76 },
    noEx: { deck: 'heliolisk-manectric', rate: 82 },
    noStadium: { deck: 'heliolisk-manectric', rate: 82 },
    c2Cards: { deck: 'mega-altaria-12-c2', rate: 45 },
    noPoints: { deck: 'mega-sharpedo-chien-pao', rate: 52 },
  },
  'lugia-ex': {
    typeOnly: { deck: 'mega-blaziken-charizard', rate: 52 },
    noEx: { deck: 'no-ex-oricorio-magnezone', rate: 68 },
    noStadium: { deck: 'no-ex-oricorio-magnezone', rate: 68 },
    c2Cards: { deck: 'c2-oricorio-magnezone', rate: 40 },
    noPoints: { deck: 'mega-manectric-heliolisk-v1', rate: 27 },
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
export const START_MIN_RATE = 60

/**
 * The starting path: 6 decks in this order clear all 18 missions that the best
 * deck we found clears in at least 60% of simulated games.
 */
export const START_STEPS: readonly StartStep[] = [
  {
    step: 1,
    deck: 'oricorio-heliolisk',
    targets: [
      ...both('mega-delphox-ex', 85), ...both('mega-starmie-ex', 75), ...both('alolan-raichu', 91),
      ...both('mega-eelektross-ex', 86), ...both('galarian-perrserker-ex', 82),
    ],
  },
  {
    step: 2,
    deck: 'no-ex-oricorio-magnezone',
    targets: both('lugia-ex', 68),
  },
  {
    step: 3,
    deck: 'mega-manectric-nostadium',
    targets: [{ battle: 'alolan-raichu', kind: 'noPoints', rate: 77 }, { battle: 'mega-eelektross-ex', kind: 'noPoints', rate: 73 }],
  },
  {
    step: 4,
    deck: 'mega-sharpedo-chien-pao',
    targets: [{ battle: 'alolan-raichu', kind: 'typeOnly', rate: 79 }, { battle: 'mega-delphox-ex', kind: 'noPoints', rate: 71 }],
  },
  {
    step: 5,
    deck: 'mega-sceptile-genesect',
    targets: [{ battle: 'mega-delphox-ex', kind: 'typeOnly', rate: 64 }],
  },
  {
    step: 6,
    deck: 'mega-gardevoir-polteageist',
    targets: [{ battle: 'galarian-perrserker-ex', kind: 'typeOnly', rate: 76 }],
  },
]
