import { describe, expect, it } from 'vitest'
import { retiredDeckSlugs, retiredNote } from './retiredDecks'
import { retiredParam } from './deckMatch.js'

describe('retiredDeckSlugs', () => {
  it('reads the deck slugs of retired.json and ignores anything else', () => {
    expect(retiredDeckSlugs({ decks: [{ slug: 'ho-oh-ex-charizard', since: null }, { slug: 5 }, null, 'x'], cards: [] })).toEqual(new Set(['ho-oh-ex-charizard']))
    for (const bad of [null, undefined, 'text', [], { decks: 'all' }, { cards: [] }]) expect(retiredDeckSlugs(bad).size).toBe(0)
  })
})

describe('retiredNote', () => {
  const list = new Set(['ho-oh-ex-charizard', 'mega-charizard-y-ex'])

  it('says "retired", with a readable name, only for slugs in the retired list', () => {
    expect(retiredNote('ho-oh-ex-charizard', list)).toEqual({ kind: 'retired', name: 'Ho-Oh ex Charizard' })
    expect(retiredNote('mega-charizard-y-ex', list)).toEqual({ kind: 'retired', name: 'Mega Charizard Y ex' })
    expect(retiredNote('made-up-deck', list)).toEqual({ kind: 'unknown' })
    // List not loadable: nothing is claimed to have retired.
    expect(retiredNote('ho-oh-ex-charizard', new Set())).toEqual({ kind: 'unknown' })
  })

  it('shows nothing until there is a slug and the list has loaded', () => {
    expect(retiredNote(null, list)).toBeNull()
    expect(retiredNote('ho-oh-ex-charizard', null)).toBeNull()
  })

  it('hostile ?retired values never reach the note', () => {
    for (const bad of ['<img src=x onerror=alert(1)>', 'javascript:alert(1)', '%3Cscript%3E', 'Ho-Oh', 'a'.repeat(101)]) {
      expect(retiredNote(retiredParam(bad), new Set([bad]))).toBeNull()
    }
  })
})
