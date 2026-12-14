import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import DragHintToast from './DragHintToast.vue'

function render(props: { visible: boolean; message: string }) {
  return renderToString(createSSRApp({ render: () => h(DragHintToast, props) }))
}

describe('DragHintToast', () => {
  it('renders an empty polite live region when hidden (prerender-safe)', async () => {
    const html = await render({ visible: false, message: 'Tip' })
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).not.toContain('Tip')
    expect(html).not.toContain('<button')
  })

  it('shows the message and a 44px labelled close button', async () => {
    const html = await render({ visible: true, message: 'Marking a lot?' })
    expect(html).toContain('Marking a lot?')
    expect(html).toMatch(/<button type="button" class="[^"]*\bh-11 w-11\b[^"]*" aria-label="Dismiss tip"/)
  })

  it('sits at the bottom with safe-area padding, no focus grabbing, no touch handling', () => {
    const src = readFileSync(resolve('src/components/DragHintToast.vue'), 'utf8')
    expect(src).toContain('safe-area-inset-bottom')
    expect(src).toContain('pointer-events-none fixed inset-x-0 bottom-0')
    expect(src).toContain('motion-safe:transition')
    expect(src).not.toMatch(/autofocus|\.focus\(|touch-action|@touch|@wheel|@scroll/)
  })
})
