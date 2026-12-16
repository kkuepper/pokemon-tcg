import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { buildHomeLinks, KNOWN_TRAFFIC_IDS } from './homeLinks.js'

function card(id, name, rarity, extra = {}) {
  return { id, name, rarity, set: id.split('-')[0], setName: `Set ${id.split('-')[0]}`, pack: 'P', perPackRate: 0.01, ...extra }
}

const packRates = { sets: [{ code: 'B9', name: 'Newest' }, { code: 'A1', name: 'Genetic Apex' }] }

describe('buildHomeLinks', () => {
  const cards = [
    card('A1-035', 'Charizard', 'R'),
    card('A1-036', 'Charizard ex', 'RR'),
    card('A1-036', 'Charizard ex', 'RR', { pack: 'Other' }), // second pack entry
    card('A1-004', 'Venusaur ex', 'RR'),
    card('A1-253', 'Charizard ex', 'SAR'),
    card('B9-001', 'Alpha ex', 'RR'),
    card('B9-002', 'Beta ex', 'RR'),
    card('B9-010', 'Beta ex', 'SR'),
    card('B9-011', 'Alpha ex', 'IM'),
    card('B9-012', 'Gamma', 'AR'),
    card('B9-013', 'Mission ex', 'UR', { obtainable: 'mission', perPackRate: 0 }),
  ]
  const links = buildHomeLinks(cards, packRates)

  it('starts with known-traffic cards, then the rarest ex and an Art Rare per newest set', () => {
    expect(KNOWN_TRAFFIC_IDS).toContain('A1-035')
    expect(links.popular.map(l => l.id)).toEqual(['A1-035', 'B9-011', 'B9-010', 'B9-012', 'A1-253'])
    expect(links.popular[0]).toEqual({ id: 'A1-035', name: 'Charizard', path: '/charizard-a1-035', rarity: 'R', setName: 'Set A1' })
  })

  it('never links mission rewards', () => {
    const all = [...links.popular, ...links.sets.flatMap(s => s.cards)]
    expect(all.some(l => l.id === 'B9-013')).toBe(false)
  })

  it('per set: headliner ex (with a chase printing) first, no duplicates', () => {
    expect(links.sets.map(s => s.code)).toEqual(['B9', 'A1'])
    expect(links.sets[0].cards.map(l => l.id)).toEqual(['B9-001', 'B9-002'])
    expect(links.sets[1].cards.map(l => l.id)).toEqual(['A1-036', 'A1-004'])
  })

  it('is deterministic', () => {
    expect(buildHomeLinks(cards, packRates)).toEqual(links)
  })

  it('the generated file stays in a tasteful range and points at real card pages', () => {
    const generated = JSON.parse(readFileSync(resolve('src/data/homeLinks.json'), 'utf8'))
    const cardsJson = JSON.parse(readFileSync(resolve('public/cards.json'), 'utf8'))
    const ids = new Set(cardsJson.map(c => c.id))
    const all = [...generated.popular, ...generated.sets.flatMap(s => s.cards)]
    expect(all.length).toBeGreaterThanOrEqual(30)
    // Popular links stay capped at the four newest sets. Each set adds at most
    // two per-set links, so one new set raises this by 2. C2 took the list
    // from 59 to 61; 62 keeps the previous one-link spare.
    expect(all.length).toBeLessThanOrEqual(62)
    expect(new Set(all.map(l => l.id)).size).toBe(all.length)
    for (const l of all) {
      expect(ids.has(l.id)).toBe(true)
      expect(l.path).toMatch(/^\/[a-z0-9-]+$/)
    }
    expect(generated.popular[0].path).toBe('/charizard-a1-035')
  })
})
