import { describe, expect, it } from 'vitest'
import { initialCardForSlug, prerenderedCardScript } from './initialCard'
import type { Card } from '../types/card'

const card = { id: 'A1-035', name: 'Charizard', set: 'A1' } as Card

describe('initialCardForSlug', () => {
  it('uses the prerendered card only on its own URL', () => {
    expect(initialCardForSlug('charizard-a1-035', card)).toBe(card)
    expect(initialCardForSlug('pikachu-a1-094', card)).toBeNull()
    expect(initialCardForSlug(undefined, card)).toBeNull()
    expect(initialCardForSlug('charizard-a1-035', null)).toBeNull()
  })
})

describe('prerenderedCardScript', () => {
  it('cannot be closed early by a card name', () => {
    const script = prerenderedCardScript({ ...card, name: '</script><b>x ' })
    expect(script.match(/<\/script>/g)).toHaveLength(1)
    expect(script).not.toContain(' ')
    const json = script.slice('<script>window.__PRERENDERED_CARD__='.length, -'</script>'.length)
    expect(JSON.parse(json).name).toBe('</script><b>x ')
  })
})
