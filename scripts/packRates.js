// Pure helpers that turn upstream pullRates.json (plus the stopgap tables in
// scripts/estimatedPullRates.js) into the per-set, per-slot rarity tables the
// app shows on the home page. buildCardDb.js uses the same normalized tables
// for its per-card math, so the table and every card's odds come from one
// source and cannot drift apart.
//
// All rates stay in percent, exactly as upstream ships them.

/** Display/merge order of the pool keys a slot can contain. */
export const POOL_KEY_ORDER = ['C', 'CF', 'U', 'UF', 'R', 'RF', 'RR', 'AR', 'SR', 'IM', 'S', 'SSR', 'UR']

/**
 * Sub-pools that only exist so buildCardDb.js can divide by the right pool
 * size (B4b's ex-only 4th card). At rarity level they are part of their parent:
 * B4b card 3's "SR" tier is SRex 1.5% + SR 0.625% = 2.125%.
 */
export const SUB_POOL_PARENT = { SRex: 'SR' }

/**
 * Upstream numbers slots 1..n for most sets but 0..n-1 for some (B2a, B2b).
 * Return a copy keyed '1'..'n' so "slot 4" always means the 4th card.
 * Throws when the keys are not a contiguous run starting at 0 or 1.
 */
export function normalizeSlots(slots) {
  const keys = Object.keys(slots ?? {})
  const nums = keys.map(k => Number(k)).sort((a, b) => a - b)
  if (nums.some(n => !Number.isInteger(n))) {
    throw new Error(`packRates: non-numeric slot key in ${JSON.stringify(keys)}`)
  }
  if (nums.length === 0) return {}
  const offset = nums[0] === 0 ? 1 : nums[0] === 1 ? 0 : null
  if (offset === null || nums.some((n, i) => n !== nums[0] + i)) {
    throw new Error(`packRates: slot keys must be contiguous from 0 or 1, got ${JSON.stringify(keys)}`)
  }
  const out = {}
  for (const n of nums) out[String(n + offset)] = { ...slots[String(n)] }
  return out
}

/** Every pack type of every set with 1-based slot keys. Does not mutate the input. */
export function normalizePullRates(pullRates) {
  const out = {}
  for (const [set, packTypes] of Object.entries(pullRates)) {
    out[set] = {}
    for (const [packType, table] of Object.entries(packTypes)) {
      out[set][packType] = { ...table, slots: normalizeSlots(table.slots) }
    }
  }
  return out
}

/**
 * Upstream rates win; estimated tables only fill sets upstream lacks.
 * Returns normalized rates and the set codes that used an estimate.
 */
export function mergePullRates(upstream, estimated = {}) {
  const merged = { ...upstream }
  const estimatedSets = new Set()
  for (const [set, rates] of Object.entries(estimated)) {
    if (merged[set]) continue
    merged[set] = rates
    estimatedSets.add(set)
  }
  return { pullRates: normalizePullRates(merged), estimatedSets }
}

function round(n) {
  return Math.round(n * 10000) / 10000
}

/** A slot at rarity level: sub-pools folded into their parent, keys in POOL_KEY_ORDER. */
export function rarityLevelSlot(slot) {
  const sums = {}
  for (const [key, pct] of Object.entries(slot)) {
    const parent = SUB_POOL_PARENT[key] ?? key
    if (!POOL_KEY_ORDER.includes(parent)) throw new Error(`packRates: unknown pool key ${key}`)
    sums[parent] = (sums[parent] ?? 0) + pct
  }
  const out = {}
  for (const key of POOL_KEY_ORDER) if (key in sums) out[key] = round(sums[key])
  return out
}

/** Fixed order the app lists pack types in. Unknown types follow, in upstream order. */
const PACK_TYPE_ORDER = ['Regular Pack', 'Regular Pack +1', 'Rare Pack', 'Themed Rare Pack']

/**
 * Per-set rarity tables for the odds page, newest set first.
 *
 * @param pullRates   normalized rates (mergePullRates().pullRates)
 * @param setsData    upstream sets.json
 * @param options.estimatedSets  set codes whose rates are estimates
 * @param options.setCodes       only these sets (the ones that have cards); default all rated sets
 */
export function buildPackRates(pullRates, setsData, { estimatedSets = new Set(), setCodes } = {}) {
  const info = {}
  for (const series of Object.values(setsData)) {
    for (const set of series) info[set.code] = set
  }
  const wanted = setCodes ? new Set(setCodes) : null
  const sets = []
  for (const [code, packTypes] of Object.entries(pullRates)) {
    if (wanted && !wanted.has(code)) continue
    if (!packTypes['Regular Pack']) continue
    const names = [
      ...PACK_TYPE_ORDER.filter(n => n in packTypes),
      ...Object.keys(packTypes).filter(n => !PACK_TYPE_ORDER.includes(n)),
    ]
    sets.push({
      code,
      name: info[code]?.name?.en ?? code,
      releaseDate: info[code]?.releaseDate ?? null,
      estimated: estimatedSets.has(code),
      boosters: info[code]?.packs ?? [],
      packTypes: names.map(name => {
        const table = packTypes[name]
        const slots = Object.keys(table.slots)
          .sort((a, b) => Number(a) - Number(b))
          .map(k => rarityLevelSlot(table.slots[k]))
        return {
          name,
          appearanceRate: table.appearance_rate,
          cards: table.cards ?? slots.length,
          slots,
        }
      }),
    })
  }
  // Newest first; ties (and unknown dates) keep upstream order.
  const order = new Map(sets.map((s, i) => [s.code, i]))
  sets.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') || order.get(a.code) - order.get(b.code))
  return { defaultSet: defaultSetCode(sets), sets }
}

/** Standard booster shape: 5 cards, cards 1-3 plain Commons. Deluxe packs (A4b, B4b) are not. */
export function isStandardSet(set) {
  const regular = set.packTypes?.find(p => p.name === 'Regular Pack')
  if (!regular || regular.cards !== 5 || regular.slots.length !== 5) return false
  return regular.slots.slice(0, 3).every(slot => Object.keys(slot).join() === 'C')
}

/**
 * The set the odds table opens on: the newest set with published (not
 * estimated) rates and the standard 5-card layout. Estimated tables can still
 * change, and Deluxe packs are limited-time 4-card packs, so neither is the
 * first answer a visitor or crawler gets for "pack odds". Falls back to the
 * newest non-estimated set, then the newest set.
 */
export function defaultSetCode(sets) {
  return (sets.find(s => !s.estimated && isStandardSet(s)) ?? sets.find(s => !s.estimated) ?? sets[0])?.code ?? null
}
