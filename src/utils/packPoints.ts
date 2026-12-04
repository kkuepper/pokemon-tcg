import type { CardRarity } from '../types/card'

/**
 * Pack points per booster pack opened with pack stamina (the free timer or
 * hourglasses). Points belong to that pack's expansion and only buy cards from
 * it; packs opened from Gifts etc. award none. No expiry; at most 2,500 per
 * expansion at a time.
 * Source: https://bulbapedia.bulbagarden.net/wiki/Pack_point (checked Dec 2 2026)
 */
export const PACK_POINTS_PER_PACK = 5

/** Most pack points one expansion can hold at a time (not binding when you spend as you go). */
export const PACK_POINT_CAP = 2500

/**
 * Pack point exchange cost by rarity. This repo's codes are the upstream
 * pokemon-tcg-pocket-database codes (its dist/rarities.json gives the symbol
 * and count of each): C/U/R/RR = 1-4 diamonds, AR = 1 star, SR and SAR =
 * 2 stars, IM = 3 stars (Immersive), S = 1 shiny star, SSR = 2 shiny stars,
 * UR = crown.
 * Costs: https://bulbapedia.bulbagarden.net/wiki/Pack_point and
 * https://www.polygon.com/pokemon-tcg-pocket-guides/498088/pack-points-how-to-get-exchange-rates/
 * (both checked Dec 2 2026).
 */
export const PACK_POINT_COST: Record<CardRarity, number> = {
  C:   35,   // ◆
  U:   70,   // ◆◆
  R:   150,  // ◆◆◆
  RR:  500,  // ◆◆◆◆ (double rare, ex)
  AR:  400,  // ☆ (illustration rare)
  SR:  1250, // ☆☆
  SAR: 1250, // ☆☆ (special art)
  IM:  1500, // ☆☆☆ (immersive)
  UR:  2500, // crown
  S:   1000, // shiny ☆
  SSR: 1350, // shiny ☆☆
}
