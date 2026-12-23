<script setup lang="ts">
// /step-up-missions: Legend of the Silver Ocean (C2) Step-Up Battle helper,
// built around two use cases: "Just starting" (6 decks in order for the 18
// missions with a ≥60% simulated rate) and "Stuck on a mission?" (the
// best deck we found for any of the 30 missions). Plus a saved 30-task
// checklist and every battle's opponent list. Data:
// src/data/stepUpMissions.ts; rules, deck codes, costs and the path logic:
// src/utils/stepUpMissions.ts.
//
// The first render (and the prerendered HTML) has no saved progress, no
// tracked cards and no costs yet; they fill in after mount, like /tracker.
import { computed, inject, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import MissionDeckCard from '../components/MissionDeckCard.vue'
import {
  ADVANCED_BATTLES,
  EVENT_NAME,
  EXPERT_BATTLES,
  MISSION_DECKS,
  SHARED_TASK_TEXT,
  START_MIN_RATE,
  START_STEPS,
  TASK_KINDS,
  TASK_SHORT,
  typeOnlyTaskText,
  type ExpertBattle,
  type StartStep,
  type TaskKind,
} from '../data/stepUpMissions'
import {
  ALL_TASK_IDS,
  alsoClears,
  bestPick,
  buildMissionCostTable,
  deckPayload,
  missionDeck,
  missionDeckCost,
  nextStartStep,
  openOutsideStartPath,
  openStepTargets,
  parseProgress,
  parseTaskId,
  PROGRESS_STORAGE_KEY,
  remainingTasks,
  serializeProgress,
  taskId,
  triesLabel,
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

const PAYLOADS: Record<string, string> = Object.fromEntries(MISSION_DECKS.map(d => [d.id, deckPayload(d)]))
const BATTLES: Record<string, ExpertBattle> = Object.fromEntries(EXPERT_BATTLES.map(b => [b.id, b]))
const START_TARGETS = START_STEPS.reduce((n, s) => n + s.targets.length, 0)
const deckName = (id: string) => missionDeck(id).name

function taskText(b: ExpertBattle, kind: TaskKind): string {
  return kind === 'typeOnly' ? typeOnlyTaskText(b.requiredType) : SHARED_TASK_TEXT[kind]
}
/** "Grass only" for the type task, the short label otherwise. */
function taskLabel(b: ExpertBattle, kind: TaskKind): string {
  return kind === 'typeOnly' ? `${b.requiredType} only` : TASK_SHORT[kind]
}
function missionLabel(id: TaskId): string {
  const t = parseTaskId(id)!
  const b = BATTLES[t.battle]
  return `${b.boss} · ${taskLabel(b, t.kind)}`
}
/** Grid header on small phones. */
const GRID_SHORT: Record<TaskKind, string> = { typeOnly: 'Type', noEx: 'No ex', noStadium: 'No Std', c2Cards: '12+ C2', noPoints: '3–0' }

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

// ---------------------------------------------------------------------------
// Starting path

const nextStep = computed(() => nextStartStep(done.value))
/** Open missions outside the starting path (all open ones once the path is done). */
const oneByOne = computed(() => openOutsideStartPath(done.value))
const stepOpen = (s: StartStep) => openStepTargets(s, done.value)
const stepDone = (s: StartStep) => stepOpen(s).length === 0

/** Steps the reader opened or closed; the rest follow "only the next step is open". */
const expanded = ref<Record<number, boolean>>({})
function isExpanded(s: StartStep): boolean {
  return expanded.value[s.step] ?? s.step === nextStep.value?.step
}
function toggleStep(s: StartStep) {
  expanded.value = { ...expanded.value, [s.step]: !isExpanded(s) }
}
function goStep(s: StartStep) {
  expanded.value = { ...expanded.value, [s.step]: true }
  scrollTo(`start-step-${s.step}`)
}

// ---------------------------------------------------------------------------
// Stuck on a mission? (boss + task lookup)

const selBattle = ref(EXPERT_BATTLES[0].id)
const selKind = ref<TaskKind>(TASK_KINDS[0])
const sel = computed(() => BATTLES[selBattle.value])
const selPick = computed(() => bestPick(selBattle.value, selKind.value))
const selDeck = computed(() => missionDeck(selPick.value.deck))
const selDone = computed(() => isDone(taskId(selBattle.value, selKind.value)))
const selAlso = computed(() => alsoClears(selBattle.value, selKind.value, done.value))

const markButton = ref<HTMLButtonElement | null>(null)
/**
 * Tick or untick the selected mission. The progress section and the starting
 * path above change height with it (Safari has no scroll anchoring), so
 * scroll by the difference to keep the button where it was pressed.
 */
async function toggleSelDone() {
  const before = markButton.value?.getBoundingClientRect().top
  setDone(taskId(selBattle.value, selKind.value), !selDone.value)
  await nextTick()
  const after = markButton.value?.getBoundingClientRect().top
  if (before === undefined || after === undefined || Math.abs(after - before) < 1) return
  window.scrollBy({ top: after - before, behavior: 'instant' })
}

const MISSION_HASH = '#mission='
function select(battle: string, kind: TaskKind) {
  selBattle.value = battle
  selKind.value = kind
  if (typeof window === 'undefined') return
  try {
    history.replaceState(history.state, '', `${MISSION_HASH}${battle}:${kind}`)
  } catch {
    // Some embedded browsers block replaceState: the lookup still works.
  }
}
function openMission(id: TaskId) {
  const t = parseTaskId(id)
  if (!t) return
  select(t.battle, t.kind)
  scrollTo('stuck-on-a-mission')
}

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

function scrollTo(id: string) {
  if (typeof document === 'undefined') return
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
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
  // A shared #mission=<boss>:<task> link opens that mission; otherwise the first open one.
  const fromHash = location.hash.startsWith(MISSION_HASH) ? parseTaskId(decodeURIComponent(location.hash.slice(MISSION_HASH.length))) : null
  if (fromHash) {
    selBattle.value = fromHash.battle
    selKind.value = fromHash.kind
    void nextTick(() => scrollTo('stuck-on-a-mission'))
  } else {
    const first = parseTaskId(remainingTasks(done.value)[0] ?? '')
    if (first) {
      selBattle.value = first.battle
      selKind.value = first.kind
    }
  }
})

const MATCHUP_LABEL = { disadvantage: 'Type disadvantage', neutral: 'Neutral matchup' } as const
const BTN = 'inline-flex items-center justify-center rounded-lg min-h-11 px-3 text-sm font-medium'
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <SiteHeader active="missions" subtitle="Decks to clear the Silver Ocean Step-Up Battle missions fast, and the best deck for each mission." />

    <main class="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <!-- A. Intro -->
      <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
        <h1 class="text-xl sm:text-2xl font-bold text-gray-900">Step-Up Battle missions: {{ EVENT_NAME }}</h1>
        <p class="text-sm text-gray-600 mt-1">
          Expert Step-Up Battles, Dec 15, 2026 – Jan 27, 2027: 6 bosses × 5 tasks = 30 missions.
        </p>
        <div class="mt-3 flex flex-wrap gap-2">
          <a href="#just-starting" :class="BTN" class="bg-blue-600 text-white hover:bg-blue-700" @click.prevent="scrollTo('just-starting')">Just starting? Start here</a>
          <a href="#stuck-on-a-mission" :class="BTN" class="border border-blue-600 bg-white text-blue-700 hover:bg-blue-50" @click.prevent="scrollTo('stuck-on-a-mission')">Stuck on a mission?</a>
        </div>
      </section>

      <!-- B. Progress -->
      <section class="bg-white rounded-xl border border-gray-200 p-3 min-[360px]:p-4 shadow-sm" aria-labelledby="progress-title" data-testid="mission-progress">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="progress-title" class="text-base font-semibold text-gray-900">Your Expert mission progress</h2>
            <p class="text-xs text-gray-500 mt-0.5">Saved in this browser only. “Deck” shows the best deck for that mission.</p>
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
        <!-- Fits a 320px phone without sideways scrolling: below 400px the cells are 36px wide
             (checkbox and Deck button each 44px tall, stacked), boss names wrap and below 360px
             the short headers may break at their space. From sm up the two sit side by side. -->
        <div class="mt-3 overflow-x-auto">
          <table class="w-full text-sm">
            <caption class="sr-only">Expert battle tasks: check the ones you have cleared, or show the best deck for an open one</caption>
            <thead>
              <tr class="text-left text-[11px] uppercase min-[400px]:tracking-wide text-gray-600 border-b border-gray-200">
                <th scope="col" class="py-1.5 pr-1 min-[400px]:pr-2 font-medium">Boss</th>
                <th v-for="k in TASK_KINDS" :key="k" scope="col" class="py-1.5 px-0 min-[400px]:px-1 font-medium text-center leading-tight align-bottom min-[360px]:whitespace-nowrap">
                  <span class="sm:hidden">{{ GRID_SHORT[k] }}</span>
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
                <td v-for="k in TASK_KINDS" :key="k" class="py-1 px-0 min-[400px]:px-1 text-center align-top">
                  <div class="flex flex-col sm:flex-row items-center justify-center">
                    <label class="inline-flex items-center justify-center min-w-9 min-[400px]:min-w-11 min-h-11 cursor-pointer">
                      <input
                        type="checkbox"
                        class="w-5 h-5 accent-emerald-600 cursor-pointer"
                        :checked="isDone(taskId(b.id, k))"
                        :aria-label="`${b.boss}: ${taskText(b, k)}`"
                        @change="setDone(taskId(b.id, k), ($event.target as HTMLInputElement).checked)"
                      />
                    </label>
                    <button
                      v-if="!isDone(taskId(b.id, k))"
                      type="button"
                      class="min-w-9 min-[400px]:min-w-11 min-h-11 px-0.5 text-[11px] font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
                      :aria-label="`Show the best deck for ${b.boss}: ${TASK_SHORT[k]}`"
                      @click="openMission(taskId(b.id, k))"
                    >Deck</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Next step (the prerendered HTML and the first render show the 0-done state). -->
        <p v-if="doneCount === 30" class="mt-3 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-900">
          All 30 Expert missions done. Nice work!
        </p>
        <p v-else-if="doneCount === 0" class="mt-3 text-sm text-gray-800" data-testid="next-step">
          Just starting? Start with
          <a href="#start-step-1" class="font-medium text-blue-600 underline hover:text-blue-800" @click.prevent="goStep(START_STEPS[0])">step 1 below: {{ deckName(START_STEPS[0].deck) }}</a>.
        </p>
        <div v-else class="mt-3 text-sm text-gray-800" data-testid="next-step">
          <p v-if="nextStep">
            <strong>Next:</strong>
            <a :href="`#start-step-${nextStep.step}`" class="font-medium text-blue-600 underline hover:text-blue-800" @click.prevent="goStep(nextStep)">step {{ nextStep.step }} · {{ deckName(nextStep.deck) }}</a>
            · clears {{ stepOpen(nextStep).length }} of your open missions
          </p>
          <p v-else>
            The starting path is done. Your remaining open missions are best done one by one:
            <a href="#stuck-on-a-mission" class="font-medium text-blue-600 underline hover:text-blue-800" @click.prevent="scrollTo('stuck-on-a-mission')">Stuck on a mission?</a>
          </p>
          <template v-if="oneByOne.length">
            <p class="mt-2 text-xs font-semibold text-gray-700">{{ nextStep ? 'Also open (best done one by one):' : 'Still open:' }}</p>
            <ul class="mt-1 flex flex-wrap gap-1.5">
              <li v-for="id in oneByOne" :key="id">
                <button
                  type="button"
                  class="rounded-lg border border-gray-200 bg-gray-50 px-2 min-h-11 text-left text-xs text-gray-800 hover:bg-gray-100"
                  :aria-label="`Show the best deck for ${missionLabel(id)}`"
                  @click="openMission(id)"
                >{{ missionLabel(id) }}</button>
              </li>
            </ul>
          </template>
        </div>
      </section>

      <!-- C. Just starting -->
      <section id="just-starting" class="scroll-mt-4 bg-white rounded-xl border border-gray-200 p-4 shadow-sm" aria-labelledby="start-title">
        <h2 id="start-title" class="text-lg font-semibold text-gray-900">Just starting: clear missions fast</h2>
        <p class="text-sm text-gray-600 mt-0.5">
          These {{ START_STEPS.length }} decks, in this order, clear {{ START_TARGETS }} missions, each with a deck that clears it in at
          least {{ START_MIN_RATE }}% of simulated games.
        </p>
        <ol class="mt-3 space-y-3">
          <li
            v-for="s in START_STEPS"
            :id="`start-step-${s.step}`"
            :key="s.step"
            class="scroll-mt-4 rounded-lg border p-3"
            :class="stepDone(s) ? 'border-gray-200 bg-gray-50' : 'border-blue-200 bg-white'"
            :data-step-done="stepDone(s) ? 'true' : undefined"
          >
            <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span
                class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                :class="stepDone(s) ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-600 text-white'"
              ><span v-if="stepDone(s)" aria-hidden="true">✓</span><template v-else>{{ s.step }}</template></span>
              <h3 class="text-base font-semibold" :class="stepDone(s) ? 'text-gray-500' : 'text-gray-900'">
                <span class="sr-only">Step {{ s.step }}: </span>{{ deckName(s.deck) }}<span v-if="stepDone(s)" class="sr-only"> (done)</span>
              </h3>
              <span class="text-xs text-gray-600">
                Clears up to {{ s.targets.length }} mission{{ s.targets.length === 1 ? '' : 's' }}<template v-if="mounted && !stepDone(s) && stepOpen(s).length < s.targets.length"> ({{ stepOpen(s).length }} still open)</template>
              </span>
            </div>
            <ul class="mt-2 flex flex-wrap gap-1.5 text-xs" :aria-label="`Missions step ${s.step} aims at`">
              <li
                v-for="t in s.targets"
                :key="`${t.battle}:${t.kind}`"
                class="rounded-full border px-2 py-0.5"
                :class="isDone(taskId(t.battle, t.kind)) ? 'border-gray-200 bg-gray-100 text-gray-500 line-through' : 'border-blue-100 bg-blue-50 text-gray-900'"
              >
                <span v-if="isDone(taskId(t.battle, t.kind))" aria-hidden="true">✓ </span>{{ BATTLES[t.battle].boss }} · {{ taskLabel(BATTLES[t.battle], t.kind) }} · <span class="tabular-nums font-medium">{{ t.rate }}%</span>
              </li>
            </ul>
            <p v-if="s.step === 1" class="mt-2 text-xs text-gray-600">If the boss scored 0 points in your win, tick No points too.</p>
            <button
              type="button"
              class="mt-2 inline-flex items-center gap-1 min-h-11 text-sm font-medium text-blue-700 hover:text-blue-900"
              :aria-expanded="isExpanded(s)"
              :aria-controls="`start-step-${s.step}-deck`"
              @click="toggleStep(s)"
            >
              <span aria-hidden="true">{{ isExpanded(s) ? '▾' : '▸' }}</span>{{ isExpanded(s) ? 'Hide deck' : 'Show deck' }}
            </button>
            <div v-if="isExpanded(s)" :id="`start-step-${s.step}-deck`" class="mt-2 border-t border-gray-100 pt-3">
              <MissionDeckCard
                :deck="missionDeck(s.deck)"
                id-prefix="start-deck"
                :payload="PAYLOADS[s.deck]"
                :cost="costs[s.deck] ?? null"
                :cost-error="!!cardsError"
                :show-missing="showMissing"
              />
            </div>
          </li>
        </ol>
        <p class="mt-3 text-sm text-gray-800">
          Then finish the remaining missions one by one
          <a href="#stuck-on-a-mission" class="font-medium text-blue-600 underline hover:text-blue-800" @click.prevent="scrollTo('stuck-on-a-mission')">below</a>.
        </p>
      </section>

      <!-- D. Stuck on a mission? -->
      <section id="stuck-on-a-mission" class="scroll-mt-4 bg-white rounded-xl border border-gray-200 p-4 shadow-sm" aria-labelledby="stuck-title">
        <h2 id="stuck-title" class="text-lg font-semibold text-gray-900">Stuck on a mission?</h2>
        <p class="text-sm text-gray-600 mt-0.5">Pick the boss and the task to see the best deck we found for exactly that mission, then mark it as done once you’ve cleared it.</p>
        <p class="mt-2 text-xs text-gray-600" data-testid="sim-caveat">
          Win rates are from a simulator, 1,000 games per matchup (±3 points). They rank decks; they are not exact odds in the
          game. In the simulator both sides plan ahead and can see each other’s hidden cards, and the game’s own opponent may play
          differently.
        </p>

        <fieldset class="mt-3">
          <legend class="text-xs font-semibold text-gray-700">Boss</legend>
          <div class="mt-1 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
            <button
              v-for="b in EXPERT_BATTLES"
              :key="b.id"
              type="button"
              class="rounded-lg border px-2 py-1 min-h-11 text-sm text-left leading-tight transition-colors"
              :class="selBattle === b.id ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-200 bg-white text-gray-800 hover:bg-gray-50'"
              :aria-pressed="selBattle === b.id"
              @click="select(b.id, selKind)"
            >
              <span class="font-medium">{{ b.boss }}</span>
              <span class="block text-[11px] tabular-nums" :class="selBattle === b.id ? 'text-blue-100' : 'text-gray-500'">{{ TASK_KINDS.filter(k => isDone(taskId(b.id, k))).length }}/5 done</span>
            </button>
          </div>
        </fieldset>
        <fieldset class="mt-3">
          <legend class="text-xs font-semibold text-gray-700">Task</legend>
          <div class="mt-1 grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            <button
              v-for="k in TASK_KINDS"
              :key="k"
              type="button"
              class="rounded-lg border px-2 py-1 min-h-11 text-sm font-medium leading-tight transition-colors"
              :class="selKind === k ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-200 bg-white text-gray-800 hover:bg-gray-50'"
              :aria-pressed="selKind === k"
              @click="select(selBattle, k)"
            >
              <span v-if="isDone(taskId(selBattle, k))" aria-hidden="true">✓ </span>{{ k === 'typeOnly' ? `Type only (${sel.requiredType})` : TASK_SHORT[k] }}<span v-if="isDone(taskId(selBattle, k))" class="sr-only"> (done)</span>
            </button>
          </div>
        </fieldset>

        <div class="mt-4 rounded-lg border border-blue-200 bg-blue-50/40 p-3" aria-live="polite" data-testid="mission-result">
          <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-x-3 gap-y-2">
            <div class="min-w-0">
              <h3 class="text-base font-semibold text-gray-900">Best deck for {{ sel.boss }} · {{ taskLabel(sel, selKind) }}</h3>
              <p class="mt-0.5 text-xs text-gray-600">{{ taskText(sel, selKind) }}.</p>
            </div>
            <!-- One button for both states, so it keeps the keyboard focus when pressed. -->
            <button
              ref="markButton"
              type="button"
              :class="[BTN, selDone ? 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-50' : 'bg-emerald-700 text-white hover:bg-emerald-800']"
              class="w-full sm:w-auto shrink-0"
              data-testid="mark-mission"
              @click="toggleSelDone"
            >{{ selDone ? 'Mark as not done' : 'Mark as done' }}</button>
          </div>
          <p v-if="selDone" class="mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-sm text-emerald-900">
            <span aria-hidden="true">✓ </span>You’ve marked this mission as done.
          </p>
          <p class="mt-2 text-base font-semibold text-blue-900">{{ selDeck.name }}</p>
          <p class="mt-0.5 text-sm text-gray-900">
            <template v-if="selKind === 'noPoints'">Shuts the boss out (3–0) in <strong class="tabular-nums">{{ selPick.rate }}%</strong> of simulated games.</template>
            <template v-else>Wins <strong class="tabular-nums">{{ selPick.rate }}%</strong> of simulated games.</template>
            {{ triesLabel(selPick.rate) }}
          </p>
          <p v-if="selAlso.length" class="mt-1 text-sm text-gray-800">
            <strong>Also clears:</strong>
            {{ selAlso.map(k => (k === 'noPoints' ? `${TASK_SHORT[k]}, with a 3–0 win` : taskLabel(sel, k))).join(' · ') }}
            <span class="text-gray-600">(still open on {{ sel.boss }})</span>
          </p>
        </div>
        <div class="mt-4">
          <MissionDeckCard
            :deck="selDeck"
            id-prefix="stuck-deck"
            :payload="PAYLOADS[selDeck.id]"
            :cost="costs[selDeck.id] ?? null"
            :cost-error="!!cardsError"
            :show-missing="showMissing"
          />
        </div>

        <details class="mt-4 rounded-lg border border-gray-200" data-testid="all-missions">
          <summary class="cursor-pointer select-none px-3 py-2.5 min-h-11 text-sm font-semibold text-gray-900">All 30 missions and their best decks</summary>
          <div class="border-t border-gray-100 px-3 py-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div v-for="b in EXPERT_BATTLES" :key="b.id">
              <h3 class="text-sm font-semibold text-gray-900">{{ b.boss }}</h3>
              <ul class="mt-1 space-y-0.5">
                <li v-for="k in TASK_KINDS" :key="k">
                  <button
                    type="button"
                    class="w-full min-h-11 rounded-md px-1.5 py-1 text-left text-sm hover:bg-gray-50"
                    @click="openMission(taskId(b.id, k))"
                  >
                    <span class="font-medium text-gray-900">{{ taskLabel(b, k) }}:</span>
                    <span class="text-blue-700 underline decoration-blue-300 underline-offset-2">{{ deckName(bestPick(b.id, k).deck) }}</span>
                    <span class="text-gray-600 tabular-nums"> · {{ bestPick(b.id, k).rate }}%</span>
                  </button>
                </li>
              </ul>
            </div>
          </div>
          <p class="px-3 pb-3 text-xs text-gray-500">No points: how often the deck wins 3–0. Other tasks: how often it wins.</p>
        </details>
      </section>

      <!-- F. Battles -->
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
                  <p class="mt-1 text-sm text-gray-800">Best deck per task:</p>
                  <ul class="mt-0.5 text-sm">
                    <li v-for="k in TASK_KINDS" :key="k">
                      {{ taskLabel(b, k) }}:
                      <button
                        type="button"
                        class="min-h-11 text-left text-blue-600 underline hover:text-blue-800"
                        :aria-label="`Show the best deck for ${b.boss}: ${TASK_SHORT[k]} (${deckName(bestPick(b.id, k).deck)})`"
                        @click="openMission(taskId(b.id, k))"
                      >{{ deckName(bestPick(b.id, k).deck) }}</button>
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

      <!-- G. Rules -->
      <section class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" aria-labelledby="rules-title">
        <h2 id="rules-title" class="text-base font-semibold">Rules and gotchas</h2>
        <ul class="mt-2 list-disc pl-5 space-y-1.5">
          <li>
            <strong>12+ Silver Ocean cards counts the exact printing.</strong> An older printing of a reprinted card (Bellossom,
            Volcarona, Togekiss or Polteageist from A1, A2 or B2) doesn’t count: put the Legend of the Silver Ocean (C2) printing
            in your deck. C2 Trainers (Canari, Giant Bomb, Grimsley, Young Expeditioner, Silver Feather) do count. Sunken Temple,
            the C2 Stadium, counts too, but leave it out when you also go for No Stadium.
          </li>
          <li>
            <strong>Type only looks at Pokémon.</strong> Trainer cards and Fossil Item cards don’t break “only X type”. Our
            type-only decks use single-type Pokémon only, so no dual-type edge cases.
          </li>
          <li>
            <strong>Free Silver Ocean rental decks{{ rentalsLive ? '' : ' (ended)' }}:</strong>
            {{ C2_RENTALS.map(r => r.deck.replace(/ Deck$/, '')).join(', ') }}, Dec 16, 2026 – Jan 27, 2027 (ends Jan 28, 00:59 UTC /
            Jan 27, 7:59 PM ET), unlimited uses in solo Step-Up Battles. Pick <strong>Rental Decks</strong> on the deck picker screen,
            and check the mission list in game to see which tasks a rental deck’s list meets.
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
        (2026 schedule and C2 card data) and the official Pokémon Support FAQ. Mission decks are our picks from simulator tests
        (some adapted from tournament lists). Costs use this site’s pull rates and pack points. Not affiliated with The Pokémon Company.
      </p>
    </main>

    <SiteFooter />
  </div>
</template>
