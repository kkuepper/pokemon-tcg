// Build-time data bundled into the app (written by scripts/buildCardDb.js).
// Bundled rather than fetched so the home page's odds table and card links
// render on the very first frame, and identically in the prerendered HTML.
import packRatesJson from '../data/packRates.json'
import homeLinksJson from '../data/homeLinks.json'
import setSummaryJson from '../data/setSummary.json'
import type { HomeLinksData, PackRatesData, SetSummary } from '../types/packRates'

export const PACK_RATES = packRatesJson as unknown as PackRatesData
export const HOME_LINKS = homeLinksJson as unknown as HomeLinksData
export const SET_SUMMARY = setSummaryJson as SetSummary[]
