// Multi-deck events on Limitless ("multideck": true in a tournament's details)
// have every player register two decks and pick one for each game. Their
// standings rows carry `decks` and `decklists` keyed by slot ("1", "2")
// instead of `deck` and `decklist`, and a pairing's `games` says which slot
// each player used in each game and who won it. A match can be played with
// both of a player's decks, so its result belongs to neither: these events
// count game by game.
//
// tournamentResults gives every event the single-deck shape the stats, deck
// pages, strength and history cache read:
//   standings  a multi-deck player becomes one row per registered deck, with
//              that deck's list and its record over the games played with it
//              (_slot names the slot). Each registered deck is one entry.
//   pairings   each with _deck1/_deck2 (null when unknown). A multi-deck match
//              becomes one pairing per game (_game, and _slot1/_slot2 for the
//              slots used); a match without per-game details keeps its result
//              with the multi-deck players' decks unknown, which still tells
//              strength about the players.
// Single-deck events come out as before: rows unchanged, decks by player.

/** @typedef {{ wins: number, losses: number, ties: number }} WinRecord */

/** True for a standings row of a multi-deck event (`decks` by slot, no `deck`). */
export function isMultiDeckRow(row) {
  return row != null && !row.deck && row.decks != null && typeof row.decks === 'object'
}

const slotKey = (player, slot) => `${player}#${slot}`

/** The usable games of a pairing, in order: a winner (or a tie) and both players. */
function playedGames(p) {
  if (!p.player1 || !p.player2 || p.games == null || typeof p.games !== 'object') return []
  return Object.entries(p.games)
    .sort(([a], [b]) => Number(a) - Number(b))
    .filter(([, g]) => g != null && (g.winner === 0 || g.winner === p.player1 || g.winner === p.player2))
    .map(([n, g]) => ({ n: Number(n), winner: g.winner, slot1: g.p1deck != null ? String(g.p1deck) : null, slot2: g.p2deck != null ? String(g.p2deck) : null }))
}

/** @param {Map<string, WinRecord>} records */
function addResult(records, key, outcome) {
  const r = records.get(key) ?? { wins: 0, losses: 0, ties: 0 }
  r[outcome] += 1
  records.set(key, r)
}

/**
 * One tournament's standings and pairings in single-deck shape (see above).
 * @param {Array<Record<string, any>>} standings
 * @param {Array<Record<string, any>>} pairings
 * @returns {{ standings: Array<Record<string, any>>, pairings: Array<Record<string, any>>, multiDeck: boolean }}
 */
export function tournamentResults(standings, pairings) {
  /** @type {Map<string, string>} */
  const single = new Map()
  /** @type {Map<string, Map<string, string>>} */
  const multi = new Map()
  for (const row of standings) {
    if (!row?.player) continue
    if (isMultiDeckRow(row)) {
      const slots = new Map()
      for (const [slot, deck] of Object.entries(row.decks)) if (deck?.id) slots.set(String(slot), deck.id)
      multi.set(row.player, slots)
    } else if (row.deck?.id) {
      single.set(row.player, row.deck.id)
    }
  }
  const deckOf = (player, slot) => {
    if (!player) return null
    const slots = multi.get(player)
    if (!slots) return single.get(player) ?? null
    return slot == null ? null : (slots.get(slot) ?? null)
  }

  /** @type {Map<string, WinRecord>} */
  const records = new Map()
  const out = []
  for (const p of pairings) {
    const games = multi.has(p.player1) || multi.has(p.player2) ? playedGames(p) : []
    if (games.length === 0) {
      out.push({ ...p, _deck1: deckOf(p.player1, null), _deck2: deckOf(p.player2, null) })
      continue
    }
    for (const g of games) {
      out.push({
        round: p.round,
        phase: p.phase,
        table: p.table,
        ...(p.match != null ? { match: p.match } : {}),
        player1: p.player1,
        player2: p.player2,
        winner: g.winner,
        _game: g.n,
        _slot1: g.slot1,
        _slot2: g.slot2,
        _deck1: deckOf(p.player1, g.slot1),
        _deck2: deckOf(p.player2, g.slot2),
      })
      const [o1, o2] = g.winner === 0 ? ['ties', 'ties'] : g.winner === p.player1 ? ['wins', 'losses'] : ['losses', 'wins']
      if (g.slot1 != null) addResult(records, slotKey(p.player1, g.slot1), o1)
      if (g.slot2 != null) addResult(records, slotKey(p.player2, g.slot2), o2)
    }
  }

  const rows = []
  for (const row of standings) {
    if (!isMultiDeckRow(row)) {
      rows.push(row)
      continue
    }
    // `record` (the player's match record) is replaced by each deck's games.
    const { decks, decklists, ...rest } = row
    for (const [slot, deck] of Object.entries(decks)) {
      if (deck == null) continue
      rows.push({
        ...rest,
        deck,
        decklist: decklists?.[slot] ?? null,
        record: records.get(slotKey(row.player, String(slot))) ?? { wins: 0, losses: 0, ties: 0 },
        _slot: String(slot),
      })
    }
  }
  return { standings: rows, pairings: out, multiDeck: multi.size > 0 }
}

/**
 * Deck label by player key, and by `${player key}#${slot}` for the decks of
 * multi-deck players (the slots history records keep for each game).
 * @param {Array<Record<string, any>>} standings
 * @param {(player: string) => string} key
 */
export function deckLabels(standings, key) {
  const out = new Map()
  for (const row of standings) {
    if (!row?.player) continue
    if (isMultiDeckRow(row)) {
      for (const [slot, deck] of Object.entries(row.decks)) if (deck?.id) out.set(slotKey(key(row.player), String(slot)), deck.id)
    } else if (row.deck?.id) {
      out.set(key(row.player), row.deck.id)
    }
  }
  return out
}

/** Label of one side of a cached match: by player, or by player and slot in a multi-deck game. */
export function labelFor(labels, player, slot) {
  return labels.get(slot == null ? player : slotKey(player, slot)) ?? null
}
