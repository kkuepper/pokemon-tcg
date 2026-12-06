/**
 * Aggregate Limitless POCKET tournament standings + pairings into meta deck stats.
 *
 * Strength (scripts/deckStrength.js, docs/deck-strength.md): expected win
 * rate against this window's field for an average pilot, with pilot skill,
 * pairings and luck modelled out; strengthLow/High are its likely range and
 * strengthRank its place among the decks that pass the sample gate.
 *
 * Consistency / brick-risk proxy (no mulligan data in the API):
 * For each deck archetype, collect every player-tournament match win rate
 * (wins / (wins + losses + ties)) where they played at least MIN_GAMES rounds.
 * consistencyScore = clamp(0, 100, 100 * (1 - min(1, stdDev / 0.25))).
 * Higher score = more stable results across pilots (lower brick-risk proxy).
 * brickRiskScore = 100 - consistencyScore.
 *
 * Ranked list gate (default): MIN_RANK_GAMES match results and MIN_RANK_ENTRIES lists.
 */

import { BOOTSTRAP_RUNS, deckStrengths, recordMatches, STRENGTH_INTERVAL, strengthMatches } from './deckStrength.js'
import { isStandardFormat } from './matchHistory.js'

export const MIN_GAMES_FOR_CONSISTENCY = 3
export const CONSISTENCY_STDDEV_CAP = 0.25
export const MIN_MATCHUP_GAMES = 5
export const SAMPLE_WINDOW_DAYS = 7
/** Minimum aggregate match results (standings W+L+T) to appear in the ranked list. */
export const MIN_RANK_GAMES = 25
/** Minimum decklist count to appear in the ranked list. */
export const MIN_RANK_ENTRIES = 5

/**
 * @typedef {Object} StandingEntry
 * @property {string} player
 * @property {{ wins: number, losses: number, ties: number }} record
 * @property {{ id: string, name: string, icons?: string[] } | null | undefined} deck
 * @property {Object} [decklist]
 */

/**
 * @typedef {Object} PairingEntry
 * @property {string} [player1]
 * @property {string} [player2]
 * @property {string | number} [winner]
 */

/**
 * @typedef {Object} SiteCard
 * @property {string} id
 * @property {string} name
 * @property {string} set
 */

/**
 * @typedef {Object} CardIndex
 * @property {Map<string, SiteCard>} byNameLower
 * @property {Map<string, SiteCard>} bySetNumber
 */

/**
 * @param {SiteCard[]} cards
 * @returns {CardIndex}
 */
export function buildCardIndex(cards) {
  /** @type {Map<string, SiteCard>} */
  const byNameLower = new Map()
  /** @type {Map<string, SiteCard>} */
  const bySetNumber = new Map()
  for (const card of cards) {
    byNameLower.set(card.name.toLowerCase(), card)
    const num = card.id.split('-')[1]
    bySetNumber.set(`${normalizeSetCode(card.set)}-${parseInt(num, 10)}`, card)
  }
  return { byNameLower, bySetNumber }
}

/** @param {string} set */
export function normalizeSetCode(set) {
  return set ? String(set) : set
}

/**
 * @param {{ name: string, set?: string, number?: string | number }} entry
 * @param {CardIndex | null} index
 */
export function resolveLimitlessCard(entry, index) {
  if (!index) return null
  if (entry.set != null && entry.number != null) {
    const set = normalizeSetCode(String(entry.set))
    const num = parseInt(String(entry.number), 10)
    const hit = index.bySetNumber.get(`${set}-${num}`)
    if (hit) return toCardRef(hit)
  }
  const byName = index.byNameLower.get(entry.name.toLowerCase())
  if (byName) return toCardRef(byName)
  return null
}

/** @param {SiteCard} card */
function toCardRef(card) {
  const num = parseInt(card.id.split('-')[1], 10)
  return {
    name: card.name,
    cardId: card.id,
    imageSet: card.set,
    imageNum: num,
  }
}

/**
 * @param {Array<{ date: string, format?: string | null }>} tournaments
 * @param {Date} [now]
 */
export function selectTournamentsInWindow(tournaments, now = new Date()) {
  const cutoff = windowCutoff(now, SAMPLE_WINDOW_DAYS)
  return tournaments.filter((t) => isStandardFormat(t) && new Date(t.date) >= cutoff)
}

/** @param {Date} now @param {number} days */
export function windowCutoff(now, days = SAMPLE_WINDOW_DAYS) {
  const cutoff = new Date(now)
  cutoff.setUTCDate(cutoff.getUTCDate() - days)
  return cutoff
}

/** @param {{ games: number, deckEntries: number }} deck */
export function meetsRankGate(deck) {
  return deck.games >= MIN_RANK_GAMES && deck.deckEntries >= MIN_RANK_ENTRIES
}

/**
 * Ranked decks first (win rate desc), then insufficient-sample decks (win rate desc).
 * @param {Array<{ winRate: number | null, games: number, deckEntries: number, meetsSampleGate?: boolean }>} decks
 */
export function sortDecksForDisplay(decks) {
  return [...decks].sort((a, b) => {
    const gateA = meetsRankGate(a) ? 1 : 0
    const gateB = meetsRankGate(b) ? 1 : 0
    if (gateA !== gateB) return gateB - gateA
    return (b.winRate ?? 0) - (a.winRate ?? 0)
  })
}

/**
 * @param {StandingEntry[]} standings
 * @param {PairingEntry[]} pairings
 * @param {Record<string, unknown>} meta
 * @param {CardIndex | null} [cardIndex]
 * @param {{
 *   strengthRuns?: number,  bootstrap runs for the strength range (tests use fewer)
 *   history?: Array<object>,  older tournaments' records for strength (scripts/matchHistory.js)
 *   now?: Date,             recency weights count from here (default meta.fetchedAt)
 * }} [opts]
 */
export function aggregateMetaDecks(standings, pairings, meta, cardIndex = null, opts = {}) {
  /** @type {Map<string, DeckAgg>} */
  const decks = new Map()

  for (const row of standings) {
    const deck = row.deck
    if (!deck?.id) continue
    let entry = decks.get(deck.id)
    if (!entry) {
      entry = newDeckAgg(deck)
      decks.set(deck.id, entry)
    }
    entry.deckCount += 1
    const { wins, losses, ties } = row.record
    entry.wins += wins
    entry.losses += losses
    entry.ties += ties
    const games = wins + losses + ties
    if (games >= MIN_GAMES_FOR_CONSISTENCY) {
      entry.playerRates.push(wins / games)
    }
    if (row.decklist) {
      accumulateDecklist(entry, row.decklist)
    }
  }

  const totalDecks = [...decks.values()].reduce((s, d) => s + d.deckCount, 0)

  /** @type {Map<string, Map<string, { wins: number, losses: number, ties: number }>>} */
  const matchupMatrix = new Map()
  let totalMatches = 0

  for (const batch of pairings) {
    if (recordPairingMatchups(matchupMatrix, batch)) totalMatches += 1
  }

  const idToName = new Map([...decks.values()].map((x) => [x.id, x.name]))

  const deckList = [...decks.values()].map((d) => {
    const games = d.wins + d.losses + d.ties
    const winRate = games > 0 ? d.wins / games : null
    const playShare = totalDecks > 0 ? d.deckCount / totalDecks : null
    const { consistencyScore, brickRiskScore, consistencySample } =
      computeConsistency(d.playerRates)

    const matchups = buildMatchupBias(matchupMatrix.get(d.id), idToName)
    const highlightCards = pickHighlightCards(d, cardIndex).map((c) => withListStats(c, d, cardIndex))
    const highlightKeys = new Set(highlightCards.map((c) => cardKey(c.name, c.cardId)))
    const otherCards = buildOtherCards(d, highlightKeys, cardIndex)

    return {
      id: d.id,
      name: d.name,
      icons: d.icons,
      highlightCards,
      otherCards,
      playShare,
      winRate,
      wins: d.wins,
      losses: d.losses,
      ties: d.ties,
      games,
      deckEntries: d.deckCount,
      consistencyScore,
      brickRiskScore,
      consistencySample,
      matchups,
      meetsSampleGate: meetsRankGate({ games, deckEntries: d.deckCount }),
    }
  })

  const now = opts.now ?? (meta.fetchedAt ? new Date(String(meta.fetchedAt)) : null)
  const rankedCount = addStrengths(deckList, [...strengthMatches(pairings, { now }), ...recordMatches(opts.history ?? [], { now })], opts.strengthRuns)

  return {
    ...meta,
    sampleWindowDays: SAMPLE_WINDOW_DAYS,
    rankMinGames: MIN_RANK_GAMES,
    rankMinEntries: MIN_RANK_ENTRIES,
    totalDeckEntries: totalDecks,
    totalMatches,
    strengthInterval: STRENGTH_INTERVAL,
    strengthRuns: opts.strengthRuns ?? BOOTSTRAP_RUNS,
    strengthRanked: rankedCount,
    decks: sortDecksForDisplay(deckList),
  }
}

/**
 * Adds strength, strengthLow, strengthHigh to every deck and strengthRank
 * (1 = strongest) to those passing the sample gate. Returns how many are ranked.
 * @param {Array<{ id: string, name: string, games: number, meetsSampleGate: boolean }>} deckList
 */
function addStrengths(deckList, matches, runs) {
  const strengths = deckStrengths(matches, new Map(deckList.map((d) => [d.id, d.games])), runs == null ? {} : { runs })
  for (const d of deckList) {
    const s = strengths.get(d.id)
    d.strength = s?.strength ?? null
    d.strengthLow = s?.low ?? null
    d.strengthHigh = s?.high ?? null
  }
  const ranked = deckList
    .filter((d) => d.meetsSampleGate && d.strength != null)
    .sort((a, b) => b.strength - a.strength || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  ranked.forEach((d, i) => {
    d.strengthRank = i + 1
  })
  return ranked.length
}

/** @typedef {{ id: string, name: string, icons: string[], deckCount: number, wins: number, losses: number, ties: number, playerRates: number[], cards: Map<string, CardAgg> }} DeckAgg */
/** @typedef {{ name: string, set?: string, number?: string | number, category: string, listCount: number, totalCopies: number }} CardAgg */

/** @param {{ id: string, name: string, icons?: string[] }} deck */
function newDeckAgg(deck) {
  return {
    id: deck.id,
    name: deck.name,
    icons: deck.icons ?? [],
    deckCount: 0,
    wins: 0,
    losses: 0,
    ties: 0,
    playerRates: [],
    /** @type {Map<string, CardAgg>} */
    cards: new Map(),
  }
}

/** @param {DeckAgg} entry @param {Object} decklist */
function accumulateDecklist(entry, decklist) {
  for (const category of ['pokemon', 'trainer']) {
    const rows = decklist[category]
    if (!Array.isArray(rows)) continue
    for (const row of rows) {
      if (!row?.name) continue
      const key = `${category}:${row.name}:${row.set ?? ''}:${row.number ?? ''}`
      let card = entry.cards.get(key)
      if (!card) {
        card = {
          name: row.name,
          set: row.set,
          number: row.number,
          category,
          listCount: 0,
          totalCopies: 0,
        }
        entry.cards.set(key, card)
      }
      card.listCount += 1
      card.totalCopies += Number(row.count) || 1
    }
  }
}

/**
 * A key card with how often lists run it (listRate) and how many copies when
 * they do (avgCount), summed over the printings that resolve to the same card
 * or carry the same name. The deck cost (scripts/metaDeckSummary.js) needs
 * the copy count; key cards are not repeated in otherCards.
 * @param {{ name: string, cardId?: string }} ref @param {DeckAgg} entry @param {CardIndex | null} cardIndex
 */
function withListStats(ref, entry, cardIndex) {
  let lists = 0
  let copies = 0
  for (const c of entry.cards.values()) {
    if (c.category !== 'pokemon') continue
    const same = c.name === ref.name || (ref.cardId && resolveLimitlessCard(c, cardIndex)?.cardId === ref.cardId)
    if (!same) continue
    lists += c.listCount
    copies += c.totalCopies
  }
  if (lists === 0 || entry.deckCount === 0) return ref
  return { ...ref, listRate: Math.min(1, lists / entry.deckCount), avgCount: copies / lists }
}

/** @param {DeckAgg} entry @param {CardIndex | null} cardIndex */
function pickHighlightCards(entry, cardIndex) {
  /** @type {Array<{ name: string, cardId?: string, imageSet?: string, imageNum?: number }>} */
  const picked = []
  const used = new Set()

  const pokemonCards = [...entry.cards.values()].filter((c) => c.category === 'pokemon')

  for (const icon of entry.icons) {
    const match = bestPokemonForIcon(icon, pokemonCards, cardIndex, entry.name, used)
    if (match && !used.has(match.name)) {
      picked.push(match)
      used.add(match.name)
    }
    if (picked.length >= 3) return picked
  }

  const byRate = pokemonCards
    .map((c) => ({
      card: c,
      ref: resolveLimitlessCard(c, cardIndex),
      rate: c.listCount / entry.deckCount,
    }))
    .filter((x) => x.ref)
    .sort((a, b) => {
      if (b.rate !== a.rate) return b.rate - a.rate
      return tieBreakRank(b.ref.name, '', entry.name) - tieBreakRank(a.ref.name, '', entry.name)
    })

  let fillCandidates = byRate.filter((row) => {
    const n = row.ref.name.toLowerCase()
    return nameIncludesEx(n) || n.includes('mega')
  })
  if (fillCandidates.length + picked.length < 3) {
    fillCandidates = byRate
  }

  for (const row of fillCandidates) {
    if (picked.length >= 3) break
    if (used.has(row.ref.name)) continue
    if (shouldSkipRedundantHighlight(row.card.name, pokemonCards)) continue
    if (
      entry.icons.length > 0 &&
      !entry.icons.some((icon) => scoreIconMatch(row.ref.name, icon, { deckName: entry.name }) > 0)
    ) {
      continue
    }
    picked.push(row.ref)
    used.add(row.ref.name)
  }

  return picked
}

/** @param {string} icon @param {CardAgg[]} pokemonCards @param {CardIndex | null} cardIndex @param {string} [deckName] @param {Set<string>} [usedNames] */
function bestPokemonForIcon(icon, pokemonCards, cardIndex, deckName = '', usedNames = new Set()) {
  /** @type {{ card: CardAgg, score: number }[]} */
  const ranked = []
  for (const c of pokemonCards) {
    const score = scoreIconMatch(c.name, icon, { deckName })
    if (score <= 0) continue
    ranked.push({ card: c, score })
  }
  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const rankDiff =
      tieBreakRank(b.card.name, icon, deckName) - tieBreakRank(a.card.name, icon, deckName)
    if (rankDiff !== 0) return rankDiff
    return 0
  })

  for (const { card: c } of ranked) {
    if (usedNames.has(c.name)) continue
    return resolveLimitlessCard(c, cardIndex) ?? { name: c.name }
  }

  for (const { card: c } of ranked) {
    const ref = resolveLimitlessCard(c, cardIndex)
    if (!ref || usedNames.has(ref.name)) continue
    return ref
  }
  return null
}

/** @param {string} pattern */
function escapeRegex(pattern) {
  return pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const REGIONAL_STEM_TO_ADJECTIVE = {
  alola: 'alolan',
  hisui: 'hisuian',
  galar: 'galarian',
  paldea: 'paldean',
}

/** @param {string} name */
function normalizedCardNameLower(name) {
  let n = name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  n = n.replace(/(?<![\s-])(alolan|hisuian|galarian|paldean|mega)(?=[a-z])/g, '$1 ')
  return n
}

/** @param {string} token */
function speciesTokenRegexPatterns(token) {
  const t = token.toLowerCase()
  const patterns = [escapeRegex(t)]
  const adjective = REGIONAL_STEM_TO_ADJECTIVE[t]
  if (adjective) patterns.push(escapeRegex(adjective))
  return patterns
}

/** @param {string} name @param {string} token */
export function cardMatchesIconSpecies(name, token) {
  if (!token) return false
  const normalized = normalizedCardNameLower(name)
  return speciesTokenRegexPatterns(token).some(
    (p) => new RegExp(`\\b${p}\\b`, 'i').test(normalized),
  )
}

/** @param {string} name @param {string} iconSlug */
function countIconSpeciesTokenMatches(name, iconSlug) {
  const slug = iconSlug.toLowerCase()
  const parts = slug.split('-').filter((p) => p !== 'p' && p !== 'b')
  const speciesTokens = parts.filter((p) => p !== 'ex' && p !== 'mega')
  return speciesTokens.filter((t) => cardMatchesIconSpecies(name, t)).length
}

/**
 * @param {string} cardName
 * @param {string} iconSlug
 * @param {{ deckName?: string }} [context]
 */
export function scoreIconMatch(cardName, iconSlug, context = {}) {
  const name = normalizedCardNameLower(cardName)
  const deckName = (context.deckName ?? '').toLowerCase()
  const slug = iconSlug.toLowerCase()
  const parts = slug.split('-').filter((p) => p !== 'p' && p !== 'b')
  const speciesTokens = parts.filter((p) => p !== 'ex' && p !== 'mega')
  const slugWantsEx = parts.includes('ex')
  const slugWantsMega = parts.includes('mega') || slug.includes('-mega-')

  if (speciesTokens.length === 0) return 0

  let score = 0
  let matchedAnySpecies = false
  for (const token of speciesTokens) {
    if (!cardMatchesIconSpecies(name, token)) continue
    matchedAnySpecies = true
    score += 1

    const deckUsesEx = deckNameIncludesSpeciesEx(deckName, token)
    if (deckUsesEx || slugWantsEx) {
      if (nameIncludesEx(name)) score += 2
      else if (isEvolutionLineName(name, token)) score -= 1
    }
  }

  if (matchedAnySpecies) {
    if (slugWantsMega && name.includes('mega')) score += 2
    else if (!slugWantsMega && name.includes('mega')) score -= 2
  }

  if (!matchedAnySpecies) return 0
  return score
}

/** @param {string} nameA @param {string} nameB @param {string} icon @param {string} deckName */
export function tieBreakPrefers(nameA, nameB, icon, deckName) {
  return tieBreakRank(nameA, icon, deckName) > tieBreakRank(nameB, icon, deckName)
}

/** @param {string} cardName @param {string} iconSlug @param {string} deckName */
function tieBreakRank(cardName, iconSlug, deckName) {
  const name = normalizedCardNameLower(cardName)
  const slug = iconSlug.toLowerCase()
  const parts = slug.split('-')
  const slugWantsMega = parts.includes('mega') || slug.includes('-mega-')
  const token = parts.find((p) => p !== 'ex' && p !== 'mega' && p !== 'p' && p !== 'b') ?? ''
  let rank = countIconSpeciesTokenMatches(name, iconSlug) * 5
  if (cardMatchesIconSpecies(name, token) && name.includes('mega') && slugWantsMega) rank += 8
  if (cardMatchesIconSpecies(name, token) && nameIncludesEx(name)) rank += 4
  if (cardMatchesIconSpecies(name, token) && name.includes('mega') && !slugWantsMega) rank -= 10
  if (cardMatchesIconSpecies(name, token) && isEvolutionLineName(name, token)) rank -= 2
  void deckName
  return rank
}

function nameIncludesEx(name) {
  const n = normalizedCardNameLower(name).trim()
  return /(?:\s+)ex$/.test(n)
}

function deckNameIncludesSpeciesEx(deckName, token) {
  if (!deckName || !token) return false
  return speciesTokenRegexPatterns(token).some((p) =>
    new RegExp(`\\b${p}\\b(?:\\s+ex|-ex)`, 'i').test(deckName),
  )
}

/** Penalize mid-evolution lines when matching a species icon (Frogadier vs Greninja ex). */
function isEvolutionLineName(name, token) {
  if (nameIncludesEx(name) || name.includes('mega')) return false
  if (cardMatchesIconSpecies(name, token)) {
    const species = normalizedCardNameLower(name).trim()
    return species !== token.toLowerCase() && !species.endsWith(` ${token.toLowerCase()}`)
  }
  return false
}

/** Skip base species / pre-evolutions when an ex (or mega) line card exists in the archetype. */
/** @param {string} cardName @param {CardAgg[]} pokemonCards */
function shouldSkipRedundantHighlight(cardName, pokemonCards) {
  const name = cardName.toLowerCase()
  if (nameIncludesEx(name) || name.includes('mega')) return false
  for (const other of pokemonCards) {
    const otherName = other.name.toLowerCase()
    if (otherName === `${name} ex` || otherName === `mega ${name} ex`) return true
    if (nameIncludesEx(otherName) && otherName.includes(name) && otherName !== name) return true
    if (otherName.includes('mega') && otherName.includes(name.split(' ')[0])) return true
  }
  return false
}

/** @param {DeckAgg} entry @param {Set<string>} highlightKeys @param {CardIndex | null} cardIndex */
function buildOtherCards(entry, highlightKeys, cardIndex) {
  const rows = [...entry.cards.values()]
    .map((c) => {
      const ref = resolveLimitlessCard(c, cardIndex)
      const key = cardKey(c.name, ref?.cardId)
      if (highlightKeys.has(key)) return null
      return {
        name: c.name,
        category: c.category,
        listRate: entry.deckCount > 0 ? c.listCount / entry.deckCount : 0,
        avgCount: c.listCount > 0 ? c.totalCopies / c.listCount : 0,
        cardId: ref?.cardId,
        imageSet: ref?.imageSet,
        imageNum: ref?.imageNum,
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.listRate - a.listRate)
  return rows
}

function cardKey(name, cardId) {
  return cardId ?? name.toLowerCase()
}

/** @param {number[]} rates */
export function computeConsistency(rates) {
  if (rates.length < 2) {
    return { consistencyScore: null, brickRiskScore: null, consistencySample: rates.length }
  }
  const mean = rates.reduce((a, b) => a + b, 0) / rates.length
  const variance =
    rates.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (rates.length - 1)
  const stdDev = Math.sqrt(variance)
  const consistencyScore = Math.round(
    Math.min(100, Math.max(0, 100 * (1 - Math.min(1, stdDev / CONSISTENCY_STDDEV_CAP)))),
  )
  return {
    consistencyScore,
    brickRiskScore: 100 - consistencyScore,
    consistencySample: rates.length,
  }
}

/**
 * Attach deck ids to pairings using per-tournament player → deck map.
 * @param {PairingEntry[]} pairings
 * @param {Map<string, string>} playerToDeck
 */
export function enrichPairingsWithDecks(pairings, playerToDeck) {
  return pairings.map((p) => ({
    ...p,
    _deck1: p.player1 ? playerToDeck.get(p.player1) : undefined,
    _deck2: p.player2 ? playerToDeck.get(p.player2) : undefined,
  }))
}

/**
 * @param {StandingEntry[]} standings
 * @returns {Map<string, string>}
 */
export function playerDeckMapFromStandings(standings) {
  const map = new Map()
  for (const row of standings) {
    if (row.player && row.deck?.id) map.set(row.player, row.deck.id)
  }
  return map
}

/** @param {string | number} winner @param {string} player1 @param {string} player2 */
export function outcomeForPlayer(winner, player1, player2) {
  if (winner === 0) return { deckAWin: 0, deckBLoss: 0, tie: 1 }
  if (winner === player1) return { deckAWin: 1, deckBLoss: 0, tie: 0 }
  if (winner === player2) return { deckAWin: 0, deckBLoss: 1, tie: 0 }
  return null
}

/**
 * Record one Limitless pairing for both deck seats (A vs B and B vs A).
 * @param {Map<string, Map<string, { wins: number, losses: number, ties: number }>>} matrix
 * @param {PairingEntry & { _deck1?: string, _deck2?: string }} batch
 * @returns {boolean} true if the pairing was counted
 */
export function recordPairingMatchups(matrix, batch) {
  const { player1, player2, winner } = batch
  if (!player1 || !player2) return false
  if (winner === -1) return false
  const deck1 = batch._deck1
  const deck2 = batch._deck2
  if (!deck1 || !deck2 || deck1 === deck2) return false

  const fromDeck1 = outcomeForPlayer(winner, player1, player2)
  if (!fromDeck1) return false
  addMatchup(matrix, deck1, deck2, fromDeck1)
  addMatchup(matrix, deck2, deck1, invertDeckOutcome(fromDeck1))
  return true
}

/** @param {{ deckAWin: number, deckBLoss: number, tie: number }} outcome */
export function invertDeckOutcome(outcome) {
  return {
    deckAWin: outcome.deckBLoss,
    deckBLoss: outcome.deckAWin,
    tie: outcome.tie,
  }
}

/**
 * @param {Map<string, { wins: number, losses: number, ties: number }> | undefined} row
 */
function buildMatchupBias(row, idToName) {
  if (!row || row.size === 0) {
    return { favorable: [], unfavorable: [], hasData: false }
  }
  const stats = []
  for (const [opponentId, rec] of row.entries()) {
    const games = rec.wins + rec.losses + rec.ties
    if (games < MIN_MATCHUP_GAMES) continue
    stats.push({
      opponentId,
      opponentName: idToName.get(opponentId) ?? opponentId,
      wins: rec.wins,
      losses: rec.losses,
      ties: rec.ties,
      games,
      winRate: rec.wins / games,
    })
  }
  stats.sort((a, b) => b.winRate - a.winRate)
  const favorable = stats.filter((s) => s.winRate >= 0.5).slice(0, 3)
  const unfavorable = [...stats]
    .filter((s) => s.winRate < 0.5)
    .sort((a, b) => a.winRate - b.winRate)
    .slice(0, 3)
  return {
    hasData: favorable.length > 0 || unfavorable.length > 0,
    favorable,
    unfavorable,
  }
}

/**
 * @param {Map<string, Map<string, { wins: number, losses: number, ties: number }>>} matrix
 * @param {string} deckA
 * @param {string} deckB
 * @param {{ deckAWin: number, deckBLoss: number, tie: number }} outcome
 */
function addMatchup(matrix, deckA, deckB, outcome) {
  if (!outcome) return
  let rowA = matrix.get(deckA)
  if (!rowA) {
    rowA = new Map()
    matrix.set(deckA, rowA)
  }
  let vsB = rowA.get(deckB)
  if (!vsB) {
    vsB = { wins: 0, losses: 0, ties: 0 }
    rowA.set(deckB, vsB)
  }
  if (outcome.deckAWin) {
    vsB.wins += 1
  } else if (outcome.deckBLoss) {
    vsB.losses += 1
  } else if (outcome.tie) {
    vsB.ties += 1
  }
}
