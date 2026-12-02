// Turns one set's pack rates (src/data/packRates.json) into the rows and
// columns PackRatesTable.vue renders. Pure, so the table that crawlers get in
// the prerendered HTML and the one visitors see come from the same code.
import type { CardRarity } from '../types/card'
import type { PackType, PoolKey, SetPackRates } from '../types/packRates'

export const POOL_KEY_ORDER: PoolKey[] = ['C', 'CF', 'U', 'UF', 'R', 'RF', 'RR', 'AR', 'SR', 'IM', 'S', 'SSR', 'UR']

export const PACK_TYPE_LABELS: Record<string, string> = {
  'Regular Pack': 'Regular pack',
  'Regular Pack +1': 'Regular Pack +1',
  'Rare Pack': 'Rare pack (god pack)',
  'Themed Rare Pack': 'Themed rare pack',
}

export interface RateColumn {
  /** "Cards 1–3", "Card 4" … */
  label: string
  /** Pack the column belongs to when it's not the regular pack. */
  note?: string
}

export interface RateRow {
  key: PoolKey
  /** Rarity the badge shows (foil pools show their base rarity). */
  rarity: CardRarity
  /** Readable rarity name: "Super Rare / Special Art Rare", "Common (foil)". */
  label: string
  /** Percent per column, null when the rarity can't appear there. */
  cells: Array<number | null>
}

export interface RateTable {
  columns: RateColumn[]
  rows: RateRow[]
}

export interface SetRateTables {
  /** Regular pack slots, plus the extra card(s) of Regular Pack +1 if the set has one. */
  regular: RateTable
  /** Rare (god) pack and themed rare pack slots; null if the set has neither. */
  rare: RateTable | null
  /** Pack types with appearance rates, regular first. */
  packTypes: Array<{ name: string; label: string; appearanceRate: number; cards: number }>
  /** Short facts about what's unusual in this set, from the data. */
  notes: string[]
}

const BASE_RARITY: Record<PoolKey, CardRarity> = {
  C: 'C', CF: 'C', U: 'U', UF: 'U', R: 'R', RF: 'R', RR: 'RR', AR: 'AR', SR: 'SR', IM: 'IM', S: 'S', SSR: 'SSR', UR: 'UR',
}

/** Rarity names for the table rows. Same words as RARITY_LABELS in types/card.ts. */
export const POOL_LABELS: Record<PoolKey, string> = {
  C: 'Common',
  CF: 'Common (foil)',
  U: 'Uncommon',
  UF: 'Uncommon (foil)',
  R: 'Rare',
  RF: 'Rare (foil)',
  RR: 'Double Rare',
  AR: 'Art Rare',
  SR: 'Super Rare / Special Art Rare',
  IM: 'Immersive',
  S: 'Shiny',
  SSR: 'Shiny Super Rare',
  UR: 'Crown Rare',
}

/** "0.04%", "89.999%", "100%" — upstream precision, no float noise. */
export function formatRate(pct: number): string {
  return `${Number(pct.toFixed(3))}%`
}

/** Standard booster: 5 cards, cards 1-3 plain Commons (same rule as scripts/packRates.js isStandardSet). */
export function isStandardSet(set: SetPackRates): boolean {
  const regular = set.packTypes.find(p => p.name === 'Regular Pack')
  if (!regular || regular.cards !== 5 || regular.slots.length !== 5) return false
  return regular.slots.slice(0, 3).every(slot => Object.keys(slot).join() === 'C')
}

/** "1 in 2,000" for an appearance rate in percent. */
export function oneIn(pct: number): string {
  return `1 in ${Math.round(100 / pct).toLocaleString('en-US')}`
}

type Slot = Partial<Record<PoolKey, number>>

function sameSlot(a: Slot | undefined, b: Slot | undefined): boolean {
  if (!a || !b) return false
  const ka = Object.keys(a) as PoolKey[]
  return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k])
}

function cardsLabel(from: number, to: number): string {
  return from === to ? `Card ${from}` : `Cards ${from}–${to}`
}

/** Consecutive identical slots become one column: [{C},{C},{C},x,y] → Cards 1–3, Card 4, Card 5. */
export function groupSlots(slots: Slot[], firstCard = 1): Array<{ from: number; to: number; slot: Slot }> {
  const groups: Array<{ from: number; to: number; slot: Slot }> = []
  slots.forEach((slot, i) => {
    const last = groups[groups.length - 1]
    if (last && sameSlot(last.slot, slot)) last.to = firstCard + i
    else groups.push({ from: firstCard + i, to: firstCard + i, slot })
  })
  return groups
}

function tableFrom(columns: Array<RateColumn & { slot: Slot }>): RateTable {
  const present = new Set<PoolKey>()
  for (const c of columns) for (const k of Object.keys(c.slot) as PoolKey[]) present.add(k)
  return {
    columns: columns.map(({ label, note }) => (note ? { label, note } : { label })),
    rows: POOL_KEY_ORDER.filter(k => present.has(k)).map(key => ({
      key,
      rarity: BASE_RARITY[key],
      label: POOL_LABELS[key],
      cells: columns.map(c => c.slot[key] ?? null),
    })),
  }
}

export function buildSetRateTables(set: SetPackRates): SetRateTables {
  const byName = (name: string): PackType | undefined => set.packTypes.find(p => p.name === name)
  const regular = byName('Regular Pack')
  if (!regular) throw new Error(`No Regular Pack for ${set.code}`)
  const plus1 = byName('Regular Pack +1')

  const regularColumns: Array<RateColumn & { slot: Slot }> = groupSlots(regular.slots).map(g => ({
    label: cardsLabel(g.from, g.to),
    slot: g.slot,
  }))
  // The +1 pack repeats the regular slots and adds one more card. Show only
  // what differs: the extra card, or any slot whose table isn't the regular one.
  if (plus1) {
    plus1.slots.forEach((slot, i) => {
      if (i < regular.slots.length && sameSlot(slot, regular.slots[i])) return
      regularColumns.push({ label: `Card ${i + 1}`, note: '+1 pack', slot })
    })
  }

  const rareColumns: Array<RateColumn & { slot: Slot }> = []
  for (const name of ['Rare Pack', 'Themed Rare Pack']) {
    const pack = byName(name)
    if (!pack) continue
    for (const g of groupSlots(pack.slots)) {
      rareColumns.push({ label: cardsLabel(g.from, g.to), note: PACK_TYPE_LABELS[name], slot: g.slot })
    }
  }

  const notes: string[] = []
  if (set.estimated) {
    notes.push(
      `Estimated: official ${set.name} pull rates aren't in the upstream data yet. These come from the in-game Offering Rates and will be replaced when the real rates ship.`,
    )
  }
  if (regular.cards !== 5) {
    notes.push(`${set.name} packs have ${regular.cards} cards, not 5, so the slot layout differs from standard sets.`)
  }
  if (regular.slots.some(s => 'CF' in s || 'UF' in s || 'RF' in s)) {
    notes.push('Foil Common, Uncommon and Rare cards are their own pools in this set.')
  }
  if (plus1) {
    notes.push(
      `${formatRate(plus1.appearanceRate)} of packs are a Regular Pack +1 with ${plus1.cards} cards: the regular cards plus the extra card marked "+1 pack".`,
    )
  }
  const themed = byName('Themed Rare Pack')
  if (themed) {
    notes.push(`${set.name} also has a themed rare pack (${formatRate(themed.appearanceRate)} of packs).`)
  }

  return {
    regular: tableFrom(regularColumns),
    rare: rareColumns.length ? tableFrom(rareColumns) : null,
    packTypes: set.packTypes.map(p => ({
      name: p.name,
      label: PACK_TYPE_LABELS[p.name] ?? p.name,
      appearanceRate: p.appearanceRate,
      cards: p.cards,
    })),
    notes,
  }
}
