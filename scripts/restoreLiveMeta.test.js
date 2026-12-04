// Hermetic: the live site is a fake fetcher, nothing reaches GitHub Pages or
// Limitless. Every file lives in a temp directory.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { fileURLToPath } from 'url'
import { restoreLiveMeta } from './restoreLiveMeta.js'
import { validateSnapshot } from './metaSnapshot.js'
import { readDeckPages } from './prerender.js'
import { runBuildMetaDecks } from './buildMetaDecks.js'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BASE = 'https://live.test/pokemon-tcg'
const NOW = Date.parse('2026-12-10T12:00:00Z')
const CARDS = [
  { id: 'A1-001', name: 'Bulbasaur' },
  { id: 'B9-042', name: 'Brand New Card' },
]

/** A consistent snapshot: meta-decks.json, index and one page per deck. */
function makeSnapshot(fetchedAt, decks) {
  const header = { fetchedAt, sampleWindowDays: 7, tournamentCount: 13, source: 'https://play.limitlesstcg.com/' }
  const payload = { game: 'POCKET', ...header, decks: decks.map(([id, slug]) => ({ id, name: id, games: 10, slug })) }
  const index = { ...header, stats: { archetypes: decks.length }, decks: decks.map(([id, slug]) => ({ slug, id, name: id, games: 10 })) }
  const pages = new Map(decks.map(([id, slug]) => [slug, { ...header, slug, id, name: id, cards: [] }]))
  return { payload, index, pages }
}

const COMMITTED = makeSnapshot('2026-12-04T01:58:26.297Z', [
  ['shared', 'shared-deck'],
  ['old', 'old-deck'],
])
const LIVE = makeSnapshot('2026-12-07T06:03:11.000Z', [
  ['shared', 'shared-deck'],
  ['fresh', 'fresh-deck'],
])

let dir
let paths
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'restore-live-'))
  paths = {
    out: join(dir, 'meta-decks.json'),
    cards: join(dir, 'cards.json'),
    deckPagesDir: join(dir, 'deck-pages'),
    sitemap: join(dir, 'sitemap.xml'),
  }
  mkdirSync(paths.deckPagesDir)
  writeFileSync(paths.out, JSON.stringify(COMMITTED.payload))
  writeFileSync(join(paths.deckPagesDir, 'index.json'), JSON.stringify(COMMITTED.index, null, 1) + '\n')
  for (const [slug, page] of COMMITTED.pages) writeFileSync(join(paths.deckPagesDir, `${slug}.json`), JSON.stringify(page))
  writeFileSync(paths.sitemap, '<urlset><url><loc>committed</loc></url></urlset>')
  writeFileSync(paths.cards, JSON.stringify(CARDS))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function files() {
  const out = {}
  for (const f of readdirSync(paths.deckPagesDir).sort()) out[`deck-pages/${f}`] = readFileSync(join(paths.deckPagesDir, f), 'utf8')
  out['meta-decks.json'] = readFileSync(paths.out, 'utf8')
  out['sitemap.xml'] = readFileSync(paths.sitemap, 'utf8')
  return out
}

/** Fake live site serving a snapshot; `override(path)` may return a string body or throw. */
function liveSite(snapshot = LIVE, override = () => undefined) {
  const requested = []
  const bodies = new Map([
    ['meta-decks.json', JSON.stringify(snapshot.payload)],
    ['deck-pages/index.json', JSON.stringify(snapshot.index, null, 1) + '\n'],
    ...[...snapshot.pages].map(([slug, page]) => [`deck-pages/${slug}.json`, JSON.stringify(page)]),
  ])
  const fetchText = async (url) => {
    expect(url.startsWith(`${BASE}/`)).toBe(true)
    const path = url.slice(BASE.length + 1)
    requested.push(path)
    const o = override(path)
    if (o !== undefined) return o
    if (!bodies.has(path)) throw new Error('HTTP 404 Not Found')
    return bodies.get(path)
  }
  return { fetchText, requested, bodies }
}

function run(site) {
  const warnings = []
  const summaries = []
  const promise = restoreLiveMeta({
    baseUrl: BASE,
    fetchText: site.fetchText,
    paths,
    clock: () => NOW,
    log: () => {},
    warn: (m) => warnings.push(m),
    summary: (m) => summaries.push(m),
  })
  return promise.then((result) => ({ result, warnings, summaries }))
}

describe('restoreLiveMeta: live snapshot newer than the committed one', () => {
  it('restores meta-decks.json, the referenced pages and index, and the deck sitemap entries', async () => {
    const site = liveSite()
    const { result, warnings, summaries } = await run(site)
    expect(result.source).toBe('live')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/restored the live snapshot from https:\/\/live\.test\/pokemon-tcg \(fetchedAt 2026-12-07T06:03:11\.000Z, newer than the committed 2026-12-04T01:58:26\.297Z\)/)
    expect(summaries[0]).toMatch(/\*\*live snapshot\*\*/)
    expect(site.requested).toEqual(['meta-decks.json', 'deck-pages/index.json', 'deck-pages/shared-deck.json', 'deck-pages/fresh-deck.json'])

    const out = files()
    // Exactly the live files; the committed-only old-deck page is gone.
    expect(Object.keys(out)).toEqual(['deck-pages/fresh-deck.json', 'deck-pages/index.json', 'deck-pages/shared-deck.json', 'meta-decks.json', 'sitemap.xml'])
    for (const [path, body] of site.bodies) expect(JSON.parse(out[path]), path).toEqual(JSON.parse(body))
    // Byte-for-byte too: written the same way the refresh writes them.
    expect(out['deck-pages/index.json']).toBe(site.bodies.get('deck-pages/index.json'))
    expect(out['meta-decks.json']).toBe(site.bodies.get('meta-decks.json'))

    // Sitemap: live deck pages plus this run's cards; no stale deck page.
    const sitemap = out['sitemap.xml']
    expect(sitemap).toContain('/meta-decks/fresh-deck</loc>')
    expect(sitemap).toContain('/meta-decks/shared-deck</loc>')
    expect(sitemap).not.toContain('old-deck')
    expect(sitemap).toContain('/brand-new-card-b9-042</loc>')
    expect(sitemap).toContain('/bulbasaur-a1-001</loc>')
  })

  it('leaves the offline build inputs matching the live snapshot', async () => {
    await run(liveSite())
    // The offline refresh keeps whatever is on disk…
    const before = files()
    expect(await runBuildMetaDecks({ env: { LIMITLESS_OFFLINE: '1' }, paths, log: () => {} })).toBe(0)
    expect(files()).toEqual(before)
    // …and the prerender reads exactly the live pages.
    const pages = readDeckPages([paths.deckPagesDir], () => {})
    expect(pages.map((p) => p.slug)).toEqual(['shared-deck', 'fresh-deck'])
    expect(pages.every((p) => p.fetchedAt === LIVE.payload.fetchedAt)).toBe(true)
  })

  it('a missing or unreadable committed meta-decks.json counts as older', async () => {
    writeFileSync(paths.out, 'not json')
    const { result, warnings } = await run(liveSite())
    expect(result.source).toBe('live')
    expect(warnings[0]).toMatch(/newer than the committed none readable/)
  })
})

describe('restoreLiveMeta: live snapshot not newer', () => {
  it.each([
    ['older', '2026-11-30T00:00:00.000Z'],
    ['equal', COMMITTED.payload.fetchedAt],
  ])('%s fetchedAt keeps the committed files and says so', async (_, fetchedAt) => {
    const before = files()
    const site = liveSite(makeSnapshot(fetchedAt, [['fresh', 'fresh-deck']]))
    const { result, warnings, summaries } = await run(site)
    expect(result.source).toBe('committed')
    expect(files()).toEqual(before)
    expect(warnings).toEqual([
      `Meta decks not refreshed (Limitless unavailable); kept the committed meta deck data (fetchedAt ${COMMITTED.payload.fetchedAt}): the live snapshot (fetchedAt ${fetchedAt}) is not newer.`,
    ])
    expect(summaries[0]).toMatch(/\*\*committed\*\* data — the live snapshot .* is not newer/)
    // Nothing past meta-decks.json is fetched.
    expect(site.requested).toEqual(['meta-decks.json'])
  })
})

describe('restoreLiveMeta: fetch failure, malformed or invalid live data', () => {
  const cases = [
    ['network error on meta-decks.json', (p) => (p === 'meta-decks.json' ? Promise.reject(new Error('getaddrinfo ENOTFOUND')) : undefined), /live snapshot fetch failed: fetching .*meta-decks\.json failed — getaddrinfo ENOTFOUND/],
    ['HTTP 404 on the index (live site without deck pages)', (p) => (p === 'deck-pages/index.json' ? Promise.reject(new Error('HTTP 404 Not Found')) : undefined), /live snapshot fetch failed: .*index\.json failed — HTTP 404/],
    ['a page failing to load', (p) => (p === 'deck-pages/fresh-deck.json' ? Promise.reject(new Error('HTTP 503')) : undefined), /live snapshot fetch failed: .*fresh-deck\.json failed — HTTP 503/],
    ['non-JSON meta-decks.json (an HTML error page)', (p) => (p === 'meta-decks.json' ? '<!doctype html><title>404</title>' : undefined), /live snapshot malformed: .*meta-decks\.json is not valid JSON/],
    ['non-JSON page', (p) => (p === 'deck-pages/shared-deck.json' ? '{"slug": ' : undefined), /live snapshot malformed: .*shared-deck\.json is not valid JSON/],
    ['no fetchedAt', (p) => (p === 'meta-decks.json' ? JSON.stringify({ ...LIVE.payload, fetchedAt: undefined }) : undefined), /live snapshot malformed: .*no valid fetchedAt/],
    ['fetchedAt far in the future', (p) => (p === 'meta-decks.json' ? JSON.stringify({ ...LIVE.payload, fetchedAt: '2027-06-01T00:00:00Z' }) : undefined), /live snapshot malformed: .*future fetchedAt/],
    ['empty decks', (p) => (p === 'meta-decks.json' ? JSON.stringify({ ...LIVE.payload, decks: [] }) : undefined), /live snapshot validation failed: .*meta-decks\.json has no decks/],
    ['index from another fetch than meta-decks.json', (p) => (p === 'deck-pages/index.json' ? JSON.stringify({ ...LIVE.index, fetchedAt: '2026-12-06T00:00:00.000Z' }) : undefined), /live snapshot validation failed: .*index\.json is from 2026-12-06/],
    ['index without a deck that has a slug', (p) => (p === 'deck-pages/index.json' ? JSON.stringify({ ...LIVE.index, decks: LIVE.index.decks.slice(0, 1) }) : undefined), /validation failed: .*deck slug fresh-deck is not in deck-pages\/index\.json/],
    ['page for the wrong deck', (p) => (p === 'deck-pages/fresh-deck.json' ? JSON.stringify(LIVE.pages.get('shared-deck')) : undefined), /validation failed: .*fresh-deck\.json is for shared-deck/],
    ['unsafe slug in the index', (p) => (p === 'deck-pages/index.json' ? JSON.stringify({ ...LIVE.index, decks: [{ slug: '../../package', id: 'x' }] }) : undefined), /validation failed: .*invalid slug "\.\.\/\.\.\/package"/],
  ]

  it.each(cases)('%s keeps the committed files and says why', async (_, override, why) => {
    const before = files()
    const { result, warnings, summaries } = await run(liveSite(LIVE, override))
    expect(result.source).toBe('committed')
    expect(files()).toEqual(before)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/^Meta decks not refreshed \(Limitless unavailable\); kept the committed meta deck data \(fetchedAt 2026-12-04T01:58:26\.297Z\): /)
    expect(warnings[0]).toMatch(why)
    expect(summaries[0]).toMatch(/\*\*committed\*\*/)
  })

  it("an unreadable cards.json for this run keeps the committed files", async () => {
    rmSync(paths.cards)
    const before = files()
    const { result, warnings } = await run(liveSite())
    expect(result.source).toBe('committed')
    expect(files()).toEqual(before)
    expect(warnings[0]).toMatch(/could not read this run's .*cards\.json/)
  })
})

describe('validateSnapshot', () => {
  it('accepts the committed snapshot in public/', () => {
    const dir = join(ROOT, 'public/deck-pages')
    const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))
    const pages = new Map(index.decks.map((d) => [d.slug, JSON.parse(readFileSync(join(dir, `${d.slug}.json`), 'utf8'))]))
    const payload = JSON.parse(readFileSync(join(ROOT, 'public/meta-decks.json'), 'utf8'))
    expect(validateSnapshot({ payload, index, pages })).toEqual([])
  })

  it('rejects a page the index does not list and a duplicated slug', () => {
    const pages = new Map([...LIVE.pages, ['extra', { slug: 'extra' }]])
    expect(validateSnapshot({ ...LIVE, pages })).toEqual(['deck-pages/extra.json is not in the index'])
    const index = { ...LIVE.index, decks: [...LIVE.index.decks, LIVE.index.decks[0]] }
    expect(validateSnapshot({ ...LIVE, index })).toEqual(['deck-pages/index.json lists shared-deck twice'])
  })
})
