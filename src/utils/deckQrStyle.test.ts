import { describe, expect, it } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import sharp from 'sharp'
import jsQR from 'jsqr'
import { decodePayload } from '../vendor/tcgp-deck-qr/payload.js'
import { createQrMatrix } from '../vendor/tcgp-deck-qr/qr.js'
import { gradientAt, QR_GRADIENT, QR_MARGIN, styledQrLayout, styledQrSvg } from './deckQrStyle'

const DIR = new URL('../../public/deck-pages/', import.meta.url)
const variants = readdirSync(DIR)
  .filter((f) => f !== 'index.json')
  .flatMap((f) => {
    const page = JSON.parse(readFileSync(new URL(f, DIR), 'utf8'))
    return page.variants
      .map((v: { qr: string | null; list: [string, number][] }, i: number) => ({ name: `${page.slug}#${i + 1}`, qr: v.qr, list: v.list }))
      .filter((v: { qr: string | null }) => v.qr)
  }) as { name: string; qr: string; list: [string, number][] }[]

const hasZbar = (() => {
  try {
    execFileSync('zbarimg', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

/** The styled SVG rasterised (librsvg) to a `px`-wide image, optionally blurred like a camera frame. */
async function render(svg: string, px: number, blur = 0) {
  let img = sharp(Buffer.from(svg), { density: (72 * px) / 61 }).resize(px, px)
  if (blur) img = img.blur(blur)
  return img.flatten({ background: '#ffffff' })
}

async function jsqrRead(img: sharp.Sharp): Promise<string | null> {
  const { data, info } = await img.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data ?? null
}

const counts = (ids: number[]) => {
  const m = new Map<number, number>()
  for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1)
  return m
}

describe('styled deck-code QR', () => {
  it('has every committed code to check', () => {
    expect(variants.length).toBeGreaterThan(20)
  })

  it('keeps the centre patch small and off the finders, timing patterns and version blocks', () => {
    const l = styledQrLayout(variants[0].qr)
    expect(l.count).toBe(53)
    expect(l.coverage).toBeLessThanOrEqual(0.1)
    const p = { x0: l.patch.x - QR_MARGIN, x1: l.patch.x - QR_MARGIN + l.patch.size }
    // Finders + separators: 0–7 and 45–52; timing: row/column 6; version blocks: 0–5 × 42–44.
    expect(p.x0).toBeGreaterThan(7)
    expect(p.x1).toBeLessThan(42)
    // Three finders plus the bottom-right alignment pattern (the one jsQR looks for).
    expect(l.marks.filter((m) => m.size === 7)).toHaveLength(3)
    expect(l.marks.filter((m) => m.size === 5)).toHaveLength(1)
  })

  it('draws a dot for most dark modules (all but the patch and the solid marks)', () => {
    const qr = variants[0].qr
    const l = styledQrLayout(qr)
    const dark = createQrMatrix(qr).flat().filter(Boolean).length
    expect(l.dots.length).toBeGreaterThan(dark * 0.8)
    expect(l.dots.length).toBeLessThan(dark)
  })

  it('runs the gradient from light cyan at the top to deep blue at the bottom', () => {
    expect(gradientAt(0)).toBe(QR_GRADIENT[0])
    expect(gradientAt(1)).toBe(QR_GRADIENT[QR_GRADIENT.length - 1])
    const l = styledQrLayout(variants[0].qr)
    const [tl, tr, bl] = l.marks
    expect(tl.ring).toBe(tr.ring)
    expect(bl.ring).not.toBe(tl.ring)
  })

  it('every committed variant scans (jsQR, and zbarimg if installed) back to its 20-card list', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'deck-qr-'))
    const failed: string[] = []
    try {
      for (const [i, v] of variants.entries()) {
        const svg = styledQrSvg(v.qr, { id: String(i), title: 'Deck code' })
        // 4 px per module (a small on-page code), the 12 px PNG export, and a soft camera-like frame.
        for (const [px, blur] of [[244, 0], [732, 0], [488, 1]] as const) {
          const img = await render(svg, px, blur)
          const read = await jsqrRead(img)
          if (read !== v.qr) failed.push(`jsQR ${v.name} @${px}${blur ? ' blurred' : ''}`)
          if (px !== 244) await img.png().toFile(join(tmp, `${i}-${px}.png`))
        }
        const decoded = decodePayload(v.qr)
        const got = new Map([
          ...[...counts(decoded.pokemonIds)].map(([id, n]) => [`pk:${id}`, n] as const),
          ...[...counts(decoded.trainerIds)].map(([id, n]) => [`tr:${id}`, n] as const),
        ])
        expect(got, v.name).toEqual(new Map(v.list))
      }
      if (hasZbar) {
        for (const [i, v] of variants.entries()) {
          for (const px of [732, 488]) {
            let out = ''
            try {
              out = execFileSync('zbarimg', ['-q', '--raw', join(tmp, `${i}-${px}.png`)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
            } catch { /* exit 4: no code found */ }
            if (out.replace(/\n$/, '') !== v.qr) failed.push(`zbarimg ${v.name} @${px}${px === 488 ? ' blurred' : ''}`)
          }
        }
      }
      writeFileSync(join(tmpdir(), 'deck-qr-scan-report.json'), JSON.stringify({ variants: variants.length, zbar: hasZbar, failed }))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
    expect(failed).toEqual([])
  }, 120_000)
})
