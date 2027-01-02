import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { applyMeta, escapeHtml, injectBody, loadRenderer, prerender, readDeckPages, renderBodies, routesFor, takeBuildTime } from './prerender.js'
import * as seo from './seoMeta.js'
import * as app from '../src/utils/pageMeta.ts'
import { RARITY_LABELS } from '../src/types/card.ts'
import { prerenderedCardScript, prerenderedDeckScript } from '../src/utils/initialCard.ts'
import { deckPageMeta } from '../src/utils/deckPageMeta.ts'

const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <title>Old title</title>
    <meta name="description" content="Old description" />
    <link rel="canonical" href="https://kkuepper.github.io/pokemon-tcg/" />
    <meta property="og:title" content="Old title" />
    <meta property="og:description" content="Old description" />
    <meta property="og:url" content="https://kkuepper.github.io/pokemon-tcg/" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="Old title" />
    <meta name="twitter:description" content="Old description" />
    <!-- Structured data -->
    <script type="application/ld+json">
    { "@context": "https://schema.org", "@type": "WebApplication", "name": "Home" }
    </script>
    <script type="module" src="/pokemon-tcg/assets/index-abc.js"></script>
    <meta name="build-time" content="1764000000000">
  </head>
  <body><div id="app"></div></body>
</html>
`

const CARDS = [
  { id: 'A1-025', name: 'Charizard ex', set: 'A1', setName: 'Genetic Apex', pack: 'Charizard', rarity: 'RR', perPackRate: 0.00333 },
  // Same card listed again for another pack — only the first entry is used.
  { id: 'A1-025', name: 'Charizard ex', set: 'A1', setName: 'Genetic Apex', pack: 'Mewtwo', rarity: 'RR', perPackRate: 0.5 },
  { id: 'A1-276', name: 'Farfetch’d & "Friends"', set: 'A1', setName: 'Genetic Apex', pack: 'Pikachu', rarity: 'C', perPackRate: 0.0587 },
  { id: 'C1-100', name: 'Mission Mew', set: 'C1', setName: 'Dual Fusion', pack: '', rarity: 'C', perPackRate: 0, obtainable: 'mission' },
  // Alt arts: same name, set and pull rate as each other — only id/rarity differ.
  { id: 'A1-253', name: 'Pikachu ex', set: 'A1', setName: 'Genetic Apex', pack: 'Pikachu', rarity: 'SR', perPackRate: 0.0005 },
  { id: 'A1-259', name: 'Pikachu ex', set: 'A1', setName: 'Genetic Apex', pack: 'Pikachu', rarity: 'SAR', perPackRate: 0.0005 },
  { id: 'A1-281', name: 'Pikachu ex', set: 'A1', setName: 'Genetic Apex', pack: 'Pikachu', rarity: 'SAR', perPackRate: 0.0005 },
  { id: 'C1-101', name: 'Mission Mew', set: 'C1', setName: 'Dual Fusion', pack: '', rarity: 'AR', perPackRate: 0, obtainable: 'mission' },
]

/** A real deck page from the committed snapshot (the most-played archetype). */
const DECK_INDEX = JSON.parse(readFileSync(new URL('../public/deck-pages/index.json', import.meta.url), 'utf8'))
const DECK_PAGE = JSON.parse(
  readFileSync(new URL(`../public/deck-pages/${[...DECK_INDEX.decks].sort((a, b) => b.games - a.games)[0].slug}.json`, import.meta.url), 'utf8'),
)

/** The self-hosted art prerender checks for before writing og:image (dist/images/cards/<set>/<n>.webp). */
function writeCardImages(dist, cards) {
  for (const card of cards) {
    const [set, num] = card.id.split('-')
    mkdirSync(join(dist, 'images', 'cards', set), { recursive: true })
    writeFileSync(join(dist, 'images', 'cards', set, `${parseInt(num, 10)}.webp`), '')
  }
}

function byIdFirst(cards, id) {
  return cards.find((c) => c.id === id)
}

function tag(html, re) {
  const m = html.match(re)
  return m ? m[1] : null
}

function headOf(html) {
  return {
    title: tag(html, /<title>([^<]*)<\/title>/),
    description: tag(html, /<meta name="description" content="([^"]*)"/),
    canonical: tag(html, /<link rel="canonical" href="([^"]*)"/),
    ogTitle: tag(html, /<meta property="og:title" content="([^"]*)"/),
    ogDescription: tag(html, /<meta property="og:description" content="([^"]*)"/),
    ogUrl: tag(html, /<meta property="og:url" content="([^"]*)"/),
    ogType: tag(html, /<meta property="og:type" content="([^"]*)"/),
    ogImage: tag(html, /<meta property="og:image" content="([^"]*)"/),
    twitterCard: tag(html, /<meta name="twitter:card" content="([^"]*)"/),
    twitterTitle: tag(html, /<meta name="twitter:title" content="([^"]*)"/),
    twitterDescription: tag(html, /<meta name="twitter:description" content="([^"]*)"/),
    twitterImage: tag(html, /<meta name="twitter:image" content="([^"]*)"/),
    jsonLd: /<script type="application\/ld\+json">/.test(html),
  }
}

describe('prerender', () => {
  let dist
  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'prerender-'))
    writeFileSync(join(dist, 'index.html'), TEMPLATE)
    writeCardImages(dist, CARDS)
  })
  afterEach(() => rmSync(dist, { recursive: true, force: true }))

  it('rewrites the home page with the pack-odds keywords', () => {
    prerender({ distDir: dist, cards: CARDS })
    const head = headOf(readFileSync(join(dist, 'index.html'), 'utf8'))
    expect(head.title).toBe(escapeHtml(seo.HOME_META.title))
    expect(head.canonical).toBe('https://kkuepper.github.io/pokemon-tcg/')
    expect(head.ogUrl).toBe(head.canonical)
    expect(head.ogType).toBe('website')
    expect(head.ogImage).toBeNull()
    expect(head.twitterImage).toBeNull()
    expect(head.twitterCard).toBe('summary')
    expect(head.twitterTitle).toBe(head.title)
    expect(head.twitterDescription).toBe(head.description)
    expect(head.jsonLd).toBe(true)
    expect(head.title.toLowerCase()).toContain('pack odds')
    expect(head.title.toLowerCase()).toContain('pull rates')
    expect(head.title.toLowerCase()).toContain('god pack odds')
    for (const text of [head.description, head.ogDescription]) {
      expect(text.toLowerCase()).toContain('pull rates')
      expect(text.toLowerCase()).toContain('god pack')
    }
  })

  it('writes each deck page under /meta-decks/<slug> with its own title, description, canonical and inlined data', () => {
    const page = DECK_PAGE
    const meta = deckPageMeta(page)
    const path = meta.path
    const bodies = new Map([[path, { app: '<main><h1>Deck</h1></main>', script: prerenderedDeckScript(page) }]])
    const written = prerender({ distDir: dist, cards: CARDS, bodies, deckRoutes: [meta] })
    expect(written).toContain(`meta-decks/${page.slug}/index.html`)
    for (const file of [join(dist, 'meta-decks', page.slug, 'index.html'), join(dist, 'meta-decks', `${page.slug}.html`)]) {
      const html = readFileSync(file, 'utf8')
      const head = headOf(html)
      expect(head.title).toBe(escapeHtml(meta.title))
      expect(meta.title.length).toBeLessThanOrEqual(65)
      expect(meta.title).toContain(page.name)
      expect(head.canonical).toBe(`https://kkuepper.github.io/pokemon-tcg/meta-decks/${page.slug}`)
      expect(head.description).toBe(escapeHtml(meta.description))
      expect(meta.description.length).toBeLessThanOrEqual(160)
      expect(head.jsonLd).toBe(false)
      expect(html).toContain('<div id="app"><main><h1>Deck</h1></main></div><script>window.__PRERENDERED_DECK__=')
    }
  })

  it('every committed deck page has a unique title and description that fit', () => {
    const pages = readDeckPages([new URL('../public/deck-pages', import.meta.url).pathname])
    expect(pages.length).toBeGreaterThan(10)
    const metas = pages.map(deckPageMeta)
    expect(new Set(metas.map((m) => m.title)).size).toBe(pages.length)
    expect(new Set(metas.map((m) => m.description)).size).toBe(pages.length)
    expect(new Set(metas.map((m) => m.path)).size).toBe(pages.length)
    for (const m of metas) {
      expect(m.description.length, m.description).toBeLessThanOrEqual(160)
      expect(m.path).toMatch(/^\/meta-decks\/[a-z0-9-]+$/)
    }
  })

  it('home and meta-decks titles fit the search result, descriptions are 140-160 chars', () => {
    for (const page of [seo.HOME_META, ...seo.STATIC_PAGES]) {
      expect(page.title.length, page.title).toBeLessThanOrEqual(65)
    }
    expect(seo.HOME_META.description.length).toBeGreaterThanOrEqual(140)
    expect(seo.HOME_META.description.length).toBeLessThanOrEqual(160)
    const meta = seo.STATIC_PAGES.find((p) => p.path === '/meta-decks')
    // The full working title ("… (Free Cards Included)", 75 chars) is over the 65 limit.
    expect(meta.title).toBe('Pokémon TCG Pocket Meta Decks: Best Decks & F2P Cost')
    expect(meta.title.length).toBeLessThanOrEqual(65)
    // Marketing copy: current meta first, F2P cost second. 156 chars; only the cap is checked.
    expect(meta.description.length).toBeLessThanOrEqual(160)
    for (const words of ['meta', 'play share', 'win rate', 'limitless', 'cost']) {
      expect(meta.description.toLowerCase()).toContain(words)
    }
  })

  it('routesFor replaces a static page meta by path (the computed /meta-decks description)', () => {
    const meta = { ...seo.STATIC_PAGES.find((p) => p.path === '/meta-decks'), description: 'Computed.' }
    const routes = routesFor([], { '/meta-decks': meta })
    expect(routes.find((r) => r.path === '/meta-decks').description).toBe('Computed.')
    expect(routes).toHaveLength(1 + seo.STATIC_PAGES.length)
  })

  it('home description facts come from the data: every set has a 0.05% god pack', () => {
    const rates = JSON.parse(readFileSync(new URL('../src/data/packRates.json', import.meta.url), 'utf8'))
    const godPack = new Set(rates.sets.map((s) => s.packTypes.find((p) => p.name === 'Rare Pack')?.appearanceRate))
    expect([...godPack]).toEqual([0.05])
    expect(seo.HOME_META.description).toContain('0.05% god pack')
    // Search queries ask for "god pack odds" of the current set: name the newest set.
    expect(seo.HOME_META.title).toContain('Pull Rates')
    expect(seo.HOME_META.title).toContain('God Pack Odds')
    expect(seo.HOME_META.description).toContain(rates.sets[0].name)
    // slot 4 and 5 exist in every non-Deluxe set
    expect(rates.sets.filter((s) => s.packTypes[0].cards === 5).every((s) => s.packTypes[0].slots.length === 5)).toBe(true)
  })

  it('writes one file per static page with its own tags', () => {
    prerender({ distDir: dist, cards: CARDS })
    for (const page of seo.STATIC_PAGES) {
      const name = page.path.slice(1)
      const file = join(dist, name, 'index.html')
      expect(existsSync(file)).toBe(true)
      expect(readFileSync(join(dist, `${name}.html`), 'utf8')).toBe(readFileSync(file, 'utf8'))
      const head = headOf(readFileSync(file, 'utf8'))
      expect(head).toEqual({
        title: escapeHtml(page.title),
        description: escapeHtml(page.description),
        canonical: `https://kkuepper.github.io/pokemon-tcg${page.path}`,
        ogTitle: escapeHtml(page.title),
        ogDescription: escapeHtml(page.description),
        ogUrl: `https://kkuepper.github.io/pokemon-tcg${page.path}`,
        ogType: 'website',
        ogImage: null,
        twitterCard: 'summary',
        twitterTitle: escapeHtml(page.title),
        twitterDescription: escapeHtml(page.description),
        twitterImage: null,
        jsonLd: false,
      })
      expect(head.title).not.toBe(escapeHtml(seo.HOME_META.title))
    }
  })

  it('writes one file per unique card, using the first entry and escaping names', () => {
    const written = prerender({ distDir: dist, cards: CARDS })
    expect(written.filter((f) => f.startsWith('charizard-ex-a1-025'))).toHaveLength(1)

    const charizard = headOf(readFileSync(join(dist, 'charizard-ex-a1-025', 'index.html'), 'utf8'))
    expect(charizard.title).toBe('Charizard ex (A1-025) — Pack Odds')
    expect(charizard.description).toBe(
      'Pull rate for Charizard ex (A1-025, Double Rare) from Genetic Apex: 0.333% per pack. Find pack odds for every card in Pokémon TCG Pocket.',
    )
    expect(charizard.ogImage).toBe('https://kkuepper.github.io/pokemon-tcg/images/cards/A1/25.webp')
    expect(charizard.twitterImage).toBe(charizard.ogImage)
    expect(charizard.twitterCard).toBe('summary')
    expect(charizard.twitterTitle).toBe(charizard.title)
    expect(charizard.twitterDescription).toBe(charizard.description)
    expect(charizard.jsonLd).toBe(false)
    expect(charizard.canonical).toBe('https://kkuepper.github.io/pokemon-tcg/charizard-ex-a1-025')
    expect(charizard.ogUrl).toBe(charizard.canonical)
    expect(charizard.ogTitle).toBe(charizard.title)

    const farfetchd = readFileSync(join(dist, 'farfetch-d-friends-a1-276', 'index.html'), 'utf8')
    expect(headOf(farfetchd).title).toBe('Farfetch’d &amp; &quot;Friends&quot; (A1-276) — Pack Odds')

    const mission = headOf(readFileSync(join(dist, 'mission-mew-c1-100', 'index.html'), 'utf8'))
    expect(mission.title).toBe('Mission Mew (C1-100) — Mission reward')
    expect(mission.description).toBe(
      'Mission Mew (C1-100, Common) is a mission reward in Dual Fusion, not pulled from a booster pack.',
    )
    expect(mission.ogImage).toBe('https://kkuepper.github.io/pokemon-tcg/images/cards/C1/100.webp')
  })

  it('keeps writing both <route>/index.html and <route>.html', () => {
    prerender({ distDir: dist, cards: CARDS })
    for (const name of ['tracker', 'charizard-ex-a1-025', 'pikachu-ex-a1-259']) {
      expect(readFileSync(join(dist, `${name}.html`), 'utf8')).toBe(readFileSync(join(dist, name, 'index.html'), 'utf8'))
    }
  })

  it('gives alt arts of the same name and set distinct descriptions', () => {
    prerender({ distDir: dist, cards: CARDS })
    const descriptions = ['pikachu-ex-a1-253', 'pikachu-ex-a1-259', 'pikachu-ex-a1-281'].map(
      (name) => headOf(readFileSync(join(dist, name, 'index.html'), 'utf8')).description,
    )
    expect(new Set(descriptions).size).toBe(3)
    expect(descriptions[0]).toContain('(A1-253, Super Rare)')
    expect(descriptions[1]).toContain('(A1-259, Special Art Rare)')
  })

  it('writes a unique description and title for every page', () => {
    prerender({ distDir: dist, cards: CARDS })
    const files = routesFor(CARDS).map((r) => (r.path === '/' ? 'index.html' : join(r.path.slice(1), 'index.html')))
    const heads = files.map((f) => headOf(readFileSync(join(dist, f), 'utf8')))
    expect(new Set(heads.map((h) => h.description)).size).toBe(files.length)
    expect(new Set(heads.map((h) => h.title)).size).toBe(files.length)
  })

  it('omits og:image / twitter:image and warns when the card art is missing from dist', () => {
    rmSync(join(dist, 'images', 'cards', 'A1', '25.webp'))
    const warnings = []
    prerender({ distDir: dist, cards: CARDS, redirects: [], warn: (m) => warnings.push(m) })
    const charizard = headOf(readFileSync(join(dist, 'charizard-ex-a1-025', 'index.html'), 'utf8'))
    expect(charizard.ogImage).toBeNull()
    expect(charizard.twitterImage).toBeNull()
    expect(charizard.title).toBe('Charizard ex (A1-025) — Pack Odds')
    expect(readFileSync(join(dist, 'charizard-ex-a1-025.html'), 'utf8')).not.toContain('og:image')
    // other cards keep theirs
    expect(headOf(readFileSync(join(dist, 'pikachu-ex-a1-253', 'index.html'), 'utf8')).ogImage).toBe(
      'https://kkuepper.github.io/pokemon-tcg/images/cards/A1/253.webp',
    )
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/^⚠ 1 page\(s\) without og:image.*\/charizard-ex-a1-025$/)
  })

  it('removes a stale og:image when the page has none', () => {
    const cardHtml = applyMeta(TEMPLATE, seo.cardMeta(CARDS[0]))
    expect(headOf(cardHtml).ogImage).not.toBeNull()
    const home = headOf(applyMeta(cardHtml, seo.HOME_META))
    expect(home.ogImage).toBeNull()
    expect(home.twitterImage).toBeNull()
    expect(applyMeta(cardHtml, seo.cardMeta(CARDS[0]))).toBe(cardHtml)
  })

  it('keeps the rest of the template (scripts, body) intact', () => {
    prerender({ distDir: dist, cards: CARDS })
    const html = readFileSync(join(dist, 'privacy', 'index.html'), 'utf8')
    expect(html).toContain('<script type="module" src="/pokemon-tcg/assets/index-abc.js"></script>')
    expect(html).toContain('<div id="app"></div>')
  })

  it('preloads meta-decks-summary.json on /meta-decks only, with the client\'s ?v= and base path', () => {
    const warnings = []
    prerender({ distDir: dist, cards: CARDS, redirects: [], warn: (m) => warnings.push(m) })
    const preload = '<link rel="preload" as="fetch" crossorigin href="/pokemon-tcg/meta-decks-summary.json?v=1764000000000" />'
    for (const file of ['meta-decks/index.html', 'meta-decks.html']) {
      const html = readFileSync(join(dist, file), 'utf8')
      expect(html.split(preload)).toHaveLength(2)
      expect(html).toMatch(new RegExp(`${preload.replace(/[.?]/g, '\\$&')}\n  </head>`))
    }
    for (const file of ['index.html', 'tracker/index.html', 'privacy/index.html', 'charizard-ex-a1-025/index.html']) {
      const html = readFileSync(join(dist, file), 'utf8')
      expect(html, file).not.toContain('rel="preload"')
      expect(html, file).not.toContain('build-time')
    }
    expect(readFileSync(join(dist, 'meta-decks', 'index.html'), 'utf8')).not.toContain('build-time')
    expect(warnings).toEqual([])
  })

  it('skips the preload with a warning when the build time is missing', () => {
    writeFileSync(join(dist, 'index.html'), takeBuildTime(TEMPLATE).html)
    const warnings = []
    prerender({ distDir: dist, cards: CARDS, redirects: [], warn: (m) => warnings.push(m) })
    expect(readFileSync(join(dist, 'meta-decks', 'index.html'), 'utf8')).not.toContain('rel="preload"')
    expect(warnings).toEqual([expect.stringContaining('build-time')])
  })

  it('fails loudly when the template is missing a tag', () => {
    const broken = TEMPLATE.replace(/<link rel="canonical"[^>]*>/, '')
    expect(() => applyMeta(broken, seo.HOME_META)).toThrow(/canonical/)
    const noTwitter = TEMPLATE.replace(/<meta name="twitter:title"[^>]*>/, '')
    expect(() => applyMeta(noTwitter, seo.HOME_META)).toThrow(/twitter:title/)
  })
})

describe('build-time and client-side meta agree', () => {
  it('uses the same text for every static route', () => {
    expect(app.SITE_URL).toBe(seo.SITE_URL)
    expect(app.HOME_META).toEqual(seo.HOME_META)
    const appPages = [app.META_DECKS_META, app.TRACKER_META, app.STEP_UP_MISSIONS_META, app.LIMITED_BATTLES_META, app.PRIVACY_META]
    expect(appPages).toEqual(seo.STATIC_PAGES)
  })

  it('uses the same text for card pages', () => {
    expect(seo.RARITY_LABELS).toEqual(RARITY_LABELS)
    for (const card of CARDS) expect(app.cardMeta(card)).toEqual(seo.cardMeta(card))
  })

  it('favicon uses the base path and exists', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    expect(html).toContain('<link rel="icon" type="image/svg+xml" href="%BASE_URL%pokeball.svg" />')
    expect(existsSync(new URL('../public/pokeball.svg', import.meta.url))).toBe(true)
  })

  it('home page index.html source matches the home meta', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    const head = headOf(html)
    expect(head.title).toBe(escapeHtml(seo.HOME_META.title))
    expect(head.description).toBe(escapeHtml(seo.HOME_META.description))
    expect(head.twitterTitle).toBe(head.title)
    expect(head.twitterDescription).toBe(head.description)
    expect(head.twitterCard).toBe('summary')
  })
})

describe('real cards.json', () => {
  const cards = JSON.parse(readFileSync(new URL('../public/cards.json', import.meta.url), 'utf8'))
  const pages = routesFor(cards)

  it('has a unique description for every page, alt arts included', () => {
    const counts = new Map()
    for (const p of pages) counts.set(p.description, (counts.get(p.description) ?? 0) + 1)
    const duplicates = [...counts].filter(([, n]) => n > 1).map(([d]) => d)
    expect(duplicates).toEqual([])
    expect(seo.uniqueCards(cards).length).toBeGreaterThan(1000)
  })

  it('uses the self-hosted card art as og:image / twitter:image for every card page', () => {
    // Files aren't checked here: public/images/cards is downloaded by the
    // prebuild, which runs after npm test in CI. prerender() checks dist
    // instead and drops og:image for a missing file (tested above).
    for (const card of seo.uniqueCards(cards)) {
      const [set, num] = card.id.split('-')
      const expected = `https://kkuepper.github.io/pokemon-tcg/images/cards/${set}/${parseInt(num, 10)}.webp`
      expect(seo.cardMeta(card).image).toBe(expected)
    }
    const html = applyMeta(TEMPLATE, seo.cardMeta(byIdFirst(cards, 'A1-035')))
    expect(headOf(html).ogImage).toBe('https://kkuepper.github.io/pokemon-tcg/images/cards/A1/35.webp')
    expect(headOf(html).twitterImage).toBe(headOf(html).ogImage)
  })

  it('names the rarity of every card in its description', () => {
    for (const card of seo.uniqueCards(cards)) {
      expect(seo.cardMeta(card).description).toContain(`(${card.id}, ${RARITY_LABELS[card.rarity]})`)
    }
  })
})

describe('prerendered body HTML', () => {
  let dist
  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'prerender-body-'))
    writeFileSync(join(dist, 'index.html'), TEMPLATE)
    writeCardImages(dist, CARDS)
  })
  afterEach(() => rmSync(dist, { recursive: true, force: true }))

  it('injectBody fills the empty #app root once and adds the script after it', () => {
    const html = injectBody(TEMPLATE, { app: '<h1>Hi</h1>', script: '<script>x=1</script>' })
    expect(html).toContain('<div id="app"><h1>Hi</h1></div><script>x=1</script>')
    expect(() => injectBody(html, { app: 'again' })).toThrow(/id="app"/)
  })

  it('renderBodies renders home and every unique card, with the card script on card pages', async () => {
    const calls = []
    const bodies = await renderBodies(CARDS, {
      render: async (path, card) => { calls.push([path, card?.id ?? null]); return `<p>${path}</p>` },
      cardScript: (card) => `<script>${card.id}</script>`,
    })
    expect(calls[0]).toEqual(['/', null])
    expect(calls).toContainEqual(['/charizard-ex-a1-025', 'A1-025'])
    expect(calls.filter(([p]) => p === '/charizard-ex-a1-025')).toHaveLength(1)
    expect(bodies.get('/')).toEqual({ app: '<p>/</p>' })
    // first cards.json entry per id, the one App.vue resolves
    expect(bodies.get('/charizard-ex-a1-025').script).toBe('<script>A1-025</script>')
    // home + /tracker + /step-up-missions + /limited-battles + cards; /meta-decks only with a deck list; privacy never
    expect(bodies.size).toBe(routesFor(CARDS).length - seo.STATIC_PAGES.length + 3)
    expect(bodies.get('/tracker')).toEqual({ app: '<p>/tracker</p>' })
    expect(bodies.get('/step-up-missions')).toEqual({ app: '<p>/step-up-missions</p>' })
    expect(bodies.get('/limited-battles')).toEqual({ app: '<p>/limited-battles</p>' })
    expect(bodies.has('/meta-decks')).toBe(false)
    expect(bodies.has('/privacy')).toBe(false)
  })

  it('renderBodies renders /meta-decks from the deck list without inlining it', async () => {
    const metaDecks = { decks: [{ id: 'x', name: 'X ex', highlightCards: [] }] }
    const calls = []
    const bodies = await renderBodies(CARDS, {
      render: async (path, card, opts) => { calls.push([path, opts?.metaDecks ?? null]); return 'html' },
      cardScript: () => '',
      metaDecks,
    })
    expect(calls).toContainEqual(['/meta-decks', metaDecks])
    expect(bodies.get('/meta-decks')).toEqual({ app: 'html' })
  })

  it('prerender writes bodies into home, tracker and card pages and leaves privacy empty', async () => {
    const bodies = await renderBodies(CARDS, {
      render: async (path) => `<main data-path="${path}"></main>`,
      cardScript: prerenderedCardScript,
    })
    prerender({ distDir: dist, cards: CARDS, bodies })
    const home = readFileSync(join(dist, 'index.html'), 'utf8')
    expect(home).toContain('<div id="app"><main data-path="/"></main></div>')
    expect(home).not.toContain('__PRERENDERED_CARD__')
    expect(headOf(home).jsonLd).toBe(true)
    const card = readFileSync(join(dist, 'charizard-ex-a1-025', 'index.html'), 'utf8')
    expect(card).toContain('<div id="app"><main data-path="/charizard-ex-a1-025"></main></div><script>window.__PRERENDERED_CARD__=')
    expect(card).toContain('"perPackRate":0.00333')
    expect(headOf(card).jsonLd).toBe(false)
    expect(readFileSync(join(dist, 'charizard-ex-a1-025.html'), 'utf8')).toBe(card)
    expect(readFileSync(join(dist, 'tracker', 'index.html'), 'utf8')).toContain('<div id="app"><main data-path="/tracker"></main></div>')
    expect(readFileSync(join(dist, 'privacy', 'index.html'), 'utf8')).toContain('<div id="app"></div>')
  })
})

// Same Vite SSR pipeline as the build (base path /pokemon-tcg/, production templates).
describe('entry-server render (real components)', { timeout: 30000 }, () => {
  let renderer
  const render = (...args) => renderer.render(...args)
  beforeAll(async () => {
    renderer = await loadRenderer(new URL('..', import.meta.url).pathname)
  }, 30000)
  afterAll(() => renderer?.close())
  const cards = JSON.parse(readFileSync(new URL('../public/cards.json', import.meta.url), 'utf8'))
  const byId = (id) => seo.uniqueCards(cards).find((c) => c.id === id)
  const text = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const h1s = (html) => [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1].trim())

  it('home: one H1, intro, default-set table with upstream numbers, crawlable card links', async () => {
    const html = await render('/')
    expect(h1s(html)).toEqual(['Pokémon TCG Pocket Pull Rates &amp; God Pack Odds'])
    const t = text(html)
    expect(t).toContain('cards 1–3 are Commons and cards 4 and 5 are the rare slots')
    expect(t).toContain('1 in 2,000 packs (0.05%)')
    expect(t).toMatch(/Pull rates by rarity: \S/)
    expect(html).toContain('<caption')
    expect(t).toContain('Crown Rare')
    expect(t).toContain('0.04%')
    expect(html).toContain('href="/pokemon-tcg/charizard-a1-035"')
    expect(html).toContain('<details')
    const links = new Set([...html.matchAll(/href="\/pokemon-tcg\/([a-z0-9-]+-[a-z0-9]+-\d{3})"/g)].map((m) => m[1]))
    expect(links.size).toBeGreaterThanOrEqual(30)
    // Same ceiling as homeLinks.test.js. C2 adds one set of per-set links
    // (61 total); the popular block stays capped, so 62 still fits one set.
    expect(links.size).toBeLessThanOrEqual(62)
    // the hint that only showed on desktop is gone
    expect(html).not.toContain('Select a card to see its odds')
  })

  it('card page: H1 card name, set/pack, rarity, per-pack odds, slot breakdown, image, link home', async () => {
    const card = byId('A1-035')
    const html = await render('/charizard-a1-035', card)
    expect(h1s(html)).toEqual(['Charizard'])
    const t = text(html)
    expect(t).toContain('Genetic Apex · Charizard pack')
    expect(t).toContain('Rare')
    expect(t).toContain('Per-Pack Probability')
    expect(t).toContain('Slot 4')
    expect(t).toContain('Slot 5')
    expect(t).toContain('1.780%') // formatPct(card.perPackRate)
    expect(html).toMatch(/<img src="\/pokemon-tcg\/images\/cards\/A1\/35\.webp" alt="Charizard"/)
    expect(html).toContain('href="/pokemon-tcg/"')
    expect(t).not.toContain('Attack Name') // placeholder art stays out of the static HTML
    expect(t).not.toContain('Pull rates by rarity:') // no home table on card pages
  })

  it('Deluxe card page lists its card positions instead of slot 4 / 5', async () => {
    const card = seo.uniqueCards(cards).find((c) => c.set === 'A4b' && c.rarity === 'AR')
    const html = await render(`/${seo.cardToSlug(card)}`, card)
    const t = text(html)
    expect(t).toContain('Card 3')
    expect(t).not.toContain('Slot 6')
    expect(t).not.toContain('via +1 bonus pack')
  })

  it('/limited-battles: one H1, active event banner, 8 legal decks, active nav tab, and ended state after Jan 15', async () => {
    const html = await render('/limited-battles', null, { now: Date.parse('2027-01-02T12:00:00Z') })
    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(html).toContain('Limited-time PvP event')
    expect(html).toContain('Ends Jan 15, 2027 at 05:59 UTC.')
    expect(html).not.toContain('Every Limited Battle win')
    expect(html).toContain('Piplup ex &amp; Lugia ex')
    expect(html).toContain('Whiscash &amp; Paldean Clodsire')
    expect(html).toContain('https://game8.co/games/Pokemon-TCG-Pocket/archives/651845')
    expect(html).toContain('63.5%')
    expect(html).toContain('58.1%')
    expect(html).toContain('Game8 Mega Mewtwo X ex &amp; Mimikyu (not listed) (90%)')
    expect(html).toContain('Mega Mewtwo X ex &amp; Mew ex (Red Card) (not listed) (78%)')
    expect(html).toContain('Mega Mewtwo X ex &amp; Mew ex (double Sunken Temple) (not listed) (49%)')
    expect(html).toContain('Rabbit Jumping (27%)')
    expect(html).toContain('All (8)')
    expect(html).toContain('50%+ tier (3)')
    expect(html).toContain('No-ex budget (1)')
    expect(html).not.toContain('Grimsley Bisharp &amp; Liepard')
    expect(html).toContain('Fuecoco ex &amp; Mega Delphox ex')
    expect(html).toContain('Mega Mewtwo X ex &amp; Mew ex')
    expect(html).toContain('Lycanroc ex &amp; Paldean Clodsire')
    expect(html).toMatch(/<a [^>]*href="\/pokemon-tcg\/limited-battles"[^>]*class="[^"]*bg-blue-600/)

    const endedHtml = await render('/limited-battles', null, { now: Date.parse('2027-01-16T00:00:00Z') })
    expect(endedHtml).toContain('Event ended')
    expect(endedHtml).toContain('This Limited Battles event ended')
    expect(endedHtml).not.toContain('Ends Jan 15, 2027 at 05:59 UTC.')

    const last = await render('/limited-battles', null, { now: Date.parse('2027-01-15T05:59:59.999Z') })
    expect(last).toContain('Limited-time PvP event')
    expect(last).toContain('Ends Jan 15, 2027 at 05:59 UTC.')
    const boundary = await render('/limited-battles', null, { now: Date.parse('2027-01-15T06:00:00Z') })
    expect(boundary).toContain('Event ended')
    expect(boundary).not.toContain('Ends Jan 15, 2027 at 05:59 UTC.')

    const endedHome = await render('/', null, { now: Date.parse('2027-01-15T06:00:00Z') })
    expect(endedHome).not.toContain('C2 &amp; C1 Limited Battles — Top Simulated Decks')
  })

  it('/step-up-missions: one H1, two paths, 30 unchecked tasks, starting steps, the mission lookup and all 30 answers', async () => {
    const html = await render('/step-up-missions')
    expect(h1s(html)).toEqual(['Step-Up Battle missions: Legend of the Silver Ocean'])
    const t = text(html)
    // Intro: two buttons that jump to the sections (plain anchors, so they work without JS).
    expect(html).toMatch(/<a href="#just-starting"[^>]*>Just starting\? Start here<\/a>/)
    expect(html).toMatch(/<a href="#stuck-on-a-mission"[^>]*>Stuck on a mission\?<\/a>/)
    expect(html).toContain('id="just-starting"')
    expect(html).toContain('id="stuck-on-a-mission"')
    for (const old of ['Can 1 deck beat all 30?', 'Most open tasks per deck', 'as few decks as possible', 'stack the most', 'Custom budget mission build', 'C2 Budget', '/meta-decks/']) {
      expect(html).not.toContain(old)
    }
    // The browser's first render: no saved progress, costs not worked out yet.
    expect(t).toContain('0 /30 done')
    expect(html.match(/type="checkbox"/g)).toHaveLength(30)
    expect(html).not.toMatch(/type="checkbox"[^>]*checked/)
    // Every open cell offers its mission's best deck.
    expect(html.match(/aria-label="Show the best deck for [^"]+"/g).length).toBeGreaterThanOrEqual(30)
    expect(html).toContain('aria-label="Show the best deck for Mega Delphox ex: No ex"')
    expect(t).toContain('Just starting? Start with step 1 below: Oricorio &amp; Heliolisk')
    expect(t).toContain('Working out the cost…')
    // Starting path: 7 steps in order, step 1 open, the rest collapsed.
    expect(t).toContain('Just starting: clear missions fast')
    const steps = [...html.matchAll(/id="start-step-(\d)"/g)].map((m) => m[1])
    expect(steps).toEqual(['1', '2', '3', '4', '5', '6', '7'])
    for (const name of ['Oricorio &amp; Heliolisk', 'Oricorio &amp; Eelektross', 'Mega Sableye ex &amp; Hoopa ex', 'Mega Sharpedo ex &amp; Chien-Pao ex', 'Mega Gardevoir ex &amp; Indeedee ex', 'Baxcalibur, Suicune ex &amp; Chien-Pao ex', 'C2 Whiscash &amp; Pidgeot']) {
      expect(t).toContain(name)
    }
    expect(t).toContain('Clears up to 10 missions')
    expect(t).toContain('Mega Starmie ex · No ex · 77%')
    expect(t).toContain('Alolan Raichu · No points (3–0) · 83%')
    expect(t).toContain('If the boss scored 0 points in your win, tick No points too.')
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1)
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(6)
    // Lookup: defaults to the first mission in grid order.
    expect(t).toContain('Best deck for Mega Delphox ex · Grass only')
    // Its mark-as-done button starts in the open state (no saved progress yet).
    expect(html).toMatch(/<button[^>]*data-testid="mark-mission"[^>]*>Mark as done<\/button>/)
    expect(t).not.toContain('marked this mission as done')
    expect(t).toContain('Wins 66% of simulated games.')
    expect(t).toContain('Usually clears in about 2 tries.')
    expect(t).toContain('Vespiquen ex &amp; Shuckle ex')
    expect(t).toContain('they are not exact odds in the game')
    expect(t).not.toContain('Losing doesn')
    // Two QRs: the open starting step and the lookup's deck.
    expect(html.match(/data-testid="deck-qr"/g)).toHaveLength(2)
    expect(t).toContain('Simulator-tested mission deck')
    // All 30 answers are in the HTML for crawlers and no-JS readers.
    expect(t).toContain('All 30 missions and their best decks')
    const all = html.slice(html.indexOf('data-testid="all-missions"'))
    expect(all.slice(0, all.indexOf('</details>')).match(/\d+%/g)).toHaveLength(30)
    expect(t).toContain('Mega Sharpedo ex &amp; Chien-Pao ex')
    expect(t).toContain('C2 Suicune ex, Piplup ex &amp; Lugia ex')
    expect(t).toContain('Best deck per task:')
    expect(t).toContain('Rules and gotchas')
    // Card odds links for non-promo cards; none for the Promo-A shop cards.
    expect(html).toContain('href="/pokemon-tcg/oricorio-a3-066"')
    expect(html).toContain('href="/pokemon-tcg/vespiquen-ex-b4-011"')
    expect(html).not.toContain('promo-a-007')
    expect(html).toMatch(/<a [^>]*href="\/pokemon-tcg\/step-up-missions"[^>]*class="[^"]*bg-blue-600/)
  })

  it('/tracker: one H1, intro, every set with its card count, and the loading state the browser starts in', async () => {
    const html = await render('/tracker')
    expect(h1s(html)).toEqual(['Pokémon TCG Pocket Collection Tracker'])
    const t = text(html)
    const summary = JSON.parse(readFileSync(new URL('../src/data/setSummary.json', import.meta.url), 'utf8'))
    expect(t).toContain(`all ${summary.length} Pokémon TCG Pocket booster sets`)
    for (const set of summary) {
      expect(html).toContain(`href="/pokemon-tcg/tracker#set-${set.code}"`)
      expect(t).toContain(`(${set.code}) · ${set.cards} cards`)
    }
    expect(t).toContain('Loading cards…')
    expect(html).toContain('href="/pokemon-tcg/"')
    expect(html).toMatch(/<a [^>]*href="\/pokemon-tcg\/tracker"[^>]*class="[^"]*bg-blue-600/)
  })

  it('/meta-decks: one H1, intro, decks ranked by strength with likely range and play share, each row linking to its deck page', async () => {
    const summary = JSON.parse(readFileSync(new URL('../public/meta-decks-summary.json', import.meta.url), 'utf8'))
    const html = await render('/meta-decks', null, { metaDecks: summary, now: Date.parse('2026-12-02T12:00:00Z') })
    expect(h1s(html)).toEqual(['Pokémon TCG Pocket meta decks'])
    expect(html).not.toContain('Pack Odds Calculator')
    const t = text(html)
    expect(t).toContain('Which decks win the most right now, from Limitless Play events: play share and lists from the last 7 days.')
    // Strength's own span, from the payload: the history it actually used.
    const weeks = Math.round(summary.strengthHistory.days / 7)
    expect(t).toContain(`decks, learned from the last ${weeks} weeks, with the luck`)
    expect(t).toContain(`over ${weeks} weeks`)
    expect(t).toContain(`refit the model ${summary.strengthRuns ?? 100} times on resampled tournaments`)
    for (const tab of ['Strongest', 'Most played', 'Cheapest to build']) expect(t).toContain(tab)
    expect(t).toContain('Strongest decks')
    expect(t).toContain('How strength works')
    expect(t).toContain('How we count packs and F2P cost')
    expect(t).toMatch(/\d+\.\d% of tournament decks · [\d,]+ games/)
    // No pack counts or F2P cost per deck without a tracked collection.
    expect(t).not.toMatch(/F2P: about/)
    expect(t).not.toMatch(/You (probably|might)/)
    expect(t).toMatch(/Strength \d+(\.\d)?% likely \d+–\d+%/)
    expect(t).toContain('raw win rate')
    // The list is about strength now: no free-card or rental lines.
    expect(t).not.toContain('Free now')
    expect(t).not.toContain('Try free')
    // No collection in the static page: the tracker prompt, not a missing-only cost.
    expect(t).toContain('Track your cards (more than 60) to see which decks you can already build.')
    expect(html).toContain('href="https://tcgpocketmeta.com/tier-list"')
    expect(html).toContain('href="https://pokebase.app/pokemon-tcg-pocket/decks"')
    expect(t).toContain(`${summary.tournamentCount} tournaments`)
    // Strongest first; every ranked row is a link to its deck page.
    const ranked = summary.decks.filter((d) => d.strengthRank).sort((a, b) => a.strengthRank - b.strengthRank)
    expect(ranked.length).toBeGreaterThan(5)
    expect(t.indexOf(ranked[0].name)).toBeLessThan(t.indexOf(ranked[1].name))
    expect(t.indexOf(ranked[1].name)).toBeLessThan(t.indexOf(ranked[ranked.length - 1].name))
    for (const d of ranked) expect(html).toContain(`href="/pokemon-tcg/meta-decks/${d.slug}"`)
    expect(t).toContain(`${(ranked[0].strength * 100).toFixed(1)}%`)
    expect(t).toMatch(/\d+ more decks with too few games to rate/)
    expect(t).not.toContain('Loading meta deck data')
    // UTC, en-US: the browser prints the same date
    expect(t).toMatch(/Updated [A-Z][a-z]{2} \d{1,2}, \d{4}/)
  })

  it('deck page: one H1, recommended list linked to card pages, QR SVG, matchups linked to deck pages, credits', async () => {
    const page = DECK_PAGE
    const html = await render(`/meta-decks/${page.slug}`, null, { deckPage: page, now: Date.parse('2026-12-03T12:00:00Z') })
    expect(h1s(html)).toEqual([`${escapeHtml(page.name)} deck`])
    const t = text(html)
    expect(t).toContain('Recommended list')
    // every card of the recommended list with a page is linked
    const linked = page.variants[0].list.map(([k]) => page.cards[k]).filter((c) => c.path)
    expect(linked.length).toBeGreaterThan(5)
    for (const c of linked) expect(html).toContain(`href="/pokemon-tcg${c.path}"`)
    expect(html).toMatch(/<img src="\/pokemon-tcg\/images\/cards\/[A-Za-z0-9]+\/\d+\.webp"/)
    // the QR is in the static HTML
    expect(page.variants[0].qr).toBeTruthy()
    expect(html).toContain('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 61 61"')
    expect(t).toContain('Build New &gt; Scan Code')
    expect(t).toContain('Save QR image')
    expect(html).toContain('href="https://github.com/KevinGutowski/tcgp-deck-qr"')
    expect(html).toContain('href="https://limitlesstcg.com/"')
    // matchups link to the opponents' pages
    const opp = page.matchups.rows[0]
    expect(html).toContain(`href="/pokemon-tcg/meta-decks/${opp.opponentSlug}"`)
    if (page.matchups.bestId) expect(t).toContain('Best')
    // variants are collapsed: their QR codes aren't rendered yet
    expect(html.match(/<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 61 61"/g)).toHaveLength(1)
    // no collection in the prerender
    expect(html).not.toContain('data-testid="deck-tracker"')
    // Dec 3: before Silver Ocean, the Dual Fusion rentals are live
    expect(t).toContain('Rental decks now')
    expect(t).toContain('Dual Fusion: Pikachu ex Deck')
  })

  it('deck page leads with the F2P cost of the recommended list (at the build date), live rentals and the QR', async () => {
    const page = DECK_PAGE
    const now = Date.parse('2026-12-20T12:00:00Z')
    const html = await render(`/meta-decks/${page.slug}`, null, { deckPage: page, now })
    const t = text(html)
    const { deckCost, formatF2pWeeks, liveFreeCards } = await import('../src/utils/deckCost.ts')
    const { FREE_CARDS, roundPacks } = await import('../src/utils/metaDecksMeta.ts')
    const cost = deckCost(page.buildList, page.costTable, { free: liveFreeCards(FREE_CARDS.freeCards, new Date(now)) })
    expect(cost.packs).toBeGreaterThan(0)
    expect(t).toContain(formatF2pWeeks(cost.packs))
    expect(t).toContain(`about ${roundPacks(cost.packs).toLocaleString('en-US')} packs`)
    expect(t).toContain('Legend of the Silver Ocean: Lugia ex Deck, Mega Delphox ex Deck, Grimsley Deck (until Jan 27)')
    expect(t).toContain('You don’t keep its cards, so rentals never lower the F2P cost.')
    expect(t).not.toContain('Dual Fusion: Pikachu ex Deck')
    expect(t).not.toContain('unlock')
    // order: cost, rentals, QR, then the recommended list; one QR
    const at = (s) => html.indexOf(s)
    expect(at('data-testid="deck-cost"')).toBeGreaterThan(-1)
    expect(at('data-testid="deck-cost"')).toBeLessThan(at('data-testid="deck-rentals"'))
    expect(at('data-testid="deck-rentals"')).toBeLessThan(at('data-testid="deck-qr"'))
    expect(at('data-testid="deck-qr"')).toBeLessThan(at('Recommended list'))
    expect(html.match(/data-testid="deck-qr"/g)).toHaveLength(1)

    // After the rentals end: no rental block at all
    const later = text(await render(`/meta-decks/${page.slug}`, null, { deckPage: page, now: Date.parse('2027-01-28T00:59:00Z') }))
    expect(later).not.toContain('Rental')
    expect(later).toContain('Cost to build')
  })

  it('deck page without a deck code says why, still leads with the cost', async () => {
    const page = { ...DECK_PAGE, variants: [{ ...DECK_PAGE.variants[0], qr: null, qrIssue: 'energy' }, ...DECK_PAGE.variants.slice(1)] }
    const html = await render(`/meta-decks/${page.slug}`, null, { deckPage: page, now: Date.parse('2026-12-20T12:00:00Z') })
    const t = text(html)
    expect(html).not.toContain('data-testid="deck-qr"')
    expect(t).toContain('No deck code for this list')
    expect(t).toContain('Cost to build')
  })

  it('deck page with an unknown slug: not-found message and a link back to /meta-decks', async () => {
    const html = await render('/meta-decks/not-a-deck', null, {})
    expect(h1s(html)).toEqual(['Deck not found'])
    expect(html).toContain('href="/pokemon-tcg/meta-decks"')
  })

  it('/meta-decks links each ranked deck to its page', async () => {
    const summary = JSON.parse(readFileSync(new URL('../public/meta-decks-summary.json', import.meta.url), 'utf8'))
    const html = await render('/meta-decks', null, { metaDecks: summary, now: Date.parse('2026-12-03T12:00:00Z') })
    for (const d of DECK_INDEX.decks) expect(html).toContain(`href="/pokemon-tcg/meta-decks/${d.slug}"`)
  })

  it('without the card (unknown slug) it renders the home view, still with a single H1', async () => {
    const html = await render('/charizard-a1-035', null)
    expect(h1s(html)).toHaveLength(1)
  })
})

// The F2P cost must not depend on how a page was reached. The build renders
// /meta-decks first (which primes the simulation cache from the summary's
// costCache) and then every deck page in the same module instance; a direct
// load in the browser starts from an empty cache. Both must show the same
// cost, and /meta-decks ("Cheapest to build") must rank by the cost a deck page
// shows when its recommended list is the deck's core list (same cards, often
// in another order).
describe('deck page cost: same on every load path', { timeout: 120000 }, () => {
  const root = new URL('..', import.meta.url).pathname
  const summary = JSON.parse(readFileSync(new URL('../public/meta-decks-summary.json', import.meta.url), 'utf8'))
  const pages = readDeckPages([join(root, 'public/deck-pages')])
  // The build's "now" is when it wrote the summary, so the primed entries are the ones used.
  const now = Date.parse(summary.costsAt)
  const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  /** The cost line under "Cost to build": "F2P: about 10 weeks · about 145 packs · estimated pull rates". */
  const deckPageCostLine = (html) => {
    const at = html.indexOf('data-testid="deck-cost"')
    expect(at).toBeGreaterThan(-1)
    const p = html.slice(at).match(/<p[^>]*>([\s\S]*?)<\/p>/)
    return plain(p[1])
  }
  const parts = (line) => ({ weeks: line.match(/F2P: [^·]+?(?= ·|$)/)?.[0].trim(), packs: line.match(/about [\d,]+ packs/)?.[0] ?? null })
  const sameCards = (a, b) => {
    const key = (l) => l.map(([k, n]) => `${k}x${n}`).sort().join(',')
    return key(a) === key(b)
  }

  let prerendered // Map<path, { app }> from the build's render order
  let direct // Map<slug, html> from a fresh module instance, deck page only
  beforeAll(async () => {
    expect(pages.length).toBeGreaterThan(5)
    const build = await loadRenderer(root)
    try {
      prerendered = await renderBodies([], { render: build.render, cardScript: build.cardScript, metaDecks: summary, now, deckPages: pages })
    } finally {
      await build.close()
    }
    const fresh = await loadRenderer(root)
    try {
      direct = new Map()
      for (const page of pages) direct.set(page.slug, await fresh.render(`/meta-decks/${page.slug}`, null, { deckPage: page, now }))
    } finally {
      await fresh.close()
    }
  }, 120000)

  it('static HTML (rendered after /meta-decks) equals a direct load (unprimed cache)', () => {
    for (const page of pages) {
      const built = deckPageCostLine(prerendered.get(`/meta-decks/${page.slug}`).app)
      expect({ slug: page.slug, line: deckPageCostLine(direct.get(page.slug)) }).toEqual({ slug: page.slug, line: built })
    }
  })

  it('the browser computes the same cost from scratch (fresh modules, nothing primed)', async () => {
    vi.resetModules()
    const { deckPageCost } = await import('../src/utils/deckPageLead.ts')
    const { FREE_CARDS } = await import('../src/utils/metaDecksMeta.ts')
    for (const page of pages) {
      const lead = deckPageCost(page, FREE_CARDS.freeCards, new Date(now))
      const built = parts(deckPageCostLine(prerendered.get(`/meta-decks/${page.slug}`).app))
      expect({ slug: page.slug, weeks: lead.weeks, packs: lead.packs }).toEqual({ slug: page.slug, ...built })
    }
  })

  // Same list and the same priced needs (simKey). Deck pages build their cost
  // table with every printing of a card (scripts/deckPages.js), /meta-decks
  // with the printings the lists use (coreList), so most same-list decks still
  // price different needs; those are a cost-table question, not a load-path one.
  it('/meta-decks ranks by the same cost the deck page shows when the core list is the recommended list', async () => {
    const { deckCost, formatF2pWeeks, liveFreeCards } = await import('../src/utils/deckCost.ts')
    const { FREE_CARDS, roundPacks } = await import('../src/utils/metaDecksMeta.ts')
    const free = liveFreeCards(FREE_CARDS.freeCards, new Date(now))
    const compared = []
    for (const page of pages) {
      const deck = summary.decks.find((d) => d.slug === page.slug)
      if (!deck?.buildList || !sameCards(deck.buildList, page.buildList)) continue
      const cost = deckCost(deck.buildList, summary.costTable, { free })
      if (cost.simKey !== deckCost(page.buildList, page.costTable, { free }).simKey) continue
      const ranked = { weeks: formatF2pWeeks(cost.packs), packs: `about ${roundPacks(cost.packs).toLocaleString('en-US')} packs` }
      const onPage = parts(deckPageCostLine(direct.get(page.slug)))
      expect({ slug: page.slug, ...ranked }).toEqual({ slug: page.slug, ...onPage })
      compared.push(page.slug)
    }
    // The deck the review found (same cards, other order; 145 vs 150 before canonical simulation).
    expect(compared).toContain('mega-mewtwo-x-ex-mega-diancie-ex')
  })
})

describe('sitemap', () => {
  it('lists home, /tracker, /meta-decks and every card page', () => {
    const xml = seo.buildSitemap(CARDS)
    for (const path of ['/', '/tracker', '/meta-decks', '/privacy', '/charizard-ex-a1-025', '/mission-mew-c1-100']) {
      expect(xml).toContain(`<loc>${seo.pageUrl(path)}</loc>`)
    }
    expect(xml.match(/<loc>/g)).toHaveLength(routesFor(CARDS).length)
    expect(xml).toMatch(/tracker<\/loc>\n    <changefreq>weekly<\/changefreq>\n    <priority>0\.8</)
    expect(xml).toMatch(/meta-decks<\/loc>\n    <changefreq>weekly<\/changefreq>\n    <priority>0\.8</)
  })

  it('lists one URL per deck page, after the static views and before the cards', () => {
    const xml = seo.buildSitemap(CARDS, { decks: [{ slug: 'entei-ex-charizard' }, { slug: 'suicune-ex-baxcalibur' }] })
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs).toContain('https://kkuepper.github.io/pokemon-tcg/meta-decks/entei-ex-charizard')
    expect(locs).toContain('https://kkuepper.github.io/pokemon-tcg/meta-decks/suicune-ex-baxcalibur')
    expect(locs.indexOf('https://kkuepper.github.io/pokemon-tcg/meta-decks/entei-ex-charizard')).toBeLessThan(
      locs.indexOf(seo.pageUrl('/charizard-ex-a1-025')),
    )
    expect(locs).toHaveLength(routesFor(CARDS).length + 2)
  })

  it('the committed public/sitemap.xml is up to date with cards.json and the deck pages', () => {
    const cards = JSON.parse(readFileSync(new URL('../public/cards.json', import.meta.url), 'utf8'))
    const xml = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
    const deckIndex = seo.readDeckIndex()
    expect(deckIndex.decks.length).toBeGreaterThan(0)
    expect(xml).toBe(seo.buildSitemap(cards, deckIndex))
    for (const d of deckIndex.decks) expect(xml).toContain(`<loc>${seo.pageUrl(`/meta-decks/${d.slug}`)}</loc>`)
    expect(xml).toContain('<loc>https://kkuepper.github.io/pokemon-tcg/tracker</loc>')
    expect(xml).toContain('<loc>https://kkuepper.github.io/pokemon-tcg/meta-decks</loc>')
    expect(xml).toContain('<loc>https://kkuepper.github.io/pokemon-tcg/step-up-missions</loc>')
    expect(xml).toContain('<loc>https://kkuepper.github.io/pokemon-tcg/limited-battles</loc>')
  })
})
