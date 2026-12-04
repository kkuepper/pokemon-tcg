<script setup lang="ts">
// /meta-decks/<slug>: one archetype's best list, deck-code QR, matchups,
// variants and (for tracked collections) what's missing. Data from
// public/deck-pages/<slug>.json (scripts/deckPages.js); method notes there
// and in scripts/deckVariants.js.
import { computed, inject, onMounted, reactive, ref, shallowRef, watch, watchEffect } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import DeckQr from '../components/DeckQr.vue'
import { useDeckPage } from '../composables/useDeckPage'
import { useTracker } from '../composables/useTracker'
import { INITIAL_DECK_PAGE_KEY, INITIAL_NOW_KEY } from '../utils/initialCard'
import { applyPageMeta } from '../utils/pageMeta'
import { deckNotFoundMeta, deckPageMeta } from '../utils/deckPageMeta'
import {
  cardLabel,
  deckPagePath,
  energyLabel,
  formatDiff,
  formatRate,
  formatSnapshotDate,
  matchWinRate,
  qrFileName,
  showsTrackerSection,
  trackerStatus,
  type TrackerStatus,
} from '../utils/deckPage'
import { FREE_CARDS, roundPacks } from '../utils/metaDecksMeta'
import { liveFreeCards } from '../utils/deckCost'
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

const updated = computed(() => formatSnapshotDate(page.value?.fetchedAt))
const windowStart = computed(() => formatSnapshotDate(page.value?.sampleWindowStart))

onMounted(() => {
  now.value = new Date()
  mounted.value = true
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
                {{ page.tournamentCount }} Limitless online tournaments ({{ windowStart }} – {{ updated }}).
              </p>
            </div>
          </div>
          <dl class="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2 text-xs">
            <div>
              <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Win rate</dt>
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

        <div v-if="best" class="grid gap-4 lg:grid-cols-3 items-start">
          <!-- Recommended list -->
          <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:col-span-2">
            <h2 class="text-base font-semibold text-gray-900">Recommended list</h2>
            <p class="text-xs text-gray-500 mt-0.5 tabular-nums">
              <template v-if="best.enoughData">
                Best variant: {{ formatRate(best.winRate) }} win rate, {{ record(best) }} over {{ best.games }} games from {{ best.lists }} lists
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

          <div class="space-y-4">
            <!-- Deck code -->
            <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
              <h2 class="text-base font-semibold text-gray-900">Deck code</h2>
              <template v-if="best.qr">
                <div class="mt-3">
                  <DeckQr
                    :payload="best.qr"
                    :label="`Deck code QR for ${page.name}`"
                    :file-name="qrFileName(page.slug, 0)"
                    @visible="onQrVisible"
                    @save="onQrSave"
                  />
                </div>
                <p class="mt-3 text-sm text-gray-700">
                  <strong>How to scan:</strong> in the game, tap Build New &gt; Scan Code and point the camera at this code. It also accepts a screenshot, so you can save the image and scan it on the same phone.
                </p>
                <p class="mt-1.5 text-xs text-gray-500">
                  Energy: <strong class="text-gray-700">{{ energyLabel(best.energy) }}</strong>. Limitless lists don’t record Energy, so we picked it from the deck’s Pokémon types. Check it after scanning.
                </p>
              </template>
              <p v-else class="mt-2 text-sm text-gray-600">
                <template v-if="best.qrIssue === 'cards'">No deck code for this list: {{ (best.qrMissing ?? []).join(', ') }} can’t be encoded yet. Build it from the card list instead.</template>
                <template v-else>No deck code for this list: we can’t tell which Energy it uses. Build it from the card list instead.</template>
              </p>
              <p class="mt-2 text-[11px] text-gray-500">
                Deck codes made with <a :href="QR_REPO" target="_blank" rel="noopener" class="underline hover:text-gray-700">tcgp-deck-qr</a> by Kevin Gutowski (MIT). Unofficial format.
              </p>
            </section>

            <!-- Tracker -->
            <section v-if="tracker" class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm" data-testid="deck-tracker">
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
          </div>
        </div>

        <!-- Matchups -->
        <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <h2 class="text-base font-semibold text-gray-900">Matchups</h2>
          <p class="text-xs text-gray-500 mt-0.5">
            Match win rate against the other popular decks (ties shown, not counted). Rows under {{ page.matchupMinGames }} games are greyed out; best and worst only count rows with enough games.
          </p>
          <div v-if="page.matchups.rows.length" class="mt-2 overflow-x-auto">
            <table class="w-full text-sm tabular-nums">
              <thead>
                <tr class="text-left text-[11px] uppercase tracking-wide text-gray-500 border-b border-gray-200">
                  <th class="py-1.5 pr-2 font-medium">Opponent</th>
                  <th class="py-1.5 px-2 font-medium text-right">Win rate</th>
                  <th class="py-1.5 px-2 font-medium text-right">W-L-T</th>
                  <th class="py-1.5 pl-2 font-medium text-right">Games</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="m in page.matchups.rows"
                  :key="m.opponentId"
                  class="border-b border-gray-100 last:border-0"
                  :class="[
                    !m.enoughData ? 'text-gray-400' : 'text-gray-800',
                    m.opponentId === matchupBest ? 'bg-emerald-50' : '',
                    m.opponentId === matchupWorst ? 'bg-red-50' : '',
                  ]"
                >
                  <td class="py-1.5 pr-2">
                    <RouterLink
                      :to="deckPagePath(m.opponentSlug)"
                      class="underline decoration-gray-300 hover:text-blue-700 hover:decoration-blue-400"
                      @click="trackMetaDeckCount(META_DECK_MATCHUP_CLICK)"
                    >{{ m.opponentName }}</RouterLink>
                    <span v-if="m.opponentId === matchupBest" class="ml-1.5 rounded bg-emerald-100 text-emerald-800 px-1 text-[10px] font-semibold uppercase">Best</span>
                    <span v-if="m.opponentId === matchupWorst" class="ml-1.5 rounded bg-red-100 text-red-800 px-1 text-[10px] font-semibold uppercase">Worst</span>
                  </td>
                  <td class="py-1.5 px-2 text-right font-semibold whitespace-nowrap">{{ formatRate(m.winRate) }}</td>
                  <td class="py-1.5 px-2 text-right whitespace-nowrap">{{ record(m) }}</td>
                  <td class="py-1.5 pl-2 text-right">{{ m.games }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="mt-2 text-sm text-gray-500">No paired games against the other popular decks yet.</p>
        </section>

        <!-- Variants -->
        <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <h2 class="text-base font-semibold text-gray-900">Variants</h2>
          <p class="text-xs text-gray-500 mt-0.5">
            {{ page.clusteredLists }} lists grouped into {{ page.variantCount }} variants (lists at most {{ page.variantMaxDistance }} cards apart).
            Ranked by the 95% lower bound of their win rate; under {{ page.variantMinGames }} games is too little data. Changes are against the recommended list.
          </p>
          <p v-if="!others.length" class="mt-2 text-sm text-gray-500">No other variant has been played more than once.</p>
          <ul class="mt-2 space-y-2">
            <li v-for="(v, i) in others" :key="i">
              <details class="group rounded-lg border border-gray-200" @toggle="onVariantToggle(i + 1, $event)">
                <summary class="cursor-pointer select-none px-3 py-2 list-none">
                  <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-gray-500 tabular-nums">
                    <span class="font-semibold text-gray-900 text-sm">Variant {{ i + 2 }}</span>
                    <span>{{ v.games }} games · {{ record(v) }} · {{ formatRate(v.winRate) }} win</span>
                    <span v-if="v.enoughData">· lower bound {{ formatRate(v.wilson) }}</span>
                    <span v-else class="rounded bg-gray-100 border border-gray-200 px-1 text-[10px] text-gray-600">too little data</span>
                    <span>· {{ v.lists }} {{ v.lists === 1 ? 'list' : 'lists' }}</span>
                    <span class="ml-auto text-blue-700 group-open:hidden">Show list</span>
                    <span class="ml-auto text-blue-700 hidden group-open:inline">Hide</span>
                  </div>
                  <p class="mt-1 text-sm text-gray-800 leading-snug">
                    <template v-for="(part, j) in formatDiff(v.diff, cards)" :key="j">
                      <span v-if="!part.removed" class="whitespace-nowrap">{{ part.text }}</span>
                      <s v-else class="whitespace-nowrap text-xs text-gray-500">{{ part.text }}</s>{{ ' ' }}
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
              <p>Two lists are as far apart as the number of cards you’d swap to turn one into the other (one Sabrina in place of one Poké Ball is 1). Starting from the most-played exact list, every list within {{ page.variantMaxDistance }} cards of it joins its variant; then the most-played list left starts the next one.</p>
              <p>Win rate is wins ÷ (wins + losses) over the players’ full tournament records; ties don’t count either way. Variants with at least {{ page.variantMinGames }} games are ranked by the Wilson 95% lower bound of that rate, so a big sample at 55% beats a handful of games at 70%. The top one is the recommended list.</p>
            </div>
          </details>
        </section>

        <p class="text-xs text-center text-gray-400">
          Tournament data ©
          <a href="https://limitlesstcg.com/" target="_blank" rel="noopener" class="underline hover:text-gray-600" @click="trackMetaDeckCount(META_DECK_CLICK_LIMITLESS)">Limitless TCG</a>,
          updated {{ updated }}. Deck codes:
          <a :href="QR_REPO" target="_blank" rel="noopener" class="underline hover:text-gray-600">tcgp-deck-qr</a> (MIT).
          Not affiliated with The Pokémon Company.
        </p>
      </template>
    </main>

    <SiteFooter />
  </div>
</template>
