import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { prerender } from './prerender.js'
import { buildSitemap, cardToSlug } from './seoMeta.js'
import { redirectHtml, redirectsFor, SLUG_REDIRECTS } from './slugRedirects.js'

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
  </head>
  <body><div id="app"></div></body>
</html>
`

const card = (id, name) => ({ id, name, set: id.split('-')[0], setName: 'Set', pack: 'P', rarity: 'C', perPackRate: 0.01 })
const CARDS = [
  card('A2a-023', 'Origin Forme Palkia'),
  card('B4-095', 'Galarian Zigzagoon'),
  card('B4-225', 'Alolan Ninetales ex'),
  card('A1-001', 'Bulbasaur'),
]
const REDIRECTS = [
  { from: 'palkia-a2a-023', id: 'A2a-023' },
  { from: 'galarianzigzagoon-b4-095', id: 'B4-095' },
  { from: 'alolanninetales-ex-b4-225', id: 'B4-225' },
]
const BASE = 'https://kkuepper.github.io/pokemon-tcg'

function stubTarget(html) {
  return {
    canonical: html.match(/<link rel="canonical" href="([^"]*)"/)?.[1],
    refresh: html.match(/<meta http-equiv="refresh" content="0;url=([^"]*)"/)?.[1],
    link: html.match(/<a href="([^"]*)"/)?.[1],
  }
}

describe('redirectsFor', () => {
  it('maps each old slug to the card\'s current slug', () => {
    expect(redirectsFor(CARDS, REDIRECTS).map(({ from, to }) => [from, to])).toEqual([
      ['palkia-a2a-023', 'origin-forme-palkia-a2a-023'],
      ['galarianzigzagoon-b4-095', 'galarian-zigzagoon-b4-095'],
      ['alolanninetales-ex-b4-225', 'alolan-ninetales-ex-b4-225'],
    ])
  })

  it('follows a later rename: the target is the live slug, not a frozen one', () => {
    const renamed = [card('A2a-023', 'Palkia (Origin Forme)'), ...CARDS.slice(1)]
    expect(redirectsFor(renamed, REDIRECTS)[0]).toMatchObject({ from: 'palkia-a2a-023', to: 'palkia-origin-forme-a2a-023' })
  })

  it('skips a card whose name reverted to the old slug, and warns for a missing card', () => {
    const warnings = []
    const reverted = [card('A2a-023', 'Palkia'), card('B4-225', 'Alolan Ninetales ex')]
    const out = redirectsFor(reverted, REDIRECTS, { warn: (m) => warnings.push(m) })
    expect(out.map((r) => r.from)).toEqual(['alolanninetales-ex-b4-225'])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('B4-095')
  })

  it('never targets a URL a live card page uses', () => {
    const warnings = []
    const out = redirectsFor(CARDS, [{ from: 'bulbasaur-a1-001', id: 'A2a-023' }], { warn: (m) => warnings.push(m) })
    expect(out).toEqual([])
    expect(warnings[0]).toContain('live page')
  })

  it('the committed map: unique old slugs, all resolve in cards.json to a different current slug', () => {
    const cards = JSON.parse(readFileSync(new URL('../public/cards.json', import.meta.url), 'utf8'))
    expect(new Set(SLUG_REDIRECTS.map((r) => r.from)).size).toBe(SLUG_REDIRECTS.length)
    const out = redirectsFor(cards, SLUG_REDIRECTS, { warn: (m) => { throw new Error(m) } })
    expect(out.map(({ from, to }) => [from, to])).toEqual([
      ['palkia-a2a-023', 'origin-forme-palkia-a2a-023'],
      ['dialga-a2a-060', 'origin-forme-dialga-a2a-060'],
      ['teal-maskogerpon-b4-019', 'teal-mask-ogerpon-b4-019'],
      ['galarianzigzagoon-b4-095', 'galarian-zigzagoon-b4-095'],
      ['galarianlinoone-b4-096', 'galarian-linoone-b4-096'],
      ['galarianobstagoon-b4-097', 'galarian-obstagoon-b4-097'],
      ['alolanvulpix-b4-204', 'alolan-vulpix-b4-204'],
      ['galarianmeowth-b4-218', 'galarian-meowth-b4-218'],
      ['galarianperrserker-b4-219', 'galarian-perrserker-b4-219'],
      ['alolanninetales-ex-b4-225', 'alolan-ninetales-ex-b4-225'],
    ])
  })
})

describe('redirect stubs in dist', () => {
  let dist
  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'redirects-'))
    writeFileSync(join(dist, 'index.html'), TEMPLATE)
  })
  afterEach(() => rmSync(dist, { recursive: true, force: true }))

  it('writes <old>.html and <old>/index.html pointing at the new slug', () => {
    prerender({ distDir: dist, cards: CARDS, redirects: REDIRECTS, warn: () => {} })
    for (const { from, id } of REDIRECTS) {
      const to = cardToSlug(CARDS.find((c) => c.id === id))
      const url = `${BASE}/${to}`
      const file = readFileSync(join(dist, from, 'index.html'), 'utf8')
      expect(readFileSync(join(dist, `${from}.html`), 'utf8')).toBe(file)
      expect(stubTarget(file)).toEqual({ canonical: url, refresh: url, link: url })
      expect(file).toMatch(/<title>[^<]+— Pack Odds<\/title>/)
      // no SPA shell: the client must not boot on the old URL
      expect(file).not.toContain('id="app"')
      expect(file).not.toContain('<script')
      // the new page is the real card page
      expect(readFileSync(join(dist, to, 'index.html'), 'utf8')).toContain('<div id="app">')
    }
  })

  it('does not overwrite a current card URL', () => {
    prerender({ distDir: dist, cards: CARDS, redirects: [{ from: 'bulbasaur-a1-001', id: 'A2a-023' }], warn: () => {} })
    const page = readFileSync(join(dist, 'bulbasaur-a1-001', 'index.html'), 'utf8')
    expect(page).toContain('<link rel="canonical" href="https://kkuepper.github.io/pokemon-tcg/bulbasaur-a1-001" />')
    expect(page).not.toContain('http-equiv="refresh"')
  })

  it('writes nothing for a reverted name', () => {
    prerender({ distDir: dist, cards: [card('A2a-023', 'Palkia')], redirects: REDIRECTS, warn: () => {} })
    expect(readFileSync(join(dist, 'palkia-a2a-023', 'index.html'), 'utf8')).not.toContain('http-equiv="refresh"')
    expect(existsSync(join(dist, 'galarianzigzagoon-b4-095.html'))).toBe(false)
  })

  it('escapes the card title', () => {
    const html = redirectHtml({ to: 'x-a1-001', card: card('A1-001', 'A & <B>') })
    expect(html).toContain('<title>A &amp; &lt;B&gt; (A1-001) — Pack Odds</title>')
    expect(html).toContain('<html lang="en">')
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1" />')
  })
})

describe('sitemap and redirects', () => {
  it('lists only the new slugs, never the old ones', () => {
    const xml = buildSitemap(CARDS)
    for (const { from, to } of redirectsFor(CARDS, REDIRECTS)) {
      expect(xml).not.toContain(`/${from}<`)
      expect(xml).toContain(`<loc>${BASE}/${to}</loc>`)
    }
  })

  it('the committed public/sitemap.xml has none of the old URLs', () => {
    const xml = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
    for (const { from } of SLUG_REDIRECTS) expect(xml).not.toContain(`/${from}<`)
  })
})
