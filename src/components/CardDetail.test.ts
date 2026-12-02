import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import CardDetail from './CardDetail.vue'
import type { Card } from '../types/card'

const card = {
  id: 'A1-035', name: 'Charizard', set: 'A1', setName: 'Genetic Apex', pack: 'Charizard', rarity: 'R',
  image: '', poolSize: 14, slot4Rate: 0, slot5Rate: 0, perPackRate: 0.0178, rarePackContrib: 0,
} as Card

function render(props: Record<string, unknown>) {
  return renderToString(createSSRApp({ render: () => h(CardDetail, { card, ...props }) }))
}

describe('CardDetail collection button', () => {
  it('shows a labelled, pressable button next to the card info', async () => {
    const off = await render({ collected: false })
    expect(off).toMatch(/<button type="button" aria-pressed="false"[^>]*min-h-10/)
    expect(off).toContain('Add to my collection')
    const on = await render({ collected: true })
    expect(on).toMatch(/<button type="button" aria-pressed="true"/)
    expect(on).toContain('In my collection')
  })

  it('the image badge is only an indicator, not a control', async () => {
    const on = await render({ collected: true })
    expect(on).toMatch(/pointer-events-none[^"]*" aria-hidden="true"/)
    expect(on).not.toContain('Mark as collected')
    expect(await render({ collected: false })).not.toContain('pointer-events-none')
  })

  it('both panels keep the panel analytics path', () => {
    for (const file of ['src/App.vue', 'src/views/TrackerView.vue']) {
      const src = readFileSync(resolve(file), 'utf8')
      expect(src).toContain('@toggle-collected="toggleFromPanel(selectedCard)"')
      expect(src).toContain("toggle(card.id, 'panel')")
      expect(src).toContain("posthog.capture('card_collected_toggled', { card_id: card.id, owned: newOwned, source: 'panel' })")
    }
  })
})

describe('CardDetail image in the prerendered HTML', () => {
  it('is a visible <img> with alt (no opacity-0, which would hide it with JS off) and no placeholder art', async () => {
    const html = await render({ collected: false })
    const img = html.match(/<img [^>]*>/)![0]
    expect(img).toContain('alt="Charizard"')
    expect(img).toMatch(/src="\/[^"]*images\/cards\/A1\/35\.webp"/)
    expect(img).not.toContain('opacity-0')
    expect(html).not.toContain('Attack Name')
  })
})
