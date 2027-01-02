<script setup lang="ts">
// /limited-battles: Legend of the Silver Ocean (C2) & C1 Limited Battles deck
// picker. Shows legal C1/C2 decks ranked by head-to-head deckgym-core
// simulation win rate, F2P pack cost (or remaining packs for tracked
// collections), scannable QR deck codes, event rules and win milestones.
import { computed, inject, onMounted, ref, shallowRef } from 'vue'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import LimitedDeckCard from '../components/LimitedDeckCard.vue'
import { LIMITED_DECKS, LIMITED_EVENT, LIMITED_SIMULATION } from '../data/limitedBattles'
import {
  buildLimitedCostTable,
  filterAndSortLimitedDecks,
  isBudgetDeck,
  isLimitedEventEnded,
  limitedDecksOverlap,
  limitedDeckCost,
  limitedDeckPayload,
  type LimitedFilter,
  type LimitedSort,
} from '../utils/limitedBattles'
import type { MissionDeckCost } from '../utils/stepUpMissions'
import { useCardDb } from '../composables/useCardDb'
import { useTracker } from '../composables/useTracker'
import { liveFreeCards } from '../utils/deckCost'
import { FREE_CARDS } from '../utils/metaDecksMeta'
import { showsTrackerSection } from '../utils/deckPage'
import { INITIAL_NOW_KEY } from '../utils/initialCard'
import { applyPageMeta, LIMITED_BATTLES_META } from '../utils/pageMeta'

const PAYLOADS: Record<string, string> = Object.fromEntries(
  LIMITED_DECKS.map((d) => [d.id, limitedDeckPayload(d)]),
)

const mounted = ref(false)
const now = shallowRef(new Date(inject(INITIAL_NOW_KEY, null) ?? __BUILD_TIME__))
const eventEnded = computed(() => isLimitedEventEnded(now.value))

const filter = ref<LimitedFilter>('all')
const sort = ref<LimitedSort>('winRate')

const { cards } = useCardDb()
const { ownedIds } = useTracker()

const freeCards = computed(() => liveFreeCards(FREE_CARDS.freeCards, now.value))
const useTracked = computed(() => mounted.value && showsTrackerSection(ownedIds.value.size))
const costTable = computed(() => (mounted.value && cards.value.length ? buildLimitedCostTable(cards.value) : null))

const costById = computed<Map<string, MissionDeckCost>>(() => {
  const map = new Map<string, MissionDeckCost>()
  if (!costTable.value) return map
  const ownedSet = useTracked.value ? ownedIds.value : null
  for (const deck of LIMITED_DECKS) {
    map.set(deck.id, limitedDeckCost(deck, costTable.value, freeCards.value, ownedSet))
  }
  return map
})

const visibleDecks = computed(() =>
  filterAndSortLimitedDecks(LIMITED_DECKS, filter.value, sort.value, costById.value),
)

const ranks = new Map(
  [...LIMITED_DECKS].sort((a, b) => b.winRate - a.winRate).map((d, i) => [d.id, i + 1]),
)

const evenWith = computed(
  () =>
    new Map(
      visibleDecks.value.map((d) => [
        d.id,
        visibleDecks.value
          .filter((o) => o.id !== d.id && limitedDecksOverlap(d, o))
          .map((o) => ranks.get(o.id)!)
          .sort((a, b) => a - b),
      ]),
    ),
)

const topCount = LIMITED_DECKS.filter((d) => d.winRate >= 0.5).length
const budgetCount = LIMITED_DECKS.filter((d) => isBudgetDeck(d)).length

onMounted(() => {
  applyPageMeta(LIMITED_BATTLES_META)
  now.value = new Date()
  mounted.value = true
})
</script>

<template>
  <div class="min-h-screen bg-gray-50 flex flex-col">
    <SiteHeader active="limited" subtitle="C2 &amp; C1 Limited Battles deck picker" />

    <main class="flex-1 max-w-4xl w-full mx-auto px-4 py-5 sm:py-6 space-y-5">
      <!-- Intro + event status banner -->
      <section class="bg-white rounded-xl border border-gray-200 p-4 sm:p-5 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <span
            v-if="!eventEnded"
            class="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800"
          >
            <span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
            Limited-time PvP event · {{ LIMITED_EVENT.dateLabel }}
          </span>
          <span
            v-else
            class="inline-flex items-center gap-1.5 rounded-full bg-gray-100 border border-gray-300 px-2.5 py-0.5 text-xs font-semibold text-gray-700"
          >
            Event ended · Ran {{ LIMITED_EVENT.dateLabel }}
          </span>
          <span class="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
            Simulated head-to-head rates
          </span>
        </div>

        <h1 class="text-xl sm:text-2xl font-bold text-gray-900 leading-tight">
          {{ LIMITED_EVENT.title }} — Top Simulated Decks
        </h1>

        <p v-if="!eventEnded" class="text-sm text-gray-600 leading-relaxed">
          Only <strong>Dual Fusion (C1)</strong> and <strong>Legend of the Silver Ocean (C2)</strong> cards are legal,
          plus 28 allowed promo exceptions (basic Promo-A Trainers and Promo Pack C Vol. 1 &amp; 2). No Rare Candy,
          Cyrus, Sabrina or Copycat. Every deck below is 100% legal, comes with a scannable in-game QR code and F2P
          pack cost, and is ordered by simulated head-to-head win rate.
        </p>
        <p v-else class="text-sm text-gray-600 leading-relaxed">
          This Limited Battles event ended on <strong>Jan 15, 2027 (05:59 UTC)</strong>. The legal C1/C2 decks and
          simulated head-to-head results below are kept for reference. For current standard PvP decks, see
          <RouterLink to="/meta-decks" class="text-blue-700 underline hover:text-blue-800">Meta Decks</RouterLink>.
        </p>

        <!-- Win milestones -->
        <div class="rounded-lg bg-gray-50 border border-gray-200/80 p-3 space-y-1.5">
          <p class="text-xs font-semibold text-gray-800">Event win milestones &amp; rewards</p>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div v-for="m in LIMITED_EVENT.winMilestones" :key="m.wins" class="rounded bg-white border border-gray-200 px-2.5 py-1.5">
              <p class="font-bold text-gray-900">{{ m.wins }} {{ m.wins === 1 ? 'win' : 'wins' }}</p>
              <p class="text-gray-600 leading-snug">{{ m.reward }}</p>
            </div>
          </div>
          <p v-if="!eventEnded" class="text-[11px] text-gray-500">
            Ends Jan 15, 2027 at 05:59 UTC.
          </p>
        </div>
      </section>

      <!-- Sort & filter controls -->
      <section class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5 text-xs font-medium">
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg border transition-colors"
            :class="filter === 'all' ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'"
            @click="filter = 'all'"
          >All ({{ LIMITED_DECKS.length }})</button>
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg border transition-colors"
            :class="filter === 'top' ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'"
            @click="filter = 'top'"
          >50%+ tier ({{ topCount }})</button>
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg border transition-colors"
            :class="filter === 'budget' ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'"
            @click="filter = 'budget'"
          >No-ex budget ({{ budgetCount }})</button>
        </div>

        <div class="flex items-center gap-1.5 text-xs">
          <span class="text-gray-500">Sort:</span>
          <button
            type="button"
            class="px-2.5 py-1.5 rounded-lg border font-medium transition-colors"
            :class="sort === 'winRate' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'"
            @click="sort = 'winRate'"
          >Win rate</button>
          <button
            type="button"
            class="px-2.5 py-1.5 rounded-lg border font-medium transition-colors"
            :class="sort === 'cheapest' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'"
            @click="sort = 'cheapest'"
          >{{ useTracked ? 'Fewest packs needed' : 'Cheapest F2P' }}</button>
        </div>
      </section>

      <p class="text-xs text-gray-600">
        The # numbers show each deck's place by simulated win rate, whichever sort you pick. Decks are roughly even
        when their win rates overlap within their 95% confidence margins; each card lists only the roughly even decks
        currently shown. Win rates are against the 11-deck simulated field.
      </p>

      <!-- Ranked legal deck cards -->
      <section class="space-y-3" aria-label="Legal Limited Battles decks">
        <LimitedDeckCard
          v-for="(deck, i) in visibleDecks"
          :key="deck.id"
          :deck="deck"
          :rank="ranks.get(deck.id) ?? 0"
          :even-with="evenWith.get(deck.id)"
          :payload="PAYLOADS[deck.id]"
          :cost="costById.get(deck.id) ?? null"
          :default-open="i === 0"
        />
      </section>

      <!-- Format rules & allowed exceptions -->
      <section class="bg-white rounded-xl border border-gray-200 p-4 sm:p-5 shadow-sm">
        <details>
          <summary class="cursor-pointer text-sm font-bold text-gray-900">
            Format rules, 28 allowed promo exceptions &amp; free rental decks
          </summary>
          <div class="mt-3 space-y-3 text-xs text-gray-600 leading-relaxed">
            <p>
              <strong>Allowed sets:</strong> Dual Fusion (<strong>C1</strong>) and Legend of the Silver Ocean (<strong>C2</strong>).
              Promo cards are banned except for the 28 cards listed below. Older Trainers such as Rare Candy, Cyrus,
              Sabrina, Copycat and Lisia are not legal.
            </p>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div
                v-for="group in LIMITED_EVENT.exceptionGroups"
                :key="group.label"
                class="rounded-lg bg-gray-50 border border-gray-200 p-2.5"
              >
                <p class="font-semibold text-gray-800 mb-1">{{ group.label }} ({{ group.cards.length }})</p>
                <ul class="space-y-0.5 text-[11px] text-gray-600">
                  <li v-for="c in group.cards" :key="c.id">
                    <span class="font-medium text-gray-800">{{ c.name }}</span>
                    <span class="text-gray-400"> ({{ c.id }})</span>
                  </li>
                </ul>
              </div>
            </div>

            <p>
              <strong>Missing cards?</strong> The event also includes 6 free in-game Limited Battles rental decks:
              {{ LIMITED_EVENT.rentalDecks.join(', ') }}.
            </p>

            <p class="text-[11px] text-gray-500">
              Rule sources:
              <template v-for="(s, idx) in LIMITED_EVENT.sources" :key="s.url">
                <span v-if="idx > 0"> · </span>
                <a :href="s.url" target="_blank" rel="noopener noreferrer" class="text-blue-700 underline hover:text-blue-800">{{ s.label }}</a>
              </template>.
            </p>
          </div>
        </details>
      </section>

      <!-- Honest methodology note -->
      <section class="bg-white rounded-xl border border-gray-200 p-4 sm:p-5 shadow-sm space-y-2 text-xs text-gray-600 leading-relaxed">
        <h2 class="text-sm font-bold text-gray-900">Where these numbers come from</h2>
        <p>
          <strong>These are simulated results, not tournament data.</strong> Limitless Play does not track C1/C2 Limited
          Battles tournaments, and none of the current standard
          <RouterLink to="/meta-decks" class="text-blue-700 underline hover:text-blue-800">Meta Decks</RouterLink>
          are legal without replacing older Trainers.
        </p>
        <p>
          Instead, we screened {{ LIMITED_SIMULATION.screenedDecks }} legal decks, including community lists from Game8
          and other players, with a faster simulated player. We then ran a full round-robin of the
          {{ LIMITED_SIMULATION.fieldSize }}-deck final field in <code>{{ LIMITED_SIMULATION.engine }}</code> with the
          stronger simulated player (<code>{{ LIMITED_SIMULATION.player }}</code>), the same approach as the
          <RouterLink to="/step-up-missions" class="text-blue-700 underline hover:text-blue-800">Step-Up missions</RouterLink>
          page: it finishes its turn and checks the opponent’s best reply.
        </p>
        <p>
          The final field played {{ LIMITED_SIMULATION.gamesPerPair }} games per matchup
          ({{ LIMITED_SIMULATION.totalGames.toLocaleString() }} total games;
          {{ LIMITED_SIMULATION.gamesPerDeck.toLocaleString() }} games per deck against
          {{ LIMITED_SIMULATION.opponentsPerDeck }} opponents, 95% confidence margin ±1.7–1.8%). Draws count as non-wins,
          and a matchup is favorable only when the win rate is above 50%. All rates and matchups use all
          {{ LIMITED_SIMULATION.fieldSize }} decks, including three that are not listed separately here: the Red Card
          and double Sunken Temple versions of Mega Mewtwo X ex &amp; Mew ex, and Game8’s Mega Mewtwo X ex with Mimikyu.
        </p>
        <p>
          Community deck sources on this page: Whiscash &amp; Paldean Clodsire was inspired by
          <a href="https://www.youtube.com/watch?v=2aq2jx04mto" target="_blank" rel="noopener noreferrer" class="text-blue-700 underline hover:text-blue-800">PocketMads on YouTube</a>
          and
          <a href="https://gamewith.jp/pokemon-tcg-pocket/597501" target="_blank" rel="noopener noreferrer" class="text-blue-700 underline hover:text-blue-800">GameWith</a>,
          with Trainer cards chosen by us. Rabbit Jumping is the exact list from
          <a href="https://game8.co/games/Pokemon-TCG-Pocket/archives/651845" target="_blank" rel="noopener noreferrer" class="text-blue-700 underline hover:text-blue-800">Game8</a>.
        </p>
        <p>
          Both simulated players can see hidden cards, and there is no tournament data for this format yet. Real games
          against other people will differ, especially on bluffing and coin-flip decks like Rabbit Jumping. Rankings
          depend on the simulated player and the field: the faster player used for screening put a different deck first.
        </p>
        <p class="text-[11px] text-gray-500">
          Track your pulled cards in the
          <RouterLink to="/tracker" class="text-blue-700 underline hover:text-blue-800">Collection Tracker</RouterLink>
          (60+ cards) to see how many packs you still need for each deck instead of the from-scratch F2P cost.
        </p>
      </section>
    </main>

    <SiteFooter />
  </div>
</template>
