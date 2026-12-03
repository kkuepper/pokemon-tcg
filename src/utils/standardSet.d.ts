/** The parts of a set's pack-rate entry isStandardSet reads (SetPackRates, or buildPackRates output). */
export interface StandardSetInput {
  packTypes?: ReadonlyArray<{ name: string; cards: number; slots: ReadonlyArray<object> }>
}

/** Standard booster shape: 5 cards, cards 1-3 plain Commons. Deluxe packs (A4b, B4b) are not. */
export function isStandardSet(set: StandardSetInput): boolean
