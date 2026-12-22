// Rates the /step-up-missions decks against the 6 Expert bosses with
// deckgym-core in Docker, and picks the best deck for each of the 30 missions.
// How to use it, and what the numbers mean: README.md next to this file.
//
//   npm run rate-step-up                        everything (long: see README)
//   npm run rate-step-up -- --deck <id>         one deck against all bosses
//   npm run rate-step-up -- --player e2         with another computer player
//   npm run rate-step-up -- --printing "Magearna=A3 123"
//                                               with another version of a boss's card
//
// Two rounds: a short one over every matchup that finds the contenders per
// mission, then a long one with fresh shuffles over the contenders only. The
// rates come from the long round alone, so a deck that was merely lucky in the
// first round doesn't keep that luck.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createServer } from 'vite'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '../..')
const RESULTS = join(HERE, 'results/step-up-c2.json')
const IMAGE = 'step-up-simulator'
/** Decks this close to a mission's first-round leader (in points) go to the second round. */
const CONTENDER_MARGIN = 10

const { values: opt } = parseArgs({
  options: {
    player: { type: 'string', default: 's:reply=1' },
    'boss-player': { type: 'string' },
    'screen-games': { type: 'string', default: '200' },
    games: { type: 'string', default: '1000' },
    seed: { type: 'string', default: '1' },
    threads: { type: 'string', default: String(Math.max(1, availableParallelism() - 2)) },
    deck: { type: 'string', multiple: true },
    boss: { type: 'string', multiple: true },
    printing: { type: 'string', multiple: true },
    save: { type: 'boolean', default: false },
  },
})

/**
 * Which printing a boss plays, for names whose printings do different things.
 * Everything else uses the Silver Ocean (C2) printing if there is one, else the
 * newest. Our sources list the bosses' cards by name only. These follow the
 * "threat" notes in stepUpMissions.ts and reproduce the page's first rates (see
 * README.md), but none has been checked in the game.
 */
const BOSS_PRINTINGS = {
  Oricorio: 'A3 066', // Pom-Pom Oricorio, whose Safeguard walls Pokémon ex
  Pawmi: 'C1 048', // same set as the Pawmot below
  Pawmot: 'C1 050', // Electrocreation puts Energy on the Active Pokémon
  Magearna: 'A3 123', // Silver Cannon: +40 damage against a Pokémon with an Ability
}
/** The Energy a boss's list needs (its type, except for Colorless Lugia ex). */
const BOSS_ENERGY = { 'lugia-ex': 'Water' }

const ENERGY_NAMES = ['', 'Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal']
const norm = (name) => name.replace(/[’']/g, "'").toLowerCase()

/** BOSS_PRINTINGS with the --printing options applied; a name no boss plays is an error. */
function bossPrintings(site) {
  const printings = { ...BOSS_PRINTINGS }
  const names = new Map(site.EXPERT_BATTLES.flatMap((b) => b.opponentList).map(([name]) => [norm(name), name]))
  for (const text of opt.printing ?? []) {
    const [typed, id] = text.split('=').map((part) => part.trim())
    if (!id) throw new Error(`--printing takes "Name=SET NUMBER", not "${text}"`)
    const name = names.get(norm(typed))
    if (!name) throw new Error(`--printing: no boss plays a card called ${typed}`)
    printings[name] = id
  }
  return printings
}

/** src/data/stepUpMissions.ts and its rule checks (TypeScript, so loaded through Vite). */
async function loadSite() {
  const vite = await createServer({
    root: ROOT, configFile: false, appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
  })
  try {
    const [data, rules] = await Promise.all(['/src/data/stepUpMissions.ts', '/src/utils/stepUpMissions.ts'].map((f) => vite.ssrLoadModule(f)))
    return { ...data, ...rules }
  } finally {
    await vite.close()
  }
}

/** Builds the image when it is missing or its recipe changed (the tag is a hash of the recipe). */
function ensureImage() {
  const hash = createHash('sha256')
  for (const file of ['Dockerfile', 'search-player.patch']) hash.update(readFileSync(join(HERE, file)))
  const tag = `${IMAGE}:${hash.digest('hex').slice(0, 12)}`
  try {
    execFileSync('docker', ['image', 'inspect', tag], { stdio: 'ignore' })
  } catch {
    console.error(`Building ${tag} (once; takes a few minutes)…`)
    execFileSync('docker', ['build', '-t', tag, HERE], { stdio: 'inherit' })
  }
  return tag
}

/** "C2-007" → "C2 007", "PROMO-A-007" → "P-A 007". */
function engineId(siteId) {
  const i = siteId.lastIndexOf('-')
  return `${siteId.slice(0, i).replace(/^PROMO-/, 'P-')} ${siteId.slice(i + 1)}`
}

function writeDecks(site, work, cardIdsByName, printings) {
  const write = (folder, id, energy, rows) => {
    mkdirSync(join(work, folder), { recursive: true })
    writeFileSync(join(work, folder, `${id}.txt`), `Energy: ${energy}\n${rows.join('\n')}\n`)
  }
  for (const deck of site.MISSION_DECKS) {
    const rows = deck.cards.map(([id, n]) => `${n} ${site.MISSION_CARDS[id].name} ${engineId(id)}`)
    write('decks', deck.id, deck.energy.map((e) => ENERGY_NAMES[e]).join(', '), rows)
  }
  for (const boss of site.EXPERT_BATTLES) {
    const rows = boss.opponentList.map(([name, n]) => {
      const ids = cardIdsByName.get(norm(name))
      if (!ids) throw new Error(`${boss.id}: the simulator has no card called ${name}`)
      const id = printings[name] ?? ids.find((x) => x.startsWith(`${site.EVENT_SET} `)) ?? ids.at(-1)
      if (!ids.includes(id)) throw new Error(`${boss.id}: ${name} has no printing ${id}; it has ${ids.join(', ')}`)
      return `${n} ${name} ${id}`
    })
    write('bosses', boss.id, BOSS_ENERGY[boss.id] ?? boss.bossType, rows)
  }
}

/** Card name → its printings' ids in release order, promos first so a set printing wins. */
function engineCards(image) {
  const json = execFileSync('docker', ['run', '--rm', '--network', 'none', image, 'cat', '/database.json'], { maxBuffer: 1 << 28 })
  const byName = new Map()
  for (const entry of JSON.parse(json)) {
    const card = entry.Pokemon ?? entry.Trainer
    const list = byName.get(norm(card.name)) ?? []
    if (card.id.startsWith('P-')) list.unshift(card.id)
    else list.push(card.id)
    byName.set(norm(card.name), list)
  }
  return byName
}

/** Plays the matchups ("deck:boss") and returns "deck:boss" → { games, win, shutout } (percent). */
async function play(image, work, matchups, games, seed) {
  const rates = new Map()
  if (matchups.length === 0) return rates
  const args = [
    // --init: without it the simulator is process 1, ignores Ctrl+C and keeps running.
    'run', '--rm', '--init', '--network', 'none', '-v', `${work}:/work:ro`, image,
    'matchups', '/work/decks', '/work/bosses', '--player', opt.player,
    ...(opt['boss-player'] ? ['--boss-player', opt['boss-player']] : []),
    '--pairs', String(Math.ceil(games / 2)), '--seed', String(seed), '--threads', opt.threads,
    '--only', matchups.join(','),
  ]
  const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'inherit'] })
  const exited = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', resolve)
  })
  for await (const line of createInterface({ input: child.stdout })) {
    const r = JSON.parse(line)
    const percent = (n) => (100 * n) / r.games
    rates.set(`${r.deck}:${r.boss}`, { games: r.games, win: percent(r.wins), shutout: percent(r.shutouts) })
    console.error(`  ${String(rates.size).padStart(3)}/${matchups.length} ${r.deck} vs ${r.boss}: ${percent(r.wins).toFixed(1)}% (3–0: ${percent(r.shutouts).toFixed(1)}%) in ${r.seconds}s`)
  }
  const code = await exited
  if (code !== 0) throw new Error(`the simulator stopped with exit code ${code}`)
  return rates
}

const work = mkdtempSync(join(tmpdir(), 'step-up-'))
chmodSync(work, 0o755) // the container's user has to read it (Docker on Linux keeps the mode)
try {
  const site = await loadSite()
  const printings = bossPrintings(site)
  const image = ensureImage()
  writeDecks(site, work, engineCards(image), printings)

  const only = (ids, wanted, what) => {
    for (const id of wanted ?? []) if (!ids.includes(id)) throw new Error(`unknown ${what} ${id}; use one of ${ids.join(', ')}`)
    return wanted ?? ids
  }
  const decks = only(site.MISSION_DECKS.map((d) => d.id), opt.deck, 'deck')
  const bosses = only(site.EXPERT_BATTLES.map((b) => b.id), opt.boss, 'boss')
  const partial = decks.length < site.MISSION_DECKS.length || bosses.length < site.EXPERT_BATTLES.length
  if (opt.save && partial) throw new Error('--save needs a full run: leave out --deck and --boss')

  const checks = new Map(site.MISSION_DECKS.map((d) => [d.id, site.checkDeck(d)]))
  const missions = site.EXPERT_BATTLES.filter((b) => bosses.includes(b.id)).flatMap((battle) =>
    site.TASK_KINDS.map((kind) => ({
      boss: battle.id,
      kind,
      metric: kind === 'noPoints' ? 'shutout' : 'win',
      decks: decks.filter((id) => site.meetsTask(checks.get(id), battle, kind)),
    })),
  )
  const seed = Number(opt.seed)
  const all = decks.flatMap((d) => bosses.map((b) => `${d}:${b}`))

  console.error(`Round 1: ${all.length} matchups, ${opt['screen-games']} games each, ${opt.player} vs ${opt['boss-player'] ?? opt.player}`)
  const screen = await play(image, work, all, Number(opt['screen-games']), seed)

  // Contenders, plus every matchup the page shows now.
  const wanted = new Set()
  for (const m of missions) {
    const rate = (id) => screen.get(`${id}:${m.boss}`)[m.metric]
    const best = Math.max(...m.decks.map(rate))
    for (const id of m.decks) if (rate(id) >= best - CONTENDER_MARGIN) wanted.add(`${id}:${m.boss}`)
    const shown = site.BEST_DECKS[m.boss][m.kind].deck
    if (decks.includes(shown)) wanted.add(`${shown}:${m.boss}`)
  }
  for (const s of site.START_STEPS) for (const t of s.targets) if (decks.includes(s.deck) && bosses.includes(t.battle)) wanted.add(`${s.deck}:${t.battle}`)
  const long = all.filter((id) => wanted.has(id))
  console.error(`Round 2: ${long.length} matchups, ${opt.games} games each`)
  const final = await play(image, work, long, Number(opt.games), seed + 1000)

  // A deck replaces the one on the page only when it is ahead by more than chance
  // explains (95%), so close calls don't reshuffle the page on every run.
  const noise = (a, b, metric) =>
    1.96 * Math.sqrt([a, b].reduce((sum, r) => sum + (r[metric] * (100 - r[metric])) / r.games, 0))
  const picks = {}
  console.log('\nBest deck per mission (on the page now → this run)')
  for (const m of missions) {
    const rated = m.decks.filter((id) => final.has(`${id}:${m.boss}`))
    if (rated.length === 0) continue
    const rate = (id) => final.get(`${id}:${m.boss}`)[m.metric]
    const ranked = rated.sort((a, b) => rate(b) - rate(a))
    const now = site.BEST_DECKS[m.boss][m.kind]
    const [top, shown] = [ranked[0], now.deck].map((id) => final.get(`${id}:${m.boss}`))
    const keep = ranked.includes(now.deck) && top[m.metric] - shown[m.metric] <= noise(top, shown, m.metric)
    const pick = keep ? now.deck : ranked[0]
    picks[m.boss] ??= {}
    picks[m.boss][m.kind] = { deck: pick, rate: Math.round(rate(pick)) }
    const note = !shown ? '  (the page’s deck was not in this run)' : pick !== now.deck ? '  ← NEW DECK' : pick !== ranked[0] ? '  (too close to call: kept)' : ''
    console.log(`${m.boss}:${m.kind}  ${now.deck} ${now.rate}% → ${ranked.slice(0, 3).map((id) => `${id} ${rate(id).toFixed(1)}%`).join(' | ')}${note}`)
  }
  const round = (rates) => Object.fromEntries([...rates].map(([id, r]) => [id, { games: r.games, win: +r.win.toFixed(2), shutout: +r.shutout.toFixed(2) }]))
  if (opt.save) {
    mkdirSync(dirname(RESULTS), { recursive: true })
    writeFileSync(RESULTS, `${JSON.stringify({
      date: new Date().toISOString().slice(0, 10),
      image,
      player: opt.player,
      bossPlayer: opt['boss-player'] ?? opt.player,
      seed,
      bossPrintings: printings,
      picks,
      rates: round(final),
      screening: round(screen),
    }, null, 2)}\n`)
    console.log(`\nSaved to ${RESULTS}`)
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
