// Build-time script: reads from node_modules/pokemon-tcg-pocket-database,
// computes per-card pull probabilities, and writes public/cards.json.
// All output rates are fractions [0, 1].

import { readFileSync, writeFileSync, mkdirSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { ESTIMATED_PULL_RATES, ESTIMATED_POOL_SPLITS } from './estimatedPullRates.js'
import { buildPackRates, mergePullRates } from './packRates.js'
import { buildHomeLinks } from './homeLinks.js'
import { buildSetSummary } from './setSummary.js'
import { resolveEvolvesFrom } from './evolutions.js'
import { buildSitemap, readDeckIndex, STATIC_PAGES, uniqueCards } from './seoMeta.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const DB_PATH = resolve(root, 'node_modules/pokemon-tcg-pocket-database/dist')

function loadJson(filename) {
  return JSON.parse(readFileSync(resolve(DB_PATH, filename), 'utf-8'))
}

// Pure build so tests can pass a card list and a pull-rate table (including a
// simulated upstream C1 table) without writing public/cards.json.
export function buildCardEntries(cards, pullRates, setsData) {
  cards = cards.map(c => ({ ...c, packs: Array.isArray(c.packs) ? [...c.packs] : c.packs }))

// The tracker renders cards in output order, so sort each set by card number
// (upstream shipped B4b shuffled). Sets keep their upstream order, which the
// UI relies on for newest-first listing.
const setOrder = new Map()
for (const c of cards) if (!setOrder.has(c.set)) setOrder.set(c.set, setOrder.size)
cards.sort((a, b) => setOrder.get(a.set) - setOrder.get(b.set) || a.number - b.number)

// Upstream ships a new set's card list before its pull rates. Fill the gap from
// scripts/estimatedPullRates.js so the set still appears; upstream always wins.
// mergePullRates also renumbers every pack's slots 1..n (upstream keys B2a and
// B2b from 0), so slot '4' below is always the 4th card.
for (const set of Object.keys(ESTIMATED_PULL_RATES)) {
  if (pullRates[set]) {
    console.log(`ℹ upstream now ships pull rates for ${set} — drop it from scripts/estimatedPullRates.js`)
  }
}
let estimatedSets
;({ pullRates, estimatedSets } = mergePullRates(pullRates, ESTIMATED_PULL_RATES))

// Build set name and packs lookup
const setNames = {}
const setPacksMap = {}
for (const series of Object.values(setsData)) {
  for (const set of series) {
    setNames[set.code] = set.name.en
    setPacksMap[set.code] = set.packs ?? []
  }
}

// Emit a GitHub Actions annotation when running in CI, so warnings from an
// unattended scheduled build surface in the run summary instead of scrolling by.
function warn(message) {
  console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `⚠ ${message}`)
}

// A set with cards but no rates (neither upstream nor estimated) is skipped
// entirely below. That is how a newly released set silently fails to appear on
// a scheduled build, so call it out rather than letting the cards vanish.
const unratedSets = [
  ...new Set(
    cards
      .filter(c => (c.packs ?? setPacksMap[c.set] ?? []).length > 0 && !pullRates[c.set])
      .map(c => c.set)
  ),
]
for (const set of unratedSets) {
  const n = cards.filter(c => c.set === set).length
  warn(
    `${set} (${setNames[set] ?? 'unknown set'}): ${n} cards skipped — no pull rate data upstream ` +
      `and no entry in scripts/estimatedPullRates.js. Add one to include this set.`
  )
}

// Detect foil variant: image filename contains _01_ (vs _00_ for non-foil)
function isFoil(image) {
  return image?.includes('_01_') ?? false
}

// Pool key mapping. Foil C/U/R cards belong to CF/UF/RF pools in pull rate tables,
// but only in sets whose pull rate data actually defines those foil keys.
// SAR shares the SR pool.
function poolKey(rarity, foil = false, setRates = null) {
  if (foil) {
    const foilMap = { C: 'CF', U: 'UF', R: 'RF' }
    const foilKey = foilMap[rarity]
    if (foilKey) {
      // Only use the foil pool key if this set's Regular Pack actually has foil slots
      const hasFoilSlot = setRates
        ? Object.values(setRates['Regular Pack']?.slots ?? {}).some(s => foilKey in s)
        : false
      if (hasFoilSlot) return foilKey
    }
  }
  return rarity === 'SAR' ? 'SR' : rarity
}

// Pool key for a specific card. An estimated set may split a rarity into
// sub-pools (e.g. B4b's ex-only 4th card draws only its SR ex cards); the split
// only applies while the set's rates come from the estimate, since upstream's
// tables won't know the sub-pool keys.
function cardPoolKey(card) {
  const split = estimatedSets.has(card.set) ? ESTIMATED_POOL_SPLITS[card.set]?.(card) : null
  return split ?? poolKey(card.rarity, isFoil(card.image), pullRates[card.set])
}

// Rarities eligible for Rare Pack
const RARE_PACK_RARITIES = new Set(['AR', 'SR', 'SAR', 'IM', 'UR', 'SSR'])

// Mission rewards that are not in a booster. Not tied to estimatedSets: once
// upstream publishes pull rates, these cards must still stay out of the pools.
// C1-152, C1-183 and C1-185 ship with no packs array. C2-099 Silver Feather
// (AR, mission reward "Silver Feathers Shining in the Sea") and C2-116 Lugia
// ex (IM, reward "Seabed Where Legends Dwell") are not in the booster either.
// Unlike C1's mission cards, upstream lists those two WITH
// `packs: ["Legend of the Silver Ocean"]`, so this list is what keeps them
// out of the pools. A1 #283 Mew also omits packs and is intentionally NOT
// here — it keeps falling back to the A1 packs.
const MISSION_SOURCE_IDS = new Set(['C1-152', 'C1-183', 'C1-185', 'C2-099', 'C2-116'])

function sourceCardId(card) {
  return `${card.set}-${String(card.number).padStart(3, '0')}`
}

function isMissionSourceCard(card) {
  return MISSION_SOURCE_IDS.has(sourceCardId(card))
}

// Packs a card can actually be pulled from. Most cards name their packs. A
// card that omits the field falls back to every pack of its set — that is how
// promo sets, which never name a pack per card, still resolve, and how A1 Mew
// stays in the Genetic Apex packs. The mission ids above are the exception:
// they are not in a booster, so they get no pack and no pool weight even when
// upstream still names a pack (C2-099 Silver Feather, C2-116 Lugia ex).
function packsFor(card) {
  if (isMissionSourceCard(card)) return []
  if (Array.isArray(card.packs)) return card.packs
  return setPacksMap[card.set] ?? []
}

// Build per-(set, pack, poolKey) pool size. Mission rewards are not in any
// pack pool, whether or not this set's rates are still estimated.
const packPoolMap = {}
for (const card of cards) {
  if (isMissionSourceCard(card)) continue
  const cardPacks = packsFor(card)
  const pk = cardPoolKey(card)
  for (const pack of cardPacks) {
    const k = `${card.set}::${pack}::${pk}`
    packPoolMap[k] = (packPoolMap[k] || 0) + 1
  }
}

// Build whole-set pool for Rare Pack (not variant-specific). Mission rewards
// stay out of this divisor too, including after upstream ships the set's rates.
const setPoolMap = {}
for (const card of cards) {
  if (isMissionSourceCard(card)) continue
  const pk = cardPoolKey(card)
  const k = `${card.set}::${pk}`
  setPoolMap[k] = (setPoolMap[k] || 0) + 1
}

// Get the rate for a rarity in a slot object, returns 0 if absent
function slotRate(slots, slotKey, rarityKey) {
  return slots[slotKey]?.[rarityKey] ?? 0
}

// Compute per-card probability from a slot given pool-level rate (%) and pool size
function perCardProb(slotPct, poolSz) {
  return (slotPct / poolSz) / 100
}

// Given a slots object, find all "rare" slots (those containing the rarity key)
// Returns an array of per-card probabilities for each slot found
function findRarityInSlots(slots, rarityKey, poolSz) {
  const probs = []
  for (const slotKey of Object.keys(slots)) {
    const rate = slotRate(slots, slotKey, rarityKey)
    if (rate > 0) probs.push(perCardProb(rate, poolSz))
  }
  return probs
}

// P(at least once) across independent slots
function atLeastOnce(perSlotProbs) {
  let notProb = 1
  for (const p of perSlotProbs) notProb *= (1 - p)
  return 1 - notProb
}

// Five cards, the first three plain commons: every set except the Deluxe packs.
function isStandardShape(regularPack) {
  const slots = regularPack.slots
  return (
    Object.keys(slots).length === 5 &&
    ['1', '2', '3'].every(k => Object.keys(slots[k] ?? {}).join() === 'C' && slots[k].C === 100)
  )
}

function round8(n) {
  return Math.round(n * 1e8) / 1e8
}

const output = []

for (const card of cards) {
  const { set, number, name, rarity, image } = card
  const packs = packsFor(card)
  const setName = setNames[set] ?? set
  const rates = pullRates[set]
  // Unrated sets (promos, and anything else with no pull table) stay skipped,
  // whether or not a card names a pack.
  if (!rates) continue

  // No booster pack: mission rewards (packsFor already dropped them, even if
  // upstream named a pack) and other cards that ship without packs. Emit one
  // row so the tracker has a slot at this number, but do not touch the pool
  // maps — those cards were already excluded above, and a pull rate of 0
  // keeps them out of pack math.
  if (!packs.length) {
    output.push({
      id: `${set}-${String(number).padStart(3, '0')}`,
      name,
      set,
      setName,
      pack: '',
      rarity,
      image,
      poolSize: 0,
      slot4Rate: 0,
      slot5Rate: 0,
      perPackRate: 0,
      rarePackContrib: 0,
      obtainable: 'mission',
    })
    continue
  }

  const regularPack = rates['Regular Pack']
  const rarePack = rates['Rare Pack'] ?? null
  const regularPackPlus = rates['Regular Pack +1'] ?? null
  const themedRarePack = rates['Themed Rare Pack'] ?? null

  const regAppr = (regularPack?.appearance_rate ?? 0) / 100
  const rareAppr = (rarePack?.appearance_rate ?? 0) / 100
  const plus1Appr = (regularPackPlus?.appearance_rate ?? 0) / 100
  const themedAppr = (themedRarePack?.appearance_rate ?? 0) / 100

  const pk = cardPoolKey(card)

  for (const pack of packs) {
    const packPoolSz = packPoolMap[`${set}::${pack}::${pk}`] ?? 1

    let regularPackRate = 0
    let plus1PackRate = 0
    let rarePackRate = 0
    let themedRarePackRate = 0

    // For all rarities (including C and foil variants): look up which slots they appear in
    if (regularPack) {
      const probs = findRarityInSlots(regularPack.slots, pk, packPoolSz)
      regularPackRate = atLeastOnce(probs)
    }

    // Regular Pack +1: may add slot 6 (bonus shiny slot in some sets)
    if (regularPackPlus) {
      const probs = findRarityInSlots(regularPackPlus.slots, pk, packPoolSz)
      plus1PackRate = atLeastOnce(probs)
    }

    // Rare Pack: pool is across all cards of that rarity in the whole set
    if (rarePack && RARE_PACK_RARITIES.has(rarity)) {
      const setPoolSz = setPoolMap[`${set}::${pk}`] ?? 1
      // Usually every Rare Pack slot has the same table, but not always (B4b's
      // 4th card differs), so combine the slots individually.
      rarePackRate = atLeastOnce(findRarityInSlots(rarePack.slots, pk, setPoolSz))
    }

    // Themed Rare Pack (B2b: all SSR)
    if (themedRarePack && rarity === 'SSR') {
      const themedSetPool = setPoolMap[`${set}::SSR`] ?? 1
      const themedSlotKey = Object.keys(themedRarePack.slots)[0]
      const tSlotPct = themedRarePack.slots[themedSlotKey]?.['SSR'] ?? 0
      const tPerSlot = perCardProb(tSlotPct, themedSetPool)
      const numSlots = themedRarePack.cards ?? 5
      themedRarePackRate = 1 - Math.pow(1 - tPerSlot, numSlots)
    }

    // Overall per-pack-opening probability (weighted by appearance rates)
    const perPackRate =
      regAppr * regularPackRate +
      plus1Appr * plus1PackRate +
      rareAppr * rarePackRate +
      themedAppr * themedRarePackRate

    // Slot breakdown for display
    const slot4Rate = rarity !== 'C' && regularPack
      ? perCardProb(slotRate(regularPack.slots, '4', pk), packPoolSz)
      : 0
    const slot5Rate = rarity !== 'C' && regularPack
      ? perCardProb(slotRate(regularPack.slots, '5', pk), packPoolSz)
      : 0

    // Deluxe sets (A4b, B4b) don't have the usual C/C/C + two hit slots
    // shape: the hit slot is card 3 and card 4 is an ex slot. slot4Rate /
    // slot5Rate can't describe that, so list every regular-pack slot the
    // card's pool appears in instead (keys are 1-based card positions).
    let slotRates = null
    if (regularPack && !isStandardShape(regularPack)) {
      slotRates = {}
      for (const slotKey of Object.keys(regularPack.slots)) {
        const pct = slotRate(regularPack.slots, slotKey, pk)
        if (pct > 0) slotRates[slotKey] = round8(perCardProb(pct, packPoolSz))
      }
    }

    output.push({
      id: `${set}-${String(number).padStart(3, '0')}`,
      name,
      set,
      setName,
      pack,
      rarity,
      image,
      poolSize: packPoolSz,
      slot4Rate: round8(slot4Rate),
      slot5Rate: round8(slot5Rate),
      perPackRate: round8(perPackRate),
      rarePackContrib: round8(rareAppr * rarePackRate),
      ...(slotRates ? { slotRates } : {}),
      ...(estimatedSets.has(set) ? { ratesEstimated: true } : {}),
    })
  }
}

// Manual overrides for cards where the upstream pull rate data uses a shared
// rarity pool but individual cards occupy distinct slot sub-pools.
//
// B2b (Mega Shine) Mew IM cards (slot numbers are 1-based, after normalizePullRates;
// upstream keys this set 0..5):
//   B2b-085 appears only in regular slots (4th/5th card) across all pack types; pool = 1.
//   B2b-086 appears ONLY as the 6th card of Regular Pack +1; pool = 1, no Rare Pack.
//
// Rates below are recomputed from raw pull rate data with pool = 1:
//   B2b-085 Regular Pack:    P(slots 4+5) = 1-(1-0.00222)(1-0.00889) = 0.011090
//   B2b-085 Regular Pack +1: same slots 4+5 only, P = 0.011090
//   B2b-085 Rare Pack:       1-(1-0.05555)^5 = 0.248570
//   B2b-086 Regular Pack +1: slot 6 only, P = 0.064
const CARD_OVERRIDES = {
  'B2b-085': { perPackRate: 0.01120800, slot4Rate: 0.00222, slot5Rate: 0.00889, rarePackContrib: 0.00012429, poolSize: 1 },
  'B2b-086': { perPackRate: 0.00335230, slot4Rate: 0, slot5Rate: 0, rarePackContrib: 0, poolSize: 1 },
}
for (const card of output) {
  const override = CARD_OVERRIDES[card.id]
  if (override) Object.assign(card, override)
}

for (const set of estimatedSets) {
  const n = output.filter(c => c.set === set && c.obtainable !== 'mission').length
  warn(`${set}: ${n} entries use ESTIMATED pull rates (upstream has none yet)`)
}

return output
}

function main() {
  const cards = loadJson('cards.min.json')
  const pullRates = loadJson('pullRates.json')
  const setsData = loadJson('sets.json')
  const output = buildCardEntries(cards, pullRates, setsData)

  // evolvesFrom, for the related cards list. Basics and Trainers have none.
  // CI builds against the latest database, so a release without a usable
  // cards.extra.json must only cost evolution lines, never the deploy.
  let extraCards = []
  try {
    extraCards = loadJson('cards.extra.json')
  } catch (err) {
    const message = `cards.extra.json can't be read (${err.message}): related cards will lack most evolution lines`
    console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `⚠ ${message}`)
  }
  const { evolvesFrom, unknown } = resolveEvolvesFrom(output.map(c => c.name), extraCards)
  for (const card of output) {
    if (evolvesFrom.has(card.name)) card.evolvesFrom = evolvesFrom.get(card.name)
  }
  if (extraCards.length && unknown.length) {
    console.log(`ℹ No evolution data upstream for: ${unknown.join(', ')}. If one evolves from another card, add it to scripts/evolutions.js`)
  }

  mkdirSync(resolve(root, 'public'), { recursive: true })
  writeFileSync(resolve(root, 'public/cards.json'), JSON.stringify(output))
  console.log(`✓ Built ${output.length} card entries → public/cards.json`)

  // Per-rarity rate tables and the home page's card links. Both are bundled
  // into the app (src/data/*.json) so the home page renders them on first
  // paint, without waiting for cards.json, and the prerender reads the same files.
  const merged = mergePullRates(pullRates, ESTIMATED_PULL_RATES)
  const packRates = buildPackRates(merged.pullRates, setsData, {
    estimatedSets: merged.estimatedSets,
    setCodes: [...new Set(output.filter(c => c.obtainable !== 'mission').map(c => c.set))],
  })
  mkdirSync(resolve(root, 'src/data'), { recursive: true })
  writeFileSync(resolve(root, 'src/data/packRates.json'), JSON.stringify(packRates, null, 1) + '\n')
  console.log(`✓ Built rarity tables for ${packRates.sets.length} sets (default ${packRates.defaultSet}) → src/data/packRates.json`)
  const homeLinks = buildHomeLinks(output, packRates)
  writeFileSync(resolve(root, 'src/data/homeLinks.json'), JSON.stringify(homeLinks, null, 1) + '\n')
  const setSummary = buildSetSummary(output, packRates)
  writeFileSync(resolve(root, 'src/data/setSummary.json'), JSON.stringify(setSummary, null, 1) + '\n')
  console.log(`✓ Summarized ${setSummary.length} sets → src/data/setSummary.json`)
  console.log(`✓ Picked ${homeLinks.popular.length} popular + ${homeLinks.sets.reduce((n, s) => n + s.cards.length, 0)} per-set card links → src/data/homeLinks.json`)

// Sitemap — homepage, the static views, the deck pages built last time
// (buildMetaDecks.js rewrites it with the fresh list), then one URL per card id
const deckIndex = readDeckIndex()
const sitemap = buildSitemap(output, deckIndex)
const cardUrls = uniqueCards(output)
writeFileSync(resolve(root, 'public/sitemap.xml'), sitemap)
console.log(`✓ Built ${cardUrls.length} card URLs + ${deckIndex.decks.length} deck pages + ${STATIC_PAGES.length + 1} pages → public/sitemap.xml`)
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isDirectRun) main()
