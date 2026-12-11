// Card URLs that changed because an upstream data fix renamed the card.
// pokemon-tcg-pocket-database 2.11.0 → 2.14.0 corrected these names, so their
// slugs (cardToSlug: kebab name + id) changed and the old URLs would 404 on
// GitHub Pages. prerender.js writes a small redirect page at each old URL.
//
// Entries store the card id, not the new slug: the target is always the card's
// current slug, so a later rename still redirects to the live page.

import { cardMeta, cardToSlug, pageUrl, STATIC_PAGES, uniqueCards } from './seoMeta.js'

export const SLUG_REDIRECTS = [
  { from: 'palkia-a2a-023', id: 'A2a-023' },
  { from: 'dialga-a2a-060', id: 'A2a-060' },
  { from: 'teal-maskogerpon-b4-019', id: 'B4-019' },
  { from: 'galarianzigzagoon-b4-095', id: 'B4-095' },
  { from: 'galarianlinoone-b4-096', id: 'B4-096' },
  { from: 'galarianobstagoon-b4-097', id: 'B4-097' },
  { from: 'alolanvulpix-b4-204', id: 'B4-204' },
  { from: 'galarianmeowth-b4-218', id: 'B4-218' },
  { from: 'galarianperrserker-b4-219', id: 'B4-219' },
  { from: 'alolanninetales-ex-b4-225', id: 'B4-225' },
]

/**
 * Redirects to write for these cards: [{ from, to, card }] where `to` is the
 * card's current slug. Skips an entry (with a warning) when its card is
 * missing or a live page already uses the old slug, and skips it silently when
 * the card's slug is `from` again.
 */
export function redirectsFor(cards, redirects = SLUG_REDIRECTS, { warn = console.warn } = {}) {
  const unique = uniqueCards(cards)
  const byId = new Map(unique.map((card) => [card.id, card]))
  const live = new Set([...STATIC_PAGES.map((page) => page.path.slice(1)), ...unique.map(cardToSlug)])
  const out = []
  for (const { from, id } of redirects) {
    if (!/^[a-z0-9-]+$/.test(from)) throw new Error(`slugRedirects: unexpected slug ${from}`)
    const card = byId.get(id)
    if (!card) {
      warn(`⚠ redirect ${from}: card ${id} not found, no redirect written`)
      continue
    }
    const to = cardToSlug(card)
    if (to === from) continue
    if (live.has(from)) {
      warn(`⚠ redirect ${from}: a live page uses that URL, no redirect written`)
      continue
    }
    out.push({ from, to, card })
  }
  return out
}

function escapeHtml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Standalone page for an old URL: canonical + instant meta refresh to the card's current page. */
export function redirectHtml({ to, card }) {
  const url = escapeHtml(pageUrl(`/${to}`))
  const title = escapeHtml(cardMeta(card).title)
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="canonical" href="${url}" />
    <meta http-equiv="refresh" content="0;url=${url}" />
  </head>
  <body>
    <p>This page has moved: <a href="${url}">${title}</a></p>
  </body>
</html>
`
}
