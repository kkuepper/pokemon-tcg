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
      v: 1,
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

  it('prunes records more than a week older than the window', () => {
    const now = new Date('2026-12-05T00:00:00Z')
    writeHistoryRecord(dir, { v: 1, id: 'keep', date: '2026-10-25T00:00:00Z', matches: [] })
    writeHistoryRecord(dir, { v: 1, id: 'drop', date: '2026-10-20T00:00:00Z', matches: [] })
    expect(pruneHistoryCache(dir, now, 35)).toBe(1)
    expect([...readHistoryCache(dir).keys()]).toEqual(['keep'])
  })

  it('never writes outside the cache directory', () => {
    writeHistoryRecord(dir, { v: 1, id: '../escape', date: '2026-11-01T00:00:00Z', matches: [] })
    expect(readdirSync(dir)).toEqual([])
  })
})

describe('loadHistory', () => {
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
    const h = await loadHistory({ fetchJson, older, cacheDir: dir })
    expect(h.records.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(h).toMatchObject({ fetched: 3, missing: 0 })
    expect(calls).toEqual(['/tournaments/a/standings', '/tournaments/a/pairings', '/tournaments/c/standings', '/tournaments/c/pairings', '/tournaments/d/standings', '/tournaments/d/pairings'])
    expect([...readHistoryCache(dir).keys()].sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('stops backfilling at the request cap or when no request is free right now', async () => {
    const capped = fakeApi()
    expect(await loadHistory({ fetchJson: capped.fetchJson, older, cacheDir: dir, maxRequests: 4 })).toMatchObject({ fetched: 2, missing: 2 })
    rmSync(dir, { recursive: true, force: true })
    const busy = fakeApi()
    let free = 3
    const h = await loadHistory({ fetchJson: async (p) => { free -= 1; return busy.fetchJson(p) }, available: () => free, older, cacheDir: dir })
    expect(h).toMatchObject({ fetched: 1, missing: 3 })
  })

  it('a failed request ends the backfill, not the refresh, and keeps what it has', async () => {
    writeHistoryRecord(dir, compactTournament(older[3], standings, pairings))
    const logs = []
    const { fetchJson } = fakeApi((p) => p.startsWith('/tournaments/b/'))
    const h = await loadHistory({ fetchJson, older, cacheDir: dir, log: (m) => logs.push(m) })
    expect(h.records.map((r) => r.id)).toEqual(['a', 'd'])
    expect(h).toMatchObject({ fetched: 1, missing: 2 })
    expect(logs.join()).toMatch(/tournament b failed/)
  })

  it('stops when the refresh says time is short', async () => {
    const { fetchJson, calls } = fakeApi()
    const h = await loadHistory({ fetchJson, older, cacheDir: null, stop: () => true })
    expect(calls).toEqual([])
    expect(h).toMatchObject({ records: [], missing: 4 })
  })
})
