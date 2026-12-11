// Hermetic: the published site is an injected fetch, nothing reaches GitHub
// Pages. Files are written to temp directories only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { fileURLToPath } from 'url'
import { runInNewContext } from 'vm'
import {
  accumulateCardRenames,
  accumulateRetiredDecks,
  assertNoDeckLost,
  mergeRetiredStates,
  parseRetiredState,
  readRetiredStateFile,
  SEED_STATE,
  SEED_STATE_PATH,
  deckMatchFields,
  deckRedirectHtml,
  deckRedirectsFor,
  enrichDeckIndex,
  fetchPublishedState,
  inlineDeckMatch,
  MAX_JSON_BYTES,
  planRetiredPages,
  readCappedText,
  RETIRED_CAP,
  RetiredStateUnavailable,
  SEED_SLUGS,
  skipLiveFetch,
} from './retiredPages.js'
import { prerender, readDeckPages } from './prerender.js'
import { RESERVED_DECK_SLUGS, validateSnapshot } from './metaSnapshot.js'
import { buildSitemap, cardToSlug, deckPagePath, pageUrl, readDeckIndex, SITE_URL } from './seoMeta.js'
import { bestDeckMatch } from '../src/utils/deckMatch.js'

const BASE = 'https://live.test/pokemon-tcg'
// fetchedAt of the published index.json and of a build at least as new: only
// then may a deck live on the site but not in the build be retired.
const SITE_AT = '2026-12-07T17:41:20.243Z'
const BUILD_AT = '2026-12-10T06:00:00.000Z'
const DECK_INDEX = JSON.parse(readFileSync(new URL('../public/deck-pages/index.json', import.meta.url), 'utf8'))
// The published deck-pages/index.json can't be fetched in a unit test, so
// scripts/fixtures/liveDeckIndex.json is a copy of its slugs and fetchedAt
// (refreshed with the seed). The committed index above is usually older: the
// weekly cron deploys newer data without committing it.
const LIVE_INDEX = JSON.parse(readFileSync(new URL('./fixtures/liveDeckIndex.json', import.meta.url), 'utf8'))
const LIVE_DECKS = [
  { slug: 'entei-ex-charizard', name: 'Entei ex Charizard', games: 247 },
  { slug: 'mega-charizard-y-ex-entei-ex', name: 'Mega Charizard Y ex Entei ex', games: 511 },
  { slug: 'mega-greninja-ex-greninja-ex', name: 'Mega Greninja ex Greninja ex', games: 34 },
  { slug: 'mega-altaria-ex-greninja', name: 'Mega Altaria ex Greninja', games: 181 },
  { slug: 'suicune-ex-baxcalibur', name: 'Suicune ex Baxcalibur', games: 408 },
]
const CARDS = [
  { id: 'A1-025', name: 'Charizard ex', set: 'A1', setName: 'Genetic Apex', pack: 'Charizard', rarity: 'RR', perPackRate: 0.003 },
  { id: 'B4-095', name: 'Galarian Zigzagoon', set: 'B4', setName: 'Set', pack: 'P', rarity: 'C', perPackRate: 0.01 },
]

/**
 * Fake fetch over a { path: entry } table, relative to BASE. An entry is a
 * body (string or JSON), an Error (thrown), an HTTP status number, or a
 * function of the attempt number (0, 1, …) returning one of those. Answers
 * are real Response objects, so bodies stream like the real thing.
 */
function fakeFetch(table) {
  const calls = []
  const impl = async (url) => {
    calls.push(url)
    const path = url.slice(BASE.length + 1)
    let v = table[path]
    if (typeof v === 'function') v = v(calls.filter((c) => c === url).length - 1)
    if (v instanceof Error) throw v
    if (typeof v === 'number') return new Response('error page', { status: v })
    if (v === undefined) return new Response('Not found', { status: 404 })
    return new Response(typeof v === 'string' ? v : JSON.stringify(v), { status: 200 })
  }
  return { impl, calls }
}

/** fetchPublishedState against a fake table, no waiting between attempts. */
const fetchFrom = (table, opts = {}) => fetchPublishedState({ baseUrl: BASE, fetchImpl: fakeFetch(table).impl, wait: async () => {}, warn: () => {}, ...opts })

const sitemap = (slugs) =>
  `<?xml version="1.0"?>\n<urlset>\n${slugs.map((s) => `  <url><loc>${SITE_URL}/${s}</loc></url>`).join('\n')}\n</urlset>\n`

describe('fetchPublishedState', () => {
  it('reads retired.json, the deck index and the sitemap card URLs', async () => {
    const { impl, calls } = fakeFetch({
      'deck-pages/retired.json': { decks: [{ slug: 'old-deck', since: '2026-11-01' }, { slug: '../bad' }, 'x'], cards: [{ from: 'charizard-a1-025', id: 'A1-025' }], live: ['entei-ex-charizard', 'BAD'] },
      'deck-pages/index.json': { fetchedAt: '2026-12-07T17:41:20.243Z', decks: [{ slug: 'entei-ex-charizard' }, { slug: 'gone-deck' }, { slug: 5 }] },
      'sitemap.xml': sitemap(['tracker', 'meta-decks/entei-ex-charizard', 'charizard-ex-a1-025']),
    })
    const state = await fetchPublishedState({ baseUrl: `${BASE}/`, fetchImpl: impl, warn: () => {} })
    expect(state.retired).toEqual({ decks: [{ slug: 'old-deck', since: '2026-11-01' }], cards: [{ from: 'charizard-a1-025', id: 'A1-025' }], live: ['entei-ex-charizard'] })
    expect(state.retiredStatus).toBe('ok')
    expect(state.liveDeckSlugs).toEqual(['entei-ex-charizard', 'gone-deck'])
    expect(state.liveFetchedAt).toBe('2026-12-07T17:41:20.243Z')
    // Single-segment URLs only; tracker has no card id but is filtered later by card lookup.
    expect(state.liveCardSlugs).toEqual(['charizard-ex-a1-025'])
    expect(calls.sort()).toEqual([`${BASE}/deck-pages/index.json`, `${BASE}/deck-pages/retired.json`, `${BASE}/sitemap.xml`])
  })

  it('404, malformed JSON, wrong shape and network errors each give null with a warning, never a throw', async () => {
    const warnings = []
    const { impl } = fakeFetch({
      'deck-pages/retired.json': 404,
      'deck-pages/index.json': '{ not json',
      'sitemap.xml': new TypeError('fetch failed'),
    })
    const state = await fetchPublishedState({ baseUrl: BASE, fetchImpl: impl, retryDelaysMs: [], warn: (m) => warnings.push(m) })
    expect(state).toEqual({ retired: null, retiredStatus: 'missing', liveDeckSlugs: null, liveFetchedAt: null, liveCardSlugs: null })
    expect(warnings.join('\n')).toMatch(/retired\.json not found \(HTTP 404\)/)
    expect(warnings.join('\n')).toMatch(/index\.json not available \(not valid JSON\)/)
    expect(warnings.join('\n')).toMatch(/sitemap\.xml not available \(fetch failed\)/)

    const shape = await fetchFrom({ 'deck-pages/retired.json': [1, 2], 'deck-pages/index.json': { nope: true } })
    expect(shape.retired).toBeNull()
    expect(shape.retiredStatus).toBe('failed')
    expect(shape.retiredError).toMatch(/unexpected shape/)
    expect(shape.liveDeckSlugs).toBeNull()
  })

  it('tells a 404 of retired.json apart from every other failure, per file', async () => {
    const cases = [
      [500, /HTTP 500/],
      [503, /HTTP 503/],
      [403, /HTTP 403/],
      [new TypeError('fetch failed'), /fetch failed/],
      ['{ truncated', /not valid JSON/],
      ['null', /unexpected shape/],
      [{ decks: 'nope' }, /unexpected shape/],
    ]
    for (const [answer, why] of cases) {
      // index.json and the sitemap are fine: their state must not leak into retired.json's.
      const state = await fetchFrom({ 'deck-pages/retired.json': answer, 'deck-pages/index.json': { decks: [{ slug: 'a-deck' }] }, 'sitemap.xml': sitemap([]) })
      expect(state.retiredStatus).toBe('failed')
      expect(state.retiredError).toMatch(why)
      expect(state.liveDeckSlugs).toEqual(['a-deck'])
    }
    // And the other way round: index.json / sitemap failing leaves a good retired.json alone.
    const other = await fetchFrom({ 'deck-pages/retired.json': { decks: [] }, 'deck-pages/index.json': 500, 'sitemap.xml': 404 })
    expect(other).toEqual({ retired: { decks: [], cards: [], live: [] }, retiredStatus: 'ok', liveDeckSlugs: null, liveFetchedAt: null, liveCardSlugs: null })
  })

  it('retries each file with backoff; a 404 is final', async () => {
    const waits = []
    const { impl, calls } = fakeFetch({
      'deck-pages/retired.json': (attempt) => (attempt < 2 ? 502 : { decks: [{ slug: 'old-deck' }] }),
      'deck-pages/index.json': 404,
      'sitemap.xml': () => new Error('ECONNRESET'),
    })
    const state = await fetchPublishedState({ baseUrl: BASE, fetchImpl: impl, wait: async (ms) => waits.push(ms), warn: () => {} })
    expect(state.retiredStatus).toBe('ok')
    expect(state.retired.decks).toEqual([{ slug: 'old-deck' }])
    const count = (path) => calls.filter((c) => c === `${BASE}/${path}`).length
    expect(count('deck-pages/retired.json')).toBe(3)
    expect(count('deck-pages/index.json')).toBe(1)
    expect(count('sitemap.xml')).toBe(3)
    expect(waits.filter((ms) => ms === 1000)).toHaveLength(2) // retired.json and sitemap, first retry
    expect(waits.filter((ms) => ms === 3000)).toHaveLength(2) // second retry
    expect(Math.max(...waits)).toBe(3000)
  })

  it('gives up on a fetch that hangs past the timeout', async () => {
    const hang = (url, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error(`timeout ${url.split('/').pop()}`))))
    const warnings = []
    const state = await fetchPublishedState({ baseUrl: BASE, fetchImpl: hang, timeoutMs: 20, retryDelaysMs: [], warn: (m) => warnings.push(m) })
    expect(state).toEqual({ retired: null, retiredStatus: 'failed', retiredError: 'timeout retired.json', liveDeckSlugs: null, liveFetchedAt: null, liveCardSlugs: null })
    expect(warnings).toHaveLength(3)
  })
})

describe('body size cap', () => {
  /** A Response streaming `chunks` chunks of `size` bytes; counts how many were pulled. */
  function streamed(chunks, size, headers = {}) {
    const state = { pulled: 0, cancelled: false }
    const body = new ReadableStream({
      pull(controller) {
        if (state.pulled >= chunks) return controller.close()
        state.pulled++
        controller.enqueue(new Uint8Array(size).fill(0x20))
      },
      cancel() {
        state.cancelled = true
      },
    })
    return { res: new Response(body, { status: 200, headers }), state }
  }

  it('rejects a declared Content-Length over the cap without reading the body', async () => {
    const { res, state } = streamed(100, 1024, { 'content-length': String(10 * 1024 * 1024) })
    await expect(readCappedText(res, 1024 * 1024)).rejects.toThrow(/Content-Length 10485760/)
    expect(state.pulled).toBeLessThanOrEqual(1)
  })

  it('stops streaming as soon as the body passes the cap (no or lying Content-Length)', async () => {
    const { res, state } = streamed(10_000, 64 * 1024) // 640 MB if read to the end
    await expect(readCappedText(res, 1024 * 1024)).rejects.toThrow(/body too large/)
    expect(state.pulled).toBeLessThan(20)
    expect(state.cancelled).toBe(true)
    const lying = streamed(100, 64 * 1024, { 'content-length': '10' })
    await expect(readCappedText(lying.res, 1024 * 1024)).rejects.toThrow(/body too large/)
  })

  it('reads a body under the cap, multi-byte characters across chunks included', async () => {
    const text = 'Pokémon '.repeat(5000)
    expect(await readCappedText(new Response(text), 1024 * 1024)).toBe(text)
  })

  it('an oversized retired.json is a failure (not a 404); the sitemap gets a larger cap', async () => {
    const big = JSON.stringify({ decks: [], pad: 'x'.repeat(2048) })
    const state = await fetchFrom({ 'deck-pages/retired.json': big, 'sitemap.xml': sitemap(['charizard-ex-a1-025']) + ' '.repeat(2048) }, { maxJsonBytes: 1024, maxSitemapBytes: 4096 })
    expect(state.retiredStatus).toBe('failed')
    expect(state.retiredError).toMatch(/body too large/)
    expect(state.liveCardSlugs).toEqual(['charizard-ex-a1-025'])
    expect(MAX_JSON_BYTES).toBe(5 * 1024 * 1024)
  })
})

describe('accumulateRetiredDecks', () => {
  const today = '2026-12-10'

  it('old retired ∪ (published live − current) ∪ seed, minus current, sorted by slug', () => {
    const out = accumulateRetiredDecks({
      seed: ['entei-ex', 'entei-ex-charizard'],
      published: { decks: [{ slug: 'old-deck', since: '2026-11-02' }], live: ['shared-deck', 'dropped-b'] },
      liveDeckSlugs: ['shared-deck', 'dropped-a'],
      currentSlugs: ['shared-deck', 'entei-ex-charizard', 'new-deck'],
      today,
    })
    expect(out).toEqual([
      { slug: 'dropped-a', since: today },
      { slug: 'dropped-b', since: today },
      { slug: 'entei-ex', since: null },
      { slug: 'old-deck', since: '2026-11-02' },
    ])
  })

  it('a deck that comes back is no longer retired, and keeps its first-retired date if it drops again', () => {
    const back = accumulateRetiredDecks({ published: { decks: [{ slug: 'a', since: '2026-10-01' }] }, currentSlugs: ['a'], today })
    expect(back).toEqual([])
    const again = accumulateRetiredDecks({ published: { decks: [{ slug: 'a', since: '2026-10-01' }] }, liveDeckSlugs: ['a'], currentSlugs: [], today })
    expect(again).toEqual([{ slug: 'a', since: '2026-10-01' }])
  })

  it('works with nothing published (first deploy: seed only)', () => {
    expect(accumulateRetiredDecks({ seed: ['entei-ex'], published: null, liveDeckSlugs: null, currentSlugs: [], today })).toEqual([{ slug: 'entei-ex', since: null }])
  })

  it(`caps the list at ${RETIRED_CAP}, dropping the oldest first`, () => {
    const published = { decks: Array.from({ length: RETIRED_CAP }, (_, i) => ({ slug: `deck-${String(i).padStart(4, '0')}`, since: `2026-01-${String((i % 28) + 1).padStart(2, '0')}` })) }
    const out = accumulateRetiredDecks({ seed: ['seed-deck'], published, liveDeckSlugs: ['brand-new'], currentSlugs: [], today })
    expect(out).toHaveLength(RETIRED_CAP)
    expect(out.map((r) => r.slug)).toContain('brand-new')
    expect(out.map((r) => r.slug)).not.toContain('seed-deck')
    expect(out.map((r) => r.slug)).toEqual([...out.map((r) => r.slug)].sort())
  })
})

describe('accumulateCardRenames', () => {
  it('finds published card URLs whose card now has another slug, and keeps earlier ones', () => {
    const out = accumulateCardRenames({
      published: { cards: [{ from: 'galarianzigzagoon-b4-095', id: 'B4-095', since: '2026-11-01' }, { from: 'gone-z9-001', id: 'Z9-001' }] },
      liveCardSlugs: ['charizard-a1-025', 'charizard-ex-a1-025', 'tracker', 'meta-decks'],
      cards: CARDS,
      today: '2026-12-10',
    })
    expect(out).toEqual([
      { from: 'charizard-a1-025', id: 'A1-025', since: '2026-12-10' },
      { from: 'galarianzigzagoon-b4-095', id: 'B4-095', since: '2026-11-01' },
    ])
  })
})

describe('deckRedirectsFor', () => {
  it('maps each retired slug to the best live deck (or null), skipping live slugs', () => {
    const out = deckRedirectsFor(
      [{ slug: 'entei-ex' }, { slug: 'greninja-giratina-ex' }, { slug: 'lopunny-raboot' }, { slug: 'suicune-ex-baxcalibur' }],
      LIVE_DECKS,
    )
    expect(out).toEqual([
      { from: 'entei-ex', to: 'entei-ex-charizard', name: 'Entei ex Charizard' },
      { from: 'greninja-giratina-ex', to: 'mega-greninja-ex-greninja-ex', name: 'Mega Greninja ex Greninja ex' },
      { from: 'lopunny-raboot', to: null, name: null },
    ])
  })

  it('rejects an unsafe slug', () => {
    expect(() => deckRedirectsFor([{ slug: '../x' }], LIVE_DECKS)).toThrow(/unexpected deck slug/)
  })
})

describe('deckRedirectHtml', () => {
  /** Runs the page's script with a fake location; returns the URL it replaces to. */
  function runRedirect(html, search = '', hash = '') {
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
    let replaced = null
    runInNewContext(script, { location: { search, hash, replace: (u) => (replaced = u) } })
    return replaced
  }

  it('canonical, meta refresh, location.replace and a visible link to the target deck', () => {
    const html = deckRedirectHtml({ from: 'entei-ex', to: 'entei-ex-charizard', name: 'Entei ex Charizard' })
    const url = 'https://kkuepper.github.io/pokemon-tcg/meta-decks/entei-ex-charizard'
    expect(html).toContain(`<link rel="canonical" href="${url}" />`)
    expect(html).toContain(`<meta http-equiv="refresh" content="0;url=${url}" />`)
    expect(runRedirect(html)).toBe(url)
    expect(html).toContain(`<a href="${url}">Entei ex Charizard deck</a>`)
    expect(html).toContain('<title>Entei ex Charizard Deck — Pokémon TCG Pocket</title>')
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1" />')
    expect(html).not.toMatch(/noindex/)
    // The script comes before the meta refresh, so it wins and keeps the query.
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('http-equiv="refresh"'))
  })

  it('keeps the visitor\'s query (utm_…) and hash', () => {
    const html = deckRedirectHtml({ from: 'entei-ex', to: 'entei-ex-charizard', name: 'Entei ex Charizard' })
    expect(runRedirect(html, '?utm_source=google&utm_medium=cpc', '#matchups')).toBe(
      'https://kkuepper.github.io/pokemon-tcg/meta-decks/entei-ex-charizard?utm_source=google&utm_medium=cpc#matchups',
    )
    expect(runRedirect(html, '?', '#')).toBe('https://kkuepper.github.io/pokemon-tcg/meta-decks/entei-ex-charizard')
  })

  it('falls back to /meta-decks?retired=<slug>, canonical without the parameter', () => {
    const html = deckRedirectHtml({ from: 'lopunny-raboot', to: null, name: null })
    expect(html).toContain('<link rel="canonical" href="https://kkuepper.github.io/pokemon-tcg/meta-decks" />')
    expect(html).toContain('<meta http-equiv="refresh" content="0;url=https://kkuepper.github.io/pokemon-tcg/meta-decks?retired=lopunny-raboot" />')
    expect(runRedirect(html)).toBe('https://kkuepper.github.io/pokemon-tcg/meta-decks?retired=lopunny-raboot')
    expect(runRedirect(html, '?utm_source=x', '#top')).toBe('https://kkuepper.github.io/pokemon-tcg/meta-decks?retired=lopunny-raboot&utm_source=x#top')
    expect(html).toContain('>the current meta decks</a>')
  })

  it('escapes the deck name', () => {
    const html = deckRedirectHtml({ from: 'x', to: 'a-b', name: 'Farfetch’d & <"Friends">' })
    expect(html).toContain('Farfetch’d &amp; &lt;&quot;Friends&quot;&gt; deck</a>')
    expect(html).not.toContain('<"Friends">')
  })
})

describe('planRetiredPages', () => {
  const now = new Date('2026-12-10T08:00:00Z')

  it('combines seed, published state and this build into redirects and the next retired.json', async () => {
    const { impl } = fakeFetch({
      'deck-pages/retired.json': { decks: [{ slug: 'hoopa-ex-greninja', since: '2026-12-01' }], cards: [], live: [] },
      'deck-pages/index.json': { fetchedAt: SITE_AT, decks: [{ slug: 'entei-ex-charizard' }, { slug: 'mimikyu-ex-greninja' }] },
      'sitemap.xml': sitemap(['charizard-a1-025']),
    })
    const plan = await planRetiredPages({
      floor: null,
      cards: CARDS,
      liveDecks: LIVE_DECKS,
      buildFetchedAt: BUILD_AT,
      seed: ['entei-ex', 'greninja-giratina-ex', 'suicune-ex-baxcalibur'],
      fetchState: () => fetchPublishedState({ baseUrl: BASE, fetchImpl: impl, wait: async () => {}, warn: () => {} }),
      now,
    })
    expect(plan.deckRedirects.map((r) => [r.from, r.to])).toEqual([
      ['entei-ex', 'entei-ex-charizard'],
      ['greninja-giratina-ex', 'mega-greninja-ex-greninja-ex'],
      // No Hoopa or Mimikyu deck live, and Greninja alone is not enough: /meta-decks.
      ['hoopa-ex-greninja', null],
      ['mimikyu-ex-greninja', null],
    ])
    expect(plan.cardRedirects).toEqual([{ from: 'charizard-a1-025', id: 'A1-025' }])
    const state = JSON.parse(plan.stateJson)
    expect(state.generatedAt).toBe(now.toISOString())
    expect(state.decks).toEqual([
      { slug: 'entei-ex', since: null },
      { slug: 'greninja-giratina-ex', since: null },
      { slug: 'hoopa-ex-greninja', since: '2026-12-01' },
      { slug: 'mimikyu-ex-greninja', since: '2026-12-10' },
    ])
    expect(state.live).toEqual(LIVE_DECKS.map((d) => d.slug).sort())
    expect(state.cards).toEqual([{ from: 'charizard-a1-025', id: 'A1-025', since: '2026-12-10' }])
  })

  it('builds from the seed list when retired.json is a 404, even if index.json and the sitemap fail', async () => {
    const { impl } = fakeFetch({ 'deck-pages/retired.json': 404, 'deck-pages/index.json': 500, 'sitemap.xml': 503 })
    const warnings = []
    const plan = await planRetiredPages({
      floor: null,
      cards: CARDS,
      liveDecks: LIVE_DECKS,
      seed: ['entei-ex'],
      fetchState: () => fetchPublishedState({ baseUrl: BASE, fetchImpl: impl, wait: async () => {}, warn: (m) => warnings.push(m) }),
      now,
      warn: (m) => warnings.push(m),
    })
    expect(plan.deckRedirects.map((r) => r.from)).toEqual(['entei-ex'])
    expect(JSON.parse(plan.stateJson).decks).toEqual([{ slug: 'entei-ex', since: null }])
    expect(plan.summary).toMatch(/retired\.json 404/)
    expect(warnings.join('\n')).toMatch(/starting from the seed list/)
  })

  it('refuses to build when retired.json fails for any other reason, or the fetcher throws', async () => {
    for (const answer of [500, 403, new Error('ECONNRESET'), '{ truncated']) {
      const { impl, calls } = fakeFetch({ 'deck-pages/retired.json': answer, 'deck-pages/index.json': { decks: [] } })
      const plan = planRetiredPages({
        floor: null,
        cards: CARDS,
        liveDecks: LIVE_DECKS,
        seed: ['entei-ex'],
        fetchState: () => fetchPublishedState({ baseUrl: BASE, fetchImpl: impl, wait: async () => {}, warn: () => {} }),
        now,
      })
      await expect(plan).rejects.toThrow(RetiredStateUnavailable)
      expect(calls.filter((c) => c.endsWith('retired.json'))).toHaveLength(3)
    }
    await expect(planRetiredPages({ floor: null, cards: CARDS, liveDecks: LIVE_DECKS, fetchState: async () => { throw new Error('boom') }, now })).rejects.toThrow(/boom/)
  })

  it('never publishes a retired.json that lost a slug because of a fetch error', async () => {
    // The deployed site, as successive builds would leave it: a build that throws deploys nothing.
    let site = null
    const deploy = async (fetchState, liveDecks = LIVE_DECKS) => {
      try {
        const plan = await planRetiredPages({ floor: null, cards: CARDS, liveDecks, buildFetchedAt: BUILD_AT, seed: ['entei-ex'], fetchState, now, warn: () => {} })
        site = { retired: JSON.parse(plan.stateJson), redirects: plan.deckRedirects }
        return true
      } catch (err) {
        expect(err).toBeInstanceOf(RetiredStateUnavailable)
        return false
      }
    }
    // Week 1: a deck that is in no seed list has dropped out and is recorded.
    expect(await deploy(async () => ({ retired: { decks: [{ slug: 'hoopa-ex-zoroark', since: '2026-12-01' }], cards: [], live: [] }, retiredStatus: 'ok', liveDeckSlugs: [], liveFetchedAt: SITE_AT, liveCardSlugs: [] }))).toBe(true)
    expect(site.retired.decks.map((d) => d.slug)).toContain('hoopa-ex-zoroark')
    const before = site.retired.decks.length

    // Week 2: retired.json can't be read. However the failure is reported, nothing is published…
    const live = ['entei-ex-charizard', 'newly-dropped-deck']
    for (const state of [
      { retired: null, liveDeckSlugs: live, liveCardSlugs: [] },
      { retired: null, retiredStatus: 'failed', retiredError: 'HTTP 503', liveDeckSlugs: live, liveCardSlugs: null },
      undefined,
    ]) {
      expect(await deploy(async () => state)).toBe(false)
    }
    // …so the live retired.json still has the slug and its redirect page.
    expect(site.retired.decks.map((d) => d.slug)).toContain('hoopa-ex-zoroark')
    expect(site.retired.decks.length).toBe(before)
    expect(site.redirects.map((r) => r.from)).toContain('hoopa-ex-zoroark')

    // Week 3: the site answers again; the slug is still there, plus the newly dropped deck.
    const published = site.retired
    expect(await deploy(async () => ({ retired: published, retiredStatus: 'ok', liveDeckSlugs: live, liveFetchedAt: SITE_AT, liveCardSlugs: [] }))).toBe(true)
    expect(site.retired.decks.map((d) => d.slug)).toEqual(['entei-ex', 'hoopa-ex-zoroark', 'newly-dropped-deck'])
    expect(site.redirects.map((r) => r.from)).toEqual(['entei-ex', 'hoopa-ex-zoroark', 'newly-dropped-deck'])
  })

  it('skip: no fetch at all (RETIRED_PAGES_OFFLINE=1)', async () => {
    let called = false
    const plan = await planRetiredPages({ floor: null, cards: CARDS, liveDecks: LIVE_DECKS, seed: ['entei-ex'], skip: true, fetchState: async () => (called = true), now, warn: () => {} })
    expect(called).toBe(false)
    expect(plan.deckRedirects).toHaveLength(1)
    expect(skipLiveFetch({ RETIRED_PAGES_OFFLINE: '1' })).toBe(true)
    // LIMITLESS_OFFLINE is set on every CI build step; it must not stop the state from carrying forward.
    expect(skipLiveFetch({ LIMITLESS_OFFLINE: '1' })).toBe(false)
  })
})

describe('decks live on the published site (build data older than the site)', () => {
  const now = new Date('2026-12-10T08:00:00Z')
  const OLD = '2026-12-05T04:47:15.753Z'
  const NEW = '2026-12-07T17:41:20.243Z'
  // pikachu-ex-pawmot is live on the site, not in this build, and (as in the
  // old seed) wrongly in the earlier retired state; newer-deck is only live.
  const siteLive = [...LIVE_DECKS.map((d) => d.slug), 'pikachu-ex-pawmot', 'newer-deck']
  const published = (over = {}) => async () => ({
    retired: { decks: [{ slug: 'pikachu-ex-pawmot', since: '2026-12-10' }, { slug: 'hoopa-ex-greninja', since: '2026-12-01' }], cards: [], live: ['from-retired-live'] },
    retiredStatus: 'ok',
    liveDeckSlugs: siteLive,
    liveFetchedAt: NEW,
    liveCardSlugs: [],
    ...over,
  })
  const plan = (buildFetchedAt, fetchState, warn = () => {}) =>
    planRetiredPages({ floor: null, seed: ['entei-ex'], cards: CARDS, liveDecks: LIVE_DECKS, buildFetchedAt, fetchState, now, warn })

  it('older build: no redirect, not retired, kept in live, with a warning', async () => {
    const warnings = []
    const p = await plan(OLD, published(), (m) => warnings.push(m))
    const keep = ['from-retired-live', 'newer-deck', 'pikachu-ex-pawmot']
    expect(p.keptLive).toEqual(keep)
    const from = p.deckRedirects.map((r) => r.from)
    for (const s of keep) expect(from).not.toContain(s)
    expect(from).toEqual(['entei-ex', 'hoopa-ex-greninja'])
    const state = JSON.parse(p.stateJson)
    expect(state.decks.map((d) => d.slug)).toEqual(['entei-ex', 'hoopa-ex-greninja'])
    expect(state.live).toEqual([...LIVE_DECKS.map((d) => d.slug), ...keep].sort())
    expect(warnings.join('\n')).toMatch(/older than the published site's .* 3 deck\(s\) .*: from-retired-live, newer-deck, pikachu-ex-pawmot/)
    expect(p.summary).toMatch(/3 published deck\(s\) kept live/)
  })

  it('build as new or newer: a deck live on the site but not in this build has dropped out, and is retired', async () => {
    // This is how retirements are found: refusing these would never retire anything.
    for (const buildFetchedAt of [NEW, '2026-12-14T06:00:00Z']) {
      const p = await plan(buildFetchedAt, published())
      expect(p.keptLive).toEqual([])
      expect(p.deckRedirects.map((r) => r.from)).toEqual(['entei-ex', 'from-retired-live', 'hoopa-ex-greninja', 'newer-deck', 'pikachu-ex-pawmot'])
      expect(JSON.parse(p.stateJson).live).toEqual(LIVE_DECKS.map((d) => d.slug).sort())
    }
  })

  it('published index.json unreadable or undated, or no build date: prior live decks are carried forward, retired ones stay retired', async () => {
    const warnings = []
    for (const [buildFetchedAt, over, why] of [
      [OLD, { liveDeckSlugs: null, liveFetchedAt: null }, /index\.json not read/],
      [OLD, { liveFetchedAt: null }, /fetchedAt is missing/],
      [OLD, { liveFetchedAt: 'yesterday-ish' }, /not a date \(yesterday-ish\)/],
      [null, {}, /this build's fetchedAt is missing/],
      ['soon', {}, /this build's fetchedAt is not a date \(soon\)/],
    ]) {
      warnings.length = 0
      const p = await plan(buildFetchedAt, published(over), (m) => warnings.push(m))
      // Earlier `live` (and, if readable, the site's index): kept as live, no redirect.
      const keep = over.liveDeckSlugs === null ? ['from-retired-live'] : ['from-retired-live', 'newer-deck']
      expect(p.keptLive).toEqual(keep)
      const from = p.deckRedirects.map((r) => r.from)
      for (const s of keep) expect(from).not.toContain(s)
      const state = JSON.parse(p.stateJson)
      expect(state.live).toEqual([...LIVE_DECKS.map((d) => d.slug), ...keep].sort())
      // Already retired in the published state: stays retired, even though the site's index lists it.
      expect(from).toEqual(['entei-ex', 'hoopa-ex-greninja', 'pikachu-ex-pawmot'])
      expect(state.decks).toEqual([
        { slug: 'entei-ex', since: null },
        { slug: 'hoopa-ex-greninja', since: '2026-12-01' },
        { slug: 'pikachu-ex-pawmot', since: '2026-12-10' },
      ])
      expect(warnings.join('\n')).toMatch(why)
      expect(warnings.join('\n')).toMatch(/can't tell whether this build's deck data is at least as new/)
      expect(p.summary).toMatch(/kept live \(can't tell if build data is as new as the site\)/)
    }
  })

  it('index.json unreadable, published retired.json has the decks an earlier older build kept live: none is retired', async () => {
    // First deploy: an older build keeps the site's newer decks live and lists them in `live`.
    const first = JSON.parse((await plan(OLD, published())).stateJson)
    expect(first.live).toEqual(expect.arrayContaining(['newer-deck', 'pikachu-ex-pawmot', 'from-retired-live']))
    // Next deploy: the same older data again, and index.json can't be read.
    const unreadable = async () => ({ retired: first, retiredStatus: 'ok', liveDeckSlugs: null, liveFetchedAt: null, liveCardSlugs: null })
    const second = await plan(OLD, unreadable)
    expect(second.keptLive).toEqual(['from-retired-live', 'newer-deck', 'pikachu-ex-pawmot'])
    expect(second.deckRedirects.map((r) => r.from)).toEqual(['entei-ex', 'hoopa-ex-greninja'])
    const state = JSON.parse(second.stateJson)
    expect(state.decks.map((d) => d.slug)).toEqual(['entei-ex', 'hoopa-ex-greninja'])
    expect(state.live).toEqual(first.live)
    // Same from the cache when the published retired.json fails too.
    const cached = await planRetiredPages({
      floor: null, seed: ['entei-ex'], cards: CARDS, liveDecks: LIVE_DECKS, buildFetchedAt: OLD, now, warn: () => {},
      fetchState: async () => ({ retired: null, retiredStatus: 'failed', retiredError: 'HTTP 503', liveDeckSlugs: null, liveCardSlugs: null }),
      loadCache: () => ({ status: 'ok', value: first }),
    })
    expect(cached.keptLive).toEqual(second.keptLive)
    expect(JSON.parse(cached.stateJson).live).toEqual(first.live)
    // And a later build that is shown to be newer retires the ones that really dropped out.
    const later = await plan('2026-12-14T06:00:00Z', async () => ({ retired: state, retiredStatus: 'ok', liveDeckSlugs: LIVE_DECKS.map((d) => d.slug), liveFetchedAt: OLD, liveCardSlugs: [] }))
    expect(later.keptLive).toEqual([])
    expect(later.deckRedirects.map((r) => r.from)).toEqual(['entei-ex', 'from-retired-live', 'hoopa-ex-greninja', 'newer-deck', 'pikachu-ex-pawmot'])
  })

  it('undated build: nothing live on the site or in the earlier `live` is retired; a first deploy has nothing to carry', async () => {
    for (const buildFetchedAt of [null, undefined, '', 'not-a-date']) {
      const p = await plan(buildFetchedAt, published())
      expect(p.keptLive).toEqual(['from-retired-live', 'newer-deck'])
      expect(p.deckRedirects.map((r) => r.from)).toEqual(['entei-ex', 'hoopa-ex-greninja', 'pikachu-ex-pawmot'])
    }
    // First deploy (retired.json 404, no cache, empty snapshot `live`), index unreadable: only this build counts.
    const first = await plan(null, async () => ({ retired: null, retiredStatus: 'missing', liveDeckSlugs: null, liveCardSlugs: null }))
    expect(first.keptLive).toEqual([])
    expect(JSON.parse(first.stateJson).live).toEqual(LIVE_DECKS.map((d) => d.slug).sort())
  })

  it('equal dates count as "as new": site-only decks are retired', async () => {
    const p = await plan(NEW, published())
    expect(p.keptLive).toEqual([])
    expect(p.deckRedirects.map((r) => r.from)).toContain('newer-deck')
    // The same instant written with an offset is still equal.
    const q = await plan('2026-12-07T18:41:20.243+01:00', published())
    expect(q.keptLive).toEqual([])
  })

  it('a kept deck is retired by the next build with newer data if it really dropped out', async () => {
    const first = await plan(OLD, published())
    const site = JSON.parse(first.stateJson)
    // Next week: the older build was deployed (its decks are what the site lists), then a fresh build without pikachu-ex-pawmot.
    const next = await plan('2026-12-14T06:00:00Z', async () => ({ retired: site, retiredStatus: 'ok', liveDeckSlugs: LIVE_DECKS.map((d) => d.slug), liveFetchedAt: OLD, liveCardSlugs: [] }))
    expect(JSON.parse(next.stateJson).decks).toEqual(expect.arrayContaining([{ slug: 'pikachu-ex-pawmot', since: '2026-12-10' }, { slug: 'newer-deck', since: '2026-12-10' }]))
    expect(next.deckRedirects.map((r) => r.from)).toContain('pikachu-ex-pawmot')
  })

  it('the committed data against the published index (fixture): no redirect for any deck live on the site, even one in the seed', async () => {
    // A local `npm run build` of the committed deck data while the site has newer data (the reviewer's case).
    const liveDecks = DECK_INDEX.decks.map((d) => ({ slug: d.slug, name: d.name, games: d.games }))
    const siteSlugs = LIVE_INDEX.decks.map((d) => d.slug)
    expect(Date.parse(DECK_INDEX.fetchedAt)).toBeLessThan(Date.parse(LIVE_INDEX.fetchedAt))
    // Even with every site deck wrongly in the snapshot, as the old seed had 8 of them.
    const floor = mergeRetiredStates([SEED_STATE, { decks: siteSlugs.map((slug) => ({ slug, since: '2026-12-10' })) }])
    const p = await planRetiredPages({
      cards: CARDS,
      liveDecks,
      buildFetchedAt: DECK_INDEX.fetchedAt,
      floor,
      fetchState: async () => ({ retired: null, retiredStatus: 'missing', liveDeckSlugs: siteSlugs, liveFetchedAt: LIVE_INDEX.fetchedAt, liveCardSlugs: [] }),
      now,
      warn: () => {},
    })
    const from = new Set(p.deckRedirects.map((r) => r.from))
    for (const s of siteSlugs) expect(from.has(s), s).toBe(false)
    for (const s of ['mega-diancie-ex-carbink', 'mega-lucario-ex-greninja', 'mega-mewtwo-x-ex-mew-ex', 'mega-rayquaza-ex-dragonair', 'melmetal-mega-skarmory-ex', 'miraidon-ex-magnezone', 'pikachu-ex-pawmot', 'umbreon-greninja']) {
      expect(p.keptLive).toContain(s)
    }
    expect(p.deckRedirects.find((r) => r.from === 'entei-ex')?.to).toBe('entei-ex-charizard')
    // And nothing the seed has is lost.
    const slugs = JSON.parse(p.stateJson).decks.map((d) => d.slug)
    for (const s of SEED_SLUGS) if (!liveDecks.some((d) => d.slug === s)) expect(slugs).toContain(s)
  })
})

describe('cached retired.json (RETIRED_STATE_CACHE)', () => {
  const now = new Date('2026-12-10T08:00:00Z')
  const PUBLISHED = { decks: [{ slug: 'hoopa-ex-zoroark', since: '2026-12-01' }, { slug: 'old-deck', since: '2026-11-01' }], cards: [], live: ['entei-ex-charizard'] }
  const CACHED = { decks: [{ slug: 'hoopa-ex-zoroark', since: '2026-11-20' }, { slug: 'cached-only', since: '2026-11-25' }], cards: [{ from: 'charizard-a1-025', id: 'A1-025', since: '2026-11-25' }], live: ['cached-live-deck'] }
  const cacheOk = (value = CACHED) => () => ({ status: 'ok', value })
  const fetchWith = (retired) => async () => {
    const { impl } = fakeFetch({ 'deck-pages/retired.json': retired, 'deck-pages/index.json': { fetchedAt: SITE_AT, decks: [] }, 'sitemap.xml': sitemap([]) })
    return fetchPublishedState({ baseUrl: BASE, fetchImpl: impl, wait: async () => {}, warn: () => {} })
  }
  const plan = (opts) => {
    const warnings = []
    const result = planRetiredPages({ floor: null, cards: CARDS, liveDecks: LIVE_DECKS, buildFetchedAt: BUILD_AT, seed: ['entei-ex'], now, warn: (m) => warnings.push(m), ...opts })
    return { result, warnings }
  }
  const slugsOf = (p) => JSON.parse(p.stateJson).decks.map((d) => d.slug)

  let dir
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'retired-cache-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('live fails, cache ok: builds on the cache, never shorter than it', async () => {
    for (const answer of [500, new Error('ECONNRESET'), '{ truncated', { no: 'decks' }]) {
      const { result, warnings } = plan({ fetchState: fetchWith(answer), loadCache: cacheOk() })
      const p = await result
      const slugs = slugsOf(p)
      for (const d of CACHED.decks) expect(slugs).toContain(d.slug)
      // Its `live` list still turns into retirements.
      expect(slugs).toEqual(['cached-live-deck', 'cached-only', 'entei-ex', 'hoopa-ex-zoroark'])
      expect(JSON.parse(p.stateJson).cards.map((c) => c.from)).toEqual(['charizard-a1-025'])
      expect(warnings.join('\n')).toMatch(/building on the cached copy/)
      expect(p.summary).toMatch(/published retired\.json ✗, cached copy ✓/)
    }
    // A fetcher that throws falls back too.
    const p = await plan({ fetchState: async () => { throw new Error('boom') }, loadCache: cacheOk() }).result
    expect(slugsOf(p)).toContain('cached-only')
  })

  it('live fails, no usable cache: refuses to build', async () => {
    const missing = () => ({ status: 'missing' })
    const broken = () => ({ status: 'failed', error: 'not valid JSON' })
    const throwing = () => { throw new Error('EACCES') }
    for (const loadCache of [missing, broken, throwing, () => ({ status: 'ok' }), () => undefined]) {
      await expect(plan({ fetchState: fetchWith(503), loadCache }).result).rejects.toThrow(RetiredStateUnavailable)
    }
    await expect(plan({ fetchState: async () => { throw new Error('boom') }, loadCache: missing }).result).rejects.toThrow(/boom/)
    await expect(plan({ fetchState: fetchWith(503), loadCache: broken }).result).rejects.toThrow(/no usable cached copy \(not valid JSON\)/)
  })

  it('live 404, no cache: first deploy, seed list', async () => {
    const { result, warnings } = plan({ fetchState: fetchWith(404) })
    expect(slugsOf(await result)).toEqual(['entei-ex'])
    expect(warnings.join('\n')).toMatch(/starting from the seed list/)
  })

  it('live 404, cache exists: builds on the cache', async () => {
    const { result, warnings } = plan({ fetchState: fetchWith(404), loadCache: cacheOk() })
    expect(slugsOf(await result)).toEqual(['cached-live-deck', 'cached-only', 'entei-ex', 'hoopa-ex-zoroark'])
    expect(warnings.join('\n')).toMatch(/HTTP 404\), but a cached copy exists/)
  })

  it('live ok, cache older: the union, with the earliest since', async () => {
    const { result } = plan({ fetchState: fetchWith(PUBLISHED), loadCache: cacheOk() })
    const state = JSON.parse((await result).stateJson)
    expect(state.decks).toEqual([
      { slug: 'cached-live-deck', since: '2026-12-10' },
      { slug: 'cached-only', since: '2026-11-25' },
      { slug: 'entei-ex', since: null },
      { slug: 'hoopa-ex-zoroark', since: '2026-11-20' },
      { slug: 'old-deck', since: '2026-11-01' },
    ])
  })

  it('an invalid cache is ignored, with a warning', async () => {
    writeFileSync(join(dir, 'garbage.json'), '{ nope')
    writeFileSync(join(dir, 'shape.json'), JSON.stringify({ decks: 'all of them' }))
    for (const name of ['garbage.json', 'shape.json']) {
      const loadCache = () => readRetiredStateFile(join(dir, name))
      const { result, warnings } = plan({ fetchState: fetchWith(PUBLISHED), loadCache })
      expect(slugsOf(await result)).toEqual(['entei-ex', 'hoopa-ex-zoroark', 'old-deck'])
      expect(warnings.join('\n')).toMatch(/cached deck-pages\/retired\.json is not usable/)
      await expect(plan({ fetchState: fetchWith(500), loadCache }).result).rejects.toThrow(RetiredStateUnavailable)
    }
  })

  it('readRetiredStateFile: missing, invalid, oversized and valid files', () => {
    expect(readRetiredStateFile(null)).toEqual({ status: 'missing' })
    expect(readRetiredStateFile(join(dir, 'nope.json'))).toEqual({ status: 'missing' })
    writeFileSync(join(dir, 'bad.json'), 'not json')
    expect(readRetiredStateFile(join(dir, 'bad.json'))).toEqual({ status: 'failed', error: 'not valid JSON' })
    writeFileSync(join(dir, 'arr.json'), '[]')
    expect(readRetiredStateFile(join(dir, 'arr.json')).status).toBe('failed')
    writeFileSync(join(dir, 'big.json'), JSON.stringify(CACHED))
    expect(readRetiredStateFile(join(dir, 'big.json'), 10)).toMatchObject({ status: 'failed', error: expect.stringMatching(/too large/) })
    // Same checks as the published file: unsafe rows are dropped.
    writeFileSync(join(dir, 'ok.json'), JSON.stringify({ ...CACHED, decks: [...CACHED.decks, { slug: '../etc' }] }))
    expect(readRetiredStateFile(join(dir, 'ok.json'))).toEqual({ status: 'ok', value: parseRetiredState(CACHED) })
  })

  it('reads back what the build writes', async () => {
    const p = await plan({ fetchState: fetchWith(PUBLISHED) }).result
    writeFileSync(join(dir, 'retired.json'), p.stateJson)
    const { result } = plan({ fetchState: fetchWith(500), loadCache: () => readRetiredStateFile(join(dir, 'retired.json')) })
    expect(slugsOf(await result)).toEqual(slugsOf(p))
  })

  it('skip (RETIRED_PAGES_OFFLINE=1) still uses the cache and the snapshot, without fetching', async () => {
    let called = false
    const { result } = plan({ skip: true, fetchState: async () => (called = true), loadCache: cacheOk(), floor: { decks: [{ slug: 'snap-deck', since: null }], cards: [], live: [] } })
    const p = await result
    expect(called).toBe(false)
    expect(slugsOf(p)).toEqual(['cached-only', 'entei-ex', 'hoopa-ex-zoroark', 'snap-deck'])
    // Nothing shows this build is as new as the site, so the cache's `live` is carried forward, not retired.
    expect(p.keptLive).toEqual(['cached-live-deck'])
    expect(JSON.parse(p.stateJson).live).toContain('cached-live-deck')
    expect(p.summary).toMatch(/skipped \(RETIRED_PAGES_OFFLINE=1\)/)
  })

  it('mergeRetiredStates: union of decks, cards and live, earliest since, nulls skipped', () => {
    expect(mergeRetiredStates([null, { decks: [{ slug: 'a', since: null }, { slug: 'b', since: '2026-12-01' }], cards: [], live: ['x'] }, { decks: [{ slug: 'a', since: '2026-11-01' }, { slug: 'b', since: '2026-12-05' }], live: ['y', 'x'] }])).toEqual({
      decks: [{ slug: 'a', since: '2026-11-01' }, { slug: 'b', since: '2026-12-01' }],
      cards: [],
      live: ['x', 'y'],
    })
  })
})

describe('committed snapshot (scripts/retiredState.seed.json)', () => {
  it('is valid, unioned into every build, and not where writeSnapshot cleans up', async () => {
    expect(SEED_STATE.decks.length).toBeGreaterThan(0)
    expect(SEED_STATE_PATH).not.toMatch(/public[\\/]deck-pages/)
    const raw = JSON.parse(readFileSync(SEED_STATE_PATH, 'utf8'))
    expect(parseRetiredState(raw).decks).toHaveLength(raw.decks.length)
    // The seed list is derived from it.
    expect(SEED_SLUGS).toEqual(SEED_STATE.decks.map((d) => d.slug))
    const plan = await planRetiredPages({ cards: CARDS, liveDecks: [], seed: [], fetchState: async () => ({ retired: null, retiredStatus: 'missing' }), warn: () => {} })
    const slugs = JSON.parse(plan.stateJson).decks.map((d) => d.slug)
    for (const d of SEED_STATE.decks) expect(slugs).toContain(d.slug)
  })
})

describe(`the ${RETIRED_CAP}-entry cap`, () => {
  const now = new Date('2026-12-10T08:00:00Z')
  const deck = (i, since) => ({ slug: `deck-${String(i).padStart(3, '0')}`, since })

  it('evicts oldest first (seed entries before dated ones) and logs what it dropped', async () => {
    const published = { decks: [deck(1, null), deck(2, '2026-11-01'), deck(3, '2026-11-02'), deck(4, '2026-11-03')], cards: [], live: [] }
    const warnings = []
    const plan = await planRetiredPages({
      floor: null,
      cards: CARDS,
      liveDecks: LIVE_DECKS,
      seed: [],
      cap: 4,
      buildFetchedAt: BUILD_AT,
      fetchState: async () => ({ retired: published, retiredStatus: 'ok', liveDeckSlugs: ['new-a', 'new-b'], liveFetchedAt: SITE_AT, liveCardSlugs: [] }),
      now,
      warn: (m) => warnings.push(m),
    })
    expect(JSON.parse(plan.stateJson).decks.map((d) => d.slug)).toEqual(['deck-003', 'deck-004', 'new-a', 'new-b'])
    expect(warnings.join('\n')).toMatch(/cap dropped 2 oldest retired deck URL\(s\): deck-001 \(seed\), deck-002 \(2026-11-01\)/)
  })

  it('throws if a newer slug would be dropped while an older one is kept', () => {
    const prior = { decks: [deck(1, '2026-11-01'), deck(2, '2026-12-01')] }
    const wrong = [deck(1, '2026-11-01'), deck(3, '2026-12-10')]
    expect(() => assertNoDeckLost(prior, wrong, [], { cap: 2, warn: () => {} })).toThrow(/cap would drop deck-002, newer than kept entries from 2026-11-01/)
    // A seed entry (null) kept while a dated one goes is just as wrong.
    expect(() => assertNoDeckLost({ decks: [deck(1, null), deck(2, '2026-11-01')] }, [deck(1, null), deck(3, '2026-12-10')], [], { cap: 2, warn: () => {} })).toThrow(/newer than kept entries from the seed list/)
    // Below the cap any loss throws.
    expect(() => assertNoDeckLost(prior, [deck(2, '2026-12-01')], [], { cap: 5 })).toThrow(/would drop deck-001/)
  })

  it('a slug that is live again leaves the list, full or not, without counting as a loss', () => {
    const warn = []
    const prior = { decks: [deck(1, '2026-11-01'), deck(2, '2026-12-01')] }
    expect(() => assertNoDeckLost(prior, [deck(1, '2026-11-01'), deck(3, '2026-12-10')], ['deck-002'], { cap: 2, warn: (m) => warn.push(m) })).not.toThrow()
    expect(() => assertNoDeckLost(prior, [deck(1, '2026-11-01')], ['deck-002'], { cap: 5 })).not.toThrow()
    expect(warn).toEqual([])
  })

  it(`at the real cap: ${RETIRED_CAP} old + 100 new evicts exactly the 100 oldest`, async () => {
    const published = { decks: Array.from({ length: RETIRED_CAP }, (_, i) => deck(i, i < 50 ? null : `2026-${String(1 + Math.floor(i / 50)).padStart(2, '0')}-01`)), cards: [], live: [] }
    const fresh = Array.from({ length: 100 }, (_, i) => `fresh-${i}`)
    const warnings = []
    const plan = await planRetiredPages({ floor: null, cards: CARDS, liveDecks: LIVE_DECKS, seed: [], buildFetchedAt: BUILD_AT, fetchState: async () => ({ retired: published, retiredStatus: 'ok', liveDeckSlugs: fresh, liveFetchedAt: SITE_AT, liveCardSlugs: [] }), now, warn: (m) => warnings.push(m) })
    const slugs = JSON.parse(plan.stateJson).decks.map((d) => d.slug)
    expect(slugs).toHaveLength(RETIRED_CAP)
    for (const s of fresh) expect(slugs).toContain(s)
    for (let i = 0; i < 100; i++) expect(slugs).not.toContain(deck(i).slug)
    expect(warnings.join('\n')).toMatch(/cap dropped 100 oldest/)
  })
})

describe('committed seed list', () => {
  const slugSet = (index) => new Set(index.decks.map((d) => d.slug))

  it('lists no deck that is live on the published site (fixture of its index.json)', () => {
    expect(LIVE_INDEX.decks.length).toBeGreaterThan(0)
    const live = slugSet(LIVE_INDEX)
    expect(SEED_SLUGS.filter((s) => live.has(s))).toEqual([])
    expect(SEED_STATE.live).toEqual([])
  })

  it('lists no deck of the committed index, unless the newer published snapshot has retired it', () => {
    const committed = slugSet(DECK_INDEX)
    const overlap = SEED_SLUGS.filter((s) => committed.has(s))
    if (Date.parse(DECK_INDEX.fetchedAt) >= Date.parse(LIVE_INDEX.fetchedAt)) {
      // The committed data is the newest the repo knows: no overlap at all.
      expect(overlap).toEqual([])
    } else {
      // Committed data older than the site: a deck it still has may have left
      // since, but only one the published snapshot no longer lists.
      const live = slugSet(LIVE_INDEX)
      for (const s of overlap) expect(live.has(s), s).toBe(false)
    }
  })

  it('gives every entry a real since date, and no seed-only slugs exist', () => {
    for (const d of SEED_STATE.decks) expect(d.since, d.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(existsSync(fileURLToPath(new URL('./retiredDeckSlugs.json', import.meta.url)))).toBe(false)
  })

  it('has safe, unique, sorted slugs including the known high-traffic ones', () => {
    expect(SEED_SLUGS.length).toBeGreaterThan(0)
    for (const s of SEED_SLUGS) expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    expect(new Set(SEED_SLUGS).size).toBe(SEED_SLUGS.length)
    expect([...SEED_SLUGS].sort()).toEqual(SEED_SLUGS)
    expect(SEED_SLUGS).toEqual(expect.arrayContaining(['entei-ex', 'greninja-giratina-ex']))
  })

  it('seed slugs that are live decks in the committed snapshot are skipped, the rest redirect to live decks', () => {
    const live = DECK_INDEX.decks.map((d) => ({ slug: d.slug, name: d.name, games: d.games }))
    const liveSlugs = new Set(live.map((d) => d.slug))
    const retired = accumulateRetiredDecks({ seed: SEED_SLUGS, currentSlugs: [...liveSlugs], today: '2026-12-10' })
    const redirects = deckRedirectsFor(retired, live)
    for (const r of redirects) {
      expect(liveSlugs.has(r.from)).toBe(false)
      if (r.to !== null) expect(liveSlugs.has(r.to)).toBe(true)
    }
    const skipped = SEED_SLUGS.filter((s) => liveSlugs.has(s))
    expect(redirects).toHaveLength(SEED_SLUGS.length - skipped.length)
    expect(redirects.find((r) => r.from === 'entei-ex')?.to).toBe('entei-ex-charizard')
  })
})

describe('sitemap', () => {
  it('never lists a retired deck URL', () => {
    const live = DECK_INDEX.decks.map((d) => d.slug)
    const retired = accumulateRetiredDecks({ seed: SEED_SLUGS, liveDeckSlugs: ['gone-deck'], currentSlugs: live, today: '2026-12-10' })
    expect(retired.length).toBeGreaterThan(0)
    const xml = buildSitemap(CARDS, DECK_INDEX)
    const committed = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
    for (const { slug } of retired) {
      expect(xml).not.toContain(`<loc>${pageUrl(deckPagePath(slug))}</loc>`)
      expect(committed).not.toContain(`<loc>${pageUrl(deckPagePath(slug))}</loc>`)
    }
    expect(readDeckIndex().decks.length).toBe(DECK_INDEX.decks.length)
  })
})

describe('prerender with retired deck pages', () => {
  const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <title>Old title</title>
    <meta name="description" content="Old description" />
    <link rel="canonical" href="https://kkuepper.github.io/pokemon-tcg/" />
    <meta property="og:title" content="Old title" />
    <meta property="og:description" content="Old description" />
    <meta property="og:url" content="https://kkuepper.github.io/pokemon-tcg/" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="Old title" />
    <meta name="twitter:description" content="Old description" />
    <meta name="build-time" content="1764000000000">
  </head>
  <body><div id="app"></div></body>
</html>
`
  const deckRoutes = LIVE_DECKS.map((d) => ({ path: deckPagePath(d.slug), title: `${d.name} Deck`, description: `${d.name} deck page` }))
  let dist
  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'retired-pages-'))
    writeFileSync(join(dist, 'index.html'), TEMPLATE)
  })
  afterEach(() => rmSync(dist, { recursive: true, force: true }))
  const run = (deckRedirects, warn = () => {}) => prerender({ distDir: dist, cards: CARDS, redirects: [], warn, deckRoutes, deckRedirects })

  it('writes the redirect at meta-decks/<slug>/index.html and meta-decks/<slug>.html, like the live deck pages', () => {
    const written = run(deckRedirectsFor([{ slug: 'entei-ex' }, { slug: 'lopunny-raboot' }], LIVE_DECKS))
    expect(written).toContain('meta-decks/entei-ex/index.html')
    for (const file of ['meta-decks/entei-ex/index.html', 'meta-decks/entei-ex.html']) {
      expect(readFileSync(join(dist, file), 'utf8')).toContain('<link rel="canonical" href="https://kkuepper.github.io/pokemon-tcg/meta-decks/entei-ex-charizard" />')
    }
    expect(existsSync(join(dist, 'meta-decks', 'entei-ex-charizard', 'index.html'))).toBe(true)
    expect(existsSync(join(dist, 'meta-decks', 'entei-ex-charizard.html'))).toBe(true)
    expect(readFileSync(join(dist, 'meta-decks', 'lopunny-raboot.html'), 'utf8')).toContain('href="https://kkuepper.github.io/pokemon-tcg/meta-decks"')
  })

  it('never writes a redirect over a live deck page', () => {
    const warnings = []
    run([{ from: 'entei-ex-charizard', to: 'mega-charizard-y-ex-entei-ex', name: 'x' }], (m) => warnings.push(m))
    const page = readFileSync(join(dist, 'meta-decks', 'entei-ex-charizard', 'index.html'), 'utf8')
    expect(page).toContain('<title>Entei ex Charizard Deck</title>')
    expect(page).not.toContain('http-equiv="refresh"')
    expect(readFileSync(join(dist, 'meta-decks', 'entei-ex-charizard.html'), 'utf8')).toBe(page)
    expect(warnings.join('\n')).toMatch(/entei-ex-charizard: a live page uses that URL/)
  })

  it('writes no redirect file for a deck live on the published site when the build data is older', async () => {
    const plan = await planRetiredPages({
      floor: null,
      seed: ['entei-ex', 'pikachu-ex-pawmot'],
      cards: CARDS,
      liveDecks: LIVE_DECKS,
      buildFetchedAt: '2026-12-05T00:00:00Z',
      fetchState: async () => ({ retired: null, retiredStatus: 'missing', liveDeckSlugs: ['pikachu-ex-pawmot'], liveFetchedAt: '2026-12-07T00:00:00Z', liveCardSlugs: [] }),
      warn: () => {},
    })
    run(plan.deckRedirects)
    expect(existsSync(join(dist, 'meta-decks', 'pikachu-ex-pawmot', 'index.html'))).toBe(false)
    expect(existsSync(join(dist, 'meta-decks', 'pikachu-ex-pawmot.html'))).toBe(false)
    expect(existsSync(join(dist, 'meta-decks', 'entei-ex.html'))).toBe(true)
  })

  it('refuses a redirect to a deck that has no page in this build', () => {
    expect(() => run([{ from: 'entei-ex', to: 'not-live-deck', name: 'x' }])).toThrow(/not a live deck page/)
  })

  it('writes auto-detected card renames through the existing card redirect pages', () => {
    prerender({ distDir: dist, cards: CARDS, redirects: [{ from: 'charizard-a1-025', id: 'A1-025' }], warn: () => {}, deckRoutes })
    const html = readFileSync(join(dist, 'charizard-a1-025.html'), 'utf8')
    expect(html).toContain(`<link rel="canonical" href="${pageUrl(`/${cardToSlug(CARDS[0])}`)}" />`)
  })
})

describe('404.html deck matcher', () => {
  const page404 = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8')
  const source = readFileSync(new URL('../src/utils/deckMatch.js', import.meta.url), 'utf8')

  /** Runs the 404 page's script for `path` with a fake location and fetch; resolves with the replaced URL. */
  function run404(html, path, { index = { decks: LIVE_DECKS }, retired = 404, fetchFails = false, search = '', hash = '', fetched = [] } = {}) {
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
    return new Promise((resolveUrl) => {
      const location = {
        protocol: 'https:',
        hostname: 'kkuepper.github.io',
        port: '',
        pathname: path,
        search,
        hash,
        replace: (url) => resolveUrl(url),
      }
      const fetch = async (url) => {
        fetched.push(url)
        if (fetchFails) throw new Error('offline')
        if (url.endsWith('retired.json')) {
          if (retired instanceof Error) throw retired
          if (typeof retired === 'number') return { ok: false, status: retired, json: async () => null }
          return { ok: true, json: async () => (typeof retired === 'string' ? JSON.parse(retired) : retired) }
        }
        return { ok: true, json: async () => index }
      }
      runInNewContext(script, { window: { location, fetch }, fetch, setTimeout: () => {}, Array, Error, String })
    })
  }

  it('the committed 404.html runs the plain SPA redirect until the build inlines the matcher', async () => {
    expect(await run404(page404, '/pokemon-tcg/meta-decks/entei-ex')).toBe('https://kkuepper.github.io/pokemon-tcg/?/meta-decks/entei-ex')
  })

  it('the built 404.html sends an unknown deck slug to the best live deck, else /meta-decks', async () => {
    const built = inlineDeckMatch(page404, source)
    expect(built).not.toContain('// DECK_MATCH')
    expect(await run404(built, '/pokemon-tcg/meta-decks/greninja-giratina-ex')).toBe('/pokemon-tcg/meta-decks/mega-greninja-ex-greninja-ex')
    expect(await run404(built, '/pokemon-tcg/meta-decks/Entei-EX/')).toBe('/pokemon-tcg/meta-decks/entei-ex-charizard')
    expect(await run404(built, '/pokemon-tcg/meta-decks/lopunny-raboot')).toBe('/pokemon-tcg/meta-decks?retired=lopunny-raboot')
  })

  it('keeps the visitor\'s query and hash', async () => {
    const built = inlineDeckMatch(page404, source)
    const opts = { search: '?utm_source=google&ref=a', hash: '#list' }
    expect(await run404(built, '/pokemon-tcg/meta-decks/entei-ex', opts)).toBe('/pokemon-tcg/meta-decks/entei-ex-charizard?utm_source=google&ref=a#list')
    expect(await run404(built, '/pokemon-tcg/meta-decks/lopunny-raboot', opts)).toBe('/pokemon-tcg/meta-decks?retired=lopunny-raboot&utm_source=google&ref=a#list')
    // The plain SPA redirect already carried them.
    expect(await run404(built, '/pokemon-tcg/tracker', opts)).toBe('https://kkuepper.github.io/pokemon-tcg/?/tracker&utm_source=google~and~ref=a#list')
  })

  it('falls through to the SPA redirect when the index cannot be loaded, and for other paths', async () => {
    const built = inlineDeckMatch(page404, source)
    expect(await run404(built, '/pokemon-tcg/meta-decks/entei-ex', { fetchFails: true })).toBe('https://kkuepper.github.io/pokemon-tcg/?/meta-decks/entei-ex')
    expect(await run404(built, '/pokemon-tcg/meta-decks/entei-ex', { index: { nope: 1 } })).toBe('https://kkuepper.github.io/pokemon-tcg/?/meta-decks/entei-ex')
    expect(await run404(built, '/pokemon-tcg/charizard-a1-025')).toBe('https://kkuepper.github.io/pokemon-tcg/?/charizard-a1-025')
  })

  it('a deck retired.json keeps live (in live, not retired) goes to the neutral note, never another deck', async () => {
    const built = inlineDeckMatch(page404, source)
    // entei-ex would match entei-ex-charizard; kept live it must not.
    const retired = { decks: [{ slug: 'greninja-giratina-ex', since: '2026-12-01' }], cards: [], live: ['entei-ex', 'greninja-giratina-ex', 'entei-ex-charizard'] }
    const opts = { retired, search: '?utm_source=google', hash: '#list' }
    expect(await run404(built, '/pokemon-tcg/meta-decks/entei-ex', opts)).toBe('/pokemon-tcg/meta-decks?retired=entei-ex&utm_source=google#list')
    expect(await run404(built, '/pokemon-tcg/meta-decks/Entei-EX/', { retired })).toBe('/pokemon-tcg/meta-decks?retired=entei-ex')
    // Listed as retired too: the matcher decides as before.
    expect(await run404(built, '/pokemon-tcg/meta-decks/greninja-giratina-ex', { retired })).toBe('/pokemon-tcg/meta-decks/mega-greninja-ex-greninja-ex')
    // retired.json missing, failing, garbage or odd-shaped: the matcher decides as before.
    for (const bad of [404, 500, new Error('offline'), '{ nope', { live: ['entei-ex'] }, { decks: [], live: 'entei-ex' }]) {
      let url
      try {
        url = await run404(built, '/pokemon-tcg/meta-decks/entei-ex', { retired: bad })
      } catch (err) {
        throw new Error(`${String(bad)}: ${err}`)
      }
      expect(url, String(bad)).toBe('/pokemon-tcg/meta-decks/entei-ex-charizard')
    }
  })

  it('fetches retired.json only for deck URLs, and only once the matcher is inlined', async () => {
    const built = inlineDeckMatch(page404, source)
    const fetched = []
    await run404(built, '/pokemon-tcg/charizard-a1-025', { fetched })
    await run404(built, '/pokemon-tcg/tracker', { fetched })
    await run404(page404, '/pokemon-tcg/meta-decks/entei-ex', { fetched })
    expect(fetched).toEqual([])
    await run404(built, '/pokemon-tcg/meta-decks/entei-ex', { fetched })
    expect(fetched.sort()).toEqual(['/pokemon-tcg/deck-pages/index.json', '/pokemon-tcg/deck-pages/retired.json'])
  })

  it('the inlined matcher agrees with the module on fixtures', () => {
    const built = inlineDeckMatch(page404, source)
    const inlined = built.match(/var deckMatch = (\(function \(\) \{[\s\S]*?\}\)\(\))/)[1]
    const { bestDeckMatch: inlineMatch } = runInNewContext(`(${inlined})`, {})
    const live = DECK_INDEX.decks
    for (const slug of [...SEED_SLUGS, 'entei-ex', 'qwerty', 'mega-charizard-x-ex', 'hoopa-ex', 'umbreon']) {
      expect(inlineMatch(slug, live)).toBe(bestDeckMatch(slug, live))
      expect(inlineMatch(slug, LIVE_DECKS)).toBe(bestDeckMatch(slug, LIVE_DECKS))
    }
  })

  it('agrees with the build on every seed slug, given the index prerender publishes', async () => {
    const pages = readDeckPages([fileURLToPath(new URL('../public/deck-pages', import.meta.url))], () => {})
    expect(pages.length).toBeGreaterThan(0)
    const enriched = enrichDeckIndex(DECK_INDEX, pages)
    const buildDecks = pages.map(deckMatchFields)
    const plan = deckRedirectsFor(SEED_SLUGS.map((slug) => ({ slug })), buildDecks)
    const built = inlineDeckMatch(page404, source)
    for (const { from, to } of plan) {
      const url = await run404(built, `/pokemon-tcg/meta-decks/${from}`, { index: enriched })
      expect(url.replace(/\?retired=.*$/, '')).toBe(`/pokemon-tcg/meta-decks${to ? `/${to}` : ''}`)
    }
    // Every row got the matcher's fields from its page, the rest of the row is untouched.
    for (const row of enriched.decks) {
      const page = pages.find((p) => p.slug === row.slug)
      expect(row.pokemon).toEqual(deckMatchFields(page).pokemon)
      expect(row.pokemon.length).toBeGreaterThan(0)
      expect(row.strength).toBe(page.strength ?? null)
      const { pokemon, strength, ...rest } = row
      expect(rest).toEqual(DECK_INDEX.decks.find((d) => d.slug === row.slug))
    }
  })

  it('fails loudly without exactly one placeholder', () => {
    expect(() => inlineDeckMatch('<script></script>', source)).toThrow(/expected one/)
  })
})

describe('deck page index for the matcher', () => {
  it('deckMatchFields: Pokémon names once each, strength or null', () => {
    const page = {
      slug: 'a-b', name: 'A B', games: 9, strength: 0.52,
      cards: { 'pk:1': { name: 'Froakie', category: 'pokemon' }, 'pk:2': { name: 'Froakie', category: 'pokemon' }, 'tr:1': { name: 'Rare Candy', category: 'trainer' } },
    }
    expect(deckMatchFields(page)).toEqual({ slug: 'a-b', name: 'A B', games: 9, strength: 0.52, pokemon: ['Froakie'] })
    expect(deckMatchFields({ ...page, strength: undefined, cards: undefined })).toMatchObject({ strength: null, pokemon: [] })
  })

  it('enrichDeckIndex leaves rows without a page alone and keeps the snapshot valid', () => {
    const index = { fetchedAt: 'x', decks: [{ slug: 'a', id: 'A' }, { slug: 'b', id: 'B' }] }
    const out = enrichDeckIndex(index, [{ slug: 'a', games: 1, cards: { k: { name: 'Pikachu ex', category: 'pokemon' } } }])
    expect(out.decks).toEqual([{ slug: 'a', id: 'A', strength: null, pokemon: ['Pikachu ex'] }, { slug: 'b', id: 'B' }])
    expect(index.decks[0]).toEqual({ slug: 'a', id: 'A' })

    // restoreLiveMeta.js validates the live (enriched) index like a fresh one.
    const fetchedAt = '2026-12-05T00:00:00.000Z'
    const payload = { fetchedAt, decks: [{ id: 'A', slug: 'a' }] }
    const pages = new Map([['a', { slug: 'a', id: 'A', fetchedAt }]])
    expect(validateSnapshot({ payload, index: enrichDeckIndex({ fetchedAt, decks: [{ slug: 'a', id: 'A' }] }, [...pages.values()]), pages })).toEqual([])
  })

  it('a deck slug can never be retired or index (it would overwrite those files)', () => {
    expect(RESERVED_DECK_SLUGS).toEqual(['index', 'retired'])
    const fetchedAt = '2026-12-05T00:00:00.000Z'
    const problems = validateSnapshot({
      payload: { fetchedAt, decks: [{ id: 'R', slug: 'retired' }] },
      index: { fetchedAt, decks: [{ slug: 'retired', id: 'R' }] },
      pages: new Map([['retired', { slug: 'retired', id: 'R', fetchedAt }]]),
    })
    expect(problems.join('\n')).toMatch(/reserved slug retired/)
  })
})
