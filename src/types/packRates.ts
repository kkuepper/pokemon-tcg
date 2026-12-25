// Shape of src/data/packRates.json and src/data/homeLinks.json, both written
// by scripts/buildCardDb.js (see scripts/packRates.js and scripts/homeLinks.js).
import type { CardRarity } from './card'

/** A rarity pool in a pull-rate slot. CF/UF/RF are the foil C/U/R pools of the Deluxe sets; SR includes SAR. */
export type PoolKey = 'C' | 'CF' | 'U' | 'UF' | 'R' | 'RF' | 'RR' | 'AR' | 'SR' | 'IM' | 'S' | 'SSR' | 'UR'

export interface PackType {
  /** 'Regular Pack', 'Regular Pack +1', 'Rare Pack', 'Themed Rare Pack' */
  name: string
  /** Share of pack openings that are this pack type, in percent. */
  appearanceRate: number
  cards: number
  /** One entry per card position (index 0 = card 1): rarity pool → percent. */
  slots: Array<Partial<Record<PoolKey, number>>>
}

export interface SetPackRates {
  code: string
  name: string
  releaseDate: string | null
  /** Rates come from scripts/estimatedPullRates.js, not upstream. */
  estimated: boolean
  /** Booster names in this set (e.g. Charizard, Mewtwo, Pikachu). */
  boosters: string[]
  packTypes: PackType[]
}

export interface PackRatesData {
  /** The newest set, whether its rates are published or estimated. */
  defaultSet: string | null
  /** Newest first. */
  sets: SetPackRates[]
}

export interface CardLink {
  id: string
  name: string
  /** App path, e.g. /charizard-a1-035 */
  path: string
  rarity: CardRarity
  setName: string
}

export interface HomeLinksData {
  popular: CardLink[]
  sets: Array<{ code: string; name: string; cards: CardLink[] }>
}

/** src/data/setSummary.json (scripts/setSummary.js), newest set first. */
export interface SetSummary {
  code: string
  name: string
  releaseDate: string | null
  /** Unique cards in the set, as the tracker grid lists them. */
  cards: number
  missionRewards: number
}
