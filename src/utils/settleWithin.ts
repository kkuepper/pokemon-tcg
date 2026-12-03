/**
 * Resolve when `promise` settles or after `ms`, whichever comes first. Never
 * rejects: a rejection or the timeout both resolve to `false`, success to
 * `true`. The timer is cleared once the promise settles.
 */
export function settleWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms)
    promise.then(
      () => { clearTimeout(timer); resolve(true) },
      () => { clearTimeout(timer); resolve(false) },
    )
  })
}
