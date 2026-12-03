// Meta decks list data: the part of public/meta-decks.json the collapsed deck
// list shows, plus links from each deck's key cards to their odds pages.
// The full file (≈450 KB: every card in every list, matchups) is only needed
// when a deck is expanded. This summary is what the prerender renders and
// inlines into /meta-decks, and what the page fetches on client navigation.
//
//   node scripts/metaDeckSummary.js   public/meta-decks.json + public/cards.json
//                                     → public/meta-decks-summary.json

import { existsSync, readFileSync, writeFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { cardToSlug, uniqueCards } from './seoMeta.js'

const HEADER_FIELDS = [
  'game', 'fetchedAt', 'tournamentCount', 'sampleWindowDays', 'sampleWindowStart', 'rankMinGames',
  'rankMinEntries', 'totalDeckEntries', 'totalMatches', 'refreshFailedAt', 'source', 'error',
]
const DECK_FIELDS = [
  'id', 'name', 'playShare', 'winRate', 'games', 'deckEntries', 'consistencyScore', 'brickRiskScore',
  'consistencySample', 'meetsSampleGate',
]

/**
 * @param payload meta-decks.json
 * @param cards   cards.json (card pages exist for these ids)
 */
export function buildMetaDeckSummary(payload, cards) {
  const byId = new Map(uniqueCards(cards).map(c => [c.id, c]))
  const out = {}
  for (const key of HEADER_FIELDS) if (payload[key] !== undefined) out[key] = payload[key]
  out.decks = (payload.decks ?? []).map(deck => {
    const d = {}
    for (const key of DECK_FIELDS) if (deck[key] !== undefined) d[key] = deck[key]
    d.highlightCards = (deck.highlightCards ?? []).slice(0, 3).map(card => {
      const known = card.cardId ? byId.get(card.cardId) : null
      return {
        name: card.name,
        ...(card.imageSet != null && card.imageNum != null ? { imageSet: card.imageSet, imageNum: card.imageNum } : {}),
        ...(known ? { path: `/${cardToSlug(known)}` } : {}),
      }
    })
    return d
  })
  return out
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const metaPath = resolve(root, 'public/meta-decks.json')
  if (!existsSync(metaPath)) {
    console.warn('⚠ public/meta-decks.json missing — meta decks summary not written')
    return
  }
  const payload = JSON.parse(readFileSync(metaPath, 'utf8'))
  const cards = JSON.parse(readFileSync(resolve(root, 'public/cards.json'), 'utf8'))
  const summary = buildMetaDeckSummary(payload, cards)
  writeFileSync(resolve(root, 'public/meta-decks-summary.json'), JSON.stringify(summary))
  const linked = summary.decks.reduce((n, d) => n + d.highlightCards.filter(c => c.path).length, 0)
  console.log(`✓ Summarized ${summary.decks.length} meta decks (${linked} key-card links) → public/meta-decks-summary.json`)
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isDirectRun) main()
