import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { resolveEvolvesFrom } from './evolutions.js'

const extra = [
  { name: 'Charmander' },
  { name: 'Charmeleon', evolvesFrom: 'Charmander' },
  { name: 'Charizard', evolvesFrom: 'Charmeleon' },
  { name: 'Piplup' },
  { name: 'Hakamo-o' },
  { name: 'Galarian Zigzagoon' },
  { name: 'Galarian Linoone', evolvesFrom: 'GalarianZigzagoon' },
]
const resolve = (names, fallback) => resolveEvolvesFrom(names, extra, fallback)

describe('resolveEvolvesFrom', () => {
  it('uses upstream by name and leaves Basics out', () => {
    const { evolvesFrom, unknown } = resolve(['Charmander', 'Charmeleon', 'Charizard'])
    expect([...evolvesFrom]).toEqual([['Charmeleon', 'Charmander'], ['Charizard', 'Charmeleon']])
    expect(unknown).toEqual([])
  })

  it('gives a new ex or Mega the plain card\'s pre-evolution', () => {
    const { evolvesFrom, unknown } = resolve(['Charizard ex', 'Mega Charizard X ex', 'Piplup ex'])
    expect(Object.fromEntries(evolvesFrom)).toEqual({ 'Charizard ex': 'Charmeleon', 'Mega Charizard X ex': 'Charmeleon' })
    expect(unknown).toEqual([])
  })

  it('repairs a parent name with a missing space', () => {
    expect(resolve(['Galarian Linoone']).evolvesFrom.get('Galarian Linoone')).toBe('Galarian Zigzagoon')
  })

  it('falls back to the manual list, but upstream wins', () => {
    const { evolvesFrom } = resolve(['Hakamo-o', 'Drakloak', 'Charizard'], {
      'Hakamo-o': 'Jangmo-o', Drakloak: 'Dreepy', Charizard: 'Wrong',
    })
    expect(Object.fromEntries(evolvesFrom)).toEqual({ 'Hakamo-o': 'Jangmo-o', Drakloak: 'Dreepy', Charizard: 'Charmeleon' })
  })

  it('reports names upstream has no data for', () => {
    expect(resolve(['Dreepy', 'Charmander', 'Dreepy'], {}).unknown).toEqual(['Dreepy'])
  })
})

describe('public/cards.json', () => {
  const cards = JSON.parse(readFileSync(new URL('../public/cards.json', import.meta.url), 'utf8'))
  const from = new Map(cards.map(c => [c.name, c.evolvesFrom]))

  it('every pre-evolution is itself a card', () => {
    const missing = [...from].filter(([, parent]) => parent && !from.has(parent))
    expect(missing).toEqual([])
  })

  it('has the lines upstream lacks', () => {
    expect(from.get('Kommo-o')).toBe('Hakamo-o')
    expect(from.get('Dragapult')).toBe('Drakloak')
    expect(from.get('Mega Delphox ex')).toBe('Braixen')
    expect(from.get('Galarian Obstagoon')).toBe('Galarian Linoone')
  })
})
