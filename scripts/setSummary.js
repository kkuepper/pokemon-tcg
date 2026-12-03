// Per-set card counts for the tracker page's crawlable intro (bundled as
// src/data/setSummary.json so it renders before cards.json loads). Pure.

import { uniqueCards } from './seoMeta.js'

/**
 * @param cards     public/cards.json entries
 * @param packRates buildPackRates() output (newest set first)
 * @returns {{ code, name, releaseDate, cards, missionRewards }[]} newest first;
 *          `cards` counts unique card ids, as the tracker grid shows them.
 */
export function buildSetSummary(cards, packRates) {
  const counts = new Map()
  for (const c of uniqueCards(cards)) {
    const entry = counts.get(c.set) ?? { cards: 0, missionRewards: 0, name: c.setName }
    entry.cards++
    if (c.obtainable === 'mission') entry.missionRewards++
    counts.set(c.set, entry)
  }
  return packRates.sets
    .filter(s => counts.has(s.code))
    .map(s => ({
      code: s.code,
      name: s.name,
      releaseDate: s.releaseDate,
      cards: counts.get(s.code).cards,
      missionRewards: counts.get(s.code).missionRewards,
    }))
}
