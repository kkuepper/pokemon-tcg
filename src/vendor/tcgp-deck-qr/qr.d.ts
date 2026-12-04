// Types for qr.js (vendored from tcgp-deck-qr, MIT, see LICENSE).

export const QR_MODULE_COUNT: number

/** Version 9, error correction H, byte mode: rows of dark (true) modules. */
export function createQrMatrix(payload: string): boolean[][]

export function createQrSvg(
  payload: string,
  opts?: { color?: string; background?: string; margin?: number; title?: string | null },
): string

export function entityFromImage(image: string | null | undefined): { type: 'pokemon' | 'trainer'; id: number } | null
