// What each Pokémon evolves from, for the related cards list
// (src/utils/relatedCards.ts). Pure, see evolutions.test.js.
//
// The game matches evolutions by card name, so one lookup per name covers
// every printing. That also fills in a new set: upstream publishes its card
// list before its evolution data (cards.extra.json), but most of its Pokémon
// were already printed in an older set.

// Evolutions upstream doesn't have yet. Upstream wins as soon as it does, so
// an entry left here afterwards does no harm.
export const EVOLVES_FROM_FALLBACK = {
  // Never filled in upstream (A3).
  'Hakamo-o': 'Jangmo-o',
  'Kommo-o': 'Hakamo-o',
  // First printed in C2.
  Kingdra: 'Seadra',
  Drakloak: 'Dreepy',
  Dragapult: 'Drakloak',
}

/** Mega Charizard X ex → Charizard, Piplup ex → Piplup. */
function plainName(name) {
  const plain = name.replace(/ ex$/, '')
  return plain.startsWith('Mega ') ? plain.slice('Mega '.length).replace(/ [XY]$/, '') : plain
}

/**
 * @param names      card names to resolve
 * @param extraCards upstream dist/cards.extra.json (name, evolvesFrom, …)
 * @returns {{ evolvesFrom: Map<string, string>, unknown: string[] }}
 *   evolvesFrom: name → the name it evolves from (Basics and Trainers have no entry).
 *   unknown: names upstream has no data for under any printing. Usually new
 *   Basics and Trainers; an evolved Pokémon among them needs a fallback entry.
 */
export function resolveEvolvesFrom(names, extraCards, fallback = EVOLVES_FROM_FALLBACK) {
  const described = new Set(extraCards.map(c => c.name))
  const known = new Set([...names, ...described])
  const upstream = new Map()
  for (const { name, evolvesFrom } of extraCards) {
    if (!evolvesFrom || upstream.has(name)) continue
    // A few entries have the space missing: GalarianZigzagoon.
    const spaced = evolvesFrom.replace(/([a-z])([A-Z])/g, '$1 $2')
    upstream.set(name, !known.has(evolvesFrom) && known.has(spaced) ? spaced : evolvesFrom)
  }

  const evolvesFrom = new Map()
  const unknown = []
  for (const name of new Set(names)) {
    const plain = plainName(name)
    // A new ex or Mega evolves from the same card as the plain Pokémon.
    const from = upstream.get(name) ?? fallback[name]
      ?? (described.has(name) ? undefined : upstream.get(plain) ?? fallback[plain])
    if (from) evolvesFrom.set(name, from)
    else if (!described.has(name) && !described.has(plain)) unknown.push(name)
  }
  return { evolvesFrom, unknown }
}
