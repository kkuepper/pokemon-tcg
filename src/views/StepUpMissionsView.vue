<script setup lang="ts">
// /step-up-missions: Legend of the Silver Ocean (C2) Step-Up Battle helper.
// Quick answers, a saved 30-task checklist, the 4 single-type mission decks,
// single-task fixes and every battle's opponent list. Data:
// src/data/stepUpMissions.ts; rules, deck codes and costs:
// src/utils/stepUpMissions.ts.
//
// The first render (and the prerendered HTML) has no saved progress, no
// tracked cards and no costs yet; they fill in after mount, like /tracker.
import { computed, inject, onMounted, ref, shallowRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import MissionDeckCard from '../components/MissionDeckCard.vue'
import {
  ADVANCED_BATTLES,
  EVENT_NAME,
  EXPERT_BATTLES,
  MISSION_DECKS,
  SHARED_TASK_TEXT,
  TASK_KINDS,
  TASK_SHORT,
  typeOnlyTaskText,
  type ExpertBattle,
  type TaskKind,
} from '../data/stepUpMissions'
import {
  ALL_TASK_IDS,
  buildMissionCostTable,
  deckCoverage,
  deckPayload,
  minimumDeckCount,
  missionDeckCost,
  openTasksFor,
  parseProgress,
  PROGRESS_STORAGE_KEY,
  serializeProgress,
  taskId,
  type MissionDeckCost,
  type TaskId,
} from '../utils/stepUpMissions'
import { useCardDb } from '../composables/useCardDb'
import { useTracker } from '../composables/useTracker'
import { isLive, liveFreeCards } from '../utils/deckCost'
import { FREE_CARDS } from '../utils/metaDecksMeta'
import { showsTrackerSection } from '../utils/deckPage'
import { INITIAL_NOW_KEY } from '../utils/initialCard'
import { applyPageMeta, STEP_UP_MISSIONS_META } from '../utils/pageMeta'
import { TYPE_PILL } from '../utils/typeColors'

const CORE_DECKS = MISSION_DECKS.filter(d => d.role === 'core')
const deckById = (id: string) => MISSION_DECKS.find(d => d.id === id)!
const NO_EX_DECK = deckById('no-ex-oricorio-magnezone')
const C2_DECK = deckById('c2-lugia-piplup')
const PAYLOADS: Record<string, string> = Object.fromEntries(MISSION_DECKS.map(d => [d.id, deckPayload(d)]))
const MIN_DECKS = minimumDeckCount()

/** Core deck whose type task is this battle's. */
function coreDeckFor(b: ExpertBattle) {
  return CORE_DECKS.find(d => deckCoverage(d).battles.includes(b.id)) ?? null
}
const CORE_BATTLES: Record<string, ExpertBattle[]> = Object.fromEntries(
  CORE_DECKS.map(d => [d.id, EXPERT_BATTLES.filter(b => deckCoverage(d).battles.includes(b.id))]),
)

function taskText(b: ExpertBattle, kind: TaskKind): string {
  return kind === 'typeOnly' ? typeOnlyTaskText(b.requiredType) : SHARED_TASK_TEXT[kind]
}

// ---------------------------------------------------------------------------
// Progress checklist (this browser only)

const mounted = ref(false)
const done = ref<Set<TaskId>>(new Set())
const doneCount = computed(() => ALL_TASK_IDS.filter(id => done.value.has(id)).length)

function isDone(id: TaskId): boolean {
  return done.value.has(id)
}
function setDone(id: TaskId, value: boolean) {
  const next = new Set(done.value)
  if (value) next.add(id)
  else next.delete(id)
  done.value = next
}
function resetProgress() {
  if (doneCount.value === 0) return
  if (typeof window !== 'undefined' && !window.confirm('Clear all 30 checkboxes?')) return
  done.value = new Set()
}
watch(done, (value) => {
  if (!mounted.value) return
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, serializeProgress(value))
  } catch {
    // Storage full or blocked: the checklist still works for this visit.
  }
})

/** Decks ranked by the open tasks they can still clear. */
const nextDecks = computed(() =>
  MISSION_DECKS.map(d => ({ deck: d, open: openTasksFor(d, done.value).length }))
    .filter(x => x.open > 0)
    .sort((a, b) => b.open - a.open)
    .slice(0, 3),
)

// ---------------------------------------------------------------------------
// Costs (need cards.json; tracked cards after mount)

const { cards, error: cardsError } = useCardDb()
const { ownedIds } = useTracker()
const now = shallowRef(new Date(inject(INITIAL_NOW_KEY, null) ?? __BUILD_TIME__))
const free = computed(() => liveFreeCards(FREE_CARDS.freeCards, now.value))
const showMissing = computed(() => mounted.value && showsTrackerSection(ownedIds.value.size))
const costTable = computed(() => (mounted.value && cards.value.length ? buildMissionCostTable(cards.value) : null))
const costs = computed<Record<string, MissionDeckCost>>(() => {
  const table = costTable.value
  if (!table) return {}
  const owned = showMissing.value ? ownedIds.value : null
  return Object.fromEntries(MISSION_DECKS.map(d => [d.id, missionDeckCost(d, table, free.value, owned)]))
})

// ---------------------------------------------------------------------------
// Rentals

const C2_RENTALS = FREE_CARDS.rentals.filter(r => r.set === 'C2')
const rentalsLive = computed(() => C2_RENTALS.some(r => isLive(r, now.value)))

// ---------------------------------------------------------------------------
// Tabs and jump links

const activeCore = ref(CORE_DECKS[0].id)
type FixTab = 'noPoints' | 'noEx' | 'c2Cards' | 'typeOnly'
const FIX_TABS: { key: FixTab; label: string }[] = [
  { key: 'noPoints', label: 'No points (3–0)' },
  { key: 'noEx', label: 'No Pokémon ex' },
  { key: 'c2Cards', label: '12+ C2 cards' },
  { key: 'typeOnly', label: 'Type only, ex allowed' },
]
const activeFix = ref<FixTab>('noPoints')

function scrollTo(id: string) {
  if (typeof document === 'undefined') return
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
function showCoreDeck(deckId: string) {
  activeCore.value = deckId
  scrollTo('core-decks')
}
function showFix(tab: FixTab) {
  activeFix.value = tab
  scrollTo('single-mission')
}
function onTabKey(e: KeyboardEvent, keys: readonly string[], current: string, set: (k: string) => void) {
  const i = keys.indexOf(current)
  let next = -1
  if (e.key === 'ArrowRight') next = (i + 1) % keys.length
  else if (e.key === 'ArrowLeft') next = (i - 1 + keys.length) % keys.length
  else return
  e.preventDefault()
  set(keys[next])
  const tab = (e.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[next]
  tab?.focus()
}

onMounted(() => {
  applyPageMeta(STEP_UP_MISSIONS_META)
  try {
    done.value = parseProgress(localStorage.getItem(PROGRESS_STORAGE_KEY))
  } catch {
    // localStorage blocked: start empty.
  }
  now.value = new Date()
  mounted.value = true
})

const MATCHUP_LABEL = { disadvantage: 'Type disadvantage', neutral: 'Neutral matchup' } as const
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <SiteHeader active="missions" subtitle="Clear the Silver Ocean Step-Up Battle missions with as few decks as possible." />

    <main class="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <!-- Intro + quick answers -->
      <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
        <h1 class="text-xl sm:text-2xl font-bold text-gray-900">Step-Up Battle missions: {{ EVENT_NAME }}</h1>
        <p class="text-sm text-gray-600 mt-1">
          Expert Step-Up Battles, Dec 15, 2026 – Jan 27, 2027: 6 bosses × 5 tasks = 30 missions. Which decks stack the most
          tasks per win, what they cost a free-to-play player, and a deck code for each.
        </p>
        <div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div class="rounded-lg border border-gray-200 bg-gray-50 p-3">
            <h2 class="text-sm font-semibold text-gray-900">Can 1 deck beat all 30?</h2>
            <p class="mt-1 text-sm text-gray-700">
              <strong class="text-red-700">No.</strong> The type tasks ask for Grass, Fire, Water and Psychic only, so no
              deck meets them all. One deck with no ex, no Stadium and 12+ Silver Ocean cards can still clear the other 4 tasks on all 6 bosses.
            </p>
          </div>
          <div class="rounded-lg border border-gray-200 bg-gray-50 p-3">
            <h2 class="text-sm font-semibold text-gray-900">How many decks do you need?</h2>
            <p class="mt-1 text-sm text-gray-700">
              <strong class="text-emerald-700">{{ MIN_DECKS }}.</strong> One each for Grass, Fire, Water and Psychic. Fire covers
              Mega Starmie ex and Lugia ex; Water covers Alolan Raichu and Mega Eelektross ex.
            </p>
          </div>
          <div class="rounded-lg border border-gray-200 bg-gray-50 p-3">
            <h2 class="text-sm font-semibold text-gray-900">Best mission-stacking decks?</h2>
            <p class="mt-1 text-sm text-gray-700">
              Our <button type="button" class="text-blue-600 underline hover:text-blue-800" @click="scrollTo('core-decks')">4 core decks</button>:
              type only + no ex + no Stadium + 12+ C2 cards, so each win clears 4 tasks (5 if you win 3–0).
            </p>
          </div>
          <div class="rounded-lg border border-gray-200 bg-gray-50 p-3">
            <h2 class="text-sm font-semibold text-gray-900">Struggling with one mission?</h2>
            <p class="mt-1 text-sm text-gray-700">
              Clear the hard one with a deck built for it:
              <button type="button" class="text-blue-600 underline hover:text-blue-800" @click="showFix('noPoints')">no points</button>,
              <button type="button" class="text-blue-600 underline hover:text-blue-800" @click="showFix('noEx')">no ex</button>,
              <button type="button" class="text-blue-600 underline hover:text-blue-800" @click="showFix('c2Cards')">12+ C2</button> or
              <button type="button" class="text-blue-600 underline hover:text-blue-800" @click="showFix('typeOnly')">type only</button>.
            </p>
          </div>
        </div>
      </section>

      <!-- Progress -->
      <section class="bg-white rounded-xl border border-gray-200 p-3 min-[360px]:p-4 shadow-sm" aria-labelledby="progress-title" data-testid="mission-progress">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="progress-title" class="text-base font-semibold text-gray-900">Your Expert mission progress</h2>
            <p class="text-xs text-gray-500 mt-0.5">Saved in this browser only.</p>
          </div>
          <div class="flex items-center gap-3">
            <p class="text-sm text-gray-700 tabular-nums" aria-live="polite"><strong class="text-lg text-gray-900">{{ doneCount }}</strong>/30 done</p>
            <button
              type="button"
              class="rounded-lg border border-gray-300 bg-white px-3 min-h-11 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
              :disabled="doneCount === 0"
              @click="resetProgress"
            >Reset</button>
          </div>
        </div>
        <div class="mt-2 h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden="true">
          <div class="h-full bg-emerald-500 transition-[width]" :style="{ width: `${(doneCount / 30) * 100}%` }" />
        </div>
        <!-- Fits a 320px phone without sideways scrolling: below 400px the checkbox cells are 36px
             wide (still 44px tall), boss names wrap and below 360px the short headers may break at their space. -->
        <div class="mt-3 overflow-x-auto">
          <table class="w-full text-sm">
            <caption class="sr-only">Expert battle tasks: check the ones you have cleared</caption>
            <thead>
              <tr class="text-left text-[11px] uppercase min-[400px]:tracking-wide text-gray-600 border-b border-gray-200">
                <th scope="col" class="py-1.5 pr-1 min-[400px]:pr-2 font-medium">Boss</th>
                <th v-for="k in TASK_KINDS" :key="k" scope="col" class="py-1.5 px-0 min-[400px]:px-1 font-medium text-center leading-tight align-bottom min-[360px]:whitespace-nowrap">
                  <span class="sm:hidden">{{ k === 'typeOnly' ? 'Type' : k === 'noStadium' ? 'No Std' : k === 'c2Cards' ? '12+ C2' : k === 'noPoints' ? '3–0' : 'No ex' }}</span>
                  <span class="hidden sm:inline">{{ TASK_SHORT[k] }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="b in EXPERT_BATTLES" :key="b.id" class="border-b border-gray-100 last:border-0">
                <th scope="row" class="py-1.5 pr-1 min-[400px]:pr-2 text-left text-[13px] min-[400px]:text-sm font-medium text-gray-900 leading-snug">
                  {{ b.boss }}
                  <span class="block sm:inline sm:ml-1 text-[11px] font-normal text-gray-500">needs <span class="rounded px-1" :class="TYPE_PILL[b.requiredType]">{{ b.requiredType }}</span></span>
                </th>
                <td v-for="k in TASK_KINDS" :key="k" class="py-1 px-0 min-[400px]:px-1 text-center">
                  <label class="inline-flex items-center justify-center min-w-9 min-[400px]:min-w-11 min-h-11 cursor-pointer">
                    <input
                      type="checkbox"
                      class="w-5 h-5 accent-emerald-600 cursor-pointer"
                      :checked="isDone(taskId(b.id, k))"
                      :aria-label="`${b.boss}: ${taskText(b, k)}`"
                      @change="setDone(taskId(b.id, k), ($event.target as HTMLInputElement).checked)"
                    />
                  </label>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="doneCount === 30" class="mt-3 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-900">
          All 30 Expert missions done. Nice work!
        </p>
        <div v-else-if="mounted && doneCount > 0" class="mt-3 text-sm text-gray-700">
          <p class="font-medium">Most open tasks per deck:</p>
          <ul class="mt-1 flex flex-wrap gap-2">
            <li v-for="x in nextDecks" :key="x.deck.id">
              <button
                type="button"
                class="rounded-lg border border-gray-200 bg-gray-50 px-2.5 min-h-11 text-left hover:bg-gray-100"
                @click="x.deck.role === 'core' ? showCoreDeck(x.deck.id) : showFix(x.deck.id === NO_EX_DECK.id ? 'noEx' : 'c2Cards')"
              >
                <span class="font-medium text-gray-900">{{ x.deck.name }}</span>
                <span class="text-gray-600 tabular-nums"> · {{ x.open }} open</span>
              </button>
            </li>
          </ul>
          <p class="mt-1 text-xs text-gray-500">Counts the tasks each list meets, plus No points on its own bosses (needs a 3–0 win).</p>
        </div>
      </section>

      <!-- Section 1: core decks -->
      <section id="core-decks" class="scroll-mt-4 bg-white rounded-xl border border-gray-200 p-4 shadow-sm" aria-labelledby="core-title">
        <h2 id="core-title" class="text-lg font-semibold text-gray-900">The {{ MIN_DECKS }}-deck minimum core</h2>
        <p class="text-sm text-gray-600 mt-0.5">
          One deck per type task. Each is type only, has no Pokémon ex, no Stadium and 12+ Silver Ocean cards, so every win
          clears 4 tasks at once, and a 3–0 win clears all 5. Fire and Water each cover two bosses.
        </p>
        <div
          class="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-sm"
          role="tablist"
          aria-label="Core mission decks"
        >
          <button
            v-for="d in CORE_DECKS"
            :id="`core-tab-${d.id}`"
            :key="d.id"
            type="button"
            role="tab"
            :aria-selected="activeCore === d.id"
            :aria-controls="`core-panel-${d.id}`"
            :tabindex="activeCore === d.id ? 0 : -1"
            class="rounded-md px-2.5 py-1.5 min-h-11 text-left transition-colors"
            :class="activeCore === d.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'"
            @click="activeCore = d.id"
            @keydown="onTabKey($event, CORE_DECKS.map(x => x.id), activeCore, k => (activeCore = k))"
          >
            <span class="block font-semibold">{{ d.short }}</span>
            <span class="block text-[11px] leading-tight text-gray-500">{{ CORE_BATTLES[d.id].map(b => b.boss).join(' + ') }}</span>
          </button>
        </div>
        <div
          v-for="d in CORE_DECKS"
          v-show="activeCore === d.id"
          :id="`core-panel-${d.id}`"
          :key="d.id"
          role="tabpanel"
          :aria-labelledby="`core-tab-${d.id}`"
          class="mt-4"
        >
          <MissionDeckCard
            v-if="activeCore === d.id"
            :deck="d"
            :payload="PAYLOADS[d.id]"
            :cost="costs[d.id] ?? null"
            :cost-error="!!cardsError"
            :show-missing="showMissing"
          />
          <div class="mt-4">
            <h4 class="text-xs font-semibold text-gray-700">Boss notes</h4>
            <ul class="mt-1 space-y-1 text-sm text-gray-700">
              <li v-for="b in CORE_BATTLES[d.id]" :key="b.id">
                <strong class="text-gray-900">{{ b.boss }}</strong>
                <span class="ml-1 rounded px-1 text-[11px]" :class="b.matchup === 'disadvantage' ? 'bg-red-50 text-red-800' : 'bg-gray-100 text-gray-700'">{{ MATCHUP_LABEL[b.matchup] }}</span>:
                {{ b.threat }}
                <template v-if="b.matchup === 'disadvantage'"> If the 3–0 is the one that won’t come, use a <button type="button" class="text-blue-600 underline hover:text-blue-800" @click="showFix('noPoints')">fast counter deck</button> for it.</template>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <!-- Section 2: single-mission fixes -->
      <section id="single-mission" class="scroll-mt-4 bg-white rounded-xl border border-gray-200 p-4 shadow-sm" aria-labelledby="fix-title">
        <h2 id="fix-title" class="text-lg font-semibold text-gray-900">Struggling with one mission?</h2>
        <p class="text-sm text-gray-600 mt-0.5">
          When one task won’t fall, play a deck built for just that task. Tournament decks link to their
          <RouterLink to="/meta-decks" class="text-blue-600 underline hover:text-blue-800">meta deck pages</RouterLink> (Limitless lists); the rest are our custom builds.
        </p>
        <div
          class="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-sm"
          role="tablist"
          aria-label="Single-mission decks"
        >
          <button
            v-for="t in FIX_TABS"
            :id="`fix-tab-${t.key}`"
            :key="t.key"
            type="button"
            role="tab"
            :aria-selected="activeFix === t.key"
            :aria-controls="`fix-panel-${t.key}`"
            :tabindex="activeFix === t.key ? 0 : -1"
            class="rounded-md px-2.5 py-1.5 min-h-11 font-medium transition-colors"
            :class="activeFix === t.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'"
            @click="activeFix = t.key"
            @keydown="onTabKey($event, FIX_TABS.map(x => x.key), activeFix, k => (activeFix = k as FixTab))"
          >{{ t.label }}</button>
        </div>

        <div v-show="activeFix === 'noPoints'" id="fix-panel-noPoints" role="tabpanel" aria-labelledby="fix-tab-noPoints" class="mt-4">
          <p class="text-sm text-gray-700">
            “Win without your opponent getting any points” only cares how the battle goes, so any deck works, ex included.
            A fast tournament deck that hits the boss’s Weakness or resists it saves time and luck, especially where the type
            task puts you at a disadvantage.
          </p>
          <div class="mt-3 overflow-x-auto rounded-lg border border-gray-100">
            <table class="w-full text-sm">
              <caption class="sr-only">Tournament counter deck per boss for the no points task</caption>
              <thead class="bg-gray-50">
                <tr class="text-left text-[11px] uppercase tracking-wide text-gray-600">
                  <th scope="col" class="py-1.5 pl-2 pr-1 font-medium">Boss</th>
                  <th scope="col" class="py-1.5 px-1 font-medium">Counter deck (tournament list)</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="b in EXPERT_BATTLES" :key="b.id" class="border-t border-gray-100">
                  <th scope="row" class="py-1.5 pl-2 pr-1 text-left font-medium text-gray-900">
                    {{ b.boss }} <span class="rounded px-1 text-[11px] font-normal" :class="TYPE_PILL[b.bossType]">{{ b.bossType }}</span>
                  </th>
                  <td class="py-1.5 px-1">
                    <RouterLink :to="`/meta-decks/${b.noPointsCounter.slug}`" class="text-blue-600 underline hover:text-blue-800">{{ b.noPointsCounter.name }}</RouterLink>
                    <span class="ml-1 rounded px-1 text-[11px]" :class="TYPE_PILL[b.noPointsCounter.type]">{{ b.noPointsCounter.type }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-2 text-xs text-gray-500">Meta deck pages show the current best list, deck code and cost; they change weekly with the tournament results.</p>
        </div>

        <div v-show="activeFix === 'noEx'" id="fix-panel-noEx" role="tabpanel" aria-labelledby="fix-tab-noEx" class="mt-4">
          <MissionDeckCard
            v-if="activeFix === 'noEx'"
            :deck="NO_EX_DECK"
            :payload="PAYLOADS[NO_EX_DECK.id]"
            :cost="costs[NO_EX_DECK.id] ?? null"
            :cost-error="!!cardsError"
            :show-missing="showMissing"
          />
        </div>

        <div v-show="activeFix === 'c2Cards'" id="fix-panel-c2Cards" role="tabpanel" aria-labelledby="fix-tab-c2Cards" class="mt-4 space-y-4">
          <div class="rounded-lg border px-3 py-2.5 text-sm" :class="rentalsLive ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-gray-200 bg-gray-50 text-gray-700'">
            <p class="font-semibold">Free Silver Ocean rental decks{{ rentalsLive ? '' : ' (ended)' }}</p>
            <p class="mt-0.5">
              {{ C2_RENTALS.map(r => r.deck).join(', ') }}: unlimited uses in solo Step-Up Battles until Jan 27, 2027
              (ends Jan 28, 00:59 UTC). Pick <strong>Rental Decks</strong> on the deck picker screen.
              Check the mission list in game to see which tasks a rental deck’s list meets.
            </p>
          </div>
          <MissionDeckCard
            v-if="activeFix === 'c2Cards'"
            :deck="C2_DECK"
            :payload="PAYLOADS[C2_DECK.id]"
            :cost="costs[C2_DECK.id] ?? null"
            :cost-error="!!cardsError"
            :show-missing="showMissing"
          />
        </div>

        <div v-show="activeFix === 'typeOnly'" id="fix-panel-typeOnly" role="tabpanel" aria-labelledby="fix-tab-typeOnly" class="mt-4">
          <p class="text-sm text-gray-700">
            Only the type task left? Then Pokémon ex are fine: play a single-type tournament deck. Check that every Pokémon in the list you build is that type.
          </p>
          <div class="mt-3 overflow-x-auto rounded-lg border border-gray-100">
            <table class="w-full text-sm">
              <caption class="sr-only">Single-type tournament deck per boss for the type-only task</caption>
              <thead class="bg-gray-50">
                <tr class="text-left text-[11px] uppercase tracking-wide text-gray-600">
                  <th scope="col" class="py-1.5 pl-2 pr-1 font-medium">Boss</th>
                  <th scope="col" class="py-1.5 px-1 font-medium">Type needed</th>
                  <th scope="col" class="py-1.5 px-1 font-medium">Tournament deck</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="b in EXPERT_BATTLES" :key="b.id" class="border-t border-gray-100">
                  <th scope="row" class="py-1.5 pl-2 pr-1 text-left font-medium text-gray-900">{{ b.boss }}</th>
                  <td class="py-1.5 px-1"><span class="rounded px-1 text-[11px]" :class="TYPE_PILL[b.requiredType]">{{ b.requiredType }}</span></td>
                  <td class="py-1.5 px-1">
                    <RouterLink :to="`/meta-decks/${b.typeOnlyCounter.slug}`" class="text-blue-600 underline hover:text-blue-800">{{ b.typeOnlyCounter.name }}</RouterLink>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Section 3: battles -->
      <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm" aria-labelledby="battles-title">
        <h2 id="battles-title" class="text-lg font-semibold text-gray-900">All battles and opponent lists</h2>
        <p class="text-sm text-gray-600 mt-0.5">The boss’s full 20-card deck, all 5 tasks and what to bring.</p>
        <ul class="mt-3 space-y-2">
          <li v-for="b in EXPERT_BATTLES" :key="b.id">
            <details :id="`battle-${b.id}`" class="group rounded-lg border border-gray-200 scroll-mt-4">
              <summary class="cursor-pointer select-none list-none px-3 py-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="font-semibold text-gray-900">{{ b.boss }}</span>
                <span class="rounded px-1.5 text-[11px]" :class="TYPE_PILL[b.bossType]">{{ b.bossType }}</span>
                <span class="text-xs text-gray-500">Type task: <span class="rounded px-1" :class="TYPE_PILL[b.requiredType]">{{ b.requiredType }}</span></span>
                <span class="rounded px-1.5 text-[11px]" :class="b.matchup === 'disadvantage' ? 'bg-red-50 text-red-800' : 'bg-gray-100 text-gray-700'">{{ MATCHUP_LABEL[b.matchup] }}</span>
                <span class="ml-auto text-xs tabular-nums text-gray-500">{{ TASK_KINDS.filter(k => isDone(taskId(b.id, k))).length }}/5</span>
                <span class="text-xs text-blue-700 group-open:hidden">Show</span>
                <span class="text-xs text-blue-700 hidden group-open:inline">Hide</span>
              </summary>
              <div class="border-t border-gray-100 px-3 py-3 grid gap-4 md:grid-cols-2">
                <div>
                  <h3 class="text-xs font-semibold text-gray-700">Tasks</h3>
                  <ul class="mt-1 space-y-1 text-sm text-gray-800">
                    <li v-for="k in TASK_KINDS" :key="k" class="flex gap-2">
                      <span aria-hidden="true" :class="isDone(taskId(b.id, k)) ? 'text-emerald-600' : 'text-gray-300'">{{ isDone(taskId(b.id, k)) ? '✓' : '○' }}</span>
                      <span>{{ taskText(b, k) }}<span v-if="isDone(taskId(b.id, k))" class="sr-only"> (done)</span></span>
                    </li>
                  </ul>
                  <h3 class="mt-3 text-xs font-semibold text-gray-700">Key threats</h3>
                  <p class="mt-1 text-sm text-gray-800">{{ b.threat }}</p>
                  <h3 class="mt-3 text-xs font-semibold text-gray-700">What to bring</h3>
                  <ul class="mt-1 space-y-1 text-sm">
                    <li v-if="coreDeckFor(b)">
                      All 4 list tasks:
                      <button type="button" class="text-blue-600 underline hover:text-blue-800" @click="showCoreDeck(coreDeckFor(b)!.id)">{{ coreDeckFor(b)!.name }}</button>
                      <span class="text-xs text-gray-500"> (custom build)</span>
                    </li>
                    <li>
                      No points:
                      <RouterLink :to="`/meta-decks/${b.noPointsCounter.slug}`" class="text-blue-600 underline hover:text-blue-800">{{ b.noPointsCounter.name }}</RouterLink>
                      <span class="text-xs text-gray-500"> (tournament deck)</span>
                    </li>
                    <li>
                      Type only, ex allowed:
                      <RouterLink :to="`/meta-decks/${b.typeOnlyCounter.slug}`" class="text-blue-600 underline hover:text-blue-800">{{ b.typeOnlyCounter.name }}</RouterLink>
                      <span class="text-xs text-gray-500"> (tournament deck)</span>
                    </li>
                  </ul>
                </div>
                <div>
                  <h3 class="text-xs font-semibold text-gray-700">Opponent deck (20 cards)</h3>
                  <ul class="mt-1 text-sm text-gray-800 columns-2 gap-4">
                    <li v-for="[name, n] in b.opponentList" :key="name" class="break-inside-avoid tabular-nums">{{ n }} {{ name }}</li>
                  </ul>
                </div>
              </div>
            </details>
          </li>
        </ul>

        <details class="mt-4 rounded-lg border border-gray-200">
          <summary class="cursor-pointer select-none px-3 py-2.5 text-sm font-semibold text-gray-900">Advanced battles (3 bosses, lighter tasks)</summary>
          <div class="border-t border-gray-100 px-3 py-3 grid gap-4 md:grid-cols-3">
            <div v-for="b in ADVANCED_BATTLES" :key="b.id">
              <h3 class="text-sm font-semibold text-gray-900">
                {{ b.boss }} <span class="rounded px-1 text-[11px] font-normal" :class="TYPE_PILL[b.bossType]">{{ b.bossType }}</span>
              </h3>
              <ul class="mt-1 list-disc pl-4 text-sm text-gray-800 space-y-0.5">
                <li v-for="t in b.tasks" :key="t">{{ t }}</li>
              </ul>
              <h4 class="mt-2 text-xs font-semibold text-gray-700">Opponent deck</h4>
              <ul class="mt-1 text-xs text-gray-700 columns-2 gap-3">
                <li v-for="[name, n] in b.opponentList" :key="name" class="break-inside-avoid tabular-nums">{{ n }} {{ name }}</li>
              </ul>
            </div>
          </div>
        </details>
      </section>

      <!-- Rules -->
      <section class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" aria-labelledby="rules-title">
        <h2 id="rules-title" class="text-base font-semibold">Rules and gotchas</h2>
        <ul class="mt-2 list-disc pl-5 space-y-1.5">
          <li>
            <strong>12+ Silver Ocean cards counts the exact printing.</strong> An older printing of a reprinted card (Bellossom,
            Volcarona, Togekiss or Polteageist from A1, A2 or B2) doesn’t count: put the Legend of the Silver Ocean (C2) printing
            in your deck. C2 Trainers (Canari, Giant Bomb, Young Expeditioner, Silver Feather) do count. Leave out Sunken Temple,
            the C2 Stadium, when you also go for No Stadium.
          </li>
          <li>
            <strong>Type only looks at Pokémon.</strong> Trainer cards and Fossil Item cards don’t break “only X type”. The four
            type-only mission decks use single-type Pokémon only, so no dual-type edge cases.
          </li>
          <li>
            <strong>Free rental decks:</strong> {{ C2_RENTALS.map(r => r.deck.replace(/ Deck$/, '')).join(', ') }}, Dec 16, 2026 –
            Jan 27, 2027 (ends Jan 28, 00:59 UTC / Jan 27, 7:59 PM ET), unlimited uses in solo Step-Up Battles.
          </li>
          <li>
            <strong>Deck codes</strong> use an unofficial format
            (<a href="https://github.com/KevinGutowski/tcgp-deck-qr" target="_blank" rel="noopener" class="underline">tcgp-deck-qr</a>
            by Kevin Gutowski, MIT). Check the list and Energy after scanning.
          </li>
        </ul>
      </section>

      <p class="text-xs text-center text-gray-500">
        Battle tasks and opponent lists: Game8 (Legend of the Silver Ocean solo battles, updated Dec 17, 2026), Pokémon Zone
        (2026 schedule and C2 card data) and the official Pokémon Support FAQ. Mission decks are our custom builds, not
        tournament results. Costs use this site’s pull rates and pack points. Not affiliated with The Pokémon Company.
      </p>
    </main>

    <SiteFooter />
  </div>
</template>
