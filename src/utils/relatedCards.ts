import type { Card } from '../types/card'

/** Every printing of one card name, newest set first. */
export interface RelatedGroup {
  name: string
  cards: Card[]
}

export interface RelatedCards {
  /** Other printings of the card, then other forms of the same Pokémon (ex, Mega, regional). */
  versions: RelatedGroup[]
  /** What the card evolves from (Basic first), then what it evolves into. */
  evolutions: RelatedGroup[]
}

// Words in front of a Pokémon's name that make it another form of the same
// Pokémon. A form missing here is only left out of the list, never mismatched.
const FORM_PREFIX =
  /^(?:Mega|Alolan|Galarian|Hisuian|Paldean|Team Rocket['’]s|Origin Forme|Ultra|Dawn Wings|Dusk Mane|Heat|Wash|Frost|Fan|Mow) (?=\S)/

/** The Pokémon behind a card name: Mega Charizard X ex, Charizard ex and Charizard → Charizard. */
export function speciesName(name: string): string {
  const base = name.replace(/ ex$/, '')
  const species = base.replace(FORM_PREFIX, '')
  return base.startsWith('Mega ') ? species.replace(/ [XY]$/, '') : species
}

/**
 * Cards worth looking at next to `card`: its other versions and its evolution
 * line. `cards` is cards.json, oldest set first, one entry per card and pack.
 * Evolutions go by exact card name, like in the game: Raichu evolves from
 * Pikachu, not from Pikachu ex (which is listed as another version of Pikachu).
 */
export function relatedCards(card: Card, cards: readonly Card[]): RelatedCards {
  const printings = new Map<string, Map<string, Card>>()
  const evolvesInto = new Map<string, Set<string>>()
  const evolvesFrom = new Map<string, string>()
  for (const c of cards) {
    let byId = printings.get(c.name)
    if (!byId) printings.set(c.name, byId = new Map())
    if (!byId.has(c.id)) byId.set(c.id, c)
    if (!c.evolvesFrom) continue
    evolvesFrom.set(c.name, c.evolvesFrom)
    const into = evolvesInto.get(c.evolvesFrom)
    if (into) into.add(c.name)
    else evolvesInto.set(c.evolvesFrom, new Set([c.name]))
  }

  // `line` also guards against a loop in the data.
  const line = new Set([card.name])
  const before: string[] = []
  for (let from = evolvesFrom.get(card.name); from && !line.has(from); from = evolvesFrom.get(from)) {
    line.add(from)
    before.unshift(from)
  }
  const after: string[] = []
  for (let stage = [card.name]; stage.length;) {
    const next = stage.flatMap(name => [...(evolvesInto.get(name) ?? [])]).filter(name => !line.has(name))
    stage = [...new Set(next)]
    for (const name of stage) line.add(name)
    after.push(...stage)
  }

  const species = speciesName(card.name)
  const otherForms = [...printings.keys()].filter(name => !line.has(name) && speciesName(name) === species)

  const groups = (names: string[]): RelatedGroup[] =>
    names
      .map(name => ({ name, cards: newestSetFirst([...(printings.get(name)?.values() ?? [])].filter(c => c.id !== card.id)) }))
      .filter(group => group.cards.length > 0)

  return { versions: groups([card.name, ...otherForms]), evolutions: groups([...before, ...after]) }
}

/** cards.json is oldest set first; the site lists the newest first, by number within a set. */
function newestSetFirst(cards: Card[]): Card[] {
  const sets = [...new Set(cards.map(c => c.set))].reverse()
  return sets.flatMap(set => cards.filter(c => c.set === set))
}
