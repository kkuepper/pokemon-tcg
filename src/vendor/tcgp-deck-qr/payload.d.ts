// Types for payload.js (vendored from tcgp-deck-qr, MIT, see LICENSE).

export interface DeckPayloadIds {
  trainerIds: number[]
  pokemonIds: number[]
  energyTypes: number[]
}

export const ENERGY_NAMES: Map<number, string>
export const VALID_ENERGY: Set<number>
export const SELECTABLE_ENERGY: Set<number>
export const ENERGY_VALUES: Map<string, number>

/** Base64 deck payload; throws on counts > 255, ids outside 24 bits or an unselectable energy. */
export function encodePayload(ids: Partial<DeckPayloadIds>, opts?: { allowUnselectableEnergy?: boolean }): string
export function decodePayload(payload: string): DeckPayloadIds
export function energyValue(value: number | string | { value?: number | string; name?: string }): number
