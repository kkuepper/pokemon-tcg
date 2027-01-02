// Post-build step: give every crawlable route its own static HTML file so
// GitHub Pages answers with HTTP 200 and page-specific <head> tags instead of
// the 404.html SPA redirect.
//
// Home, /tracker, /step-up-missions, /meta-decks and card pages also get real body HTML inside #app: main() renders the
// same Vue components the app uses (src/entry-server.ts through Vite's
// ssrLoadModule + vue/server-renderer), so text and numbers can't drift from
// what the app shows. Card pages inline their card as JSON so the client's
// first render already shows it (/meta-decks: main.ts fetches its list first); main.ts then mounts over the static HTML
// (a replace, not hydration) with an identical first frame. See main.ts.
//
//   dist/index.html             home page tags rewritten in place
//   dist/<route>/index.html     one per static view and per card (without the
//                               homepage WebApplication JSON-LD)
//   dist/<route>.html           same content; GitHub Pages serves this for the
//                               extensionless URL (/meta-decks) with a 200,
//                               where the directory alone would 301 to /meta-decks/
//   dist/meta-decks/<slug>/index.html + dist/meta-decks/<slug>.html
//                               one per archetype page (public/deck-pages),
//                               body rendered from its JSON, which is also
//                               inlined (window.__PRERENDERED_DECK__)
//   dist/<old-slug>.html,       redirect page for each renamed card URL in
//   dist/<old-slug>/index.html  scripts/slugRedirects.js, plus renames found
//                               by scripts/retiredPages.js (not in the sitemap)
//   dist/meta-decks/<retired>/index.html + dist/meta-decks/<retired>.html
//                               redirect page for each retired deck slug
//                               (scripts/retiredPages.js; not in the sitemap)
//   dist/deck-pages/retired.json  retired URLs, read back by the next build
//   dist/deck-pages/index.json  rewritten with each deck's pokemon and strength
//                               (for the 404 page's deck matcher)
//
// Unknown routes still fall through to dist/404.html (copied from public/),
// into which main() inlines the deck matcher (src/utils/deckMatch.js) so an
// unknown /meta-decks/<slug> goes to the closest live deck page.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { cardMeta, deckPagePath, HOME_META, pageUrl, SITE_URL, STATIC_PAGES, uniqueCards } from './seoMeta.js'
import { redirectHtml, redirectsFor, SLUG_REDIRECTS } from './slugRedirects.js'
import { deckMatchFields, deckRedirectHtml, enrichDeckIndex, fetchPublishedState, inlineDeckMatch, planRetiredPages, readRetiredStateFile, RETIRED_STATE_FILE, skipLiveFetch } from './retiredPages.js'
import { RESERVED_DECK_SLUGS } from './metaSnapshot.js'

export function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function replaceOnce(html, pattern, replacement, label) {
  const matches = html.match(new RegExp(pattern.source, 'g')) ?? []
  if (matches.length !== 1) {
    throw new Error(`prerender: expected exactly one ${label} in index.html, found ${matches.length}`)
  }
  return html.replace(pattern, () => replacement)
}

const IMAGE_TAG = /[ \t]*<meta\s+(?:property="og:image"|name="twitter:image")\s+content="[^"]*"\s*\/?>\r?\n?/g
const STRUCTURED_DATA = /[ \t]*(?:<!--\s*Structured data\s*-->\s*)?<script\s+type="application\/ld\+json">[\s\S]*?<\/script>\r?\n?/g

/**
 * Rewrite title, description, canonical, Open Graph and Twitter tags of the
 * built index.html. og:image / twitter:image are inserted after
 * twitter:description when the page has an image and removed otherwise.
 */
export function applyMeta(html, { path, title, description, image, type = 'website' }) {
  const url = escapeHtml(pageUrl(path))
  const t = escapeHtml(title)
  const d = escapeHtml(description)
  const meta = (attr, key, content) => [
    new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`),
    `<meta ${attr}="${key}" content="${content}" />`,
    `${attr}="${key}"`,
  ]
  const rules = [
    [/<title>[^<]*<\/title>/, `<title>${t}</title>`, '<title>'],
    meta('name', 'description', d),
    [/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${url}" />`, 'canonical link'],
    meta('property', 'og:title', t),
    meta('property', 'og:description', d),
    meta('property', 'og:url', url),
    meta('property', 'og:type', type),
    meta('name', 'twitter:card', 'summary'),
    meta('name', 'twitter:title', t),
    meta('name', 'twitter:description', d),
  ]
  let out = rules.reduce((acc, [pattern, replacement, label]) => replaceOnce(acc, pattern, replacement, label), html)
  out = out.replace(IMAGE_TAG, '')
  if (image) {
    const img = escapeHtml(image)
    out = out.replace(
      /([ \t]*)(<meta name="twitter:description" content="[^"]*" \/>)/,
      (_, indent, tag) =>
        `${indent}${tag}\n${indent}<meta property="og:image" content="${img}" />\n${indent}<meta name="twitter:image" content="${img}" />`,
    )
  }
  return out
}

/** Remove the homepage WebApplication JSON-LD (and its comment); it only describes the home page. */
export function stripStructuredData(html) {
  return html.replace(STRUCTURED_DATA, '')
}

const BUILD_TIME_META = /[ \t]*<meta\s+name="build-time"\s+content="(\d+)"\s*\/?>\r?\n?/

/**
 * The build's __BUILD_TIME__ from the <meta name="build-time"> tag vite.config.ts
 * adds to the built index.html, and the HTML without that tag.
 */
export function takeBuildTime(html) {
  const match = html.match(BUILD_TIME_META)
  return { buildTime: match ? match[1] : null, html: html.replace(BUILD_TIME_META, '') }
}

/** Site base path, '/pokemon-tcg/'. */
const BASE_PATH = `${new URL(SITE_URL).pathname.replace(/\/$/, '')}/`

/**
 * <link rel="preload"> for meta-decks-summary.json, with the same ?v= the
 * client's fetch uses (useMetaDecks.ts), so the request starts while the
 * module script loads and the fetch reuses it. crossorigin matches fetch()'s
 * default CORS mode; without it the preload would not be reused.
 */
export function metaDecksPreload(buildTime) {
  return `<link rel="preload" as="fetch" crossorigin href="${BASE_PATH}meta-decks-summary.json?v=${buildTime}" />`
}

function addToHead(html, tag) {
  return replaceOnce(html, /[ \t]*<\/head>/, `    ${tag}\n  </head>`, '</head>')
}

/**
 * Every route that gets a prerendered file, home first. `overrides` replaces
 * a static page's meta by path (/meta-decks: description computed from the
 * deck data for the build date).
 */
export function routesFor(cards, overrides = {}, deckRoutes = []) {
  return [HOME_META, ...STATIC_PAGES.map(page => overrides[page.path] ?? page), ...deckRoutes, ...uniqueCards(cards).map(cardMeta)]
}

/**
 * Deck pages to prerender: public/deck-pages/<slug>.json for every slug in
 * its index.json (dist/ copy first). Missing files are skipped with a warning.
 */
export function readDeckPages(dirs, warn = console.warn) {
  const dir = dirs.find(d => existsSync(join(d, 'index.json')))
  if (!dir) return []
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))
  const pages = []
  for (const d of index.decks ?? []) {
    const file = join(dir, `${d.slug}.json`)
    if (!existsSync(file)) {
      warn(`⚠ deck page ${d.slug}: ${file} missing, not prerendered`)
      continue
    }
    pages.push(JSON.parse(readFileSync(file, 'utf8')))
  }
  return pages
}

const APP_ROOT = /<div id="app"><\/div>/

/**
 * Put rendered app HTML inside the empty #app root, and an optional inline
 * script (the prerendered card) right after it — before the deferred module
 * script runs.
 */
export function injectBody(html, { app = '', script = '' } = {}) {
  return replaceOnce(html, APP_ROOT, `<div id="app">${app}</div>${script}`, '<div id="app"></div>')
}

/** Static views with prerendered bodies (the privacy page stays an empty shell). */
export const BODY_STATIC_PATHS = ['/tracker', '/step-up-missions', '/limited-battles', '/meta-decks']

/**
 * Render home, /tracker, /step-up-missions, /meta-decks and every card page with
 * `render(path, card, { metaDecks })` (entry-server's render).
 * Card pages get `cardScript(card)`. /meta-decks is rendered from `metaDecks`
 * (public/meta-decks-summary.json, which the client fetches before mounting;
 * not inlined, so the list isn't sent twice). Without `metaDecks`, /meta-decks
 * keeps an empty #app. Returns Map<path, { app, script? }>.
 */
export async function renderBodies(cards, { render, cardScript, deckScript = null, metaDecks = null, now = null, deckPages = [] }) {
  const bodies = new Map()
  bodies.set(HOME_META.path, { app: await render(HOME_META.path, null) })
  bodies.set('/tracker', { app: await render('/tracker', null) })
  bodies.set('/step-up-missions', { app: await render('/step-up-missions', null) })
  bodies.set('/limited-battles', { app: await render('/limited-battles', null, { now }) })
  if (metaDecks) {
    bodies.set('/meta-decks', { app: await render('/meta-decks', null, { metaDecks, now }) })
  }
  for (const page of deckPages) {
    const path = deckPagePath(page.slug)
    bodies.set(path, { app: await render(path, null, { deckPage: page, now }), script: deckScript ? deckScript(page) : '' })
  }
  for (const card of uniqueCards(cards)) {
    const { path } = cardMeta(card)
    bodies.set(path, { app: await render(path, card), script: cardScript(card) })
  }
  return bodies
}

/** dist file behind an absolute site URL: …/pokemon-tcg/images/cards/A1/35.webp → dist/images/cards/A1/35.webp. */
function distFileFor(distDir, url) {
  if (!url.startsWith(`${SITE_URL}/`)) throw new Error(`prerender: image ${url} is not on ${SITE_URL}`)
  return join(distDir, ...url.slice(SITE_URL.length + 1).split('/'))
}

/**
 * @param bodies    optional Map<path, { app, script? }> of prerendered body HTML
 *                  (renderBodies). Routes without an entry keep the empty #app.
 * @param redirects old card slugs to redirect ({ from, id }, slugRedirects.js)
 * @param metaOverrides meta by path replacing siteMeta.json's (routesFor)
 * @param deckRedirects retired deck slugs to redirect ({ from, to, name },
 *                  retiredPages.js deckRedirectsFor)
 */
export function prerender({ distDir, cards, bodies = new Map(), redirects = SLUG_REDIRECTS, warn = console.warn, metaOverrides = {}, deckRoutes = [], deckRedirects = [] }) {
  const { buildTime, html: template } = takeBuildTime(readFileSync(join(distDir, 'index.html'), 'utf8'))
  // Without the build's ?v= the preload URL wouldn't match the fetch and the
  // file would be downloaded twice, so skip it.
  if (!buildTime) warn('⚠ no <meta name="build-time"> in index.html — /meta-decks gets no preload link')
  const written = []
  const livePaths = new Set()
  const missingImages = []
  for (const listed of routesFor(cards, metaOverrides, deckRoutes)) {
    livePaths.add(listed.path)
    // og:image must be a file the site serves: drop it (and twitter:image)
    // rather than point crawlers at a 404 when a card's art wasn't downloaded.
    let route = listed
    if (route.image && !existsSync(distFileFor(distDir, route.image))) {
      missingImages.push(route.path)
      route = { ...route, image: undefined }
    }
    const body = bodies.get(route.path)
    let html = body ? injectBody(applyMeta(template, route), body) : applyMeta(template, route)
    if (route.path === '/meta-decks' && buildTime) html = addToHead(html, metaDecksPreload(buildTime))
    if (route.path === '/') {
      writeFileSync(join(distDir, 'index.html'), html)
      written.push('index.html')
      continue
    }
    const name = route.path.slice(1)
    if (!/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(name)) throw new Error(`prerender: unexpected route path ${route.path}`)
    const page = stripStructuredData(html)
    mkdirSync(join(distDir, ...name.split('/')), { recursive: true })
    writeFileSync(join(distDir, ...name.split('/'), 'index.html'), page)
    writeFileSync(join(distDir, `${name}.html`), page)
    written.push(`${name}/index.html`)
  }
  if (missingImages.length > 0) {
    const sample = missingImages.slice(0, 5).join(', ')
    warn(`⚠ ${missingImages.length} page(s) without og:image, image file missing in dist: ${sample}${missingImages.length > 5 ? ', …' : ''}`)
  }
  // Written after the live pages and only for slugs no live page uses
  // (redirectsFor), so a stub can never replace a real page.
  for (const redirect of redirectsFor(cards, redirects, { warn })) {
    const html = redirectHtml(redirect)
    mkdirSync(join(distDir, redirect.from), { recursive: true })
    writeFileSync(join(distDir, redirect.from, 'index.html'), html)
    writeFileSync(join(distDir, `${redirect.from}.html`), html)
    written.push(`${redirect.from}/index.html`)
  }
  // Same layout as the live deck pages, written last and never over a page
  // this build wrote (a deck that came back), nor to a target that isn't live.
  for (const redirect of deckRedirects) {
    const path = deckPagePath(redirect.from)
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(redirect.from)) throw new Error(`prerender: unexpected deck slug ${redirect.from}`)
    if (livePaths.has(path)) {
      warn(`⚠ deck redirect ${redirect.from}: a live page uses that URL, no redirect written`)
      continue
    }
    if (redirect.to !== null && !livePaths.has(deckPagePath(redirect.to))) {
      throw new Error(`prerender: deck redirect ${redirect.from} → ${redirect.to}, which is not a live deck page`)
    }
    const html = deckRedirectHtml(redirect)
    mkdirSync(join(distDir, 'meta-decks', redirect.from), { recursive: true })
    writeFileSync(join(distDir, 'meta-decks', redirect.from, 'index.html'), html)
    writeFileSync(join(distDir, 'meta-decks', `${redirect.from}.html`), html)
    written.push(`meta-decks/${redirect.from}/index.html`)
  }
  return written
}

/**
 * Load src/entry-server.ts through Vite (same config, plugins and base path as
 * the client build), in production mode so templates compile like the bundle
 * (no comments, no dev-only code).
 */
export async function loadRenderer(root) {
  // Vue's compiler and runtime pick prod/dev at load time; restore afterwards
  // so a test process sharing this worker isn't switched to production.
  const previousEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    const { createServer } = await import('vite')
    const server = await createServer({
      root,
      mode: 'production',
      logLevel: 'error',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, ws: false },
    })
    const mod = await server.ssrLoadModule('/src/entry-server.ts')
    return {
      render: mod.render,
      cardScript: mod.prerenderedCardScript,
      deckScript: mod.prerenderedDeckScript,
      deckPageMeta: mod.deckPageMeta,
      metaDecksMeta: mod.metaDecksMeta,
      close: () => server.close(),
    }
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousEnv
  }
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const distDir = resolve(root, 'dist')
  const cardsPath = [join(distDir, 'cards.json'), resolve(root, 'public/cards.json')].find(existsSync)
  if (!cardsPath) throw new Error('prerender: cards.json not found in dist/ or public/')
  const cards = JSON.parse(readFileSync(cardsPath, 'utf8'))
  const summaryPath = [join(distDir, 'meta-decks-summary.json'), resolve(root, 'public/meta-decks-summary.json')].find(existsSync)
  const metaDecks = summaryPath ? JSON.parse(readFileSync(summaryPath, 'utf8')) : null
  if (!metaDecks) console.warn('⚠ meta-decks-summary.json not found — /meta-decks keeps an empty body')
  // The client bundle's __BUILD_TIME__: /meta-decks decides which free cards
  // and rentals are live at that instant, as the browser's first render does.
  const { buildTime } = takeBuildTime(readFileSync(join(distDir, 'index.html'), 'utf8'))
  const now = buildTime ? Number(buildTime) : Date.now()
  const deckPages = readDeckPages([join(distDir, 'deck-pages'), resolve(root, 'public/deck-pages')])
  const started = Date.now()
  const renderer = await loadRenderer(root)
  let bodies
  let metaOverrides = {}
  let deckRoutes = []
  try {
    bodies = await renderBodies(cards, { ...renderer, metaDecks, now, deckPages })
    deckRoutes = deckPages.map(page => renderer.deckPageMeta(page))
    if (metaDecks) {
      const meta = renderer.metaDecksMeta(metaDecks, new Date(now))
      metaOverrides = { [meta.path]: meta }
      console.log(`  /meta-decks description (${meta.description.length} chars): ${meta.description}`)
    }
  } finally {
    await renderer.close()
  }
  // Retired deck slugs and renamed card slugs (published state + seed list).
  const liveDecks = deckPages.map(deckMatchFields)
  if (liveDecks.some(d => RESERVED_DECK_SLUGS.includes(d.slug))) throw new Error('prerender: a deck page uses a reserved slug (index / retired)')
  // A deploy must start from the newest state there is, which is the
  // published retired.json; the cache is only the fallback for when the site
  // can't be read (it may be older, or evicted, and then only the committed
  // snapshot and seed list would be left).
  if (skipLiveFetch() && process.env.GITHUB_ACTIONS === 'true') {
    throw new Error('prerender: RETIRED_PAGES_OFFLINE=1 is for local builds only; a deploy must read the published deck-pages/retired.json')
  }
  // RETIRED_STATE_CACHE: the retired.json the deploy workflow cached from its
  // previous run (relative paths are from the repo root). Throws
  // RetiredStateUnavailable only when the published retired.json can't be read
  // (other than a 404) and there is no usable cached copy: the build fails
  // and the live site stays as is.
  const cachePath = process.env.RETIRED_STATE_CACHE ? resolve(root, process.env.RETIRED_STATE_CACHE) : null
  // When this build's deck data is older than the site's, decks live there are
  // not retired (planRetiredPages → publishedLiveToKeep). Same index as readDeckPages.
  const deckIndexPath = [join(distDir, 'deck-pages', 'index.json'), resolve(root, 'public/deck-pages/index.json')].find(existsSync)
  const buildFetchedAt = deckIndexPath ? JSON.parse(readFileSync(deckIndexPath, 'utf8')).fetchedAt ?? null : null
  const retired = await planRetiredPages({
    cards,
    liveDecks,
    buildFetchedAt,
    skip: skipLiveFetch(),
    fetchState: () => fetchPublishedState({ baseUrl: process.env.LIVE_SITE_URL || SITE_URL }),
    loadCache: () => readRetiredStateFile(cachePath),
  })
  console.log(`  ${retired.summary}`)
  const known = new Set(SLUG_REDIRECTS.map(r => r.from))
  const redirects = [...SLUG_REDIRECTS, ...retired.cardRedirects.filter(r => !known.has(r.from))]
  const written = prerender({ distDir, cards, bodies, metaOverrides, deckRoutes, redirects, deckRedirects: retired.deckRedirects })
  mkdirSync(join(distDir, 'deck-pages'), { recursive: true })
  writeFileSync(join(distDir, RETIRED_STATE_FILE), retired.stateJson)
  // The 404 page's matcher only loads the index: give it the same fields.
  const distIndex = join(distDir, 'deck-pages', 'index.json')
  if (existsSync(distIndex)) {
    writeFileSync(distIndex, JSON.stringify(enrichDeckIndex(JSON.parse(readFileSync(distIndex, 'utf8')), deckPages), null, 1) + '\n')
  }
  const page404 = join(distDir, '404.html')
  writeFileSync(page404, inlineDeckMatch(readFileSync(page404, 'utf8'), readFileSync(resolve(root, 'src/utils/deckMatch.js'), 'utf8')))
  console.log(`✓ Prerendered ${written.length} pages (${bodies.size} with body HTML, ${deckRoutes.length} deck pages) → dist/ in ${((Date.now() - started) / 1000).toFixed(1)}s`)
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isDirectRun) {
  main().catch(err => {
    console.error(err)
    process.exit(1)
  })
}
