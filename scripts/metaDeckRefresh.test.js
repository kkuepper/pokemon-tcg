// Hermetic: fetch is mocked, nothing reaches the Limitless API. The real card
// database and public/cards.json are read (read-only); every output goes to a
// temp directory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { fileURLToPath } from 'url'
import { createFetchJson, parseRetryAfter, RATE_LIMIT_MAX } from './limitlessFetch.js'
import { formatBudget, MIN_TOURNAMENTS, refreshMetaDecks, refreshPaths } from './metaDeckRefresh.js'
import { envInteger, runBuildMetaDecks } from './buildMetaDecks.js'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const NOW = new Date('2026-12-03T12:00:00Z')
const API = 'https://limitless.test/api'

const LIST = {
  pokemon: [
    { count: 2, set: 'B2b', number: '7', name: 'Charmander' },
    { count: 2, set: 'B2b', number: '8', name: 'Charmeleon' },
    { count: 2, set: 'A4a', number: '10', name: 'Entei ex' },
    { count: 2, set: 'B1a', number: '14', name: 'Mega Charizard Y ex' },
  ],
  trainer: [
    { count: 2, set: 'P-A', number: '5', name: 'Poké Ball' },
    { count: 2, set: 'P-A', number: '7', name: "Professor's Research" },
    { count: 2, set: 'B1', number: '217', name: 'Flame Patch' },
    { count: 2, set: 'B1', number: '223', name: 'May' },
    { count: 2, set: 'A3a', number: '64', name: 'Repel' },
    { count: 2, set: 'B4', number: '153', name: 'Wally' },
  ],
}
const DECK = { id: 'fire-a1', name: 'Fire ex' }
const TOURNAMENTS = Array.from({ length: 13 }, (_, i) => ({
  id: `t${i + 1}`,
  date: new Date(NOW.getTime() - (i + 1) * 3600_000).toISOString(),
  format: 'STANDARD',
}))
// Tournaments whose id starts with "big" have 6 players instead of 2, so one
// or two of them alone clear the ranked-list sample gate (5 lists, 25 games).
const playersOf = (id) => (id.startsWith('big') ? ['a', 'b', 'c', 'd', 'e', 'f'] : ['a', 'b'])
const standingsFor = (id) =>
  playersOf(id).map((p, i) => ({
    player: `${id}-${p}`,
    deck: DECK,
    decklist: LIST,
    record: i % 2 === 0 ? { wins: 3, losses: 2, ties: 0 } : { wins: 2, losses: 3, ties: 0 },
  }))
const pairingsFor = (id) => {
  const ps = playersOf(id)
  const out = []
  for (let i = 0; i < ps.length; i += 2) out.push({ player1: `${id}-${ps[i]}`, player2: `${id}-${ps[i + 1]}`, winner: `${id}-${ps[i]}` })
  return out
}
const BIG = TOURNAMENTS.map((t) => ({ ...t, id: `big${t.id}` }))

const json = (body, status = 200, headers = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, statusText: status === 200 ? 'OK' : 'Err', headers })

/**
 * Fake Limitless: `override(path, n)` may return a Response for the n-th
 * request to `path` (from 1); otherwise the healthy answer.
 */
function fakeLimitless(override = () => null, tournaments = TOURNAMENTS) {
  const hits = new Map()
  const calls = []
  const impl = vi.fn(async (url) => {
    const path = String(url).slice(API.length)
    const n = (hits.get(path) ?? 0) + 1
    hits.set(path, n)
    calls.push(path)
    const o = override(path, n)
    if (o) return o
    if (path.startsWith('/tournaments?')) return json(path.includes('page=1') ? tournaments : [])
    const m = path.match(/^\/tournaments\/([^/]+)\/(standings|pairings)$/)
    if (m) return json(m[2] === 'standings' ? standingsFor(m[1]) : pairingsFor(m[1]))
    return json({ message: 'not found' }, 404)
  })
  return { impl, calls }
}

function makeFetchJson(impl, sleeps = []) {
  return createFetchJson({
    api: API,
    fetchImpl: impl,
    sleep: async (ms) => void sleeps.push(ms),
    delayMs: 0,
    random: () => 0,
    log: () => {},
  })
}

let dir
let paths
const PREVIOUS = {
  out: JSON.stringify({ decks: [{ id: 'old', name: 'Old deck', slug: 'old-deck' }], fetchedAt: '2026-11-26T00:00:00Z' }),
  index: JSON.stringify({ decks: [{ slug: 'old-deck', id: 'old' }] }) + '\n',
  page: JSON.stringify({ slug: 'old-deck', name: 'Old deck' }),
  sitemap: '<urlset><url><loc>old</loc></url></urlset>',
}

function snapshot() {
  const files = {}
  for (const f of readdirSync(paths.deckPagesDir)) files[`deck-pages/${f}`] = readFileSync(join(paths.deckPagesDir, f), 'utf8')
  files['meta-decks.json'] = readFileSync(paths.out, 'utf8')
  files['sitemap.xml'] = readFileSync(paths.sitemap, 'utf8')
  return files
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'meta-refresh-'))
  const real = refreshPaths(ROOT)
  paths = {
    ...real,
    out: join(dir, 'meta-decks.json'),
    deckPagesDir: join(dir, 'deck-pages'),
    sitemap: join(dir, 'sitemap.xml'),
    historyCache: join(dir, 'history'),
  }
  mkdirSync(paths.deckPagesDir)
  writeFileSync(paths.out, PREVIOUS.out)
  writeFileSync(join(paths.deckPagesDir, 'index.json'), PREVIOUS.index)
  writeFileSync(join(paths.deckPagesDir, 'old-deck.json'), PREVIOUS.page)
  writeFileSync(paths.sitemap, PREVIOUS.sitemap)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('refreshMetaDecks keeps the previous files unless the refresh is complete', () => {
  it('12 of 13 tournaments answering 502: nothing written or deleted, clear reason', async () => {
    const before = snapshot()
    const sleeps = []
    const { impl, calls } = fakeLimitless((path) => (path.startsWith('/tournaments/t1/') || path.startsWith('/tournaments?') ? null : json('bad gateway', 502)))
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl, sleeps), paths, now: NOW, log: () => {} })
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/tournament t2 \(2 of 13\).*502.*gave up after 4 attempts/)
    expect(snapshot()).toEqual(before)
    // Retried with growing backoff, then stopped: no requests for t3…t13.
    expect(sleeps).toEqual([2000, 4000, 8000])
    expect(calls.filter((p) => p.startsWith('/tournaments/t3/'))).toEqual([])
  })

  it('a malformed tournament (invalid JSON) fails the run instead of being skipped', async () => {
    const before = snapshot()
    const { impl } = fakeLimitless((path) => (path === '/tournaments/t7/pairings' ? json('{"oops": [', 200) : null))
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/tournament t7 \(7 of 13\).*malformed JSON/) })
    expect(snapshot()).toEqual(before)
    // Not retried: a broken 200 body is a data problem.
    expect(impl.mock.calls.filter(([u]) => String(u).endsWith('/t7/pairings'))).toHaveLength(1)
  })

  it('non-array standings or pairings fail the run too', async () => {
    const before = snapshot()
    for (const [bad, what] of [['/tournaments/t4/standings', 'standings'], ['/tournaments/t9/pairings', 'pairings']]) {
      const { impl } = fakeLimitless((path) => (path === bad ? json({ error: 'nope' }) : null))
      const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
      expect(result.ok).toBe(false)
      expect(result.reason).toContain(`${what} are not an array`)
    }
    expect(snapshot()).toEqual(before)
  })

  it('a failed tournament list fails the run', async () => {
    const before = snapshot()
    const { impl } = fakeLimitless((path) => (path.startsWith('/tournaments?') ? json('down', 503) : null))
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/503/)
    expect(snapshot()).toEqual(before)
  })

  it('a quiet week (fewer tournaments, fewer pages than the committed 38) passes and replaces the files', async () => {
    // Last week: 38 deck pages from many tournaments. This week: 4 tournaments, 1 page.
    const committed = { decks: Array.from({ length: 38 }, (_, i) => ({ slug: `d${i}`, id: `d${i}` })) }
    writeFileSync(join(paths.deckPagesDir, 'index.json'), JSON.stringify(committed))
    writeFileSync(join(paths.deckPagesDir, 'd0.json'), '{}')
    const { impl } = fakeLimitless(undefined, TOURNAMENTS.slice(0, 4))
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
    expect(result).toEqual({ ok: true, decks: 1, pages: 1, tournaments: 4 })
    const files = snapshot()
    expect(Object.keys(files).sort()).toEqual(['deck-pages/fire-ex.json', 'deck-pages/index.json', 'meta-decks.json', 'sitemap.xml'])
    expect(JSON.parse(files['meta-decks.json']).tournamentCount).toBe(4)
    expect(JSON.parse(files['deck-pages/index.json']).decks.map((d) => d.slug)).toEqual(['fire-ex'])
  })

  it('exactly the minimum number of tournaments passes', async () => {
    const { impl } = fakeLimitless(undefined, TOURNAMENTS.slice(0, MIN_TOURNAMENTS))
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
    expect(result).toMatchObject({ ok: true, tournaments: MIN_TOURNAMENTS })
  })

  it('an empty tournament list keeps the previous files and fails', async () => {
    const before = snapshot()
    const { impl, calls } = fakeLimitless(undefined, [])
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/no eligible .* tournaments .*looks broken/) })
    expect(snapshot()).toEqual(before)
    expect(calls.filter((p) => !p.startsWith('/tournaments?'))).toEqual([])
  })

  it('only tournaments outside the window or CUSTOM counts as zero and fails', async () => {
    const before = snapshot()
    const stale = [
      { id: 'c1', date: TOURNAMENTS[0].date, format: 'CUSTOM' },
      { id: 'old', date: '2026-01-01T00:00:00Z', format: 'STANDARD' },
    ]
    const { impl } = fakeLimitless(undefined, stale)
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/no eligible/)
    expect(snapshot()).toEqual(before)
  })

  it.each([1, 2])('a truncated list of %i tournament(s) (minimum 3) keeps the previous files and fails', async (n) => {
    const before = snapshot()
    const { impl, calls } = fakeLimitless(undefined, TOURNAMENTS.slice(0, n))
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, minTournaments: 3, log: () => {} })
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(new RegExp(`only ${n} eligible tournaments? .*minimum 3.*truncated`)) })
    expect(snapshot()).toEqual(before)
    // Gate runs on the list, before any standings/pairings requests.
    expect(calls.filter((p) => !p.startsWith('/tournaments?'))).toEqual([])
  })

  it('minTournaments = 0 accepts a single tournament but still rejects none', async () => {
    const one = fakeLimitless(undefined, BIG.slice(0, 1))
    expect(await refreshMetaDecks({ fetchJson: makeFetchJson(one.impl), paths, now: NOW, minTournaments: 0, log: () => {} })).toMatchObject({
      ok: true,
      tournaments: 1,
    })
    const none = fakeLimitless(undefined, [])
    expect((await refreshMetaDecks({ fetchJson: makeFetchJson(none.impl), paths, now: NOW, minTournaments: 0, log: () => {} })).ok).toBe(false)
  })

  it('a 429 with Retry-After is waited out, then the refresh completes and replaces the files', async () => {
    const sleeps = []
    const { impl } = fakeLimitless((path, n) =>
      path === '/tournaments/t5/standings' && n === 1 ? json('slow down', 429, { 'Retry-After': '7' }) : null,
    )
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl, sleeps), paths, now: NOW, log: () => {} })
    expect(result).toEqual({ ok: true, decks: 1, pages: 1, tournaments: 13 })
    expect(sleeps).toEqual([7000])
    const files = snapshot()
    // The old archetype is gone, the new one is in, everything consistent.
    expect(Object.keys(files).sort()).toEqual(['deck-pages/fire-ex.json', 'deck-pages/index.json', 'meta-decks.json', 'sitemap.xml'])
    const payload = JSON.parse(files['meta-decks.json'])
    expect(payload.tournamentCount).toBe(13)
    expect(payload.decks[0]).toMatchObject({ id: 'fire-a1', slug: 'fire-ex', games: 130 })
    expect(payload.error).toBeUndefined()
    expect(JSON.parse(files['deck-pages/index.json']).decks.map((d) => d.slug)).toEqual(['fire-ex'])
    expect(files['sitemap.xml']).toContain('/meta-decks/fire-ex</loc>')
  })
})

describe('refresh time budget', () => {
  it('formats the budget as whole minutes, seconds or milliseconds', () => {
    expect(formatBudget(600_000)).toBe('10 minutes')
    expect(formatBudget(60_000)).toBe('1 minute')
    expect(formatBudget(90_000)).toBe('90 s')
    expect(formatBudget(1000)).toBe('1 s')
    expect(formatBudget(1500)).toBe('1500 ms')
    expect(formatBudget(50)).toBe('50 ms')
    expect(formatBudget(0)).toBe('0 ms')
  })

  it('a request that hangs past the budget fails safely without changing files', async () => {
    const before = snapshot()
    const { impl } = fakeLimitless()
    const healthy = makeFetchJson(impl)
    const requested = []
    // The list answers; the first standings request never settles.
    const fetchJson = (path) => {
      requested.push(path)
      return path.startsWith('/tournaments?') ? healthy(path) : new Promise(() => {})
    }
    const t0 = Date.now()
    const result = await refreshMetaDecks({ fetchJson, paths, now: NOW, budgetMs: 50, log: () => {} })
    expect(Date.now() - t0).toBeLessThan(5_000)
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/exceeded its time budget of 50 ms.*without changing any files/) })
    expect(snapshot()).toEqual(before)
    expect(requested.filter((p) => p.includes('/standings'))).toEqual(['/tournaments/t1/standings'])
  })

  it('a slow but answering API stops making requests once the budget is spent', async () => {
    const before = snapshot()
    const { impl, calls } = fakeLimitless()
    // Fake clock: every request takes a simulated minute; the budget is the default 10 minutes.
    let fakeNow = 0
    const healthy = makeFetchJson(impl)
    const fetchJson = async (path) => {
      fakeNow += 60_000
      return healthy(path)
    }
    const result = await refreshMetaDecks({ fetchJson, paths, now: NOW, clock: () => fakeNow, log: () => {} })
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/time budget of 10 minutes \(/)
    expect(snapshot()).toEqual(before)
    // 1 list page + 10 detail requests fit in 10 simulated minutes; then it stops (a full run is 2 + 26).
    expect(calls.length).toBeLessThan(13)
  })

  it('LIMITLESS_REFRESH_BUDGET_MS sets the budget for the CLI', async () => {
    const before = snapshot()
    const errors = []
    const fetchJson = (path) => (path.startsWith('/tournaments?') ? Promise.resolve(TOURNAMENTS) : new Promise(() => {}))
    const code = await runBuildMetaDecks({
      env: { LIMITLESS_REFRESH_BUDGET_MS: '30' },
      paths,
      now: NOW,
      fetchJson,
      log: () => {},
      error: (m) => errors.push(m),
    })
    expect(code).toBe(1)
    expect(errors.join('\n')).toMatch(/time budget/)
    expect(snapshot()).toEqual(before)
  })
})

describe('buildMetaDecks CLI', () => {
  it('exits 1 with a clear message when tournaments fail, and leaves the files alone', async () => {
    const before = snapshot()
    const { impl } = fakeLimitless((path) => (path.startsWith('/tournaments/t1/') || path.startsWith('/tournaments?') ? null : json('bad gateway', 502)))
    const errors = []
    const code = await runBuildMetaDecks({ env: {}, paths, now: NOW, fetchJson: makeFetchJson(impl), log: () => {}, error: (m) => errors.push(m) })
    expect(code).toBe(1)
    expect(errors.join('\n')).toMatch(/Meta deck refresh failed: fetch failed — tournament t2 \(2 of 13\).*502/)
    expect(errors.join('\n')).toContain('Kept public/meta-decks.json, public/deck-pages/ and public/sitemap.xml unchanged')
    expect(snapshot()).toEqual(before)
  })

  it('exits 0 on a complete refresh, and LIMITLESS_OFFLINE=1 skips the fetch', async () => {
    const { impl } = fakeLimitless()
    expect(await runBuildMetaDecks({ env: {}, paths, now: NOW, fetchJson: makeFetchJson(impl), log: () => {}, error: () => {} })).toBe(0)
    const offline = vi.fn()
    expect(await runBuildMetaDecks({ env: { LIMITLESS_OFFLINE: '1' }, paths, fetchJson: offline, log: () => {} })).toBe(0)
    expect(offline).not.toHaveBeenCalled()
  })

  it('LIMITLESS_MIN_TOURNAMENTS overrides the gate (default 3)', async () => {
    const run = (env) => {
      const { impl } = fakeLimitless(undefined, BIG.slice(0, 2))
      const errors = []
      return runBuildMetaDecks({ env, paths, now: NOW, fetchJson: makeFetchJson(impl), log: () => {}, error: (m) => errors.push(m) }).then((code) => ({ code, errors }))
    }
    const strict = await run({})
    expect(strict.code).toBe(1)
    expect(strict.errors.join('\n')).toMatch(/only 2 eligible tournaments .*minimum 3/)
    expect((await run({ LIMITLESS_MIN_TOURNAMENTS: '2' })).code).toBe(0)
    expect((await run({ LIMITLESS_MIN_TOURNAMENTS: '0' })).code).toBe(0)
    expect((await run({ LIMITLESS_MIN_TOURNAMENTS: 'lots' })).code).toBe(1)
  })

  it.each(['LIMITLESS_MIN_TOURNAMENTS', 'LIMITLESS_REFRESH_BUDGET_MS'])('%s only takes a non-negative whole number', async (name) => {
    for (const bad of ['3.5', '3e2', '0x10', '-1', '1_000', 'lots']) {
      const before = snapshot()
      const fetchJson = vi.fn()
      const errors = []
      const code = await runBuildMetaDecks({ env: { [name]: bad }, paths, now: NOW, fetchJson, log: () => {}, error: (m) => errors.push(m) })
      expect(code, bad).toBe(1)
      expect(errors.join('\n')).toContain(`${name} must be a non-negative whole number, got "${bad}"`)
      expect(fetchJson).not.toHaveBeenCalled()
      expect(snapshot()).toEqual(before)
    }
    expect(envInteger(' 42 ', 7, name)).toBe(42)
    expect(envInteger('0', 7, name)).toBe(0)
    expect(envInteger('', 7, name)).toBe(7)
    expect(envInteger(undefined, 7, name)).toBe(7)
  })
})

describe('createFetchJson', () => {
  it('times out a hanging request and retries it', async () => {
    let n = 0
    const impl = (url, { signal }) => {
      n += 1
      if (n === 1) return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
      return Promise.resolve(json([1, 2]))
    }
    const fetchJson = createFetchJson({ api: API, fetchImpl: impl, sleep: async () => {}, delayMs: 0, timeoutMs: 20, log: () => {} })
    await expect(fetchJson('/x')).resolves.toEqual([1, 2])
    expect(n).toBe(2)
  })

  it('does not retry other 4xx answers', async () => {
    const impl = vi.fn(async () => json('no', 404))
    const fetchJson = createFetchJson({ api: API, fetchImpl: impl, sleep: async () => {}, delayMs: 0, log: () => {} })
    await expect(fetchJson('/x')).rejects.toThrow(/404/)
    expect(impl).toHaveBeenCalledTimes(1)
  })

  it('throttles itself to a rolling window of requests', async () => {
    let now = 0
    const sleeps = []
    const fetchJson = createFetchJson({
      api: API,
      fetchImpl: async () => json([]),
      sleep: async (ms) => {
        sleeps.push(ms)
        now += ms
      },
      clock: () => now,
      delayMs: 0,
      rateLimitMax: 3,
      rateLimitWindowMs: 1000,
      log: () => {},
    })
    for (let i = 0; i < 3; i++) {
      await fetchJson('/x')
      now += 100
    }
    expect(sleeps).toEqual([])
    // 4th request at t=300: waits until the first (t=0) leaves the window.
    await fetchJson('/x')
    expect(sleeps).toEqual([700])
  })

  it('a successful full refresh stays under the self-imposed limit (no throttle waits)', async () => {
    const sleeps = []
    const { impl, calls } = fakeLimitless()
    const fetchJson = createFetchJson({ api: API, fetchImpl: impl, sleep: async (ms) => void sleeps.push(ms), clock: () => 0, delayMs: 0, log: () => {} })
    expect((await refreshMetaDecks({ fetchJson, paths, now: NOW, log: () => {} })).ok).toBe(true)
    expect(calls.length).toBe(28)
    expect(calls.length).toBeLessThan(RATE_LIMIT_MAX)
    expect(sleeps).toEqual([])
  })

  it('parses Retry-After seconds and HTTP dates', () => {
    expect(parseRetryAfter('7')).toBe(7000)
    expect(parseRetryAfter('Thu, 03 Dec 2026 12:00:30 GMT', Date.parse('2026-12-03T12:00:00Z'))).toBe(30_000)
    expect(parseRetryAfter(null)).toBeNull()
    expect(parseRetryAfter('soon')).toBeNull()
  })
})

describe('multi-deck events', () => {
  // Every player registers DECK (slot 1) and WATER (slot 2) and picks one per game.
  const WATER = { id: 'water-b1', name: 'Water ex' }
  const MULTI_PLAYERS = ['a', 'b', 'c', 'd', 'e', 'f']
  const multiStandings = (id) =>
    MULTI_PLAYERS.map((p) => ({ player: `${id}-${p}`, decks: { 1: DECK, 2: WATER }, decklists: { 1: LIST, 2: LIST }, record: { wins: 9, losses: 9, ties: 0 } }))
  // Per match: DECK beats WATER twice (once from each seat), then a WATER mirror.
  const multiPairings = (id) =>
    [0, 2, 4].map((i) => {
      const [p1, p2] = [`${id}-${MULTI_PLAYERS[i]}`, `${id}-${MULTI_PLAYERS[i + 1]}`]
      return { round: 1, phase: 1, table: i / 2 + 1, player1: p1, player2: p2, winner: p1, games: { 1: { p1deck: '1', p2deck: '2', winner: p1 }, 2: { p1deck: '2', p2deck: '1', winner: p2 }, 3: { p1deck: '2', p2deck: '2', winner: p1 } } }
    })
  const serveMulti = (path) => {
    const m = path.match(/^\/tournaments\/((?:old)?multi[^/]*)\/(standings|pairings)$/)
    return m ? json(m[2] === 'standings' ? multiStandings(m[1]) : multiPairings(m[1])) : null
  }

  it('counts each registered deck as an entry and each game for the deck it was played with', async () => {
    const multi = { id: 'multi1', date: new Date(NOW.getTime() - 30 * 60_000).toISOString(), format: null }
    const { impl } = fakeLimitless(serveMulti, [multi, ...TOURNAMENTS])
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
    expect(result.ok).toBe(true)
    const payload = JSON.parse(readFileSync(paths.out, 'utf8'))
    const byId = new Map(payload.decks.map((d) => [d.id, d]))
    // 13 two-player events (5-5 each) plus six players' slot 1 (2-0 per match).
    expect(byId.get(DECK.id)).toMatchObject({ deckEntries: 32, wins: 71, losses: 65, games: 136 })
    expect(byId.get(WATER.id)).toMatchObject({ deckEntries: 6, wins: 3, losses: 9, games: 12 })
    expect(payload.totalDeckEntries).toBe(38)
    // Mirrors teach no matchup: the two DECK-vs-WATER games of each match do.
    expect(payload.totalMatches).toBe(6)
    expect(byId.get(DECK.id).matchups.favorable).toEqual([expect.objectContaining({ opponentId: WATER.id, wins: 6, losses: 0 })])
  })

  it('caches an older multi-deck event game by game, with the slot each player used', async () => {
    const old = { id: 'oldmulti1', date: new Date(NOW.getTime() - 10 * 86400e3).toISOString(), format: null }
    const { impl } = fakeLimitless(serveMulti, [...BIG, old])
    expect((await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })).ok).toBe(true)
    const record = JSON.parse(readFileSync(join(paths.historyCache, 'oldmulti1.json'), 'utf8'))
    expect(record.v).toBe(2)
    expect(record.matches).toHaveLength(9)
    expect(record.matches.slice(0, 3).map(([, , d1, d2, y, s1, s2]) => [d1, d2, y, s1, s2])).toEqual([
      [DECK.id, WATER.id, 1, '1', '2'],
      [WATER.id, DECK.id, 0, '2', '1'],
      [WATER.id, WATER.id, 1, '2', '2'],
    ])
  })
})

describe('match history for deck strength', () => {
  const daysAgo = (d) => new Date(NOW.getTime() - d * 86400e3).toISOString()
  const OLDER = [
    { id: 'old1', date: daysAgo(10), format: null },
    { id: 'old2', date: daysAgo(20), format: null },
    { id: 'tooold', date: daysAgo(40), format: null },
  ]
  const NOEX = { id: 'noex1', date: daysAgo(1), format: 'NOEX' }

  it('fits strength on older cached weeks too, and skips NOEX events', async () => {
    const { impl, calls } = fakeLimitless(undefined, [...BIG, NOEX, ...OLDER])
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: () => {} })
    expect(result.ok).toBe(true)
    expect(calls).toContain('/tournaments/old1/pairings')
    expect(calls).toContain('/tournaments/old2/pairings')
    expect(calls.some((p) => p.includes('tooold') || p.includes('noex1'))).toBe(false)
    const payload = JSON.parse(readFileSync(paths.out, 'utf8'))
    expect(payload.tournamentCount).toBe(13)
    // days: back to the oldest tournament used (old2), not the full HISTORY_DAYS.
    expect(payload.strengthHistory).toMatchObject({ days: 20, halfLifeDays: null, tournaments: 15, missing: 0 })
    expect(readdirSync(paths.historyCache).sort()).toEqual(['old1.json', 'old2.json'])

    // Next run: the older weeks come from the cache.
    const again = fakeLimitless(undefined, [...BIG, NOEX, ...OLDER])
    expect((await refreshMetaDecks({ fetchJson: makeFetchJson(again.impl), paths, now: NOW, log: () => {} })).ok).toBe(true)
    expect(again.calls.some((p) => p.startsWith('/tournaments/old'))).toBe(false)
  })

  it('a cold cache: normal runs backfill only free requests, backfill mode waits out the rate limit', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `hist${i}`, date: daysAgo(8 + i), format: null }))
    const clientWithClock = (impl) => {
      let t = 0
      const sleeps = []
      const fetchJson = createFetchJson({ api: API, fetchImpl: impl, clock: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms }, delayMs: 0, log: () => {} })
      return { fetchJson, sleeps, clock: () => t }
    }
    const normal = fakeLimitless(undefined, [...BIG, ...many])
    const n = clientWithClock(normal.impl)
    expect((await refreshMetaDecks({ fetchJson: n.fetchJson, paths, now: NOW, clock: n.clock, log: () => {} })).ok).toBe(true)
    const first = JSON.parse(readFileSync(paths.out, 'utf8')).strengthHistory
    expect(n.sleeps).toEqual([])
    expect(normal.calls.length).toBeLessThanOrEqual(RATE_LIMIT_MAX)
    expect(first.missing).toBeGreaterThan(0)

    const backfill = fakeLimitless(undefined, [...BIG, ...many])
    const b = clientWithClock(backfill.impl)
    const result = await refreshMetaDecks({ fetchJson: b.fetchJson, paths, now: NOW, clock: b.clock, budgetMs: 40 * 60_000, historyBackfill: true, log: () => {} })
    expect(result.ok).toBe(true)
    expect(JSON.parse(readFileSync(paths.out, 'utf8')).strengthHistory).toMatchObject({ tournaments: 25, missing: 0 })
    expect(readdirSync(paths.historyCache)).toHaveLength(12)
  })

  it('a failing history request leaves strength on what it has and the refresh succeeds', async () => {
    const { impl } = fakeLimitless((path) => (path.startsWith('/tournaments/old1/') ? json('{}', 502) : null), [...BIG, ...OLDER])
    const logs = []
    const result = await refreshMetaDecks({ fetchJson: makeFetchJson(impl), paths, now: NOW, log: (m) => logs.push(m) })
    expect(result.ok).toBe(true)
    const payload = JSON.parse(readFileSync(paths.out, 'utf8'))
    expect(payload.strengthHistory).toMatchObject({ tournaments: 13, missing: 2 })
    expect(logs.join('\n')).toMatch(/Match history: tournament old1 failed/)
  })
})
