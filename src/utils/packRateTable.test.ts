import { describe, expect, it } from 'vitest'
import { buildSetRateTables, formatRate, groupSlots, oneIn, POOL_LABELS } from './packRateTable'
import { PACK_RATES } from './oddsData'
import { RARITY_LABELS } from '../types/card'
import type { SetPackRates } from '../types/packRates'

const set = (code: string): SetPackRates => {
  const s = PACK_RATES.sets.find(x => x.code === code)
  if (!s) throw new Error(`missing ${code}`)
  return s
}

describe('formatRate / oneIn', () => {
  it('keeps upstream precision without float noise', () => {
    expect(formatRate(0.04)).toBe('0.04%')
    expect(formatRate(89.999)).toBe('89.999%')
    expect(formatRate(100)).toBe('100%')
    expect(formatRate(1.5 + 0.625)).toBe('2.125%')
    expect(oneIn(0.05)).toBe('1 in 2,000')
  })
})

describe('groupSlots', () => {
  it('merges consecutive identical slots', () => {
    const g = groupSlots([{ C: 100 }, { C: 100 }, { C: 100 }, { U: 90 }, { U: 60 }])
    expect(g.map(x => [x.from, x.to])).toEqual([[1, 3], [4, 4], [5, 5]])
  })
})

describe('labels', () => {
  it('row names use the app rarity labels', () => {
    for (const key of ['C', 'U', 'R', 'RR', 'AR', 'IM', 'UR', 'S', 'SSR'] as const) {
      expect(POOL_LABELS[key]).toBe(RARITY_LABELS[key])
    }
    expect(POOL_LABELS.SR).toBe(`${RARITY_LABELS.SR} / ${RARITY_LABELS.SAR}`)
  })
})

describe('buildSetRateTables', () => {
  it('A1: Cards 1–3 / Card 4 / Card 5 and a 5-card rare pack', () => {
    const t = buildSetRateTables(set('A1'))
    expect(t.regular.columns.map(c => c.label)).toEqual(['Cards 1–3', 'Card 4', 'Card 5'])
    expect(t.regular.rows.map(r => r.key)).toEqual(['C', 'U', 'R', 'RR', 'AR', 'SR', 'IM', 'UR'])
    const ur = t.regular.rows.find(r => r.key === 'UR')!
    expect(ur.cells).toEqual([null, 0.04, 0.16])
    expect(t.rare!.columns).toEqual([{ label: 'Cards 1–5', note: 'Rare pack (god pack)' }])
    expect(t.packTypes.map(p => [p.label, p.appearanceRate])).toEqual([['Regular pack', 99.95], ['Rare pack (god pack)', 0.05]])
    expect(t.notes).toEqual([])
  })

  it('B2a (0-based upstream): +1 pack adds a Card 6 column with the shiny rates', () => {
    const t = buildSetRateTables(set('B2a'))
    expect(t.regular.columns).toEqual([
      { label: 'Cards 1–3' }, { label: 'Card 4' }, { label: 'Card 5' }, { label: 'Card 6', note: '+1 pack' },
    ])
    const row = (k: string) => t.regular.rows.find(r => r.key === k)!.cells
    expect(row('U')).toEqual([null, 89.999, 59.998, null])
    expect(row('S')).toEqual([null, null, null, 68.18])
    expect(row('SSR')).toEqual([null, null, null, 31.82])
    expect(t.notes.some(n => n.includes('5.238% of packs are a Regular Pack +1 with 6 cards'))).toBe(true)
  })

  it('B2b: themed rare pack becomes its own rare-table column', () => {
    const t = buildSetRateTables(set('B2b'))
    expect(t.rare!.columns.map(c => c.note)).toEqual(['Rare pack (god pack)', 'Themed rare pack'])
    expect(t.rare!.rows.find(r => r.key === 'SSR')!.cells).toEqual([null, 100])
    expect(t.notes.some(n => n.includes('themed rare pack (0.005% of packs)'))).toBe(true)
  })

  it('A4b Deluxe: per-card columns, foil rows, 4-card note', () => {
    const t = buildSetRateTables(set('A4b'))
    expect(t.regular.columns.map(c => c.label)).toEqual(['Card 1', 'Card 2', 'Card 3', 'Card 4'])
    expect(t.regular.rows.map(r => r.key)).toEqual(['C', 'CF', 'U', 'UF', 'R', 'RF', 'RR', 'AR', 'SR', 'IM', 'SSR', 'UR'])
    expect(t.regular.rows.find(r => r.key === 'CF')).toMatchObject({ rarity: 'C', label: 'Common (foil)' })
    expect(t.notes.some(n => n.includes('have 4 cards'))).toBe(true)
    expect(t.notes.some(n => n.includes('Foil'))).toBe(true)
  })

  it('B4b (estimated): flagged, rare pack card 4 differs from cards 1–3, +1 pack adds Card 5', () => {
    const t = buildSetRateTables(set('B4b'))
    expect(t.notes[0]).toMatch(/^Estimated/)
    expect(t.rare!.columns.map(c => c.label)).toEqual(['Cards 1–3', 'Card 4'])
    expect(t.regular.columns[t.regular.columns.length - 1]).toEqual({ label: 'Card 5', note: '+1 pack' })
  })

  it('every set builds', () => {
    for (const s of PACK_RATES.sets) expect(() => buildSetRateTables(s)).not.toThrow()
    expect(PACK_RATES.sets.find(s => s.code === PACK_RATES.defaultSet)?.estimated).toBe(false)
  })
})
