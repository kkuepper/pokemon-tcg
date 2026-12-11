import { describe, expect, it } from 'vitest'
import { bestDeckMatch, DECK_MATCH_OVERRIDES, deckRedirectTarget, displayNameForSlug, MULTI_TOKEN_SPECIES, parseDeckPokemon, retiredParam, withSearch } from './deckMatch.js'

// The live deck list on 2026-12-07 (deck-pages/index.json: slug and games).
const LIVE = [
  ['mega-mewtwo-x-ex-mega-diancie-ex', 34], ['mega-lucario-ex-greninja', 72], ['mega-diancie-ex-carbink', 69],
  ['mega-lucario-ex-lucario', 251], ['hydreigon-mega-absol-ex', 146], ['miraidon-ex-magnezone', 32],
  ['magnezone-miraidon-ex', 336], ['dedenne-ex-indeedee-ex', 316], ['mega-altaria-ex-greninja', 181],
  ['vespiquen-ex-shuckle-ex', 158], ['mega-altaria-ex-espeon', 405], ['hoopa-ex-mega-absol-ex', 422],
  ['umbreon-greninja', 64], ['mega-charizard-y-ex-entei-ex', 511], ['suicune-ex-baxcalibur', 408],
  ['mega-sceptile-ex-greninja', 26], ['entei-ex-charizard', 247], ['hoopa-ex-mega-sableye-ex', 103],
  ['pikachu-ex-pawmot', 30], ['dragonair-mega-rayquaza-ex', 69], ['mega-sharpedo-ex-chien-pao-ex', 61],
  ['chien-pao-ex-baxcalibur', 32], ['mega-rayquaza-ex-dragonair', 35], ['mega-mewtwo-x-ex-mew-ex', 43],
  ['umbreon-hydreigon', 64], ['hydreigon-mega-sableye-ex', 53], ['umbreon-ex-umbreon', 51],
  ['mega-greninja-ex-greninja-ex', 34], ['melmetal-mega-skarmory-ex', 30],
].map(([slug, games]) => ({ slug, games }))
const LIVE_SLUGS = new Set(LIVE.map((d) => d.slug))

describe('parseDeckPokemon', () => {
  it('reads species with their Mega / ex form and drops the X / Y of Mega forms', () => {
    expect(parseDeckPokemon('mega-charizard-y-ex-entei-ex')).toEqual([
      { species: 'charizard', mega: true, ex: true },
      { species: 'entei', mega: false, ex: true },
    ])
    expect(parseDeckPokemon('Mega Mewtwo X ex Mega Diancie ex').map((p) => p.species)).toEqual(['mewtwo', 'diancie'])
  })

  it('keeps hyphenated and regional species whole', () => {
    expect(parseDeckPokemon('mega-sharpedo-ex-chien-pao-ex').map((p) => p.species)).toEqual(['sharpedo', 'chien-pao'])
    expect(parseDeckPokemon('ho-oh-ex-charizard').map((p) => p.species)).toEqual(['ho-oh', 'charizard'])
    expect(parseDeckPokemon('alolan-raichu-ex-raichu').map((p) => p.species)).toEqual(['alolan-raichu', 'raichu'])
    expect(parseDeckPokemon("Farfetch'd").map((p) => p.species)).toEqual(['farfetchd'])
  })
})

describe('bestDeckMatch', () => {
  it('entei-ex → entei-ex-charizard (the Entei-led deck, not the bigger Mega Charizard Y deck)', () => {
    expect(bestDeckMatch('entei-ex', LIVE)).toBe('entei-ex-charizard')
    // Also without the explicit override: the lead-species rule gets there on its own.
    expect(bestDeckMatch('entei-ex', LIVE, {})).toBe('entei-ex-charizard')
  })

  it('greninja-giratina-ex → a Greninja-led deck', () => {
    const target = bestDeckMatch('greninja-giratina-ex', LIVE)
    expect(target).toBe('mega-greninja-ex-greninja-ex')
    expect(parseDeckPokemon(target)[0].species).toBe('greninja')
  })

  it('prefers the same form when the lead species ties', () => {
    const decks = [
      { slug: 'mega-greninja-ex-greninja-ex', games: 102 },
      { slug: 'mega-greninja-ex-greninja', games: 59 },
    ]
    expect(bestDeckMatch('mega-greninja-ex', [{ slug: 'greninja-umbreon', games: 500 }, { slug: 'mega-greninja-ex-umbreon', games: 5 }])).toBe(
      'mega-greninja-ex-umbreon',
    )
    expect(bestDeckMatch('greninja-giratina-ex', decks)).toBe('mega-greninja-ex-greninja')
  })

  it('lead species beats more overlap, overlap beats games', () => {
    const decks = [
      { slug: 'hydreigon-mega-absol-ex', games: 900 },
      { slug: 'umbreon-ex-umbreon', games: 10 },
    ]
    expect(bestDeckMatch('umbreon-mega-absol-ex', decks)).toBe('umbreon-ex-umbreon')
    expect(bestDeckMatch('mimikyu-mega-absol-ex-hydreigon', [{ slug: 'hydreigon-mega-absol-ex', games: 1 }, { slug: 'mega-absol-ex-sneasel', games: 999 }])).toBe(
      'hydreigon-mega-absol-ex',
    )
  })

  it('needs the lead species in the slug, or two shared species; the Pokémon list only ranks', () => {
    const decks = [
      { slug: 'suicune-ex-baxcalibur', games: 400, pokemon: ['Suicune ex', 'Frigibax', 'Arctibax', 'Baxcalibur'] },
      { slug: 'chien-pao-ex-baxcalibur', games: 30, pokemon: ['Chien-Pao ex', 'Frigibax', 'Baxcalibur', 'Giratina ex'] },
    ]
    // A Giratina in the list makes no Giratina / Darkrai deck.
    expect(bestDeckMatch('giratina-ex-darkrai-ex', decks)).toBeNull()
    expect(bestDeckMatch('giratina-ex-darkrai-ex', [{ slug: 'mega-altaria-ex-espeon', games: 400, pokemon: ['Darkrai', 'Espeon'] }])).toBeNull()
    // One shared partner that is not the lead: no match ('hoopa-ex-greninja' is no Mega Altaria deck).
    expect(bestDeckMatch('hoopa-ex-greninja', [{ slug: 'mega-altaria-ex-greninja', games: 181 }])).toBeNull()
    expect(bestDeckMatch('mimikyu-ex-greninja', LIVE)).toBeNull()
    // Two shared species without the lead are enough.
    expect(bestDeckMatch('mimikyu-mega-absol-ex-hydreigon', [{ slug: 'hydreigon-mega-absol-ex', games: 1 }])).toBe('hydreigon-mega-absol-ex')
    // Between candidates, more of the slug's Pokémon in the list wins over games.
    const greninja = [
      { slug: 'greninja-umbreon', games: 500, pokemon: ['Froakie', 'Greninja', 'Umbreon ex'] },
      { slug: 'greninja-oricorio', games: 50, pokemon: ['Froakie', 'Greninja', 'Oricorio', 'Giratina ex'] },
    ]
    expect(bestDeckMatch('greninja-giratina-ex', greninja)).toBe('greninja-oricorio')
    expect(bestDeckMatch('greninja-giratina-ex', greninja.map(({ slug, games }) => ({ slug, games })))).toBe('greninja-umbreon')
  })

  it('nothing in common → null (callers send the visitor to /meta-decks)', () => {
    expect(bestDeckMatch('lopunny-raboot', LIVE)).toBeNull()
    expect(bestDeckMatch('qwerty-zzz', LIVE)).toBeNull()
    expect(bestDeckMatch('', LIVE)).toBeNull()
    expect(bestDeckMatch('ex-mega', LIVE)).toBeNull()
    expect(bestDeckMatch('entei-ex', [])).toBeNull()
  })

  it('never returns a slug that is not a live deck, nor the slug itself', () => {
    const slugs = ['entei-ex', 'greninja-giratina-ex', 'umbreon-mega-absol-ex', 'mimikyu-ex-greninja', 'hoopa-ex-greninja', 'mega-skarmory-ex-mantyke']
    for (const s of slugs) {
      const t = bestDeckMatch(s, LIVE)
      expect(t === null || LIVE_SLUGS.has(t)).toBe(true)
    }
    expect(bestDeckMatch('entei-ex-charizard', LIVE)).not.toBe('entei-ex-charizard')
    // Invalid rows are ignored.
    expect(bestDeckMatch('entei-ex', [{ slug: '../entei-ex' }, { slug: 'Entei-EX-X' }, null, { games: 5 }])).toBeNull()
  })

  it('an override applies only while its target is live', () => {
    expect(DECK_MATCH_OVERRIDES['entei-ex']).toBe('entei-ex-charizard')
    const noCharizard = LIVE.filter((d) => d.slug !== 'entei-ex-charizard')
    expect(bestDeckMatch('entei-ex', noCharizard)).toBe('mega-charizard-y-ex-entei-ex')
    expect(bestDeckMatch('foo-bar', LIVE, { 'foo-bar': 'pikachu-ex-pawmot' })).toBe('pikachu-ex-pawmot')
    expect(bestDeckMatch('foo-bar', LIVE, { 'foo-bar': 'not-live' })).toBeNull()
  })

  it('ties are deterministic: alphabetical slug, whatever the input order', () => {
    const decks = [{ slug: 'umbreon-hydreigon', games: 64 }, { slug: 'umbreon-greninja', games: 64 }]
    expect(bestDeckMatch('umbreon-mega-absol-ex', decks)).toBe('umbreon-greninja')
    expect(bestDeckMatch('umbreon-mega-absol-ex', [...decks].reverse())).toBe('umbreon-greninja')
    expect(bestDeckMatch('umbreon-mega-absol-ex', [...decks, { slug: 'umbreon-greninja', games: 1 }])).toBe('umbreon-greninja')
    // Strength breaks a games tie before the slug does.
    expect(bestDeckMatch('umbreon-mega-absol-ex', [{ ...decks[0], strength: 0.55 }, { ...decks[1], strength: 0.5 }])).toBe('umbreon-hydreigon')
  })

  it('is case-insensitive on the requested slug', () => {
    expect(bestDeckMatch('Entei-EX', LIVE)).toBe('entei-ex-charizard')
  })
})

describe('redirect URLs', () => {
  it('withSearch keeps the query and hash, merged into a query the target already has', () => {
    expect(withSearch('/a', '', '')).toBe('/a')
    expect(withSearch('/a', '?utm_source=x', '#h')).toBe('/a?utm_source=x#h')
    expect(withSearch('/a?retired=b', '?utm_source=x&y=1', '')).toBe('/a?retired=b&utm_source=x&y=1')
    expect(withSearch('/a', '?', '#')).toBe('/a')
    expect(withSearch('/a', undefined, undefined)).toBe('/a')
  })

  it('deckRedirectTarget: the deck page, or /meta-decks?retired=<slug> for a valid slug only', () => {
    expect(deckRedirectTarget('/pokemon-tcg/', 'entei-ex', 'entei-ex-charizard')).toBe('/pokemon-tcg/meta-decks/entei-ex-charizard')
    expect(deckRedirectTarget('/pokemon-tcg/', 'Lopunny-Raboot', null)).toBe('/pokemon-tcg/meta-decks?retired=lopunny-raboot')
    expect(deckRedirectTarget('/pokemon-tcg/', 'a--b', null)).toBe('/pokemon-tcg/meta-decks')
    expect(deckRedirectTarget('/pokemon-tcg/', 'x'.repeat(101), null)).toBe('/pokemon-tcg/meta-decks')
  })

  it('retiredParam accepts deck slugs only', () => {
    expect(retiredParam('entei-ex')).toBe('entei-ex')
    expect(retiredParam(['entei-ex', 'x'])).toBe('entei-ex')
    for (const bad of ['<script>alert(1)</script>', 'Entei-EX', 'a b', '', '-a', 'a-', null, undefined, 5, 'x'.repeat(101)]) {
      expect(retiredParam(bad)).toBeNull()
    }
  })
})

describe('displayNameForSlug', () => {
  it('writes multi-token species as named, keeps ex lowercase and capitalises the rest', () => {
    expect(displayNameForSlug('ho-oh-ex-charizard')).toBe('Ho-Oh ex Charizard')
    expect(displayNameForSlug('mega-charizard-y-ex')).toBe('Mega Charizard Y ex')
    expect(displayNameForSlug('mega-mewtwo-x-ex-mew-ex')).toBe('Mega Mewtwo X ex Mew ex')
    expect(displayNameForSlug('mega-sharpedo-ex-chien-pao-ex')).toBe('Mega Sharpedo ex Chien-Pao ex')
    expect(displayNameForSlug('mr-mime-tapu-koko-ex')).toBe('Mr. Mime Tapu Koko ex')
    expect(displayNameForSlug('alolan-raichu-ex-kommo-o')).toBe('Alolan Raichu ex Kommo-o')
    expect(displayNameForSlug('entei-ex')).toBe('Entei ex')
    expect(displayNameForSlug('')).toBe('')
  })

  it('reads the same species as the matcher', () => {
    for (const slug of Object.keys(MULTI_TOKEN_SPECIES)) {
      expect(parseDeckPokemon(`${slug}-ex`)).toEqual([{ species: slug, mega: false, ex: true }])
      expect(displayNameForSlug(`mega-${slug}-ex`)).toBe(`Mega ${MULTI_TOKEN_SPECIES[slug]} ex`)
    }
  })
})
