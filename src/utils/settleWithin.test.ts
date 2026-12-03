import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settleWithin } from './settleWithin'

describe('settleWithin', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('resolves true as soon as the promise resolves', async () => {
    await expect(settleWithin(Promise.resolve('x'), 3000)).resolves.toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('resolves false (never rejects) when the promise rejects', async () => {
    await expect(settleWithin(Promise.reject(new Error('boom')), 3000)).resolves.toBe(false)
  })

  it('resolves false after the timeout when the promise stalls', async () => {
    let done: boolean | undefined
    void settleWithin(new Promise(() => {}), 3000).then((v) => { done = v })
    await vi.advanceTimersByTimeAsync(2999)
    expect(done).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(false)
  })
})
