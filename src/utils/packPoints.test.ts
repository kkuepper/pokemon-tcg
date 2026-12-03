import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { createRequire } from 'module'
import { PACK_POINT_CAP, PACK_POINT_COST, PACK_POINTS_PER_PACK } from './packPoints'

describe('pack point costs', () => {
  it('match Bulbapedia / Polygon (Dec 2 2026): diamonds, stars, shiny, crown', () => {
    expect(PACK_POINT_COST).toEqual({
      C: 35, U: 70, R: 150, RR: 500, // 1-4 diamonds
      AR: 400, SR: 1250, SAR: 1250, IM: 1500, // 1-3 stars
      S: 1000, SSR: 1350, // shiny 1-2 stars
      UR: 2500, // crown
    })
    expect(PACK_POINTS_PER_PACK).toBe(5)
    expect(PACK_POINT_CAP).toBe(2500)
  })

  it('agree with the upstream card database rarity table', () => {
    const require = createRequire(import.meta.url)
    const path = require.resolve('pokemon-tcg-pocket-database/package.json').replace(/package\.json$/, 'dist/rarities.json')
    const upstream = JSON.parse(readFileSync(path, 'utf8')) as Record<string, { points?: number }>
    for (const [code, cost] of Object.entries(PACK_POINT_COST)) expect(upstream[code]?.points, code).toBe(cost)
  })
})
