// Shared by scripts/packRates.js (Node, build time) and src/utils/packRateTable.ts
// (app). Plain JS so Node can import it without a TypeScript step; types are in
// standardSet.d.ts.

/** Standard booster shape: 5 cards, cards 1-3 plain Commons. Deluxe packs (A4b, B4b) are not. */
export function isStandardSet(set) {
  const regular = set.packTypes?.find(p => p.name === 'Regular Pack')
  if (!regular || regular.cards !== 5 || regular.slots.length !== 5) return false
  return regular.slots.slice(0, 3).every(slot => Object.keys(slot).join() === 'C')
}
