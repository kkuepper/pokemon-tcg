// Refresh public/meta-decks.json, public/deck-pages/* and public/sitemap.xml
// from Limitless — all of them or none.
//
// Everything is fetched and built in memory first. The files are only
// written when the refresh is complete and clean:
//   - the tournament list and every tournament's standings and pairings
//     loaded (after retries, see limitlessFetch.js) and were well-formed;
//   - at least one deck and one deck page came out;
//   - the number of deck pages didn't drop by more than MAX_PAGE_DROP against
//     the previous public/deck-pages/index.json (a meta shift moves a few
//     archetypes in or out; a big drop means missing data).
// Otherwise nothing is written or deleted and the result says why; the CLI
// (buildMetaDecks.js) prints it and exits non-zero.

import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'fs'
import { resolve } from 'path'
import {
  aggregateMetaDecks,
  buildCardIndex,
  enrichPairingsWithDecks,
  playerDeckMapFromStandings,
  SAMPLE_WINDOW_DAYS,
  windowCutoff,
} from './metaDeckStats.js'
import { buildCardResolver, buildDeckPages, dragonEnergyByEntity } from './deckPages.js'
import { loadFingerprints } from './metaDeckSummary.js'
import { buildSitemap } from './seoMeta.js'

export const GAME = 'POCKET'
/** Largest allowed drop in deck pages vs the previous set (0.2 = 20%). */
export const MAX_PAGE_DROP = 0.2

/** Default file locations under the repo root. */
export function refreshPaths(root) {
  const dbDir = resolve(root, 'node_modules/pokemon-tcg-pocket-database/dist')
  return {
    root,
    out: resolve(root, 'public/meta-decks.json'),
    cards: resolve(root, 'public/cards.json'),
    deckPagesDir: resolve(root, 'public/deck-pages'),
    sitemap: resolve(root, 'public/sitemap.xml'),
    dbCards: resolve(dbDir, 'cards.json'),
    dbExtra: resolve(dbDir, 'cards.extra.json'),
    dragonEnergy: resolve(root, 'src/data/dragonEnergy.json'),
  }
}

function readJsonOrNull(path) {
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf-8')) : null
  } catch {
    return null
  }
}

function shouldIncludeTournament(t) {
  return t?.format !== 'CUSTOM'
}

/**
 * Every tournament in the sample window with its standings and pairings.
 * Throws on the first request that still fails after retries, or on a
 * malformed response (the run fails either way, so no more requests are made).
 */
export async function fetchWindow(fetchJson, { now = new Date(), maxListPages = 30 } = {}) {
  const cutoff = windowCutoff(now, SAMPLE_WINDOW_DAYS)
  const tournaments = []
  for (let page = 1; page <= maxListPages; page++) {
    const list = await fetchJson(`/tournaments?game=${GAME}&limit=50&page=${page}`)
    if (!Array.isArray(list)) throw new Error(`tournament list page ${page} is not an array`)
    if (list.length === 0) break
    for (const t of list) {
      if (!t?.id || !t?.date) throw new Error(`tournament list page ${page} has an entry without id/date`)
      if (shouldIncludeTournament(t) && new Date(t.date) >= cutoff) tournaments.push(t)
    }
    if (new Date(list[list.length - 1].date) < cutoff) break
  }

  const standings = []
  const pairings = []
  for (const [i, t] of tournaments.entries()) {
    const where = `tournament ${t.id} (${i + 1} of ${tournaments.length})`
    let s
    let p
    try {
      s = await fetchJson(`/tournaments/${t.id}/standings`)
      p = await fetchJson(`/tournaments/${t.id}/pairings`)
    } catch (err) {
      throw new Error(`${where}: ${err instanceof Error ? err.message : String(err)}`)
    }
    if (!Array.isArray(s)) throw new Error(`${where}: standings are not an array`)
    if (!Array.isArray(p)) throw new Error(`${where}: pairings are not an array`)
    standings.push(...s)
    pairings.push(...enrichPairingsWithDecks(p, playerDeckMapFromStandings(s)))
  }
  return { tournaments, windowStart: cutoff.toISOString(), standings, pairings }
}

/**
 * @param {{
 *   fetchJson: (path: string) => Promise<any>,
 *   paths: ReturnType<typeof refreshPaths>,
 *   now?: Date,
 *   maxListPages?: number,
 *   log?: (msg: string) => void,
 * }} opts
 * @returns {Promise<{ ok: true, decks: number, pages: number, tournaments: number } | { ok: false, reason: string }>}
 */
export async function refreshMetaDecks({ fetchJson, paths, now = new Date(), maxListPages = 30, log = console.log }) {
  const fail = (reason) => ({ ok: false, reason })

  let data
  try {
    data = await fetchWindow(fetchJson, { now, maxListPages })
  } catch (err) {
    return fail(`fetch failed — ${err instanceof Error ? err.message : String(err)}`)
  }
  if (data.tournaments.length === 0) return fail(`no eligible Pokémon TCG Pocket tournaments in the last ${SAMPLE_WINDOW_DAYS} days`)

  let siteCards
  let built
  let payload
  try {
    siteCards = JSON.parse(readFileSync(paths.cards, 'utf-8'))
    payload = aggregateMetaDecks(
      data.standings,
      data.pairings,
      {
        game: GAME,
        fetchedAt: now.toISOString(),
        tournamentCount: data.tournaments.length,
        sampleWindowStart: data.windowStart,
        source: 'https://play.limitlesstcg.com/',
        docs: 'https://docs.limitlesstcg.com/developer/tournaments',
      },
      buildCardIndex(siteCards),
    )
    if (payload.decks.length === 0) return fail('tournament data loaded but no categorized decks were found')
    const resolver = buildCardResolver({
      dbCards: JSON.parse(readFileSync(paths.dbCards, 'utf-8')),
      extra: JSON.parse(readFileSync(paths.dbExtra, 'utf-8')),
      siteCards,
    })
    const dragon = readJsonOrNull(paths.dragonEnergy) ?? {}
    built = buildDeckPages({
      standings: data.standings,
      pairings: data.pairings,
      payload,
      resolver,
      siteCards,
      fingerprints: loadFingerprints(paths.root),
      dragonEnergy: dragonEnergyByEntity(dragon, resolver),
    })
  } catch (err) {
    return fail(`building the deck data failed — ${err instanceof Error ? err.message : String(err)}`)
  }
  const { index, pages, slugs } = built
  if (pages.size === 0) return fail('no deck pages built')

  const previousCount = readJsonOrNull(resolve(paths.deckPagesDir, 'index.json'))?.decks?.length ?? 0
  if (previousCount > 0 && pages.size < previousCount * (1 - MAX_PAGE_DROP)) {
    return fail(
      `deck pages would drop from ${previousCount} to ${pages.size} (more than ${Math.round(MAX_PAGE_DROP * 100)}%), which looks like missing data`,
    )
  }

  // Complete and clean: replace the files.
  for (const deck of payload.decks) {
    const slug = slugs.get(deck.id)
    if (slug) deck.slug = slug
  }
  mkdirSync(paths.deckPagesDir, { recursive: true })
  const keep = new Set(['index.json', ...[...pages.keys()].map((s) => `${s}.json`)])
  for (const [slug, page] of pages) writeFileSync(resolve(paths.deckPagesDir, `${slug}.json`), JSON.stringify(page))
  writeFileSync(resolve(paths.deckPagesDir, 'index.json'), JSON.stringify(index, null, 1) + '\n')
  for (const f of readdirSync(paths.deckPagesDir)) if (f.endsWith('.json') && !keep.has(f)) unlinkSync(resolve(paths.deckPagesDir, f))
  writeFileSync(paths.sitemap, buildSitemap(siteCards, index))
  writeFileSync(paths.out, JSON.stringify(payload))

  const s = index.stats
  log(
    `Wrote ${pages.size} deck pages → public/deck-pages (${s.variants} variants from ${s.clusteredLists} 20-card lists; ` +
      `${s.matchesBothDecksKnown}/${s.matches} matches with both decks known) and updated public/sitemap.xml`,
  )
  log(
    `Wrote public/meta-decks.json — ${payload.decks.length} decks from ${data.tournaments.length} tournaments in ${SAMPLE_WINDOW_DAYS}d window (${payload.totalDeckEntries} entries)`,
  )
  return { ok: true, decks: payload.decks.length, pages: pages.size, tournaments: data.tournaments.length }
}
