/**
 * P(at least one copy of the card in n independent pack openings)
 * @param perPackRate - probability per pack [0, 1]
 * @param n - number of packs
 */
export function atLeastOneIn(perPackRate: number, n: number): number {
  if (perPackRate <= 0) return 0
  if (perPackRate >= 1) return 1
  return 1 - Math.pow(1 - perPackRate, n)
}

/**
 * How many packs needed to reach at least targetProb probability.
 * @param perPackRate - probability per pack [0, 1]
 * @param targetProb - desired cumulative probability [0, 1]
 */
export function packsForProbability(perPackRate: number, targetProb: number): number {
  if (perPackRate <= 0) return Infinity
  if (perPackRate >= 1) return 1
  if (targetProb <= 0) return 0
  if (targetProb >= 1) return Infinity
  return Math.ceil(Math.log(1 - targetProb) / Math.log(1 - perPackRate))
}

/**
 * Format a probability [0, 1] as a percentage string with appropriate precision.
 * Very small numbers get more decimal places so they don't show as 0.00%.
 */
export function formatPct(prob: number): string {
  const pct = prob * 100
  if (pct === 0) return '0%'
  if (pct >= 10) return `${pct.toFixed(2)}%`
  if (pct >= 1) return `${pct.toFixed(3)}%`
  if (pct >= 0.1) return `${pct.toFixed(4)}%`
  return `${pct.toFixed(5)}%`
}

/**
 * Format a large number of packs with commas.
 */
export function formatPacks(n: number): string {
  if (!isFinite(n)) return '∞'
  return n.toLocaleString()
}

/**
 * Minimum packs needed to collect every card at least once with >= targetProb probability.
 * Uses binary search over ∏(1 - (1 - pᵢ)^n) >= targetProb.
 * @param perPackRates - per-pack pull rates [0, 1] for each card
 * @param targetProb - desired probability [0, 1]
 */
export function packsToComplete(perPackRates: number[], targetProb: number): number {
  if (perPackRates.length === 0) return 0

  function probAllIn(n: number): number {
    let p = 1
    for (const rate of perPackRates) {
      if (rate <= 0) return 0
      p *= 1 - Math.pow(1 - rate, n)
      if (p === 0) return 0
    }
    return p
  }

  const hi = 10_000_000
  if (probAllIn(hi) < targetProb) return Infinity

  let lo = 1
  let mid = hi
  while (lo < mid) {
    const m = Math.floor((lo + mid) / 2)
    if (probAllIn(m) >= targetProb) mid = m
    else lo = m + 1
  }
  return lo
}

/** One card a collector still needs: its per-pack rate and how many copies. */
export interface CopyNeed {
  rate: number
  copies: number
}

/**
 * P(at least `copies` copies of a card in n packs): the binomial tail
 * P(X ≥ k), X ~ Bin(n, rate). copies = 1 is atLeastOneIn.
 */
export function atLeastCopiesIn(rate: number, n: number, copies: number): number {
  if (copies <= 0) return 1
  if (rate <= 0 || n < copies) return 0
  if (rate >= 1) return 1
  // P(X < k) = Σ_{j<k} C(n,j) p^j (1-p)^(n-j), summed in log space.
  const logQ = Math.log1p(-rate)
  const logP = Math.log(rate)
  let logBinom = 0
  let below = 0
  for (let j = 0; j < copies; j++) {
    if (j > 0) logBinom += Math.log(n - j + 1) - Math.log(j)
    below += Math.exp(logBinom + j * logP + (n - j) * logQ)
  }
  return Math.max(0, 1 - below)
}

/** P(every need is met within n packs of one booster), treating cards as independent like packsToComplete. */
function probAllCopiesIn(needs: readonly CopyNeed[], n: number): number {
  let p = 1
  for (const need of needs) {
    p *= atLeastCopiesIn(need.rate, n, need.copies)
    if (p === 0) return 0
  }
  return p
}

/**
 * packsToComplete with copy counts: fewest packs of ONE booster so that every
 * card reaches its copy count with ≥ targetProb. Same independence
 * assumption and binary search as packsToComplete; with all copies = 1 the
 * two agree.
 */
export function packsToCollect(needs: readonly CopyNeed[], targetProb: number): number {
  const live = needs.filter(n => n.copies > 0)
  if (live.length === 0) return 0
  if (live.some(n => n.rate <= 0)) return Infinity
  const hi = 10_000_000
  if (probAllCopiesIn(live, hi) < targetProb) return Infinity
  let lo = Math.max(...live.map(n => n.copies))
  let mid = hi
  while (lo < mid) {
    const m = Math.floor((lo + mid) / 2)
    if (probAllCopiesIn(live, m) >= targetProb) mid = m
    else lo = m + 1
  }
  return lo
}

/**
 * Cards spread over several boosters (a deck): how many packs of each booster
 * to open so that ALL needs are met with ≥ targetProb jointly, keeping the
 * total small. Each booster's log-probability is concave in its pack count,
 * so a greedy that always buys the packs with the best log-probability gain
 * per pack is close to optimal. Steps grow with the count (n/16) so huge
 * counts stay fast, then each booster is trimmed back to the fewest packs
 * that still keep the joint probability at the target.
 *
 * Returns packs per group, in input order (0 for an empty group), or
 * Infinity entries when a group can't be completed.
 */
export function packsAcrossBoosters(groups: readonly (readonly CopyNeed[])[], targetProb: number): number[] {
  const live = groups.map(g => g.filter(n => n.copies > 0))
  if (live.some(g => g.some(n => n.rate <= 0))) return live.map(g => (g.length ? Infinity : 0))
  const active = live.map((_, i) => i).filter(i => live[i].length > 0)
  const counts = live.map(() => 0)
  if (active.length === 0) return counts
  if (active.length === 1) {
    counts[active[0]] = packsToCollect(live[active[0]], targetProb)
    return counts
  }
  const logTarget = Math.log(targetProb)
  const logP = (i: number, n: number) => Math.log(probAllCopiesIn(live[i], n))
  const current = new Map<number, number>()
  for (const i of active) {
    // Lower bound: the joint target needs each booster alone to reach it.
    counts[i] = packsToCollect(live[i], targetProb)
    if (!isFinite(counts[i])) return live.map(g => (g.length ? Infinity : 0))
    current.set(i, logP(i, counts[i]))
  }
  // Each booster's next step and its gain, recomputed only when that booster moves.
  const step = (i: number) => Math.max(1, Math.floor(counts[i] / 16))
  const gainOf = (i: number) => {
    const s = step(i)
    const next = logP(i, counts[i] + s)
    const now = current.get(i)!
    // From log(0) any finite value is an infinite gain: open that booster first.
    const gain = now === -Infinity ? (next === -Infinity ? 0 : Infinity) : (next - now) / s
    return { gain, step: s, next }
  }
  const pending = new Map(active.map(i => [i, gainOf(i)]))
  let total = [...current.values()].reduce((s, v) => s + v, 0)
  for (let iter = 0; iter < 200_000 && total < logTarget; iter++) {
    let best = -1
    for (const i of active) if (best < 0 || pending.get(i)!.gain > pending.get(best)!.gain) best = i
    const move = pending.get(best)!
    if (move.gain <= 0) return live.map(g => (g.length ? Infinity : 0))
    total += move.next - current.get(best)!
    counts[best] += move.step
    current.set(best, move.next)
    pending.set(best, gainOf(best))
  }
  if (total < logTarget) return counts
  // The coarse steps overshoot: trim each booster back to the fewest packs
  // that still keep the joint probability at the target.
  for (const i of active) {
    const others = total - current.get(i)!
    let lo = packsToCollect(live[i], targetProb)
    let hi = counts[i]
    while (lo < hi) {
      const m = Math.floor((lo + hi) / 2)
      if (others + logP(i, m) >= logTarget) hi = m
      else lo = m + 1
    }
    counts[i] = hi
    current.set(i, logP(i, hi))
    total = others + current.get(i)!
  }
  return counts
}
