import type { Card } from '../types/card'

export function cardToSlug(card: Pick<Card, 'name' | 'id'>): string {
  const name = card.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `${name}-${card.id.toLowerCase()}`
}

/** Card id from a slug: charizard-ex-a1-036 → a1-036 (lowercase). */
export function slugToId(slug: string): string {
  return slug.split('-').slice(-2).join('-')
}
