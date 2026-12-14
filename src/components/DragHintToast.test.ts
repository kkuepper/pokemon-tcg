import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import DragHintToast from './DragHintToast.vue'
import { TOAST_TOP_GAP_PX } from '../utils/dragHint'

function render(props: { visible: boolean; message: string; placement?: 'top' | 'bottom' }) {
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

  it('sits at the bottom by default, at the top when asked (cookie banner), with safe-area padding', async () => {
    const bottom = await render({ visible: true, message: 'Tip' })
    expect(bottom).toMatch(/class="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4 bottom-0"/)
    expect(bottom).toContain('safe-area-inset-bottom')
    const top = await render({ visible: true, message: 'Tip', placement: 'top' })
    expect(top).toMatch(/class="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4 top-0"/)
    expect(top).toContain('safe-area-inset-top')
    expect(top).not.toContain('bottom-0')
  })

  it('top variant prerenders with the gap only, then sits below the site header (never over its nav)', async () => {
    const top = await render({ visible: true, message: 'Tip', placement: 'top' })
    expect(top).toContain(`padding-top:max(${TOAST_TOP_GAP_PX}px, calc(${TOAST_TOP_GAP_PX}px + env(safe-area-inset-top, 0px)))`)
    const bottom = await render({ visible: true, message: 'Tip' })
    expect(bottom).not.toContain('padding-top')
    const src = readFileSync(resolve('src/components/DragHintToast.vue'), 'utf8')
    // Measured from the real header's bottom edge, browser-only, while shown at the top.
    expect(src).toContain("document.querySelector('header')")
    expect(src).toMatch(/toastTopOffset\(header \? header\.getBoundingClientRect\(\)\.bottom : null\)/)
    expect(src).toMatch(/const want = props\.visible && props\.placement === 'top'/)
    expect(src).toMatch(/if \(typeof window === 'undefined'\) return/)
    expect(src).toContain('onMounted(syncTracking)')
    // Follows the header as it scrolls away / reflows, and cleans up after itself.
    for (const ev of ['scroll', 'resize']) {
      expect(src).toContain(`window.addEventListener('${ev}', onViewportChange, { passive: true })`)
      expect(src).toContain(`window.removeEventListener('${ev}', onViewportChange)`)
    }
    expect(src).toContain('onBeforeUnmount(')
    // The renders above ran in Node with no window/document: setup is prerender-safe.
    expect(typeof window).toBe('undefined')
  })

  it('taps pass through the tip; only the close button takes them', async () => {
    const html = await render({ visible: true, message: 'Tip' })
    expect(html).toMatch(/<div class="drag-hint-box pointer-events-none /)
    expect(html).toMatch(/<button type="button" class="pointer-events-auto /)
    const src = readFileSync(resolve('src/components/DragHintToast.vue'), 'utf8')
    expect(src).not.toContain('pointer-events: auto')
  })

  it('pauses on close-button hover and focus, resumes when both are gone', () => {
    const src = readFileSync(resolve('src/components/DragHintToast.vue'), 'utf8')
    for (const ev of ['@mouseenter', '@mouseleave', '@focusin', '@focusout']) expect(src).toContain(ev)
    expect(src).toContain("emit('pause')")
    expect(src).toContain("emit('resume')")
  })

  it('no focus grabbing, no touch handling', () => {
    const src = readFileSync(resolve('src/components/DragHintToast.vue'), 'utf8')
    expect(src).toContain('motion-safe:transition')
    expect(src).not.toMatch(/autofocus|\.focus\(|touch-action|@touch|@wheel|@scroll/)
  })
})
