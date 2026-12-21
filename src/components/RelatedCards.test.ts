import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { Card } from '../types/card'
import RelatedCards from './RelatedCards.vue'

const cards = JSON.parse(readFileSync(resolve('public/cards.json'), 'utf8')) as Card[]
const charmeleon = cards.find(c => c.name === 'Charmeleon')!

function render(props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(RelatedCards, { card: charmeleon, cards, isOwned: () => false, ...props } as never) })
  app.use(createRouter({ history: createMemoryHistory(), routes: [{ path: '/:slug?', component: { render: () => null } }] }))
  return renderToString(app)
}

describe('RelatedCards', () => {
  it('links to each card\'s odds page on the pack odds view', async () => {
    const html = await render({ links: true })
    expect(html).toContain('Evolution line')
    expect(html).toMatch(/<a href="\/charmander-[a-z0-9]+-\d+"/)
    expect(html).toMatch(/<a href="\/charizard-ex-[a-z0-9]+-\d+"/)
  })

  it('uses buttons in the tracker, which has no page per card', async () => {
    const html = await render({})
    expect(html).not.toContain('<a ')
    expect(html).toMatch(/<button type="button"[^>]*aria-label="Charmander, Common, /)
  })

  it('keeps each name to one row, with a button for the rest', async () => {
    const html = await render({})
    expect(html).toMatch(/aria-label="Show \d+ more Charmander cards"/)
  })

  it('caps the names per section, so the search and simulator below stay reachable on phones', async () => {
    const eevee = await render({ card: cards.find(c => c.name === 'Eevee') })
    expect(eevee).toMatch(/Show \d+ more Pokémon/)
    expect(eevee.match(/<ul/g)!.length).toBeLessThanOrEqual(10)
    expect(await render({})).not.toContain('more Pokémon')
  })

  it('marks collected cards', async () => {
    expect(await render({ isOwned: () => true })).toContain('in your collection')
    expect(await render({})).not.toContain('in your collection')
  })

  it('renders nothing while cards.json loads, like the prerendered page', async () => {
    expect(await render({ cards: [] })).toMatch(/^<!--.*-->$/)
  })

  it('is shown under the odds in both views', () => {
    for (const file of ['src/App.vue', 'src/views/TrackerView.vue']) {
      expect(readFileSync(resolve(file), 'utf8')).toMatch(/<PackOdds [\s\S]*<RelatedCards :card="selectedCard"/)
    }
  })
})
