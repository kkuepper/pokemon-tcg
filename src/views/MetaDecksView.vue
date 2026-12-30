<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef, watch, watchEffect } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import { useMetaDecks } from '../composables/useMetaDecks'
import { useTracker } from '../composables/useTracker'
import { applyPageMeta } from '../utils/pageMeta'
import { INITIAL_META_DECKS_KEY, INITIAL_NOW_KEY } from '../utils/initialCard'
import { FREE_CARDS, LIST_TRACKER_MIN_CARDS, metaDecksMeta, sortMetaDecks, yourPacks, type MetaSort } from '../utils/metaDecksMeta'
import { deckCost, liveFreeCards, primeDeckCache, SIM_RUNS, type DeckCost } from '../utils/deckCost'
import { PACK_POINT_CAP, PACK_POINTS_PER_PACK } from '../utils/packPoints'
import {
  META_DECK_CLICK_LIMITLESS,
  META_DECK_CLICK_TRACKER,
  META_DECK_OPEN,
  META_SORT_COST,
  META_SORT_PLAYED,
  trackMetaDeckCount,
} from '../utils/metaDeckEvents'
import type { MetaDeckKeyCard, MetaDeckListItem } from '../types/metaDeck'
import { retiredParam } from '../utils/deckMatch.js'
import { loadRetiredList, retiredNote, type RetiredList } from '../utils/retiredDecks'

const route = useRoute()
const router = useRouter()

// On a prerendered /meta-decks the deck list is inlined in the HTML (see
// utils/initialCard.ts), so the first render matches the static page.
const { payload, loading, loadError } = useMetaDecks(inject(INITIAL_META_DECKS_KEY, null))

// "Now" decides which free cards are live. The first render uses the build
// time (the prerender passes the same value), so it matches the static HTML;
// after mount it's the visitor's clock, so a page built before an expiry
// corrects itself.
const now = shallowRef(new Date(inject(INITIAL_NOW_KEY, null) ?? __BUILD_TIME__))
// Tracked cards live in this browser (localStorage / account), never in the
// static HTML: only read after mount so the first render matches it.
const mounted = ref(false)
const { ownedIds } = useTracker()
// Null for a small collection too: the list then says nothing about packs.
const owned = computed(() => (mounted.value && ownedIds.value.size > LIST_TRACKER_MIN_CARDS ? ownedIds.value : null))

const liveFree = computed(() => liveFreeCards(FREE_CARDS.freeCards, now.value))
/** Changes only when an entry starts or ends, not on every clock tick. */
const liveFreeKey = computed(() => liveFree.value.map(e => `${e.id}:${e.start}`).join())

interface DeckCosts {
  /** Free cards subtracted: orders "Cheapest to build" without a tracked collection. Not shown. */
  free: DeckCost
  /** Free and tracked cards subtracted; null without a (big enough) collection, undefined while the first one is being worked out. */
  mine: DeckCost | null | undefined
}

// The build simulated every deck at its own "now" (costCache), so the first
// render only looks results up. A collection (or a free card that started or
// ended since the build) needs new simulations, ~4 ms a deck: those run in
// slices of at most SLICE_MS, ranked decks first, so the page stays responsive.
const SLICE_MS = 25
const costs = shallowRef(new Map<string, DeckCosts>())
let job = 0

function recompute() {
  const id = ++job
  const data = payload.value
  const table = data?.costTable
  if (!data || !table) {
    costs.value = new Map()
    return
  }
  primeDeckCache(data.costCache)
  const free = liveFree.value
  const mine = owned.value
  const order = [...data.decks.filter(d => d.meetsSampleGate), ...data.decks.filter(d => !d.meetsSampleGate)].filter(d => d.buildList?.length)
  const next = new Map(costs.value)
  // Until the job is done, keep the old numbers: an account sync that adds cards must not reorder
  // "Cheapest to build" twice. Only rows without a number for a collection yet are marked as pending.
  if (mine && mounted.value && costs.value.size) {
    const pending = new Map(costs.value)
    for (const [k, v] of pending) if (!v.mine) pending.set(k, { ...v, mine: undefined })
    costs.value = pending
  }
  let i = 0
  const step = () => {
    if (id !== job) return
    const started = performance.now()
    while (i < order.length) {
      const deck = order[i++]
      next.set(deck.id, {
        free: deckCost(deck.buildList!, table, { free }),
        mine: mine ? deckCost(deck.buildList!, table, { free, owned: mine }) : null,
      })
      if (mounted.value && performance.now() - started > SLICE_MS) break
    }
    // One re-render when everything is done (each re-render of the whole list costs tens of ms).
    if (i < order.length) setTimeout(step, 0)
    else costs.value = next
  }
  // Prerender / first render: all at once (cached). After mount: off the current task.
  if (mounted.value) setTimeout(step, 0)
  else step()
}

watch([payload, liveFreeKey, owned], recompute, { immediate: true })

function costOf(deck: MetaDeckListItem): DeckCosts | null {
  return costs.value.get(deck.id) ?? null
}

/** "You might need to open 10 packs…"; null without a tracked collection or a cost, undefined while it's being worked out. */
function yourPacksOf(deck: MetaDeckListItem) {
  if (!deck.buildList?.length || !payload.value?.costTable) return null
  const mine = costOf(deck)?.mine
  return mine ? yourPacks(mine) : mine
}

const decks = computed(() => payload.value?.decks ?? [])

// First render always uses the default order (strongest) so it matches the
// prerendered HTML. After mount, ?sort=played / ?sort=cost pick the other tabs.
const sortMode = computed<MetaSort>(() => {
  if (!mounted.value) return 'strength'
  const q = route.query.sort
  return q === 'played' || q === 'cost' ? q : 'strength'
})

const TABS: { mode: MetaSort; label: string; short?: string }[] = [
  { mode: 'strength', label: 'Strongest' },
  { mode: 'played', label: 'Most played' },
  { mode: 'cost', label: 'Cheapest to build', short: 'Cheapest' },
]

/**
 * "Cheapest to build" goes by the packs a row shows: yours with a tracked
 * collection (a deck we can't say that for goes last), else from scratch.
 */
function packsOf(deck: MetaDeckListItem): number | undefined {
  const cost = costOf(deck)
  if (cost?.mine) return yourPacks(cost.mine) ? cost.mine.packs : undefined
  return cost?.free.packs
}

const rankedDecks = computed(() =>
  sortMetaDecks(decks.value.filter((d) => d.meetsSampleGate), sortMode.value, packsOf),
)
const lowSampleDecks = computed(() =>
  sortMetaDecks(decks.value.filter((d) => !d.meetsSampleGate), 'played'),
)

/** Snapshots from before strength existed: rank by raw win rate, no bars. */
const hasStrength = computed(() => rankedDecks.value.some((d) => d.strength != null))

function setSort(mode: MetaSort) {
  if (mode === sortMode.value) return
  if (mode === 'cost') trackMetaDeckCount(META_SORT_COST)
  if (mode === 'played') trackMetaDeckCount(META_SORT_PLAYED)
  const query = { ...route.query }
  if (mode === 'strength') delete query.sort
  else query.sort = mode
  void router.replace({ query, hash: route.hash })
}

// ?retired=<slug>: the visitor came from a deck page that has retired (the
// redirect pages, 404.html and DeckPageView add it). After mount only, so the
// prerendered HTML stays the same for every URL; the canonical never has it.
// Only a deck slug is shown, as text (Vue escapes it), and only if it is in
// the published retired list; any other slug gets "couldn't find". A deck the
// build kept live without a page (retired.json's `live`), or any slug if the
// list can't be loaded, gets a neutral "isn't available" (nothing claimed). The note
// waits for that list (one small fetch, only with ?retired), so its text
// never switches once shown.
const retiredSlug = computed(() => (mounted.value ? retiredParam(route.query.retired) : null))
const retiredList = shallowRef<RetiredList | null>(null)
watch(retiredSlug, (slug) => {
  if (slug && !retiredList.value) void loadRetiredList().then((list) => (retiredList.value = list))
})
const retiredNoteShown = computed(() => retiredNote(retiredSlug.value, retiredList.value))
function dismissRetired() {
  const query = { ...route.query }
  delete query.retired
  void router.replace({ query, hash: route.hash })
}

function onMetaClick(kind: 'tracker' | 'limitless' | 'open') {
  trackMetaDeckCount(kind === 'tracker' ? META_DECK_CLICK_TRACKER : kind === 'limitless' ? META_DECK_CLICK_LIMITLESS : META_DECK_OPEN)
}
const bannerError = computed(() => payload.value?.error ?? loadError.value)

const rankMinGames = computed(() => payload.value?.rankMinGames ?? 25)
const rankMinEntries = computed(() => payload.value?.rankMinEntries ?? 5)
const windowDays = computed(() => payload.value?.sampleWindowDays ?? 7)
/** "8 in 10" for the 0.8 interval. */
const intervalWords = computed(() => `${Math.round((payload.value?.strengthInterval ?? 0.8) * 10)} in 10`)
/** Bootstrap refits behind the likely range. */
const strengthRuns = computed(() => payload.value?.strengthRuns ?? 100)
/** "9 days" under two weeks, else "5 weeks". */
function formatSpan(days: number): string {
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`
  return `${Math.round(days / 7)} weeks`
}
/**
 * What strength learned from beyond this week (scripts/matchHistory.js); null
 * for one-week snapshots. `days` is how far back the data actually goes.
 */
const strengthHistory = computed(() => {
  const h = payload.value?.strengthHistory
  if (!h || h.tournaments <= (payload.value?.tournamentCount ?? 0)) return null
  return { ...h, span: formatSpan(h.days), before: formatSpan(Math.max(1, h.days - windowDays.value)) }
})
/** ", learned from the last 5 weeks" (an interpolation, so the sentence has no fragment markers). */
const strengthLearnedFrom = computed(() => (strengthHistory.value ? `, learned from the last ${strengthHistory.value.span}` : ''))

/** One decimal, always ("50.0%" next to "49.7%"). */
function formatPct(rate: number | null | undefined): string {
  if (rate == null || Number.isNaN(rate)) return '—'
  return `${(rate * 100).toFixed(1)}%`
}

/** "52–58%" */
function formatRange(low: number, high: number): string {
  return `${Math.round(low * 100)}–${Math.round(high * 100)}%`
}

// One scale for every bar, symmetric around 50% and wide enough for every
// likely range: ±10 points on a typical week.
const halfScale = computed(() => {
  let dev = 0.05
  for (const d of rankedDecks.value) {
    for (const v of [d.strengthLow, d.strengthHigh]) if (v != null) dev = Math.max(dev, Math.abs(v - 0.5))
  }
  return Math.ceil(dev * 20 - 1e-9) / 20
})

function barPos(rate: number): number {
  const h = halfScale.value
  return Math.min(100, Math.max(0, ((rate - (0.5 - h)) / (2 * h)) * 100))
}

// Fixed locale and time zone: the prerendered HTML and the browser must
// print the same date, or the static-to-live swap would change the text.
function formatFetched(iso: string | undefined): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    })
  } catch {
    return iso
  }
}

function cardImageUrl(card: MetaDeckKeyCard): string | null {
  if (card.imageSet == null || card.imageNum == null) return null
  return `${import.meta.env.BASE_URL}images/cards/${card.imageSet}/${card.imageNum}.webp`
}

onMounted(() => {
  now.value = new Date()
  mounted.value = true
})

watchEffect(() => {
  applyPageMeta(metaDecksMeta(payload.value, now.value))
})

const STAT_SITES = [
  { label: 'PocketMeta tier list', href: 'https://tcgpocketmeta.com/tier-list' },
  { label: 'PokéBase', href: 'https://pokebase.app/pokemon-tcg-pocket/decks' },
]
const SOURCES = [
  { label: 'Bulbapedia: Missions', href: 'https://bulbapedia.bulbagarden.net/wiki/Mission_(TCG_Pocket)' },
  { label: 'Bulbapedia: Promo-A shop cards', href: 'https://bulbapedia.bulbagarden.net/wiki/Promo-A_(TCG_Pocket)' },
  { label: 'Bulbapedia: Pack points', href: 'https://bulbapedia.bulbagarden.net/wiki/Pack_point' },
  { label: 'Bulbapedia: Rarity', href: 'https://bulbapedia.bulbagarden.net/wiki/Rarity_(TCG_Pocket)' },
  { label: 'Polygon: pack point exchange rates', href: 'https://www.polygon.com/pokemon-tcg-pocket-guides/498088/pack-points-how-to-get-exchange-rates/' },
  { label: 'Pokémon: collecting guide (free pack timer)', href: 'https://www.pokemon.com/us/features/a-guide-to-collecting-cards-and-using-wonder-picks-in-pokemon-trading-card-game-pocket' },
]
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <SiteHeader active="meta" subtitle="The strongest decks right now, from this week's tournaments." />

    <main class="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
        <h1 class="text-xl sm:text-2xl font-bold text-gray-900">Pokémon TCG Pocket meta decks</h1>
        <p class="text-sm text-gray-600 mt-1">
          Which decks win the most right now, from
          <a
            href="https://play.limitlesstcg.com/decks?game=pocket"
            target="_blank"
            rel="noopener"
            class="text-blue-600 underline hover:text-blue-800"
            @click="onMetaClick('limitless')"
          >Limitless Play</a>
          events: play share and lists from the last {{ windowDays }} days. Strength is a deck's expected win rate against
          this week's decks{{ strengthLearnedFrom }}, with the luck of who played it, who they faced and what they drew taken out. Open a deck for its list and free-to-play cost.
        </p>
        <p
          v-if="payload && !loading"
          class="text-xs text-gray-500 mt-2"
        >
          {{ payload.tournamentCount }} tournaments ·
          {{ payload.totalDeckEntries.toLocaleString('en-US') }} decks entered ·
          Ranked when ≥{{ rankMinGames }} games &amp; ≥{{ rankMinEntries }} lists ·
          Updated {{ formatFetched(payload.fetchedAt) }}
          <template v-if="strengthHistory">
            <br />Strength from {{ strengthHistory.matches.toLocaleString('en-US') }} results in {{ strengthHistory.tournaments }} tournaments over {{ strengthHistory.span }}
          </template>
        </p>
        <div
          class="mt-3 inline-flex flex-wrap rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-sm"
          role="group"
          aria-label="Sort decks"
        >
          <button
            v-for="tab in TABS"
            :key="tab.mode"
            type="button"
            class="rounded-md px-2.5 sm:px-3 min-h-11 font-medium transition-colors"
            :class="sortMode === tab.mode ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'"
            :aria-pressed="sortMode === tab.mode"
            @click="setSort(tab.mode)"
          >
            <template v-if="tab.short"><span class="sm:hidden">{{ tab.short }}</span><span class="hidden sm:inline">{{ tab.label }}</span></template>
            <template v-else>{{ tab.label }}</template>
          </button>
        </div>
        <details class="mt-3 text-xs text-gray-600">
          <summary class="cursor-pointer select-none text-blue-700 font-medium">How strength works</summary>
          <div class="mt-2 space-y-1.5">
            <p>
              <strong>Why not win rate?</strong> A deck's raw win rate mixes the deck with luck: who piloted it (strong players
              win with anything), who they happened to be paired against, and what they drew. Over one week a deck plays a few
              hundred games at most, and luck alone moves a win rate by several points. Checked on tournaments it hadn't seen,
              raw win rate predicted deck-against-deck results worse than a coin flip.
            </p>
            <p>
              <strong>The model.</strong> We fit one model to every match: each result depends on both decks, both players'
              skill (players who enter several events are tracked across them), and how those two decks match up. Every effect
              starts at average and only moves as far as the games back it up, so a 3–0 start barely counts and one star player
              can't carry a deck. In multi-deck events, where every player brings two decks and picks one for each game, each
              game counts for the deck it was played with.
            </p>
            <p v-if="strengthHistory">
              <strong>More than one week.</strong> One week is too little to tell most decks apart, so strength also learns
              from the {{ strengthHistory.before }} before: what we already know about a deck and its matchups carries
              over, and this week's games refine it.<template v-if="strengthHistory.halfLifeDays">
              A match counts half as much for every {{ strengthHistory.halfLifeDays }} days of age.</template>
              Play share, lists and win rates on this page are still this week's.
            </p>
            <p>
              <strong>Strength</strong> is the deck's chance to win a match against this week's field, both sides played by an
              average player: its matchups weighted by how often you meet each deck (a mirror counts as 50%). Across the field
              it averages 50%.
            </p>
            <p>
              <strong>Likely range.</strong> We refit the model {{ strengthRuns }} times on resampled tournaments; {{ intervalWords }} results land
              inside the bar, the dot is the best estimate. Bars that overlap a lot are too close to call: the games so far
              can't tell those decks apart.
            </p>
            <p>
              Other views of the same events:
              <template v-for="(site, i) in STAT_SITES" :key="site.href">
                <a :href="site.href" target="_blank" rel="noopener" class="text-blue-600 underline hover:text-blue-800">{{ site.label }}</a>{{ i < STAT_SITES.length - 1 ? ' or ' : '.' }}
              </template>
            </p>
          </div>
        </details>
        <details class="mt-1 text-xs text-gray-600">
          <summary class="cursor-pointer select-none text-blue-700 font-medium">How we count packs and F2P cost</summary>
          <div class="mt-2 space-y-1.5">
            <p>
              <strong>Deck list:</strong> every card in at least half of the deck's tournament lists, at its usual copy count (1–2), up to 20 cards.
            </p>
            <p>
              <strong>Strategy:</strong> open packs, then buy what's still missing with pack points. Every pack opened with pack
              stamina earns {{ PACK_POINTS_PER_PACK }} points for its own expansion only (gift packs earn none); points never move
              between expansions, you can hold at most {{ PACK_POINT_CAP.toLocaleString('en-US') }} per expansion, and they can't buy
              promo, mission or shop cards. So each expansion the deck needs is counted on its own: you stop opening its packs
              as soon as your points there buy every copy you haven't pulled (if your points hit the cap first, you buy the
              priciest missing card then). Total packs = the sum over expansions.
            </p>
            <p>
              <strong>Pull chance</strong> counts every printing of a card in that expansion (the regular and the alt-art Giratina ex
              are the same card in a deck): 1 − (1 − p₁)(1 − p₂)…, with this site's per-pack rates. <strong>Buying</strong> uses the
              cheapest printing (◇ 35, ◇◇ 70, ◇◇◇ 150, ◇◇◇◇ 500, ☆ 400, ☆☆ 1,250, ☆☆☆ 1,500, shiny 1,000 / 1,350, crown 2,500).
              Each pack goes to the booster with the most points' worth of missing cards.
            </p>
            <p>
              <strong>About N packs</strong> on a deck's page is the median of {{ SIM_RUNS.toLocaleString('en-US') }} simulated players (half need fewer, half more).
              <strong>Weeks</strong> = packs ÷ 14: one free pack every 12 hours, no hourglasses, no paid or event packs. Decks marked
              <em>estimated pull rates</em> lean on sets without datamined rates yet (we estimate them from the in-game offering rates).
            </p>
            <p>
              <strong>Free cards</strong> are subtracted: solo battle mission rewards while they run, and Promo-A cards from the shop
              (2 Shop Tickets each). Promo packs (random card) and rental decks (you don't keep the cards) are not. Free-card list
              checked {{ formatFetched(FREE_CARDS.checked) }}.
            </p>
            <p>
              <strong>Your packs</strong> show on this list once you've tracked more than {{ LIST_TRACKER_MIN_CARDS }} cards: the same count, for the cards
              you're missing. The tracker records whether you have a card, not how many, so a card tracked in any printing counts
              as all the copies the deck runs. Free cards never add packs.
            </p>
            <p>
              Sources:
              <template v-for="(src, i) in SOURCES" :key="src.href">
                <a :href="src.href" target="_blank" rel="noopener" class="text-blue-600 underline hover:text-blue-800">{{ src.label }}</a>{{ i < SOURCES.length - 1 ? ' · ' : '' }}
              </template>
            </p>
          </div>
        </details>
      </div>

      <div
        v-if="retiredNoteShown"
        class="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 text-sm px-4 py-3"
        role="status"
      >
        <p v-if="retiredNoteShown.kind === 'retired'" class="flex-1">
          The <strong>{{ retiredNoteShown.name }}</strong> deck has dropped out of the meta, so its page has retired. Here are the decks
          being played now.
        </p>
        <p v-else-if="retiredNoteShown.kind === 'unavailable'" class="flex-1">
          This deck page isn't available. Here are the current meta decks.
        </p>
        <p v-else class="flex-1">
          We couldn't find that deck. Here are the decks being played now.
        </p>
        <button
          type="button"
          class="-my-2.5 -mr-2 inline-flex items-center justify-center size-11 shrink-0 rounded-md text-blue-700 hover:bg-blue-100"
          aria-label="Dismiss"
          @click="dismissRetired"
        >✕</button>
      </div>

      <div
        v-if="bannerError"
        class="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-sm px-4 py-3"
        role="status"
      >
        {{ bannerError }}
      </div>

      <div v-if="loading" class="text-center text-gray-500 py-16 text-sm">
        Loading meta deck data…
      </div>

      <div
        v-else-if="decks.length === 0"
        class="rounded-xl border border-dashed border-gray-200 bg-white p-8 text-center text-gray-500 text-sm"
      >
        No meta deck data available yet. Check back after the next data refresh.
      </div>

      <template v-else>
        <section class="space-y-2" aria-labelledby="deck-list-heading">
          <div class="px-1">
            <h2 id="deck-list-heading" class="text-sm font-semibold text-gray-700">
              {{ sortMode === 'cost' ? 'Cheapest to build' : sortMode === 'played' ? 'Most played' : 'Strongest decks' }}
            </h2>
            <p class="text-xs text-gray-500 mt-0.5">
              <template v-if="sortMode === 'cost' && owned">Ranked by how few packs you still need, then strength.</template>
              <template v-else-if="sortMode === 'cost'">Ranked by how few packs a deck takes to build from scratch, then strength.</template>
              <template v-else-if="sortMode === 'played'">Ranked by how common the deck is at this week's tournaments.</template>
              <template v-else-if="hasStrength">Ranked by strength, the expected win rate against this week's decks with luck taken out.</template>
              <template v-else>Ranked by win rate (strength isn't available for this snapshot).</template>
              <template v-if="!owned">{{ ' ' }}<RouterLink to="/tracker" class="text-blue-600 underline hover:text-blue-800" @click="onMetaClick('tracker')">Track your cards</RouterLink> (more than {{ LIST_TRACKER_MIN_CARDS }}) to see which decks you can already build.
              </template>
            </p>
            <p v-if="hasStrength" class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
              <span class="inline-flex items-center gap-1.5">
                <span class="relative inline-block w-8 h-2.5" aria-hidden="true">
                  <span class="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-blue-200" />
                  <span class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 size-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
                </span>
                Best estimate and likely range ({{ intervalWords }})
              </span>
              <span class="inline-flex items-center gap-1.5">
                <span class="inline-block w-px h-3 bg-gray-400" aria-hidden="true" />
                50%: even against the field
              </span>
              <span>Scale {{ Math.round((0.5 - halfScale) * 100) }}–{{ Math.round((0.5 + halfScale) * 100) }}%</span>
            </p>
          </div>

          <ol class="space-y-2">
            <li v-for="(deck, i) in rankedDecks" :key="deck.id">
              <component
                :is="deck.slug ? RouterLink : 'div'"
                v-bind="deck.slug ? { to: `/meta-decks/${deck.slug}` } : {}"
                class="group flex flex-wrap sm:flex-nowrap items-center gap-x-2.5 gap-y-2 sm:gap-4 bg-white rounded-xl border border-gray-200 shadow-sm px-3 py-3 sm:px-4 transition"
                :class="deck.slug ? 'hover:border-blue-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-blue-500' : ''"
                @click="deck.slug ? onMetaClick('open') : undefined"
              >
                <span class="w-5 sm:w-6 shrink-0 text-right text-sm font-semibold text-gray-400 tabular-nums">{{ i + 1 }}</span>
                <div class="flex gap-1 shrink-0" aria-hidden="true">
                  <div
                    v-for="(card, ci) in deck.highlightCards.slice(0, 2)"
                    :key="`${deck.id}-${ci}`"
                    class="w-8 sm:w-11 rounded overflow-hidden border border-gray-200 bg-gray-100"
                  >
                    <img
                      v-if="cardImageUrl(card)"
                      :src="cardImageUrl(card)!"
                      alt=""
                      class="w-full aspect-[367/512] object-cover"
                      loading="lazy"
                    />
                    <div v-else class="aspect-[367/512]" />
                  </div>
                </div>
                <div class="min-w-0 flex-1">
                  <h3 class="font-semibold text-gray-900 leading-snug text-pretty" :class="deck.slug ? 'group-hover:text-blue-700' : ''">{{ deck.name }}</h3>
                  <!-- Each "·" ends the item before it, so a wrapped line never starts with a separator. -->
                  <p class="mt-0.5 flex flex-wrap gap-x-1 text-xs text-gray-500 tabular-nums">
                    <span><span :class="sortMode === 'played' ? 'font-semibold text-gray-900' : ''">{{ formatPct(deck.playShare) }} of tournament decks</span>&nbsp;·</span>
                    <span>{{ deck.games.toLocaleString('en-US') }} games<template v-if="hasStrength">&nbsp;·</template></span>
                    <span v-if="hasStrength">{{ formatPct(deck.winRate) }} raw win rate</span>
                  </p>
                  <template v-if="owned">
                    <p
                      v-if="yourPacksOf(deck)"
                      class="mt-0.5 text-xs tabular-nums"
                      :class="yourPacksOf(deck)!.hasAll ? 'font-medium text-emerald-700' : 'text-gray-600'"
                    >{{ yourPacksOf(deck)!.text }}</p>
                    <p v-else-if="yourPacksOf(deck) === undefined" class="mt-0.5 text-xs text-gray-400">Checking your cards…</p>
                  </template>
                </div>

                <!-- Strength: number, then the likely range on one shared scale. -->
                <div v-if="hasStrength && deck.strength != null" class="w-full sm:w-44 lg:w-60 shrink-0">
                  <div class="flex items-baseline justify-between gap-2">
                    <span class="text-[10px] uppercase tracking-wide text-gray-500">Strength</span>
                    <span class="text-base font-semibold text-gray-900 tabular-nums">{{ formatPct(deck.strength) }}</span>
                  </div>
                  <div
                    v-if="deck.strengthLow != null && deck.strengthHigh != null"
                    class="relative h-3 mt-0.5"
                    role="img"
                    :aria-label="`Strength ${formatPct(deck.strength)}, likely ${formatRange(deck.strengthLow, deck.strengthHigh)}`"
                    :title="`Best estimate ${formatPct(deck.strength)}; likely ${formatRange(deck.strengthLow, deck.strengthHigh)}`"
                  >
                    <div class="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-gray-100" />
                    <div
                      class="absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-blue-200"
                      :style="{ left: `${barPos(deck.strengthLow)}%`, width: `${barPos(deck.strengthHigh) - barPos(deck.strengthLow)}%` }"
                    />
                    <div class="absolute top-0 bottom-0 w-px bg-gray-500" :style="{ left: `${barPos(0.5)}%` }" />
                    <div
                      class="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 size-2.5 rounded-full bg-blue-600 ring-2 ring-white"
                      :style="{ left: `${barPos(deck.strength)}%` }"
                    />
                  </div>
                  <p v-if="deck.strengthLow != null && deck.strengthHigh != null" class="mt-0.5 text-[11px] text-gray-500 tabular-nums text-right">
                    likely {{ formatRange(deck.strengthLow, deck.strengthHigh) }}
                  </p>
                </div>
                <div v-else class="w-full sm:w-44 lg:w-60 shrink-0 flex items-baseline justify-between gap-2">
                  <span class="text-[10px] uppercase tracking-wide text-gray-500">Win rate</span>
                  <span class="text-base font-semibold text-gray-900 tabular-nums">{{ formatPct(deck.winRate) }}</span>
                </div>
                <span
                  v-if="deck.slug"
                  class="hidden sm:block shrink-0 text-lg leading-none text-gray-300 group-hover:text-blue-600"
                  aria-hidden="true"
                >›</span>
              </component>
            </li>
          </ol>
        </section>

        <details v-if="lowSampleDecks.length" class="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
          <summary class="cursor-pointer select-none text-gray-700 font-medium">
            {{ lowSampleDecks.length }} more decks with too few games to rate
            <span class="font-normal text-gray-500">(&lt;{{ rankMinGames }} games or &lt;{{ rankMinEntries }} lists)</span>
          </summary>
          <p class="mt-2 text-xs text-gray-500">Raw results only: too little data to separate the deck from its pilots' luck.</p>
          <table class="mt-2 w-full text-xs tabular-nums">
            <thead>
              <tr class="text-left text-gray-500">
                <th scope="col" class="py-1 pr-2 font-medium">Deck</th>
                <th scope="col" class="py-1 px-2 font-medium text-right">Lists</th>
                <th scope="col" class="py-1 px-2 font-medium text-right">Games</th>
                <th scope="col" class="py-1 pl-2 font-medium text-right">Win rate</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="deck in lowSampleDecks" :key="deck.id" class="border-t border-gray-100">
                <td class="py-1 pr-2 text-gray-800">{{ deck.name }}</td>
                <td class="py-1 px-2 text-right text-gray-600">{{ deck.deckEntries }}</td>
                <td class="py-1 px-2 text-right text-gray-600">{{ deck.games }}</td>
                <td class="py-1 pl-2 text-right text-gray-600">{{ formatPct(deck.winRate) }}</td>
              </tr>
            </tbody>
          </table>
        </details>
      </template>

      <p class="text-xs text-center text-gray-400">
        Tournament data ©
        <a href="https://limitlesstcg.com/" target="_blank" rel="noopener" class="underline hover:text-gray-600">Limitless TCG</a>.
        Not affiliated with The Pokémon Company.
      </p>
    </main>

    <SiteFooter />
  </div>
</template>
