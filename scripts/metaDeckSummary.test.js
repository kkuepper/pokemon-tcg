import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { buildMetaDeckSummary } from './metaDeckSummary.js'

const cards = [
  { id: 'B1-073', name: 'Greninja ex', set: 'B1' },
  { id: 'B1-073', name: 'Greninja ex', set: 'B1', pack: 'other' },
]
const payload = {
  game: 'POCKET', fetchedAt: '2026-10-31T00:23:37.240Z', tournamentCount: 19, sampleWindowDays: 7,
  totalDeckEntries: 1222, docs: 'https://docs', error: undefined,
  decks: [{
    id: 'g', name: 'Greninja ex Suicune ex', icons: ['greninja'], winRate: 0.62, playShare: 0.0057, games: 45,
    deckEntries: 7, consistencyScore: 80, brickRiskScore: 10, consistencySample: 7, meetsSampleGate: true,
    wins: 28, losses: 17, ties: 0, matchups: { hasData: true, favorable: [], unfavorable: [] },
    otherCards: [{ name: 'Frogadier', category: 'pokemon', listRate: 1, avgCount: 2 }],
    highlightCards: [
      { name: 'Greninja ex', cardId: 'B1-073', imageSet: 'B1', imageNum: 73 },
      { name: 'Promo Pika', cardId: 'P-A-001', imageSet: 'P-A', imageNum: 1 },
      { name: 'No image' },
      { name: 'Fourth', cardId: 'B1-073' },
    ],
  }],
}

describe('buildMetaDeckSummary', () => {
  const summary = buildMetaDeckSummary(payload, cards)

  it('keeps the list fields and drops the expanded-view data', () => {
    expect(summary).toMatchObject({ game: 'POCKET', tournamentCount: 19, sampleWindowDays: 7, totalDeckEntries: 1222 })
    expect('docs' in summary).toBe(false)
    const [deck] = summary.decks
    expect(deck).toMatchObject({ id: 'g', name: 'Greninja ex Suicune ex', winRate: 0.62, playShare: 0.0057, games: 45, meetsSampleGate: true })
    for (const key of ['otherCards', 'matchups', 'icons', 'wins']) expect(key in deck).toBe(false)
  })

  it('links key cards that have an odds page, at most three', () => {
    expect(summary.decks[0].highlightCards).toEqual([
      { name: 'Greninja ex', imageSet: 'B1', imageNum: 73, path: '/greninja-ex-b1-073' },
      { name: 'Promo Pika', imageSet: 'P-A', imageNum: 1 },
      { name: 'No image' },
    ])
  })

  it('the committed summary matches public/meta-decks.json and cards.json', () => {
    const full = JSON.parse(readFileSync(new URL('../public/meta-decks.json', import.meta.url), 'utf8'))
    const realCards = JSON.parse(readFileSync(new URL('../public/cards.json', import.meta.url), 'utf8'))
    const committed = JSON.parse(readFileSync(new URL('../public/meta-decks-summary.json', import.meta.url), 'utf8'))
    expect(committed).toEqual(buildMetaDeckSummary(full, realCards))
  })
})
