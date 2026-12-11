import { afterEach, describe, expect, it, vi } from 'vitest'
import { isKeptLive, parseRetiredList, RETIRED_LIST_UNAVAILABLE, retiredDeckSlugs, retiredNote } from './retiredDecks'
import { retiredParam } from './deckMatch.js'

describe('retiredDeckSlugs', () => {
  it('reads the deck slugs of retired.json and ignores anything else', () => {
    expect(retiredDeckSlugs({ decks: [{ slug: 'ho-oh-ex-charizard', since: null }, { slug: 5 }, null, 'x'], cards: [] })).toEqual(new Set(['ho-oh-ex-charizard']))
    expect(retiredDeckSlugs({ decks: [] })).toEqual(new Set())
    // Not a retired.json at all (error page, wrong shape): unknown, not "empty".
    for (const bad of [null, undefined, 'text', [], { decks: 'all' }, { cards: [] }]) expect(retiredDeckSlugs(bad)).toBeNull()
  })
})

describe('parseRetiredList', () => {
  it('reads the deck slugs and the live list; a missing or odd live list is empty', () => {
    expect(parseRetiredList({ decks: [{ slug: 'a' }], live: ['b', 3, null] })).toEqual({ retired: new Set(['a']), live: new Set(['b']) })
    expect(parseRetiredList({ decks: [] })).toEqual({ retired: new Set(), live: new Set() })
    expect(parseRetiredList({ decks: [], live: 'b' })).toEqual({ retired: new Set(), live: new Set() })
    expect(parseRetiredList({ live: ['b'] })).toBeNull()
  })
})

describe('retiredNote', () => {
  const list = { retired: new Set(['ho-oh-ex-charizard', 'mega-charizard-y-ex']), live: new Set(['pikachu-ex-pawmot', 'mega-charizard-y-ex']) }

  it('says "retired", with a readable name, only for slugs in the retired list', () => {
    expect(retiredNote('ho-oh-ex-charizard', list)).toEqual({ kind: 'retired', name: 'Ho-Oh ex Charizard' })
    expect(retiredNote('mega-charizard-y-ex', list)).toEqual({ kind: 'retired', name: 'Mega Charizard Y ex' })
    expect(retiredNote('made-up-deck', list)).toEqual({ kind: 'unknown' })
    // An empty list loaded fine: nothing has retired.
    expect(retiredNote('ho-oh-ex-charizard', { retired: new Set(), live: new Set() })).toEqual({ kind: 'unknown' })
  })

  it('a deck kept live without a page (in live, not retired) gets the neutral note; retired wins over live', () => {
    expect(retiredNote('pikachu-ex-pawmot', list)).toEqual({ kind: 'unavailable' })
    expect(isKeptLive('pikachu-ex-pawmot', list)).toBe(true)
    expect(isKeptLive('mega-charizard-y-ex', list)).toBe(false)
    expect(isKeptLive('made-up-deck', list)).toBe(false)
    expect(isKeptLive('pikachu-ex-pawmot', RETIRED_LIST_UNAVAILABLE)).toBe(false)
    expect(isKeptLive('pikachu-ex-pawmot', null)).toBe(false)
  })

  it('a list that could not be loaded gives the neutral note, never "retired" or "couldn\'t find"', () => {
    expect(retiredNote('ho-oh-ex-charizard', RETIRED_LIST_UNAVAILABLE)).toEqual({ kind: 'unavailable' })
    expect(retiredNote('made-up-deck', RETIRED_LIST_UNAVAILABLE)).toEqual({ kind: 'unavailable' })
    expect(retiredNote(null, RETIRED_LIST_UNAVAILABLE)).toBeNull()
  })

  it('shows nothing until there is a slug and the list has loaded', () => {
    expect(retiredNote(null, list)).toBeNull()
    expect(retiredNote('ho-oh-ex-charizard', null)).toBeNull()
  })

  it('hostile ?retired values never reach the note', () => {
    for (const bad of ['<img src=x onerror=alert(1)>', 'javascript:alert(1)', '%3Cscript%3E', 'Ho-Oh', 'a'.repeat(101)]) {
      expect(retiredNote(retiredParam(bad), { retired: new Set([bad]), live: new Set([bad]) })).toBeNull()
      expect(retiredNote(retiredParam(bad), RETIRED_LIST_UNAVAILABLE)).toBeNull()
    }
  })
})

describe('loadRetiredDeckSlugs', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })
  /** A fresh module (the loader fetches once per page) with `fetch` answering `answer`. */
  async function load(answer: () => Promise<Response>) {
    vi.resetModules()
    vi.stubGlobal('fetch', vi.fn(answer))
    return (await import('./retiredDecks')).loadRetiredList()
  }

  it('the deck slugs and live list of a good retired.json', async () => {
    expect(await load(async () => new Response(JSON.stringify({ decks: [{ slug: 'ho-oh-ex-charizard' }], live: ['pikachu-ex-pawmot'] })))).toEqual({
      retired: new Set(['ho-oh-ex-charizard']),
      live: new Set(['pikachu-ex-pawmot']),
    })
  })

  it('HTTP errors, network errors, bad JSON and a wrong shape are "unavailable", not an empty list', async () => {
    for (const answer of [
      async () => new Response('error', { status: 500 }),
      async () => new Response('not found', { status: 404 }),
      async () => Promise.reject(new TypeError('Failed to fetch')),
      async () => new Response('{ nope'),
      async () => new Response('{"cards":[]}'),
    ]) {
      expect(await load(answer)).toBe(RETIRED_LIST_UNAVAILABLE)
    }
  })
})
