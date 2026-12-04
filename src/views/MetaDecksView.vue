<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef, watch, watchEffect } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import { useMetaDecks } from '../composables/useMetaDecks'
import { useTracker } from '../composables/useTracker'
import { applyPageMeta } from '../utils/pageMeta'
import { INITIAL_META_DECKS_KEY, INITIAL_NOW_KEY } from '../utils/initialCard'
import { FREE_CARDS, metaDecksMeta, roundPacks, sortMetaDecks, type MetaSort } from '../utils/metaDecksMeta'
import {
  deckCost,
  formatF2pWeeks,
  formatUntil,
  freeNowGroups,
  formatFreeNowGroup,
  liveFreeCards,
  liveRentals,
  packsSaved,
  primeDeckCache,
  rentalForDeck,
  shopOnly,
  SIM_RUNS,
  type DeckCost,
  type RentalEntry,
} from '../utils/deckCost'
import { PACK_POINT_CAP, PACK_POINTS_PER_PACK } from '../utils/packPoints'
import {
  META_DECK_CLICK_CARD,
  META_DECK_CLICK_LIMITLESS,
  META_DECK_CLICK_TRACKER,
  META_SORT_COST,
  trackMetaDeckCount,
} from '../utils/metaDeckEvents'
import type { MetaDeck, MetaDeckKeyCard, MetaDeckListItem, MetaDeckOtherCard } from '../types/metaDeck'

const route = useRoute()
const router = useRouter()

// On a prerendered /meta-decks the deck list is inlined in the HTML (see
// utils/initialCard.ts), so the first render matches the static page.
const { payload, loading, loadError, fullDecks, fullError, loadFull } = useMetaDecks(inject(INITIAL_META_DECKS_KEY, null))
const expandedId = ref<string | null>(null)

// "Now" decides which free cards and rentals are live. The first render uses
// the build time (the prerender passes the same value), so it matches the
// static HTML; after mount it's the visitor's clock, so a page built before
// an expiry or a rental start corrects itself.
const now = shallowRef(new Date(inject(INITIAL_NOW_KEY, null) ?? __BUILD_TIME__))
// Tracked cards live in this browser (localStorage / account), never in the
// static HTML: only read after mount so the first render matches it.
const mounted = ref(false)
const { ownedIds } = useTracker()
const owned = computed(() => (mounted.value && ownedIds.value.size > 0 ? ownedIds.value : null))

const liveFree = computed(() => liveFreeCards(FREE_CARDS.freeCards, now.value))
/** Changes only when an entry starts or ends, not on every clock tick. */
const liveFreeKey = computed(() => liveFree.value.map(e => `${e.id}:${e.start}`).join())
const rentals = computed(() => liveRentals(FREE_CARDS.rentals, now.value))

interface DeckCosts {
  /** Live free cards not subtracted; shop cards still free. */
  raw: DeckCost
  /** Free cards subtracted. */
  free: DeckCost
  /** Free and tracked cards subtracted; null without a collection, undefined while it's being worked out. */
  mine: DeckCost | null | undefined
  saved: number
  freeLines: ReturnType<typeof freeNowGroups>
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
  const raw = shopOnly(free)
  const mine = owned.value
  const order = [...data.decks.filter(d => d.meetsSampleGate), ...data.decks.filter(d => !d.meetsSampleGate)].filter(d => d.buildList?.length)
  const next = new Map(costs.value)
  // Until the job is done, keep the old numbers (no layout shift) and mark "Your cost" as pending.
  if (mine && mounted.value && costs.value.size) {
    const pending = new Map(costs.value)
    for (const [k, v] of pending) pending.set(k, { ...v, mine: undefined })
    costs.value = pending
  }
  let i = 0
  const step = () => {
    if (id !== job) return
    const started = performance.now()
    while (i < order.length) {
      const deck = order[i++]
      const withFree = deckCost(deck.buildList!, table, { free })
      const rawCost = deckCost(deck.buildList!, table, { free: raw })
      next.set(deck.id, {
        raw: rawCost,
        free: withFree,
        mine: mine ? deckCost(deck.buildList!, table, { free, owned: mine }) : null,
        saved: packsSaved(rawCost, withFree),
        freeLines: freeNowGroups(withFree),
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

function rentalOf(deck: MetaDeckListItem): RentalEntry | null {
  return rentalForDeck(deck.highlightCards, rentals.value)
}

/**
 * Flag "estimated pull rates" on the deck when expansions with estimated
 * rates are a real part of the cost (≥ 25% of the packs), or when a key card
 * is priced in one of those sets. "Per expansion" flags every such set.
 */
function mostlyEstimated(cost: DeckCost): boolean {
  const est = cost.sets.filter(s => s.estimated).reduce((n, s) => n + s.packs, 0)
  return est > 0 && est >= 0.25 * cost.packs
}

function showsEstimated(cost: DeckCost, deck: MetaDeckListItem): boolean {
  if (mostlyEstimated(cost)) return true
  const estimatedSets = new Set(cost.sets.filter(s => s.estimated).map(s => s.set))
  if (estimatedSets.size === 0) return false
  return deck.highlightCards.some((h) => {
    const row = cost.rows.find((r) => r.name === h.name)
    return row?.set != null && estimatedSets.has(row.set)
  })
}

/** "about 190" */
function aboutPacks(n: number): string {
  if (!isFinite(n)) return '—'
  return `about ${roundPacks(n).toLocaleString('en-US')}`
}

function formatPoints(n: number): string {
  return roundPacks(n).toLocaleString('en-US')
}

const decks = computed(() => payload.value?.decks ?? [])

// First render always uses the default "current meta" order so it matches the
// prerendered HTML. After mount, ?sort=cost switches to cheapest-to-build.
const sortMode = computed<MetaSort>(() =>
  mounted.value && route.query.sort === 'cost' ? 'cost' : 'meta',
)

function packsOf(deck: MetaDeckListItem): number | undefined {
  return costs.value.get(deck.id)?.free.packs
}

const rankedDecks = computed(() =>
  sortMetaDecks(decks.value.filter((d) => d.meetsSampleGate), sortMode.value, packsOf),
)
const lowSampleDecks = computed(() =>
  sortMetaDecks(decks.value.filter((d) => !d.meetsSampleGate), sortMode.value, packsOf),
)

function setSort(mode: MetaSort) {
  if (mode === 'cost' && sortMode.value !== 'cost') trackMetaDeckCount(META_SORT_COST)
  const query = { ...route.query }
  if (mode === 'cost') query.sort = 'cost'
  else delete query.sort
  void router.replace({ query, hash: route.hash })
}

function onMetaClick(kind: 'tracker' | 'card' | 'limitless') {
  const name = kind === 'tracker' ? META_DECK_CLICK_TRACKER : kind === 'card' ? META_DECK_CLICK_CARD : META_DECK_CLICK_LIMITLESS
  trackMetaDeckCount(name)
}
const bannerError = computed(() => payload.value?.error ?? loadError.value)

const rankMinGames = computed(() => payload.value?.rankMinGames ?? 25)
const rankMinEntries = computed(() => payload.value?.rankMinEntries ?? 5)
const windowDays = computed(() => payload.value?.sampleWindowDays ?? 7)

function formatPct(rate: number | null, digits = 1): string {
  if (rate == null || Number.isNaN(rate)) return '—'
  return `${(rate * 100).toFixed(digits).replace(/\.0$/, '')}%`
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

function cardImageUrl(card: MetaDeckKeyCard | MetaDeckOtherCard): string | null {
  if (card.imageSet == null || card.imageNum == null) return null
  return `${import.meta.env.BASE_URL}images/cards/${card.imageSet}/${card.imageNum}.webp`
}

/** Full stats for an expanded deck (matchups, other cards); null until meta-decks.json has loaded. */
function fullDeck(id: string): MetaDeck | null {
  return fullDecks.value?.get(id) ?? null
}

function toggleExpand(id: string) {
  expandedId.value = expandedId.value === id ? null : id
  if (expandedId.value) void loadFull()
}

function formatMatchupLine(rows: MetaDeck['matchups']['favorable']) {
  return rows
    .map((m) => `${m.opponentName} ${formatPct(m.winRate)} · n=${m.games}`)
    .join(' · ')
}

// Fetch the expanded-view details in the background so opening a deck is instant.
onMounted(() => {
  now.value = new Date()
  mounted.value = true
  void loadFull()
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
  { label: 'Pokémon: rental decks FAQ', href: 'https://support.pokemon.com/hc/en-us/articles/30330309361172-Pok%C3%A9mon-TCG-Pocket-Gameplay-FAQ' },
  { label: 'Bulbapedia: Pack points', href: 'https://bulbapedia.bulbagarden.net/wiki/Pack_point' },
  { label: 'Bulbapedia: Rarity', href: 'https://bulbapedia.bulbagarden.net/wiki/Rarity_(TCG_Pocket)' },
  { label: 'Polygon: pack point exchange rates', href: 'https://www.polygon.com/pokemon-tcg-pocket-guides/498088/pack-points-how-to-get-exchange-rates/' },
  { label: 'Pokémon: collecting guide (free pack timer)', href: 'https://www.pokemon.com/us/features/a-guide-to-collecting-cards-and-using-wonder-picks-in-pokemon-trading-card-game-pocket' },
]
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <SiteHeader active="meta" subtitle="The current meta, plus what each deck costs a free-to-play player to build." />

    <main class="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
        <h1 class="text-xl sm:text-2xl font-bold text-gray-900">Pokémon TCG Pocket meta decks</h1>
        <p class="text-sm text-gray-600 mt-1">
          The decks winning right now, from the last {{ windowDays }} days of
          <a
            href="https://play.limitlesstcg.com/decks?game=pocket"
            target="_blank"
            rel="noopener"
            class="text-blue-600 underline hover:text-blue-800"
            @click="onMetaClick('limitless')"
          >Limitless Play</a>
          events. Each one also shows its free-to-play cost after free cards.
        </p>
        <p class="text-xs text-gray-500 mt-1">
          Public
          <a
            href="https://play.limitlesstcg.com/decks?game=pocket"
            target="_blank"
            rel="noopener"
            class="text-blue-600 underline hover:text-blue-800"
            @click="onMetaClick('limitless')"
          >Limitless Play</a>
          events (CUSTOM excluded). For win rates and tiers, see
          <template v-for="(site, i) in STAT_SITES" :key="site.href">
            <a :href="site.href" target="_blank" rel="noopener" class="text-blue-600 underline hover:text-blue-800">{{ site.label }}</a>{{ i < STAT_SITES.length - 1 ? ' or ' : '.' }}
          </template>
        </p>
        <p
          v-if="payload && !loading"
          class="text-xs text-gray-500 mt-2"
        >
          {{ payload.tournamentCount }} tournaments ·
          {{ payload.totalDeckEntries }} lists ·
          Ranked when ≥{{ rankMinGames }} games &amp; ≥{{ rankMinEntries }} lists ·
          Updated {{ formatFetched(payload.fetchedAt) }}
        </p>
        <div
          class="mt-3 inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-sm"
          role="group"
          aria-label="Sort decks"
        >
          <button
            type="button"
            class="rounded-md px-3 min-h-11 font-medium transition-colors"
            :class="sortMode === 'meta' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'"
            :aria-pressed="sortMode === 'meta'"
            @click="setSort('meta')"
          >Current meta</button>
          <button
            type="button"
            class="rounded-md px-3 min-h-11 font-medium transition-colors"
            :class="sortMode === 'cost' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'"
            :aria-pressed="sortMode === 'cost'"
            @click="setSort('cost')"
          >Cheapest to build</button>
        </div>
        <details class="mt-2 text-xs text-gray-600 group">
          <summary class="cursor-pointer select-none text-blue-700 font-medium">How we count</summary>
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
              <strong>About N packs</strong> is the median of {{ SIM_RUNS.toLocaleString('en-US') }} simulated players (half need fewer, half more);
              <strong>9 in 10 players</strong> need at most the second number. <strong>Weeks</strong> = packs ÷ 14: one free pack every
              12 hours, no hourglasses, no paid or event packs. Sets marked <em>estimated pull rates</em> have no datamined rates yet
              (we estimate them from the in-game offering rates). <strong>Most packs from</strong>: the booster most of those packs go to.
            </p>
            <p>
              <strong>Free cards</strong> are only cards you keep: solo battle mission rewards while they run, and Promo-A
              cards from the shop (2 Shop Tickets each). Mission cards stop counting after their end date; Trainer cards count
              in any printing. Promo packs (random card) and rental decks (you don't keep the cards) are not subtracted.
              <strong>Without free cards</strong> is the same count with the mission cards still to get; shop cards stay free
              there too (you buy them with shop tickets, never from packs). Cards only from promos or missions that have
              ended are listed as not counted. Free-card list checked {{ formatFetched(FREE_CARDS.checked) }}.
            </p>
            <p>
              <strong>Your cost</strong> uses the cards in your tracker. It records whether you have a card, not how many, so a card
              tracked in any printing counts as all the copies the deck runs. Assumes you have enough copies of cards you've tracked.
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
        <section class="space-y-2">
          <h2 class="text-sm font-semibold text-gray-700 px-1">{{ sortMode === 'cost' ? 'Cheapest to build' : 'Current meta' }}</h2>
          <p class="text-xs text-gray-500 px-1 -mt-1">{{ sortMode === 'cost' ? 'Ranked by true F2P cost (median packs), then play share.' : 'Ranked by play share, then win rate. Data from Limitless Play.' }}</p>
          <div class="space-y-2">
            <article
              v-for="deck in rankedDecks"
              :key="deck.id"
              class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
            >
              <div class="flex items-stretch">
              <!-- Key cards link to their odds pages; the rest of the row expands the deck. -->
              <div class="flex gap-1.5 shrink-0 pl-3 sm:pl-4 pt-3 items-center">
                <component
                  :is="card.path ? RouterLink : 'div'"
                  v-for="(card, i) in deck.highlightCards"
                  :key="`${deck.id}-${i}`"
                  v-bind="card.path ? { to: card.path, title: `${card.name} pack odds` } : {}"
                  class="block w-10 sm:w-14 rounded-md overflow-hidden border border-gray-200 bg-gray-100 shadow-sm"
                  :class="card.path ? 'hover:ring-2 hover:ring-blue-400' : ''"
                  @click="card.path ? onMetaClick('card') : undefined"
                >
                  <img
                    v-if="cardImageUrl(card)"
                    :src="cardImageUrl(card)!"
                    :alt="card.name"
                    class="w-full aspect-[367/512] object-cover"
                    loading="lazy"
                  />
                  <div
                    v-else
                    class="aspect-[367/512] flex items-center justify-center text-[8px] text-gray-400 px-0.5 text-center leading-tight"
                  >
                    {{ card.name }}
                  </div>
                </component>
              </div>
              <button
                type="button"
                class="flex-1 min-w-0 text-left px-3 pt-3 pb-1 sm:px-4 hover:bg-gray-50/80 transition-colors"
                :aria-expanded="expandedId === deck.id"
                @click="toggleExpand(deck.id)"
              >
                <div class="flex items-start justify-between gap-2">
                  <h3 class="font-semibold text-gray-900 leading-snug text-pretty">{{ deck.name }}</h3>
                  <span
                    class="text-gray-400 shrink-0 text-xs"
                    aria-hidden="true"
                  >{{ expandedId === deck.id ? '▲' : '▼' }}</span>
                </div>
                <dl class="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1 text-xs">
                  <div>
                    <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Win rate</dt>
                    <dd class="font-semibold text-gray-900 tabular-nums text-base">{{ formatPct(deck.winRate) }}</dd>
                  </div>
                  <div>
                    <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Play share</dt>
                    <dd class="font-semibold text-gray-900 tabular-nums text-base">{{ formatPct(deck.playShare) }}</dd>
                  </div>
                  <div class="col-span-2 sm:col-span-1">
                    <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Sample · Limitless Play</dt>
                    <dd class="font-semibold text-gray-900 tabular-nums">{{ deck.games }}g · {{ deck.deckEntries }} lists</dd>
                  </div>
                </dl>
              </button>
              </div>
              <!-- Cost is secondary: a small tag under the meta stats. -->
              <div v-if="costOf(deck)" class="px-3 sm:px-4 pb-3 text-xs">
                <p class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-gray-700">
                  <span class="whitespace-nowrap">{{ formatF2pWeeks(costOf(deck)!.free.packs) }}</span>
                  <span v-if="costOf(deck)!.free.packs > 0 && costOf(deck)!.free.bestPack" class="min-w-0">· Best pack — {{ costOf(deck)!.free.bestPack!.label }}</span>
                  <span v-if="showsEstimated(costOf(deck)!.free, deck)" class="whitespace-nowrap">· <span class="rounded bg-amber-50 border border-amber-200 text-amber-800 px-1 text-[10px]">estimated pull rates</span></span>
                </p>
                <p class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-gray-500 tabular-nums">
                  <span class="whitespace-nowrap">{{ aboutPacks(costOf(deck)!.free.packs) }} packs</span>
                  <span v-if="costOf(deck)!.free.packs > 0" class="whitespace-nowrap">· 9 in 10 need at most {{ roundPacks(costOf(deck)!.free.p90).toLocaleString('en-US') }}</span>
                  <span v-if="costOf(deck)!.free.points > 0" class="whitespace-nowrap">· about {{ formatPoints(costOf(deck)!.free.points) }} pack points spent</span>
                </p>
                <p v-if="costOf(deck)!.freeLines.length" class="mt-1.5 text-emerald-900">
                  <strong>Free now:</strong>
                  {{ costOf(deck)!.freeLines.map(formatFreeNowGroup).join(' · ') }}
                </p>
                <p v-if="rentalOf(deck)" class="mt-1 text-violet-900">
                  <span
                    class="rounded bg-violet-50 border border-violet-200 px-1 font-semibold"
                    :title="`${rentalOf(deck)!.deck}: rental deck, unlimited uses until ${formatUntil(rentalOf(deck)!.end)}. You don't keep the cards.`"
                  >Try free: rental until {{ formatUntil(rentalOf(deck)!.end) }}</span>{{ ' ' }}<span class="text-[11px] text-gray-500">{{ rentalOf(deck)!.deck }}, you don't keep the cards</span>
                </p>
                <!-- Same one line with or without a collection: no shift after mount. -->
                <p class="mt-1 text-[11px] text-gray-500 tabular-nums">
                  <template v-if="costOf(deck)!.mine">
                    Your cost: <strong class="text-gray-900">{{ aboutPacks(costOf(deck)!.mine!.packs) }} packs</strong> (missing cards only)
                  </template>
                  <template v-else-if="costOf(deck)!.mine === undefined">Your cost: working it out…</template>
                  <template v-else>
                    <RouterLink to="/tracker" class="text-blue-600 underline hover:text-blue-800" @click="onMetaClick('tracker')">Track your cards</RouterLink> for a missing-only cost
                  </template>
                </p>
                <details v-if="costOf(deck)!.free.sets.length" class="mt-1 text-[11px] text-gray-600">
                  <summary class="cursor-pointer select-none text-blue-700">Per expansion</summary>
                  <ul class="mt-1 space-y-0.5 tabular-nums">
                    <li v-for="set in costOf(deck)!.free.sets" :key="set.set">
                      {{ set.name }}: {{ aboutPacks(set.packs) }} packs, pull or buy for {{ set.value.toLocaleString('en-US') }} points
                      <span v-if="set.estimated" class="text-amber-700">(estimated pull rates)</span>
                    </li>
                  </ul>
                  <p class="mt-1 text-gray-500">Medians per expansion; the deck total is the median of the sum, so they don't add up exactly.</p>
                </details>
                <p v-if="costOf(deck)!.free.notInPacks.length" class="mt-1 text-[11px] text-gray-500">
                  Not counted (promo or mission only): {{ costOf(deck)!.free.notInPacks.map(r => `${r.name} ×${r.need}`).join(', ') }}
                </p>
              </div>

              <p v-if="deck.slug" class="px-3 sm:px-4 pb-3 -mt-1 text-xs">
                <RouterLink :to="`/meta-decks/${deck.slug}`" class="font-medium text-blue-600 underline hover:text-blue-800">{{ deck.name }} deck: best list, QR code + matchups</RouterLink>
              </p>

              <div
                v-if="expandedId === deck.id"
                class="border-t border-gray-100 px-4 py-4 space-y-4 bg-gray-50/50"
              >
                <p v-if="!fullDeck(deck.id)" class="text-xs text-gray-400">{{ fullError ?? 'Loading deck details…' }}</p>
                <template v-else>
                <p class="text-xs text-gray-500">
                  {{ deck.deckEntries }} lists ·
                  Consistency {{ deck.consistencyScore ?? '—' }}<span v-if="deck.consistencyScore != null">/100</span> ·
                  Brick risk proxy {{ deck.brickRiskScore ?? '—' }}<span v-if="deck.brickRiskScore != null">/100</span>
                  <span v-if="deck.consistencyScore != null"> · {{ deck.consistencySample }} pilots</span>
                </p>

                <div v-if="fullDeck(deck.id)!.matchups.hasData">
                  <h4 class="text-xs font-semibold text-gray-700 mb-1">Matchup bias</h4>
                  <p v-if="fullDeck(deck.id)!.matchups.favorable.length" class="text-xs text-gray-700">
                    <span class="text-green-700 font-medium">Favors </span>{{ formatMatchupLine(fullDeck(deck.id)!.matchups.favorable) }}
                  </p>
                  <p v-if="fullDeck(deck.id)!.matchups.unfavorable.length" class="text-xs text-gray-700 mt-1">
                    <span class="text-red-700 font-medium">Struggles </span>{{ formatMatchupLine(fullDeck(deck.id)!.matchups.unfavorable) }}
                  </p>
                </div>
                <p v-else class="text-xs text-gray-400">Not enough paired games for matchup bias (5+ per pairing).</p>

                <div v-if="fullDeck(deck.id)!.otherCards.length">
                  <h4 class="text-xs font-semibold text-gray-700 mb-2">Other cards in lists</h4>
                  <p class="text-[10px] text-gray-400 mb-2">% of lists that included the card · average copies when present.</p>
                  <ul class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    <li
                      v-for="card in fullDeck(deck.id)!.otherCards.slice(0, 16)"
                      :key="`${deck.id}-${card.name}-${card.category}`"
                      class="flex gap-2 items-center bg-white rounded-lg border border-gray-200 p-1.5"
                    >
                      <div class="w-10 shrink-0 rounded overflow-hidden border border-gray-100 bg-gray-100">
                        <img
                          v-if="cardImageUrl(card)"
                          :src="cardImageUrl(card)!"
                          :alt="card.name"
                          class="w-full aspect-[367/512] object-cover"
                          loading="lazy"
                        />
                        <div
                          v-else
                          class="aspect-[367/512] flex items-center justify-center text-[7px] text-gray-400 p-0.5 text-center"
                        >
                          {{ card.name }}
                        </div>
                      </div>
                      <div class="min-w-0 text-[10px] leading-snug">
                        <p class="font-medium text-gray-800 truncate">{{ card.name }}</p>
                        <p class="text-gray-500">{{ Math.round(card.listRate * 100) }}% · ~{{ card.avgCount.toFixed(1) }}</p>
                      </div>
                    </li>
                  </ul>
                </div>
                </template>
              </div>
            </article>
          </div>
        </section>

        <section v-if="lowSampleDecks.length" class="space-y-2 pt-4">
          <h2 class="text-sm font-semibold text-gray-500 px-1">
            Insufficient sample (&lt;{{ rankMinGames }} games or &lt;{{ rankMinEntries }} lists)
          </h2>
          <div class="space-y-2 opacity-90">
            <article
              v-for="deck in lowSampleDecks"
              :key="deck.id"
              class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
            >
              <div class="flex items-stretch">
              <div class="flex gap-1 shrink-0 pl-3 py-2 items-center">
                <component
                  :is="card.path ? RouterLink : 'div'"
                  v-for="(card, i) in deck.highlightCards"
                  :key="`${deck.id}-low-${i}`"
                  v-bind="card.path ? { to: card.path, title: `${card.name} pack odds` } : {}"
                  class="block w-10 rounded overflow-hidden border border-gray-200"
                  @click="card.path ? onMetaClick('card') : undefined"
                >
                  <img
                    v-if="cardImageUrl(card)"
                    :src="cardImageUrl(card)!"
                    :alt="card.name"
                    class="w-full aspect-[367/512] object-cover"
                    loading="lazy"
                  />
                </component>
              </div>
              <button
                type="button"
                class="flex-1 min-w-0 text-left px-3 py-2 flex gap-3 items-center hover:bg-gray-50/80"
                :aria-expanded="expandedId === deck.id"
                @click="toggleExpand(deck.id)"
              >
                <div class="flex-1 min-w-0 text-sm">
                  <p class="font-medium text-gray-800 leading-snug text-pretty">{{ deck.name }}</p>
                  <p class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs text-gray-500 tabular-nums">
                    <span class="whitespace-nowrap">{{ formatPct(deck.winRate) }} win</span>
                    <span class="whitespace-nowrap">· {{ formatPct(deck.playShare) }} play share</span>
                    <span class="whitespace-nowrap">· {{ deck.games }}g · {{ deck.deckEntries }} lists</span>
                    <template v-if="costOf(deck)">
                      <span class="whitespace-nowrap">· {{ formatF2pWeeks(costOf(deck)!.free.packs) }}</span>
                      <span v-if="costOf(deck)!.free.packs > 0 && costOf(deck)!.free.bestPack" class="min-w-0">· Best pack — {{ costOf(deck)!.free.bestPack!.label }}</span>
                    </template>
                  </p>
                </div>
              </button>
              </div>
              <p v-if="deck.slug" class="px-3 pb-2 text-xs">
                <RouterLink :to="`/meta-decks/${deck.slug}`" class="text-blue-600 underline hover:text-blue-800">Deck page</RouterLink>
              </p>
              <div
                v-if="expandedId === deck.id"
                class="border-t border-gray-100 px-4 py-3 text-xs text-gray-600 bg-gray-50/50 space-y-2"
              >
                <p v-if="!fullDeck(deck.id)" class="text-gray-400">{{ fullError ?? 'Loading deck details…' }}</p>
                <template v-else>
                <div v-if="fullDeck(deck.id)!.matchups.hasData">
                  <p v-if="fullDeck(deck.id)!.matchups.favorable.length">
                    <span class="text-green-700 font-medium">Favors </span>{{ formatMatchupLine(fullDeck(deck.id)!.matchups.favorable) }}
                  </p>
                  <p v-if="fullDeck(deck.id)!.matchups.unfavorable.length" class="mt-1">
                    <span class="text-red-700 font-medium">Struggles </span>{{ formatMatchupLine(fullDeck(deck.id)!.matchups.unfavorable) }}
                  </p>
                </div>
                <ul v-if="fullDeck(deck.id)!.otherCards.length" class="grid grid-cols-2 gap-1 text-[10px]">
                  <li v-for="card in fullDeck(deck.id)!.otherCards.slice(0, 8)" :key="card.name">
                    {{ card.name }} ({{ Math.round(card.listRate * 100) }}%)
                  </li>
                </ul>
                </template>
              </div>
            </article>
          </div>
        </section>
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
