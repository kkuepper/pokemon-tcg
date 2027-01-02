import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import OddsHome from './OddsHome.vue'
import { HOME_LINKS, PACK_RATES } from '../utils/oddsData'
import { INITIAL_NOW_KEY } from '../utils/initialCard'

const hooks = vi.hoisted(() => [] as (() => void)[])
// Vitest compiles the Vue templates for SSR. Capture mounted callbacks so the
// same component instance can be rendered before and after the browser mounts it.
vi.mock('vue', async (importOriginal) => {
  const vue = await importOriginal<typeof import('vue')>()
  return { ...vue, onMounted: (fn: () => void) => { hooks.push(fn) } }
})

afterEach(() => {
  hooks.length = 0
  vi.useRealTimers()
})

const banner = 'C2 &amp; C1 Limited Battles — Top Simulated Decks &amp; QR Codes'

async function renderBoth() {
  const home = OddsHome as any
  let state: Record<string, any> | undefined
  const Home = {
    ...home,
    setup(props: any, ctx: any) {
      state = home.setup(props, ctx)
      return state
    },
  }
  const props = { rates: PACK_RATES, links: HOME_LINKS }
  const make = (render: () => any) => {
    const app = createSSRApp({ render })
    app.use(createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:path(.*)*', component: { render: () => null } }],
    }))
    app.provide(INITIAL_NOW_KEY, Date.parse('2027-01-02T12:00:00Z'))
    return app
  }
  const initial = await renderToString(make(() => h(Home, props)))
  const Mounted = {
    ...home,
    setup() {
      for (const fn of hooks) fn()
      return state
    },
  }
  const after = await renderToString(make(() => h(Mounted, props)))
  return { initial, after }
}

describe('OddsHome Limited Battles banner', () => {
  it.each([
    ['2027-01-02T12:00:00Z', true],
    ['2027-01-15T05:59:00Z', true],
    ['2027-01-15T05:59:59.999Z', true],
    ['2027-01-15T06:00:00Z', false],
    ['2027-01-20T00:00:00Z', false],
  ])('uses the visitor clock on mount at %s', async (time, visible) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(time))
    const { initial, after } = await renderBoth()
    // Prerendered HTML reflects the build time.
    expect(initial).toContain(banner)
    expect(after.includes(banner)).toBe(visible)
  })
})
