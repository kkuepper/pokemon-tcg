import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import type { Card } from '../types/card'
import { relatedCards, speciesName, type RelatedGroup } from './relatedCards'

const cards = JSON.parse(readFileSync(new URL('../../public/cards.json', import.meta.url), 'utf8')) as Card[]
const byId = (id: string) => cards.find(c => c.id === id)!
const byName = (name: string) => cards.find(c => c.name === name)!
const names = (groups: RelatedGroup[]) => groups.map(g => g.name)
const ids = (groups: RelatedGroup[]) => groups.flatMap(g => g.cards.map(c => c.id))

function card(id: string, name: string, evolvesFrom?: string, pack = 'P'): Card {
  return { id, name, set: id.split('-')[0], pack, ...(evolvesFrom ? { evolvesFrom } : {}) } as Card
}

describe('speciesName', () => {
  it.each([
    ['Charizard', 'Charizard'],
    ['Charizard ex', 'Charizard'],
    ['Mega Charizard X ex', 'Charizard'],
    ['Alolan Raichu ex', 'Raichu'],
    ['Team Rocket’s Mr. Mime', 'Mr. Mime'],
    ['Origin Forme Palkia', 'Palkia'],
    ['Heat Rotom', 'Rotom'],
    ['Meganium', 'Meganium'],
    ['Porygon-Z', 'Porygon-Z'],
  ])('%s → %s', (name, species) => expect(speciesName(name)).toBe(species))
})

describe('relatedCards', () => {
  it('a middle stage lists what it evolves from first, then every card it evolves into', () => {
    const { evolutions } = relatedCards(byName('Charmeleon'), cards)
    expect(names(evolutions)[0]).toBe('Charmander')
    expect(names(evolutions).slice(1).sort()).toEqual(['Charizard', 'Charizard ex', 'Mega Charizard X ex', 'Mega Charizard Y ex'])
  })

  it('a final stage lists its line from the Basic up, and its other forms as versions', () => {
    const { versions, evolutions } = relatedCards(byName('Charizard ex'), cards)
    expect(names(evolutions)).toEqual(['Charmander', 'Charmeleon'])
    expect(names(versions)[0]).toBe('Charizard ex')
    expect(names(versions).slice(1).sort()).toEqual(['Charizard', 'Mega Charizard X ex', 'Mega Charizard Y ex'])
  })

  it('a Basic lists the whole line, one stage after the other', () => {
    const { evolutions } = relatedCards(byName('Charmander'), cards)
    expect(names(evolutions)[0]).toBe('Charmeleon')
    expect(names(evolutions)).toHaveLength(5)
  })

  it('goes by exact name: siblings and ex Basics are not in the evolution line', () => {
    expect(names(relatedCards(byName('Vaporeon'), cards).evolutions)).toEqual(['Eevee'])
    const pikachuEx = relatedCards(byName('Pikachu ex'), cards)
    expect(pikachuEx.evolutions).toEqual([])
    expect(names(pikachuEx.versions)).toContain('Pikachu')
  })

  it('a Trainer lists only its other printings', () => {
    const { versions, evolutions } = relatedCards(byName('Misty'), cards)
    expect(names(versions)).toEqual(['Misty'])
    expect(evolutions).toEqual([])
  })

  it('never lists the card itself, or a card twice', () => {
    // Eevee has the longest list; the rest is a spread over every set.
    const names = [...new Set(cards.map(c => c.name))].filter((_, i) => i % 25 === 0)
    for (const name of ['Eevee', ...names]) {
      const selected = byName(name)
      const { versions, evolutions } = relatedCards(selected, cards)
      const all = [...ids(versions), ...ids(evolutions)]
      expect(all).not.toContain(selected.id)
      expect(new Set(all).size).toBe(all.length)
    }
  })

  it('lists the newest set first, by number within a set', () => {
    const list = [card('A1-002', 'Pikachu'), card('A1-005', 'Pikachu'), card('B1-001', 'Pikachu'), card('B1-009', 'Pikachu')]
    expect(ids(relatedCards(list[0], list).versions)).toEqual(['B1-001', 'B1-009', 'A1-005'])
  })

  it('merges the entries of a card that is in several packs', () => {
    const list = [card('A1-001', 'Eevee'), card('A1-002', 'Jolteon', 'Eevee', 'P1'), card('A1-002', 'Jolteon', 'Eevee', 'P2')]
    expect(ids(relatedCards(list[0], list).evolutions)).toEqual(['A1-002'])
  })

  it('survives a loop in the data, and an empty card list', () => {
    const list = [card('A1-001', 'A', 'B'), card('A1-002', 'B', 'A')]
    expect(ids(relatedCards(list[0], list).evolutions)).toEqual(['A1-002'])
    expect(relatedCards(byId('A1-035'), [])).toEqual({ versions: [], evolutions: [] })
  })
})
