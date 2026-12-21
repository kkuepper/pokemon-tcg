<script setup lang="ts">
// /meta-decks/<slug>: one archetype's best list, deck-code QR, matchups,
// variants and (for tracked collections) what's missing. Data from
// public/deck-pages/<slug>.json (scripts/deckPages.js); method notes there
// and in scripts/deckVariants.js.
import { computed, inject, onMounted, reactive, ref, shallowRef, watch, watchEffect } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import DeckQr from '../components/DeckQr.vue'
import { useDeckPage } from '../composables/useDeckPage'
import { useTracker } from '../composables/useTracker'
import { INITIAL_DECK_PAGE_KEY, INITIAL_NOW_KEY } from '../utils/initialCard'
import { applyPageMeta } from '../utils/pageMeta'
import { deckNotFoundMeta, deckPageMeta } from '../utils/deckPageMeta'
import { bestDeckMatch } from '../utils/deckMatch.js'
import { isKeptLive, loadRetiredList } from '../utils/retiredDecks'
import {
  cardLabel,
  deckPagePath,
  energyLabel,
  formatDiff,
  formatRate,
  formatSnapshotDate,
  formatSnapshotRange,
  matchWinRate,
  qrFileName,
  showsTrackerSection,
  splitMatchups,
  trackerStatus,
  type TrackerStatus,
} from '../utils/deckPage'
import { FREE_CARDS, roundPacks } from '../utils/metaDecksMeta'
import { liveFreeCards } from '../utils/deckCost'
import { deckPageCost, deckPageRentals } from '../utils/deckPageLead'
import {
  DECK_PAGE_TRACKER_BUILD,
  DECK_PAGE_TRACKER_MISSING,
  META_DECK_CLICK_CARD,
  META_DECK_CLICK_LIMITLESS,
  META_DECK_MATCHUP_CLICK,
  META_DECK_QR_SAVE,
  META_DECK_QR_VIEW,
  META_DECK_VARIANT_OPEN,
  trackMetaDeckCount,
} from '../utils/metaDeckEvents'
import type { DeckListRow, DeckPageCard, DeckVariant } from '../types/deckPage'

const route = useRoute()
const slug = computed(() => String(route.params.deckSlug ?? ''))
const { page, state } = useDeckPage(slug, inject(INITIAL_DECK_PAGE_KEY, null))

const now = shallowRef(new Date(inject(INITIAL_NOW_KEY, null) ?? __BUILD_TIME__))
// Tracked cards live in this browser only: read after mount so the first
// render matches the static HTML.
const mounted = ref(false)
const { ownedIds } = useTracker()

const best = computed<DeckVariant | null>(() => page.value?.variants[0] ?? null)
const others = computed(() => page.value?.variants.slice(1) ?? [])
const cards = computed<Record<string, DeckPageCard>>(() => page.value?.cards ?? {})

function card(key: string): DeckPageCard {
  return cards.value[key] ?? { name: key, category: 'trainer' }
}
function label(key: string): string {
  return cardLabel(key, cards.value)
}
function imageUrl(img: string | undefined): string | null {
  return img ? `${import.meta.env.BASE_URL}images/cards/${img}.webp` : null
}
function pokemonRows(list: DeckListRow[]) {
  return list.filter(([k]) => card(k).category === 'pokemon')
}
function trainerRows(list: DeckListRow[]) {
  return list.filter(([k]) => card(k).category !== 'pokemon')
}
function copies(list: DeckListRow[]): number {
  return list.reduce((n, [, c]) => n + c, 0)
}
function record(v: { wins: number; losses: number; ties: number }): string {
  return `${v.wins}-${v.losses}-${v.ties}`
}

// Tracker section

const trackedCount = computed(() => (mounted.value ? ownedIds.value.size : 0))
const tracker = computed<TrackerStatus | null>(() => {
  const p = page.value
  if (!p || !mounted.value || !showsTrackerSection(trackedCount.value) || !p.buildList?.length) return null
  return trackerStatus(p.buildList, p.costTable, ownedIds.value, liveFreeCards(FREE_CARDS.freeCards, now.value))
})
const trackerReported = new Set<string>()
watch(tracker, (t) => {
  if (!t || !page.value) return
  const key = `${page.value.slug}:${t.canBuild}`
  if (trackerReported.has(key)) return
  trackerReported.add(key)
  trackMetaDeckCount(t.canBuild ? DECK_PAGE_TRACKER_BUILD : DECK_PAGE_TRACKER_MISSING)
})

// Summary strip: F2P cost of the recommended list (priced like /meta-decks)
// and the rental decks live now. "now" is the build time in the prerender and
// the first render, then the visitor's clock, so a page built before a free
// card or rental starts or ends corrects itself after mount (the simulation is
// cached by its needs, so the after-mount recompute is cheap when nothing changed).
const leadCost = computed(() => (page.value ? deckPageCost(page.value, FREE_CARDS.freeCards, now.value) : null))
const rentals = computed(() => deckPageRentals(page.value?.highlightCards ?? [], FREE_CARDS.rentals, now.value))

function aboutPacks(n: number): string {
  if (!isFinite(n)) return '—'
  return `about ${roundPacks(n).toLocaleString('en-US')}`
}

// Events

const qrSeen = new Set<string>()
function onQrVisible() {
  const s = page.value?.slug
  if (!s || qrSeen.has(s)) return
  qrSeen.add(s)
  trackMetaDeckCount(META_DECK_QR_VIEW)
}
function onQrSave() {
  trackMetaDeckCount(META_DECK_QR_SAVE)
}
const openVariants = reactive(new Set<number>())
function onVariantToggle(i: number, e: Event) {
  const open = (e.target as HTMLDetailsElement).open
  if (open && !openVariants.has(i)) {
    openVariants.add(i)
    trackMetaDeckCount(META_DECK_VARIANT_OPEN)
  }
}
watch(slug, () => openVariants.clear())

const matchupBest = computed(() => page.value?.matchups.bestId ?? null)
const matchupWorst = computed(() => page.value?.matchups.worstId ?? null)
const matchupRows = computed(() => splitMatchups(page.value?.matchups.rows ?? []))
const bestRow = computed(() => page.value?.matchups.rows.find((m) => m.opponentId === matchupBest.value) ?? null)
const worstRow = computed(() => page.value?.matchups.rows.find((m) => m.opponentId === matchupWorst.value) ?? null)
const bestWorst = computed(() => [
  ...(bestRow.value ? [{ kind: 'best' as const, row: bestRow.value }] : []),
  ...(worstRow.value && worstRow.value !== bestRow.value ? [{ kind: 'worst' as const, row: worstRow.value }] : []),
])
const showAllMatchups = ref(false)
watch(slug, () => (showAllMatchups.value = false))
const visibleMatchups = computed(() =>
  showAllMatchups.value ? [...matchupRows.value.shown, ...matchupRows.value.more] : matchupRows.value.shown,
)

const updated = computed(() => formatSnapshotDate(page.value?.fetchedAt))
const windowRange = computed(() => formatSnapshotRange(page.value?.sampleWindowStart, page.value?.fetchedAt))

// Unknown slug (a deck that dropped out of the meta, or a typo): replace it
// with the closest live deck page, else /meta-decks?retired=<slug> — the same matcher as the
// build's retired-page redirects and 404.html (src/utils/deckMatch.js). A deck
// that retired.json lists as kept live (live on the published site, no page in
// this build) goes to /meta-decks?retired=<slug> too, where it gets the
// neutral note, never to another deck. If the index can't be loaded the
// not-found message stays; if retired.json can't, only the matcher decides.
const router = useRouter()
async function redirectUnknownDeck() {
  const from = slug.value
  if (state.value !== 'not-found' || !from) return
  const retiredList = loadRetiredList()
  let decks: unknown
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}deck-pages/index.json?v=${__BUILD_TIME__}`)
    if (!res.ok) return
    decks = (await res.json())?.decks
  } catch {
    return
  }
  const keptLive = isKeptLive(from.toLowerCase(), await retiredList)
  if (state.value !== 'not-found' || slug.value !== from || !Array.isArray(decks)) return
  const target = keptLive ? null : bestDeckMatch(from, decks)
  // Keep the visitor's query (utm_…) and hash; /meta-decks says the deck has retired (or isn't available).
  if (target) void router.replace({ path: deckPagePath(target), query: route.query, hash: route.hash })
  else void router.replace({ path: '/meta-decks', query: { ...route.query, retired: from.toLowerCase() }, hash: route.hash })
}
watch(state, () => {
  if (mounted.value) void redirectUnknownDeck()
})

onMounted(() => {
  now.value = new Date()
  mounted.value = true
  void redirectUnknownDeck()
})

watchEffect(() => {
  if (page.value) applyPageMeta(deckPageMeta(page.value))
  else if (state.value === 'not-found') applyPageMeta(deckNotFoundMeta(slug.value))
})

const QR_REPO = 'https://github.com/KevinGutowski/tcgp-deck-qr'
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <SiteHeader active="meta" />

    <main class="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <nav aria-label="Breadcrumb" class="text-xs text-gray-500">
        <RouterLink to="/meta-decks" class="text-blue-600 underline hover:text-blue-800">Meta decks</RouterLink>
        <template v-if="page"> › {{ page.name }}</template>
      </nav>

      <div v-if="!page && state === 'loading'" class="text-center text-gray-500 py-16 text-sm">Loading deck…</div>

      <div v-else-if="!page" class="bg-white rounded-xl border border-gray-200 p-6 shadow-sm text-center space-y-2">
        <h1 class="text-xl font-bold text-gray-900">{{ state === 'error' ? 'Couldn’t load this deck' : 'Deck not found' }}</h1>
        <p class="text-sm text-gray-600">
          {{ state === 'error' ? 'Check your connection and try again.' : 'We don’t have a page for this deck. It may have dropped out of the current meta.' }}
        </p>
        <p><RouterLink to="/meta-decks" class="text-sm text-blue-600 underline hover:text-blue-800">See the current meta decks</RouterLink></p>
      </div>

      <template v-else>
        <!-- Header -->
        <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <div class="flex gap-3 sm:gap-4 items-start">
            <div class="flex gap-1.5 shrink-0">
              <component
                :is="c.path ? RouterLink : 'div'"
                v-for="(c, i) in page.highlightCards"
                :key="`hl-${i}`"
                v-bind="c.path ? { to: c.path, title: `${c.name} pack odds` } : {}"
                class="block w-12 sm:w-16 rounded-md overflow-hidden border border-gray-200 bg-gray-100 shadow-sm"
                @click="c.path ? trackMetaDeckCount(META_DECK_CLICK_CARD) : undefined"
              >
                <img v-if="imageUrl(c.img)" :src="imageUrl(c.img)!" :alt="c.name" class="w-full aspect-[367/512] object-cover" />
              </component>
            </div>
            <div class="min-w-0">
              <h1 class="text-xl sm:text-2xl font-bold text-gray-900 text-pretty">{{ page.name }} deck</h1>
              <p class="text-sm text-gray-600 mt-1">
                Best list, deck code and matchups from {{ page.games.toLocaleString('en-US') }} games at
                {{ page.tournamentCount }} Limitless online tournaments ({{ windowRange }}).
              </p>
            </div>
          </div>
          <dl class="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs" :class="page.strength != null ? 'sm:grid-cols-5' : 'sm:grid-cols-4'">
            <div v-if="page.strength != null">
              <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Strength</dt>
              <dd class="font-semibold text-gray-900 tabular-nums text-base">
                {{ formatRate(page.strength) }}<span v-if="page.strengthRank" class="ml-1 text-xs font-normal text-gray-500">#{{ page.strengthRank }}<template v-if="page.strengthRanked"> of {{ page.strengthRanked }}</template></span>
              </dd>
              <dd v-if="page.strengthLow != null && page.strengthHigh != null" class="text-[11px] text-gray-500 tabular-nums">
                likely {{ Math.round(page.strengthLow * 100) }}–{{ Math.round(page.strengthHigh * 100) }}%
                · <RouterLink to="/meta-decks" class="text-blue-600 underline hover:text-blue-800">ranking</RouterLink>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500 uppercase tracking-wide text-[10px]">{{ page.strength != null ? 'Raw win rate' : 'Win rate' }}</dt>
              <dd class="font-semibold text-gray-900 tabular-nums text-base">{{ formatRate(matchWinRate(page)) }}</dd>
            </div>
            <div>
              <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Play share</dt>
              <dd class="font-semibold text-gray-900 tabular-nums text-base">{{ formatRate(page.playShare) }}</dd>
            </div>
            <div>
              <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Record (W-L-T)</dt>
              <dd class="font-semibold text-gray-900 tabular-nums text-base">{{ record(page) }}</dd>
            </div>
            <div>
              <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Lists</dt>
              <dd class="font-semibold text-gray-900 tabular-nums text-base">{{ page.deckEntries }}</dd>
            </div>
          </dl>
        </section>

        <!-- Summary strip, before the details: what the recommended list costs
             a free-to-play player, the rental decks live now, and its deck code
             (the only copy of the recommended list's QR on the page). Desktop:
             cost and rentals on the left, the code in the right-hand column
             above the matchups. Mobile: cost, rentals, code. -->
        <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm grid gap-4 sm:grid-cols-[1fr_auto] lg:grid-cols-3" data-testid="deck-summary">
          <div class="min-w-0 space-y-3 lg:col-span-2">
            <section v-if="leadCost" aria-labelledby="deck-cost-heading" data-testid="deck-cost">
              <h2 id="deck-cost-heading" class="text-base font-semibold text-gray-900">Cost to build</h2>
              <!-- Each "·" ends the item before it (no-break space), so a
                   wrapped line never starts with a separator. -->
              <p class="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-gray-900 tabular-nums">
                <span><strong class="text-lg font-semibold">{{ leadCost.weeks }}</strong><span v-if="leadCost.packs || leadCost.estimated" class="text-sm text-gray-700">&nbsp;·</span></span>
                <span v-if="leadCost.packs" class="text-sm text-gray-700">{{ leadCost.packs }}<template v-if="leadCost.estimated">&nbsp;·</template></span>
                <span v-if="leadCost.estimated" class="text-sm text-amber-800">estimated pull rates</span>
              </p>
              <p class="mt-1 text-xs text-gray-500">
                For the recommended list, the one the deck code builds: the median free-to-play player opens packs, then
                buys what’s still missing with pack points. Free mission and shop cards are subtracted; weeks count only the free daily
                packs.<template v-if="leadCost.estimated"> Some of its cards are from sets without datamined pull rates yet, so we estimate them.</template>
                <RouterLink to="/meta-decks" class="text-blue-600 underline hover:text-blue-800">How we count</RouterLink>
              </p>
            </section>

            <section
              v-if="rentals.groups.length"
              aria-labelledby="deck-rentals-heading"
              class="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950"
              data-testid="deck-rentals"
            >
              <h2 id="deck-rentals-heading" class="text-xs font-semibold uppercase tracking-wide text-sky-800">Rental decks now</h2>
              <p v-if="rentals.matchText" class="mt-1 font-medium">{{ rentals.matchText }}</p>
              <ul class="mt-1 space-y-0.5">
                <li v-for="g in rentals.groups" :key="`${g.setName}-${g.until}`">
                  <span class="text-sky-800">{{ g.setName }}:</span> {{ g.decks.join(', ') }}<template v-if="g.until"> (until {{ g.until }})</template>
                </li>
              </ul>
              <p class="mt-1 text-xs text-sky-900">
                A rental deck is one the game lends you to try for a limited time. You don’t keep its cards, so rentals never lower the F2P cost.
              </p>
            </section>
          </div>

          <section v-if="best" aria-labelledby="deck-code-heading" class="min-w-0 sm:w-56 lg:w-auto">
            <h2 id="deck-code-heading" class="text-base font-semibold text-gray-900">Deck code</h2>
            <!-- Desktop: a smaller code with the scan notes beside it, so the
                 column is about as tall as the cost and rentals. -->
            <div v-if="best.qr" class="lg:mt-2 lg:flex lg:items-start lg:gap-3">
              <div class="mt-3 lg:mt-0 lg:w-48 lg:shrink-0">
                <DeckQr
                  :key="page.slug"
                  compact
                  :payload="best.qr"
                  :label="`Deck code QR for ${page.name}`"
                  :file-name="qrFileName(page.slug, 0)"
                  @visible="onQrVisible"
                  @save="onQrSave"
                />
              </div>
              <div class="min-w-0">
                <p class="mt-3 lg:mt-0 text-sm lg:text-xs text-gray-700">
                  <strong>How to scan:</strong> point the game’s camera at this code, or save the image and scan the screenshot on the same phone.
                </p>
                <p class="mt-1.5 lg:mt-1 text-xs text-gray-500">
                  Energy: <strong class="text-gray-700">{{ energyLabel(best.energy) }}</strong>. Limitless lists don’t record Energy, so we picked it from the deck’s Pokémon types. Check it after scanning.
                </p>
              </div>
            </div>
            <p v-else class="mt-2 text-sm text-gray-600">
              <template v-if="best.qrIssue === 'cards'">No deck code for this list: {{ (best.qrMissing ?? []).join(', ') }} can’t be encoded yet. Build it from the card list instead.</template>
              <template v-else>No deck code for this list: we can’t tell which Energy it uses. Build it from the card list instead.</template>
            </p>
            <p class="mt-2 text-[11px] text-gray-500 lg:hidden">
              Deck codes made with <a :href="QR_REPO" target="_blank" rel="noopener" class="underline hover:text-gray-700">tcgp-deck-qr</a> by Kevin Gutowski (MIT). Unofficial format.
            </p>
          </section>
        </div>

        <!-- Desktop: list, tracker and variants on the left; matchups stay
             pinned on the right. Mobile: list, matchups, tracker, variants. -->
        <div class="grid gap-4 items-start lg:grid-cols-3 lg:grid-rows-[auto_auto_1fr]">
          <!-- Recommended list -->
          <section v-if="best" class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:col-span-2 lg:col-start-1 lg:row-start-1">
            <h2 class="text-base font-semibold text-gray-900">Recommended list</h2>
            <p class="text-xs text-gray-500 mt-0.5 tabular-nums">
              <template v-if="best.enoughData">
                Best variant: {{ formatRate(matchWinRate(best)) }} win rate, {{ record(best) }} over {{ best.games }} games from {{ best.lists }} lists
                (95% lower bound {{ formatRate(best.wilson) }}).
              </template>
              <template v-else>
                Most-played list: {{ best.games }} games from {{ best.lists }} lists, too little data to rank variants by win rate.
              </template>
            </p>
            <h3 class="mt-3 text-xs font-semibold text-gray-700">Pokémon ({{ copies(pokemonRows(best.list)) }})</h3>
            <ul class="mt-1.5 grid grid-cols-4 sm:grid-cols-6 gap-2">
              <li v-for="[k, n] in pokemonRows(best.list)" :key="k">
                <component
                  :is="card(k).path ? RouterLink : 'div'"
                  v-bind="card(k).path ? { to: card(k).path, title: `${card(k).name} pack odds` } : {}"
                  class="group block"
                  @click="card(k).path ? trackMetaDeckCount(META_DECK_CLICK_CARD) : undefined"
                >
                  <div class="relative rounded-md overflow-hidden border border-gray-200 bg-gray-100 group-hover:ring-2 group-hover:ring-blue-400">
                    <img v-if="imageUrl(card(k).img)" :src="imageUrl(card(k).img)!" :alt="card(k).name" class="w-full aspect-[367/512] object-cover" loading="lazy" />
                    <div v-else class="aspect-[367/512] flex items-center justify-center p-1 text-center text-[10px] text-gray-500">{{ card(k).name }}</div>
                    <span class="absolute bottom-1 right-1 rounded bg-gray-900/85 px-1.5 text-xs font-semibold text-white tabular-nums">×{{ n }}</span>
                  </div>
                  <p class="mt-0.5 text-[11px] leading-tight text-gray-700 truncate">{{ card(k).name }}</p>
                </component>
              </li>
            </ul>
            <h3 class="mt-3 text-xs font-semibold text-gray-700">Trainers ({{ copies(trainerRows(best.list)) }})</h3>
            <ul class="mt-1.5 grid grid-cols-4 sm:grid-cols-6 gap-2">
              <li v-for="[k, n] in trainerRows(best.list)" :key="k">
                <component
                  :is="card(k).path ? RouterLink : 'div'"
                  v-bind="card(k).path ? { to: card(k).path, title: `${card(k).name} pack odds` } : {}"
                  class="group block"
                  @click="card(k).path ? trackMetaDeckCount(META_DECK_CLICK_CARD) : undefined"
                >
                  <div class="relative rounded-md overflow-hidden border border-gray-200 bg-gray-100 group-hover:ring-2 group-hover:ring-blue-400">
                    <img v-if="imageUrl(card(k).img)" :src="imageUrl(card(k).img)!" :alt="card(k).name" class="w-full aspect-[367/512] object-cover" loading="lazy" />
                    <div v-else class="aspect-[367/512] flex items-center justify-center p-1 text-center text-[10px] text-gray-500">{{ card(k).name }}</div>
                    <span class="absolute bottom-1 right-1 rounded bg-gray-900/85 px-1.5 text-xs font-semibold text-white tabular-nums">×{{ n }}</span>
                  </div>
                  <p class="mt-0.5 text-[11px] leading-tight text-gray-700 truncate">{{ card(k).name }}</p>
                </component>
              </li>
            </ul>
          </section>

          <aside
            class="space-y-4 lg:col-start-3 lg:row-start-1 lg:row-span-3 lg:sticky lg:top-4 lg:flex lg:flex-col lg:space-y-0 lg:gap-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto"
            aria-label="Matchups"
            data-testid="deck-aside"
          >
            <!-- Matchups -->
            <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:min-h-0 lg:flex lg:flex-col" data-testid="matchup-card">
              <h2 class="text-base font-semibold text-gray-900">Matchups</h2>
              <p class="text-xs text-gray-500 mt-0.5">
                Wins ÷ games; a tie isn’t a win. Best and worst: 95% lower bound, {{ page.matchupMinGames }}+ games.
              </p>
              <dl v-if="bestRow || worstRow" class="mt-2 grid grid-cols-2 gap-2 text-xs shrink-0">
                <div v-for="t in bestWorst" :key="t.kind" class="min-w-0 rounded-lg border px-2 py-1.5" :class="t.kind === 'best' ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'">
                  <dt class="text-[10px] font-semibold uppercase tracking-wide" :class="t.kind === 'best' ? 'text-emerald-800' : 'text-red-800'">{{ t.kind === 'best' ? 'Best vs' : 'Worst vs' }}</dt>
                  <dd class="mt-0.5">
                    <RouterLink
                      :to="deckPagePath(t.row.opponentSlug)"
                      class="block font-medium text-gray-900 underline decoration-gray-300 hover:text-blue-700 hover:decoration-blue-400 leading-snug break-words"
                      @click="trackMetaDeckCount(META_DECK_MATCHUP_CLICK)"
                    >{{ t.row.opponentName }}</RouterLink>
                    <span class="text-gray-700 tabular-nums"><strong class="text-gray-900">{{ formatRate(matchWinRate(t.row)) }}</strong> · {{ t.row.games }} games</span>
                  </dd>
                </div>
              </dl>
              <div
                v-if="visibleMatchups.length"
                class="matchup-scroll mt-2 max-h-64 lg:max-h-56 min-h-24 overflow-y-auto overscroll-contain rounded-lg border border-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                tabindex="0"
                role="region"
                :aria-label="`${page.name} matchups`"
              >
                <table class="w-full text-sm tabular-nums" data-testid="matchups">
                  <caption class="sr-only">{{ page.name }} win rate against each popular deck, with games played</caption>
                  <thead class="sticky top-0 z-10 bg-gray-50 shadow-[0_1px_0_0_var(--color-gray-200)]">
                    <tr class="text-left text-[11px] uppercase tracking-wide text-gray-600">
                      <th scope="col" class="py-1.5 pl-2 pr-1 font-medium">Opponent</th>
                      <th scope="col" class="py-1.5 px-1 font-medium text-right">Win</th>
                      <th scope="col" class="py-1.5 pl-1 pr-2 font-medium text-right">Games</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="m in visibleMatchups"
                      :key="m.opponentId"
                      class="border-b border-gray-100 last:border-0"
                      :class="[
                        !m.enoughData ? 'text-gray-500' : 'text-gray-800',
                        m.opponentId === matchupBest ? 'bg-emerald-50' : '',
                        m.opponentId === matchupWorst ? 'bg-red-50' : '',
                      ]"
                    >
                      <th scope="row" class="py-1 pl-2 pr-1 text-left font-normal leading-snug break-words">
                        <RouterLink
                          :to="deckPagePath(m.opponentSlug)"
                          class="underline decoration-gray-300 hover:text-blue-700 hover:decoration-blue-400"
                          @click="trackMetaDeckCount(META_DECK_MATCHUP_CLICK)"
                        >{{ m.opponentName }}</RouterLink>
                        <span v-if="m.opponentId === matchupBest" class="sr-only"> (best matchup)</span>
                        <span v-if="m.opponentId === matchupWorst" class="sr-only"> (worst matchup)</span>
                        <span v-if="!m.enoughData" class="sr-only"> (under {{ page.matchupMinGames }} games)</span>
                      </th>
                      <td class="py-1 px-1 text-right font-semibold whitespace-nowrap align-top">{{ formatRate(matchWinRate(m)) }}</td>
                      <td class="py-1 pl-1 pr-2 text-right align-top">{{ m.games }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-if="page.matchups.rows.length && !matchupRows.shown.length && !showAllMatchups" class="mt-2 text-sm text-gray-600">
                No matchup has {{ page.matchupMinGames }} games yet.
              </p>
              <button
                v-if="matchupRows.more.length"
                type="button"
                class="mt-2 self-start text-left text-xs font-medium text-blue-700 hover:text-blue-900 underline shrink-0"
                :aria-expanded="showAllMatchups"
                @click="showAllMatchups = !showAllMatchups"
              >
                {{ showAllMatchups ? 'Show fewer' : `Show more: ${matchupRows.more.length} ${matchupRows.more.length === 1 ? 'matchup' : 'matchups'} under ${page.matchupMinGames} games` }}
              </button>
              <p v-if="!page.matchups.rows.length" class="mt-2 text-sm text-gray-500">No paired games against the other popular decks yet.</p>
            </section>
          </aside>

          <!-- Tracker -->
          <section v-if="tracker" class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:col-span-2 lg:col-start-1" data-testid="deck-tracker">
            <h2 class="text-base font-semibold text-gray-900">Your collection</h2>
            <p v-if="tracker.canBuild" class="mt-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-900">
              You can build this now.
            </p>
            <template v-else>
              <p class="mt-1 text-sm text-gray-700">You’re missing:</p>
              <ul class="mt-1 text-sm text-gray-800 space-y-0.5">
                <li v-for="r in tracker.missing" :key="r.key">{{ r.name }} ×{{ r.need }}</li>
              </ul>
              <div v-if="tracker.cost.sets.length" class="mt-3 text-sm text-gray-700">
                <p class="font-medium">Packs to open (missing cards only):</p>
                <ul class="mt-1 space-y-0.5 tabular-nums">
                  <li v-for="s in tracker.cost.sets" :key="s.set">
                    {{ s.boosters.slice().sort((a, b) => b.packs - a.packs)[0]?.label ?? s.name }}: {{ aboutPacks(s.packs) }} packs
                    <span v-if="s.estimated" class="text-amber-700 text-xs">(estimated pull rates)</span>
                  </li>
                </ul>
                <p class="mt-1 text-xs text-gray-500">Median packs, then buying what’s still missing with the pack points they earn. Total {{ aboutPacks(tracker.cost.packs) }} packs.</p>
              </div>
            </template>
            <p class="mt-2 text-xs text-gray-500">Assumes you have enough copies of cards you’ve tracked.</p>
            <p v-if="tracker.unchecked.length" class="mt-2 text-xs text-gray-500">
              Not checked (promo cards the tracker can’t record): {{ tracker.unchecked.map(r => `${r.name} ×${r.need}`).join(', ') }}
            </p>
            <p class="mt-2 text-xs"><RouterLink to="/tracker" class="text-blue-600 underline hover:text-blue-800">Update your tracker</RouterLink></p>
          </section>

          <!-- Variants -->
          <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:col-span-2 lg:col-start-1 min-w-0">
            <h2 class="text-base font-semibold text-gray-900">Variants</h2>
            <p class="text-xs text-gray-500 mt-0.5">
              {{ page.clusteredLists }} lists grouped into {{ page.variantCount }} variants. Every list in a variant is at most {{ page.variantMaxDistance }} card swaps
              ({{ page.variantMaxDistance * 2 }} copies changed) from the list shown. Ranked by the 95% lower bound of their win rate; under {{ page.variantMinGames }} games is too little data.
              Changes are against the recommended list.
            </p>
            <p v-if="!others.length" class="mt-2 text-sm text-gray-500">No other variant has been played more than once.</p>
            <ul class="mt-2 space-y-2">
              <li v-for="(v, i) in others" :key="i">
                <details class="group rounded-lg border border-gray-200" @toggle="onVariantToggle(i + 1, $event)">
                  <summary class="cursor-pointer select-none px-3 py-2 list-none">
                    <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-gray-500 tabular-nums">
                      <span class="font-semibold text-gray-900 text-sm">Variant {{ i + 2 }}</span>
                      <span>{{ v.games }} games · {{ record(v) }} · {{ formatRate(matchWinRate(v)) }} win</span>
                      <span v-if="v.enoughData">· lower bound {{ formatRate(v.wilson) }}</span>
                      <span v-else class="rounded bg-gray-100 border border-gray-200 px-1 text-[10px] text-gray-600">too little data</span>
                      <span>· {{ v.lists }} {{ v.lists === 1 ? 'list' : 'lists' }}</span>
                      <span class="ml-auto text-blue-700 group-open:hidden">Show list</span>
                      <span class="ml-auto text-blue-700 hidden group-open:inline">Hide</span>
                    </div>
                    <p class="mt-1 text-sm text-gray-800 leading-snug">
                      <template v-for="(part, j) in formatDiff(v.diff, cards)" :key="j">
                        <span v-if="!part.removed" class="whitespace-nowrap">{{ part.text }}</span>
                        <span v-else class="whitespace-nowrap text-xs text-gray-500"><span class="sr-only">removed: </span><s>{{ part.text }}</s></span>{{ ' ' }}
                      </template>
                    </p>
                  </summary>
                  <div v-if="openVariants.has(i + 1)" class="border-t border-gray-100 px-3 py-3 grid gap-4 sm:grid-cols-[1fr_auto]">
                    <ul class="text-sm text-gray-800 columns-2 gap-4">
                      <li v-for="[k, n] in v.list" :key="k" class="break-inside-avoid">
                        <RouterLink v-if="card(k).path" :to="card(k).path!" class="hover:text-blue-700 underline decoration-gray-300">{{ n }} {{ label(k) }}</RouterLink>
                        <span v-else>{{ n }} {{ label(k) }}</span>
                      </li>
                    </ul>
                    <div class="sm:w-56">
                      <DeckQr
                        v-if="v.qr"
                        :key="`${page.slug}-${i + 1}`"
                        :payload="v.qr"
                        :label="`Deck code QR for ${page.name}, variant ${i + 2}`"
                        :file-name="qrFileName(page.slug, i + 1)"
                        @visible="onQrVisible"
                        @save="onQrSave"
                      />
                      <p v-else class="text-xs text-gray-500">No deck code for this variant (card list only).</p>
                      <p v-if="v.qr" class="mt-1 text-[11px] text-gray-500 text-center">Energy: {{ energyLabel(v.energy) }}</p>
                    </div>
                  </div>
                </details>
              </li>
            </ul>
            <p v-if="page.hiddenVariants.count" class="mt-2 text-xs text-gray-500">
              Plus {{ page.hiddenVariants.count }} one-off {{ page.hiddenVariants.count === 1 ? 'list' : 'lists' }} not shown.
            </p>
            <details class="mt-3 text-xs text-gray-600">
              <summary class="cursor-pointer select-none text-blue-700 font-medium">How variants are found</summary>
              <div class="mt-2 space-y-1.5">
                <p>Every 20-card tournament list of this archetype is a set of cards and copies. Printings of the same card (alternate and full arts, reprints) count as one card; cards with the same name but different attacks stay apart.</p>
                <p>Two lists are as far apart as the number of card swaps that turn one into the other: one Sabrina in place of one Poké Ball is 1 swap (2 copies changed); −2 Poké Ball +1 Sabrina +1 Rocky Helmet is 2 swaps. Starting from the most-played exact list, every list within {{ page.variantMaxDistance }} swaps of it joins its variant; then the most-played list left starts the next one.</p>
                <p>Win rate is wins ÷ games over the players’ full tournament records (in multi-deck events, where players bring two decks, the games played with this one), where a tie counts as a game but not a win (the same as on the meta decks page). Variants with at least {{ page.variantMinGames }} games are ranked by the Wilson 95% lower bound of that rate, so a big sample at 55% beats a handful of games at 70%. The top one is the recommended list.</p>
              </div>
            </details>
          </section>
        </div>

        <p class="text-xs text-center text-gray-500">
          Tournament data ©
          <a href="https://limitlesstcg.com/" target="_blank" rel="noopener" class="underline hover:text-gray-700" @click="trackMetaDeckCount(META_DECK_CLICK_LIMITLESS)">Limitless TCG</a>,
          updated {{ updated }}. Deck codes:
          <a :href="QR_REPO" target="_blank" rel="noopener" class="underline hover:text-gray-700">tcgp-deck-qr</a> by Kevin Gutowski (MIT).
          Unofficial format.
          Not affiliated with The Pokémon Company.
        </p>
      </template>
    </main>

    <SiteFooter />
  </div>
</template>

<style scoped>
/* Scroll cue: a soft shadow at the bottom edge while more rows are below; it
   is covered by a local-scrolling white band once the end is reached. */
.matchup-scroll {
  background:
    linear-gradient(to top, #fff 40%, rgb(255 255 255 / 0)) bottom / 100% 1.75rem local no-repeat,
    linear-gradient(to top, rgb(17 24 39 / 0.14), rgb(17 24 39 / 0)) bottom / 100% 0.75rem scroll no-repeat,
    #fff;
}
</style>
