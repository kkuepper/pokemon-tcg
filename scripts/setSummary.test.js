import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { buildSetSummary } from './setSummary.js'

describe('buildSetSummary', () => {
  it('counts unique cards per set in pack-rate (newest first) order, mission rewards included', () => {
    const cards = [
      { id: 'A1-001', set: 'A1', setName: 'Genetic Apex' },
      { id: 'A1-001', set: 'A1', setName: 'Genetic Apex', pack: 'other' },
      { id: 'A1-002', set: 'A1', setName: 'Genetic Apex', obtainable: 'mission' },
      { id: 'B1-001', set: 'B1', setName: 'Mega Rising' },
    ]
    const packRates = { sets: [{ code: 'B1', name: 'Mega Rising', releaseDate: '2025-10-30' }, { code: 'A1', name: 'Genetic Apex', releaseDate: '2024-10-30' }, { code: 'Z9', name: 'No cards' }] }
    expect(buildSetSummary(cards, packRates)).toEqual([
      { code: 'B1', name: 'Mega Rising', releaseDate: '2025-10-30', cards: 1, missionRewards: 0 },
      { code: 'A1', name: 'Genetic Apex', releaseDate: '2024-10-30', cards: 2, missionRewards: 1 },
    ])
  })

  it('the generated file covers every set in cards.json', () => {
    const summary = JSON.parse(readFileSync(new URL('../src/data/setSummary.json', import.meta.url), 'utf8'))
    const cards = JSON.parse(readFileSync(new URL('../public/cards.json', import.meta.url), 'utf8'))
    expect(summary.map((s) => s.code).sort()).toEqual([...new Set(cards.map((c) => c.set))].sort())
    expect(summary.reduce((n, s) => n + s.cards, 0)).toBe(new Set(cards.map((c) => c.id)).size)
  })
})
