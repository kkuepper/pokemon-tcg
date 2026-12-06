import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  compactTournament,
  isSettled,
  isStandardFormat,
  loadHistory,
  pruneHistoryCache,
  pairingResult,
  playerKey,
  readHistoryCache,
  recencyWeight,
  relabelRecord,
  unfamiliarFormats,
  writeHistoryRecord,
} from './matchHistory.js'

let dir
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'match-history-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const T = (id, date) => ({ id, date })
const standings = [
  { player: 'ann', deck: { id: 'fire' } },
  { player: 'bob', deck: { id: 'water' } },
  { player: 'cat', deck: null },
]
const pairings = [
  { player1: 'ann', player2: 'bob', winner: 'ann' },
  { player1: 'bob', player2: 'cat', winner: 0 },
  { player1: 'cat', winner: -1 },
  { player1: 'ann', player2: 'cat' },
]

describe('formats and results', () => {
  it('keeps standard play only', () => {
    expect(isStandardFormat({ format: null })).toBe(true)
    expect(isStandardFormat({})).toBe(true)
    expect(isStandardFormat({ format: 'STANDARD' })).toBe(true)
    expect(isStandardFormat({ format: 'CUSTOM' })).toBe(false)
    expect(isStandardFormat({ format: 'NOEX' })).toBe(false)
  })

  it('keeps an unfamiliar format label and names it, so a relabel never empties the window', () => {
    expect(isStandardFormat({ format: 'STANDARD_2027' })).toBe(true)
    const list = [{ format: null }, { format: 'STANDARD' }, { format: 'NOEX' }, { format: 'STANDARD_2027' }, { format: 'STANDARD_2027' }]
    expect(unfamiliarFormats(list)).toEqual(['STANDARD_2027'])
  })

  it('reads results for player 1, skipping byes and unreported matches', () => {
    expect(pairings.map(pairingResult)).toEqual([1, 0.5, null, null])
  })

  it('hashes players to short stable keys', () => {
    expect(playerKey('ann')).toBe(playerKey('ann'))
    expect(playerKey('ann')).not.toBe(playerKey('bob'))
    expect(playerKey('ann')).toMatch(/^[A-Za-z0-9_-]{12}$/)
  })

  it('halves a match weight every half-life', () => {
    expect(recencyWeight(0)).toBe(1)
    expect(recencyWeight(-3)).toBe(1)
    expect(recencyWeight(14, 7)).toBeCloseTo(0.25)
  })

  it('a tournament settles 36 hours after it starts', () => {
    const now = new Date('2026-12-05T00:00:00Z')
    expect(isSettled(T('a', '2026-12-03T11:00:00Z'), now)).toBe(true)
    expect(isSettled(T('b', '2026-12-04T00:00:00Z'), now)).toBe(false)
  })
})

describe('compact records and the cache', () => {
  it('keeps decided matches with hashed players and their decks', () => {
    const r = compactTournament(T('t1', '2026-11-20T10:00:00Z'), standings, pairings)
    expect(r).toEqual({
      v: 2,
      id: 't1',
      date: '2026-11-20T10:00:00Z',
      matches: [
        [playerKey('ann'), playerKey('bob'), 'fire', 'water', 1],
        [playerKey('bob'), playerKey('cat'), 'water', null, 0.5],
      ],
    })
    expect(JSON.stringify(r)).not.toContain('ann')
  })

  it('round-trips records and ignores broken, outdated or misnamed files', () => {
    writeHistoryRecord(dir, compactTournament(T('t1', '2026-11-20T10:00:00Z'), standings, pairings))
    writeFileSync(join(dir, 'broken.json'), '{nope')
    writeFileSync(join(dir, 'old.json'), JSON.stringify({ v: 0, id: 'old', date: '2026-11-01T00:00:00Z', matches: [] }))
    writeFileSync(join(dir, 'other.json'), JSON.stringify({ v: 1, id: 't9', date: '2026-11-01T00:00:00Z', matches: [] }))
    const cache = readHistoryCache(dir)
    expect([...cache.keys()]).toEqual(['t1'])
    expect(cache.get('t1').matches).toHaveLength(2)
    expect(readHistoryCache(join(dir, 'missing')).size).toBe(0)
  })

  it('prunes records more than a week older than the window, unusable files and leftover .tmp files', () => {
    const now = new Date('2026-12-05T00:00:00Z')
    writeHistoryRecord(dir, { v: 2, id: 'keep', date: '2026-10-25T00:00:00Z', matches: [] })
    writeHistoryRecord(dir, { v: 2, id: 'drop', date: '2026-10-20T00:00:00Z', matches: [] })
    // Version 1 is still good with deck labels; without any it is a multi-deck event to fetch again.
    writeHistoryRecord(dir, { v: 1, id: 'labeled', date: '2026-11-20T00:00:00Z', matches: [['x', 'y', 'fire', null, 1]] })
    writeHistoryRecord(dir, { v: 1, id: 'unlabeled', date: '2026-11-20T00:00:00Z', matches: [['x', 'y', null, null, 1]] })
    writeFileSync(join(dir, 'broken.json'), '{nope')
    writeFileSync(join(dir, 'old.json'), JSON.stringify({ v: 0, id: 'old', date: '2026-11-01T00:00:00Z', matches: [] }))
    writeFileSync(join(dir, 'half.json.tmp'), '{"v":1')
    writeFileSync(join(dir, 'notes.txt'), 'not ours to judge')
    expect(pruneHistoryCache(dir, now, 35)).toBe(5)
    expect(readdirSync(dir).sort()).toEqual(['keep.json', 'labeled.json', 'notes.txt'])
    expect(pruneHistoryCache(join(dir, 'missing'), now)).toBe(0)
  })

  it('relabels a record from fresh standings, matching players by hash', () => {
    const r = compactTournament(T('t1', '2026-11-20T10:00:00Z'), standings, pairings)
    const renamed = [{ player: 'ann', deck: { id: 'fire-v2' } }, { player: 'bob', deck: { id: 'water' } }, { player: 'cat', deck: { id: 'grass' } }]
    expect(relabelRecord(r, renamed, '2026-12-01T00:00:00Z')).toEqual({
      ...r,
      labeledAt: '2026-12-01T00:00:00Z',
      matches: [
        [playerKey('ann'), playerKey('bob'), 'fire-v2', 'water', 1],
        [playerKey('bob'), playerKey('cat'), 'water', 'grass', 0.5],
      ],
    })
    // Standings that label far fewer players are an incomplete response, not a rename.
    expect(relabelRecord(r, [], '2026-12-01T00:00:00Z')).toBeNull()
  })

  it('keeps multi-deck events game by game, with the deck slot each player used', () => {
    const multi = [
      { player: 'ann', decks: { 1: { id: 'fire' }, 2: { id: 'water' } } },
      { player: 'bob', decks: { 1: { id: 'grass' }, 2: { id: 'fire' } } },
    ]
    const games = [
      { player1: 'ann', player2: 'bob', winner: 'ann', games: { 1: { p1deck: '1', p2deck: '2', winner: 'ann' }, 2: { p1deck: '2', p2deck: '1', winner: 'bob' }, 3: { p1deck: '1', p2deck: '1', winner: 'ann' } } },
      { player1: 'bob', player2: 'ann', winner: 'bob', games: {} },
    ]
    const [a, b] = [playerKey('ann'), playerKey('bob')]
    const r = compactTournament(T('m1', '2026-11-20T10:00:00Z'), multi, games)
    expect(r.matches).toEqual([
      [a, b, 'fire', 'fire', 1, '1', '2'],
      [a, b, 'water', 'grass', 0, '2', '1'],
      [a, b, 'fire', 'grass', 1, '1', '1'],
      [b, a, null, null, 1],
    ])
    // Relabeling reads each game's deck by its slot; a match without slots stays unlabeled.
    const renamed = multi.map((s) => (s.player === 'ann' ? { ...s, decks: { ...s.decks, 2: { id: 'water-v2' } } } : s))
    expect(relabelRecord(r, renamed, '2026-12-01T00:00:00Z').matches).toEqual([
      [a, b, 'fire', 'fire', 1, '1', '2'],
      [a, b, 'water-v2', 'grass', 0, '2', '1'],
      [a, b, 'fire', 'grass', 1, '1', '1'],
      [b, a, null, null, 1],
    ])
  })

  it('never writes outside the cache directory', () => {
    writeHistoryRecord(dir, { v: 1, id: '../escape', date: '2026-11-01T00:00:00Z', matches: [] })
    expect(readdirSync(dir)).toEqual([])
  })
})

describe('loadHistory', () => {
  const now = new Date('2026-11-26T00:00:00Z')
  const older = [T('a', '2026-11-25T00:00:00Z'), T('b', '2026-11-20T00:00:00Z'), T('c', '2026-11-15T00:00:00Z'), T('d', '2026-11-10T00:00:00Z')]
  function fakeApi(fail = () => false) {
    const calls = []
    const fetchJson = async (path) => {
      calls.push(path)
      if (fail(path)) throw new Error('502')
      return path.endsWith('/standings') ? standings : pairings
    }
    return { fetchJson, calls }
  }

  it('uses cached tournaments and fetches the missing ones newest first, caching them', async () => {
    writeHistoryRecord(dir, compactTournament(older[1], standings, pairings))
    const { fetchJson, calls } = fakeApi()
    const h = await loadHistory({ fetchJson, older, cacheDir: dir, now })
    expect(h.records.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(h).toMatchObject({ fetched: 3, missing: 0 })
    expect(calls).toEqual(['/tournaments/a/standings', '/tournaments/a/pairings', '/tournaments/c/standings', '/tournaments/c/pairings', '/tournaments/d/standings', '/tournaments/d/pairings'])
    expect([...readHistoryCache(dir).keys()].sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('stops backfilling at the request cap or when no request is free right now', async () => {
    const capped = fakeApi()
    expect(await loadHistory({ fetchJson: capped.fetchJson, older, cacheDir: dir, maxRequests: 4, now })).toMatchObject({ fetched: 2, missing: 2 })
    rmSync(dir, { recursive: true, force: true })
    const busy = fakeApi()
    let free = 3
    const h = await loadHistory({ fetchJson: async (p) => { free -= 1; return busy.fetchJson(p) }, available: () => free, older, cacheDir: dir, now })
    expect(h).toMatchObject({ fetched: 1, missing: 3 })
  })

  it('a failed request ends the backfill, not the refresh, and keeps what it has', async () => {
    writeHistoryRecord(dir, compactTournament(older[3], standings, pairings))
    const logs = []
    const { fetchJson } = fakeApi((p) => p.startsWith('/tournaments/b/'))
    const h = await loadHistory({ fetchJson, older, cacheDir: dir, now, log: (m) => logs.push(m) })
    expect(h.records.map((r) => r.id)).toEqual(['a', 'd'])
    expect(h).toMatchObject({ fetched: 1, missing: 2 })
    expect(logs.join()).toMatch(/tournament b failed/)
  })

  it('with requests left over, refreshes deck labels older than a week, stalest first', async () => {
    const renamed = standings.map((x) => (x.player === 'ann' ? { ...x, deck: { id: 'fire-v2' } } : x))
    for (const t of older) writeHistoryRecord(dir, compactTournament(t, standings, pairings))
    // c's labels were refreshed three days ago: still fresh.
    writeHistoryRecord(dir, compactTournament(older[2], standings, pairings, '2026-11-28T00:00:00Z'))
    const calls = []
    const fetchJson = async (path) => {
      calls.push(path)
      return renamed
    }
    const later = new Date('2026-12-01T00:00:00Z')
    const h = await loadHistory({ fetchJson, older, cacheDir: dir, now: later, maxRequests: 2 })
    // a (Nov 25) is fresh by its date; d and b are stale, d the stalest; the cap allows two.
    expect(calls).toEqual(['/tournaments/d/standings', '/tournaments/b/standings'])
    expect(h).toMatchObject({ fetched: 0, missing: 0, relabeled: 2 })
    const byId = new Map(h.records.map((r) => [r.id, r]))
    expect(byId.get('d').matches[0][2]).toBe('fire-v2')
    expect(byId.get('c').matches[0][2]).toBe('fire')
    expect(readHistoryCache(dir).get('d')).toMatchObject({ labeledAt: later.toISOString() })
  })

  it('fetches again a version 1 record without deck labels (a multi-deck event cached before games were kept)', async () => {
    writeHistoryRecord(dir, { v: 1, id: 'b', date: older[1].date, matches: [[playerKey('ann'), playerKey('bob'), null, null, 1]] })
    writeHistoryRecord(dir, { v: 1, id: 'c', date: older[2].date, labeledAt: now.toISOString(), matches: [[playerKey('ann'), playerKey('bob'), 'fire', 'water', 1]] })
    const { fetchJson, calls } = fakeApi()
    const h = await loadHistory({ fetchJson, older: older.slice(1, 3), cacheDir: dir, now })
    expect(calls).toEqual(['/tournaments/b/standings', '/tournaments/b/pairings'])
    expect(h).toMatchObject({ fetched: 1, missing: 0 })
    expect(readHistoryCache(dir).get('b')).toMatchObject({ v: 2 })
    expect(readHistoryCache(dir).get('c')).toMatchObject({ v: 1 })
  })

  it('stops when the refresh says time is short', async () => {
    const { fetchJson, calls } = fakeApi()
    const h = await loadHistory({ fetchJson, older, cacheDir: null, now, stop: () => true })
    expect(calls).toEqual([])
    expect(h).toMatchObject({ records: [], missing: 4 })
  })
})
