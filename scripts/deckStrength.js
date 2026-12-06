/**
 * Deck strength: how often a deck should win against this week's field when
 * an average player pilots it, with luck taken out as far as the data allows.
 * docs/deck-strength.md explains the method and how it was checked.
 *
 * Raw win rate mixes three things besides the deck: who piloted it (a strong
 * player wins with anything), who they happened to be paired against, and
 * plain luck (draws, coin flips, bricks), which is large over a few hundred
 * games. So every match is modelled as
 *
 *   logit P(player i with deck A beats player j with deck B)
 *     = deck[A] − deck[B] + player[i] − player[j] + matchup[A vs B]
 *
 * a Bradley–Terry (logistic) model, fitted on every Limitless match of the
 * window (a tie counts as half a win). Each effect starts at "average" (0) and
 * only moves as far as the games justify (Gaussian priors, i.e. ridge
 * regression): a deck with 30 games barely moves, one with 400 moves a lot.
 * The player term soaks up pilot skill, the matchup term rock–paper–scissors.
 *
 * strength[A] = Σ_B share[B] · P(A beats B), average pilots on both sides,
 * share[B] = B's share of all games played (how often you meet it), B = A
 * included (the mirror is 50%).
 *
 * The matches are this window's plus older weeks' (scripts/matchHistory.js):
 * what is known about a deck and its matchups carries over, this week's games
 * refine it. A match can carry a weight (w); with HISTORY_HALF_LIFE_DAYS null
 * every match counts the same, which predicted best.
 *
 * The likely range is a bootstrap: refit on the tournaments resampled with
 * replacement BOOTSTRAP_RUNS times (seeded, so a build is reproducible) and
 * take the middle STRENGTH_INTERVAL of the strengths. Whole tournaments, not
 * single matches: a tournament's matches share players and pairings, so
 * resampling them one by one would make the ranges look tighter than they are.
 */

import { HISTORY_HALF_LIFE_DAYS, pairingResult, playerKey, recencyWeight } from './matchHistory.js'

/**
 * Prior standard deviations, in logits (0.1 ≈ 2.5 win-rate points near 50%).
 * Chosen by cross-validation on Oct 24 – Dec 4, 2026 (142 tournaments): with
 * five weeks of matches, predicting held-out tournaments' deck-vs-deck
 * results, deck 0.3, player 0.3 and matchup 0.4 did best.
 */
export const STRENGTH_PRIORS = Object.freeze({ deck: 0.3, player: 0.3, matchup: 0.4 })
/** ~10 s for five weeks of matches; the 10th/90th percentiles are stable at this count. */
export const BOOTSTRAP_RUNS = 100
/** Share of bootstrap strengths inside the likely range (10th to 90th percentile). */
export const STRENGTH_INTERVAL = 0.8
/**
 * Each bootstrap refit starts from the full fit and stops once no parameter
 * moves by more than this. Checked on Oct 24 – Dec 4, 2026 (142 tournaments):
 * range ends match refits to 1e-7 within 0.01 points, in under half the sweeps.
 */
export const BOOTSTRAP_TOL = 1e-4
const BOOTSTRAP_SEED = 20261204
const UNKNOWN_DECK = '\u0000unknown'

const sigmoid = (x) => 1 / (1 + Math.exp(-x))

/**
 * @typedef {{ p1: string, p2: string, d1: string | null, d2: string | null, y: number, w: number, g?: string | null }} StrengthMatch
 * y is player 1's result; w the match's weight (recency); g its tournament,
 * which the bootstrap resamples as a whole (none: the match on its own).
 */

/** Weight of a match played on `date`, seen from `now` (1 without both). */
function weightAt(date, now, halfLife) {
  if (!now || !date) return 1
  const t = Date.parse(date)
  return Number.isNaN(t) ? 1 : recencyWeight((now.getTime() - t) / 86400e3, halfLife)
}

/**
 * Matches from enriched Limitless pairings (metaDeckStats.enrichPairingsWithDecks,
 * `_date` and `_tournament` from the refresh). Byes and unreported results are skipped.
 * @param {Array<{ player1?: string, player2?: string, winner?: string | number, _deck1?: string, _deck2?: string, _date?: string, _tournament?: string }>} pairings
 * @param {{ now?: Date | null, halfLife?: number }} [opts]
 * @returns {StrengthMatch[]}
 */
export function strengthMatches(pairings, { now = null, halfLife = HISTORY_HALF_LIFE_DAYS } = {}) {
  const out = []
  for (const p of pairings) {
    const y = pairingResult(p)
    if (y == null) continue
    out.push({ p1: playerKey(p.player1), p2: playerKey(p.player2), d1: p._deck1 || null, d2: p._deck2 || null, y, w: weightAt(p._date, now, halfLife), g: p._tournament ?? null })
  }
  return out
}

/**
 * Matches from cached tournament records (scripts/matchHistory.js).
 * @param {Array<{ id: string, date: string, matches: Array<[string, string, string | null, string | null, number]> }>} records
 * @param {{ now?: Date | null, halfLife?: number }} [opts]
 * @returns {StrengthMatch[]}
 */
export function recordMatches(records, { now = null, halfLife = HISTORY_HALF_LIFE_DAYS } = {}) {
  const out = []
  for (const r of records) {
    const w = weightAt(r.date, now, halfLife)
    for (const [p1, p2, d1, d2, y] of r.matches) out.push({ p1, p2, d1: d1 || null, d2: d2 || null, y, w, g: r.id })
  }
  return out
}

const matchupKey = (a, b) => (a < b ? [`m:${a}|${b}`, 1] : [`m:${b}|${a}`, -1])

/**
 * The model's parameters and which matches each one appears in. A match
 * with an unlabelled deck still teaches us about the players; both decks
 * unknown or the same deck: players only.
 */
function prepare(matches, priors) {
  const index = new Map()
  const precision = []
  const param = (key, sd) => {
    let i = index.get(key)
    if (i === undefined) {
      i = precision.length
      index.set(key, i)
      precision.push(1 / (sd * sd))
    }
    return i
  }
  const terms = matches.map((m) => {
    const t = [param(`p:${m.p1}`, priors.player), 1, param(`p:${m.p2}`, priors.player), -1]
    const a = m.d1 ?? UNKNOWN_DECK
    const b = m.d2 ?? UNKNOWN_DECK
    if (a !== b) {
      t.push(param(`d:${a}`, priors.deck), 1, param(`d:${b}`, priors.deck), -1)
      if (m.d1 && m.d2) {
        const [key, sign] = matchupKey(m.d1, m.d2)
        t.push(param(key, priors.matchup), sign)
      }
    }
    return t
  })
  // Per parameter: [match, sign, match, sign, …]
  const uses = Array.from({ length: precision.length }, () => [])
  terms.forEach((t, mi) => {
    for (let k = 0; k < t.length; k += 2) uses[t[k]].push(mi, t[k + 1])
  })
  return { index, precision, terms, uses, y: matches.map((m) => m.y), w: matches.map((m) => m.w ?? 1) }
}

/**
 * Maximum a posteriori fit by coordinate-wise Newton steps (each parameter in
 * turn, the others held), until no parameter moves by more than `tol`. The
 * objective is convex, so this converges: on five weeks of real data in ~50
 * sweeps from zero, ~15–20 for a bootstrap refit (BOOTSTRAP_TOL, from the full fit).
 */
function solve(model, { weights = null, init = null, tol = 1e-7, maxSweeps = 1000 } = {}) {
  const { precision, terms, uses, y } = model
  const base = model.w
  const theta = init ? Float64Array.from(init) : new Float64Array(precision.length)
  const eta = new Float64Array(terms.length)
  terms.forEach((t, mi) => {
    let e = 0
    for (let k = 0; k < t.length; k += 2) e += t[k + 1] * theta[t[k]]
    eta[mi] = e
  })
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let biggest = 0
    for (let i = 0; i < precision.length; i++) {
      const u = uses[i]
      let grad = precision[i] * theta[i]
      let curv = precision[i]
      for (let k = 0; k < u.length; k += 2) {
        const mi = u[k]
        const w = (weights ? weights[mi] : 1) * base[mi]
        if (w === 0) continue
        const q = sigmoid(eta[mi])
        grad += w * u[k + 1] * (q - y[mi])
        curv += w * q * (1 - q)
      }
      const step = -grad / curv
      if (step === 0) continue
      theta[i] += step
      for (let k = 0; k < u.length; k += 2) eta[u[k]] += u[k + 1] * step
      if (Math.abs(step) > biggest) biggest = Math.abs(step)
    }
    if (biggest < tol) break
  }
  return theta
}

/** Ratings view over a parameter vector. */
function ratings(model, theta) {
  const value = (key) => {
    const i = model.index.get(key)
    return i === undefined ? 0 : theta[i]
  }
  return {
    deck: (id) => value(`d:${id}`),
    player: (id) => value(`p:${id}`),
    /** P(deck a beats deck b), average pilots on both sides. */
    winChance(a, b) {
      if (a === b) return 0.5
      const [key, sign] = matchupKey(a, b)
      return sigmoid(value(`d:${a}`) - value(`d:${b}`) + sign * value(key))
    },
  }
}

/**
 * @param {StrengthMatch[]} matches
 * @param {{ priors?: typeof STRENGTH_PRIORS }} [opts]
 */
export function fitRatings(matches, { priors = STRENGTH_PRIORS } = {}) {
  const model = prepare(matches, priors)
  return ratings(model, solve(model))
}

/**
 * @param {{ winChance: (a: string, b: string) => number }} r
 * @param {string} deck
 * @param {Array<[string, number]>} field  [deck, share], shares summing to 1
 */
export function fieldStrength(r, deck, field) {
  let s = 0
  for (const [opp, share] of field) s += share * r.winChance(deck, opp)
  return s
}

/**
 * Field strength of every deck in `field` straight from a parameter vector:
 * the parameter indices are looked up once, so each bootstrap run is only
 * arithmetic (decks × field).
 */
function strengthCalculator(model, field) {
  const n = field.length
  const deckIdx = Int32Array.from(field, ([d]) => model.index.get(`d:${d}`) ?? -1)
  const share = Float64Array.from(field, ([, s]) => s)
  const pairIdx = new Int32Array(n * n).fill(-1)
  const pairSign = new Int8Array(n * n)
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const [key, sign] = matchupKey(field[a][0], field[b][0])
      const i = model.index.get(key)
      if (i === undefined) continue
      pairIdx[a * n + b] = i
      pairSign[a * n + b] = sign
      pairIdx[b * n + a] = i
      pairSign[b * n + a] = -sign
    }
  }
  return (theta) => {
    const out = new Float64Array(n)
    for (let a = 0; a < n; a++) {
      const da = deckIdx[a] < 0 ? 0 : theta[deckIdx[a]]
      let s = 0
      for (let b = 0; b < n; b++) {
        if (a === b) {
          s += share[b] * 0.5
          continue
        }
        const k = a * n + b
        const m = pairIdx[k] < 0 ? 0 : pairSign[k] * theta[pairIdx[k]]
        s += share[b] * sigmoid(da - (deckIdx[b] < 0 ? 0 : theta[deckIdx[b]]) + m)
      }
      out[a] = s
    }
    return out
  }
}

/** Mulberry32: small seeded PRNG, so the bootstrap gives the same ranges every build. */
function seededRandom(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function quantile(sorted, p) {
  if (sorted.length === 0) return NaN
  const pos = (sorted.length - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/**
 * Strength and likely range for every deck in `gamesByDeck` (this window's
 * field: games played per deck, standings W+L+T).
 * @param {StrengthMatch[]} matches  this window's and older matches (strengthMatches, recordMatches)
 * @param {Map<string, number>} gamesByDeck
 * @param {{ runs?: number, interval?: number, priors?: typeof STRENGTH_PRIORS, seed?: number, tol?: number }} [opts]
 * @returns {Map<string, { strength: number, low: number, high: number }>}
 */
export function deckStrengths(
  matches,
  gamesByDeck,
  { runs = BOOTSTRAP_RUNS, interval = STRENGTH_INTERVAL, priors = STRENGTH_PRIORS, seed = BOOTSTRAP_SEED, tol = BOOTSTRAP_TOL } = {},
) {
  const total = [...gamesByDeck.values()].reduce((a, b) => a + b, 0)
  const out = new Map()
  if (total === 0) return out
  const field = [...gamesByDeck].filter(([, g]) => g > 0).map(([d, g]) => [d, g / total])
  const decks = field.map(([d]) => d)
  const model = prepare(matches, priors)
  const theta = solve(model)
  const strengthsOf = strengthCalculator(model, field)
  const best = strengthsOf(theta)
  const samples = decks.map(() => new Float64Array(runs))
  const random = seededRandom(seed)
  // Resampling unit: a tournament, or a match without one.
  const groupOf = new Int32Array(matches.length)
  const groups = new Map()
  matches.forEach((m, k) => {
    const key = m.g == null ? k : `g:${m.g}`
    let gi = groups.get(key)
    if (gi === undefined) {
      gi = groups.size
      groups.set(key, gi)
    }
    groupOf[k] = gi
  })
  const draws = new Float64Array(groups.size)
  const weights = new Float64Array(matches.length)
  let done = 0
  for (let run = 0; run < runs && matches.length > 0; run++) {
    draws.fill(0)
    for (let k = 0; k < draws.length; k++) draws[Math.floor(random() * draws.length)] += 1
    for (let k = 0; k < matches.length; k++) weights[k] = draws[groupOf[k]]
    const s = strengthsOf(solve(model, { weights, init: theta, tol }))
    for (let i = 0; i < decks.length; i++) samples[i][run] = s[i]
    done += 1
  }
  const tail = (1 - interval) / 2
  const round = (x) => Math.round(x * 1e4) / 1e4
  decks.forEach((d, i) => {
    const strength = best[i]
    const s = Array.from(samples[i].subarray(0, done)).sort((a, b) => a - b)
    const low = s.length ? Math.min(strength, quantile(s, tail)) : strength
    const high = s.length ? Math.max(strength, quantile(s, 1 - tail)) : strength
    out.set(d, { strength: round(strength), low: round(low), high: round(high) })
  })
  return out
}
