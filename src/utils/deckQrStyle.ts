// The on-page deck-code QR, styled like the in-game one: round dots, rounded
// finder patterns, a vertical cyan → deep-blue gradient, and an original
// card-case icon in the centre. One geometry feeds both renderers: the SVG
// (in the prerendered HTML) and the canvas behind "Save QR image".
//
// Scannability: version 9, error correction H (the game's own codes), so up
// to ~30% of codewords can be lost. The centre patch clears 11×11 of 53×53
// modules (4.3%, including the centre alignment pattern), away from the
// finders, timing patterns and version blocks. deckQrStyle.test.ts renders
// every committed code and reads it back with jsQR and zbarimg.
import { createQrMatrix } from '../vendor/tcgp-deck-qr/qr.js'

/** Quiet zone, in modules (the QR spec asks for 4). */
export const QR_MARGIN = 4
/** Card / quiet-zone background, sampled from the game. */
export const QR_BACKGROUND = '#eff6fa'
export const QR_CAPTION = 'Tap Build New > Scan Code'

/** Top → bottom of the module area, sampled from an in-game code. */
export const QR_GRADIENT = ['#08adcc', '#0c9fc9', '#0e90c6', '#0e81c3', '#0d6fbd', '#0b5db8', '#0a55b6'] as const
const ICON_BLUE = '#0584c8'
/** Dot diameter as a share of a module: a visible gap, still a solid read. */
const DOT = 0.8
/**
 * Finder and alignment patterns take the lower part of the gradient. Big
 * light-cyan shapes fall below jsQR's local threshold at crisp sizes (the
 * saved PNG is 12 px per module), so the top finders start mid-blue.
 */
const MARK_FROM = 0.4
/**
 * Bottom-right alignment pattern centre by module count (version 9: 46).
 * It's drawn solid like the finders: jsQR looks for it by its 1:1:1 runs,
 * which gapped dots break. The others stay dots, as in the game.
 */
const LAST_ALIGNMENT: Record<number, number> = { 53: 46 }
/** Centre patch side, in modules (odd, so it centres on a 53-module code). */
const PATCH = 11

// Original card-case icon on a 24-unit grid: a lidded case with a clasp and a
// card sticking out of the top. Stroked, except the clasp.
const ICON_STROKE = [
  'M6.5 8V3.5A1.5 1.5 0 0 1 8 2H16A1.5 1.5 0 0 1 17.5 3.5V8',
  'M9.5 5H14.5',
  'M7 8H17A2.5 2.5 0 0 1 19.5 10.5V19.5A2.5 2.5 0 0 1 17 22H7A2.5 2.5 0 0 1 4.5 19.5V10.5A2.5 2.5 0 0 1 7 8Z',
  'M4.5 13H19.5',
]
const ICON_FILL = 'M11.5 11.5H12.5A1 1 0 0 1 13.5 12.5V14A1 1 0 0 1 12.5 15H11.5A1 1 0 0 1 10.5 14V12.5A1 1 0 0 1 11.5 11.5Z'
const ICON_STROKE_WIDTH = 2

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function rgbToHex([r, g, b]: number[]): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}
function mix(a: number[], b: number[], t: number): number[] {
  return a.map((v, i) => v + (b[i] - v) * t)
}

/** Gradient colour at t ∈ [0, 1] (0 = top of the module area). */
export function gradientAt(t: number): string {
  const stops = QR_GRADIENT.map(hexToRgb)
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  return rgbToHex(mix(stops[i], stops[i + 1], x - i))
}
/** The finder centre: the same blue, a little deeper (as in the game). */
function deeper(hex: string): string {
  return rgbToHex(mix(hexToRgb(hex), [0, 64, 176], 0.3))
}

/** A finder (7×7) or alignment (5×5) pattern: rounded ring + filled centre. */
export interface QrMark {
  x: number
  y: number
  size: 7 | 5
  ring: string
  eye: string
}

export interface StyledQrLayout {
  /** Modules per side (53 for version 9). */
  count: number
  /** Side including the quiet zone, in modules. */
  side: number
  /** Dot centres, in modules from the top-left of the quiet zone. */
  dots: [number, number][]
  /** The finders and the bottom-right alignment pattern, drawn as solid shapes. */
  marks: QrMark[]
  /** Centre patch: top-left and side, in modules. */
  patch: { x: number; y: number; size: number }
  /** Share of all modules under the patch. */
  coverage: number
}

export function styledQrLayout(payload: string): StyledQrLayout {
  const matrix = createQrMatrix(payload)
  const count = matrix.length
  const side = count + QR_MARGIN * 2
  const p0 = (count - PATCH) / 2
  const inPatch = (r: number, c: number) => r >= p0 && r < p0 + PATCH && c >= p0 && c < p0 + PATCH
  // Top-left corners and sides, in modules.
  const areas: [number, number, 7 | 5][] = [[0, 0, 7], [count - 7, 0, 7], [0, count - 7, 7]]
  const align = LAST_ALIGNMENT[count]
  if (align !== undefined) areas.push([align - 2, align - 2, 5])
  const inMark = (r: number, c: number) => areas.some(([x, y, s]) => c >= x && c < x + s && r >= y && r < y + s)

  const dots: [number, number][] = []
  matrix.forEach((row, r) => row.forEach((dark, c) => {
    if (dark && !inMark(r, c) && !inPatch(r, c)) dots.push([c + QR_MARGIN + 0.5, r + QR_MARGIN + 0.5])
  }))
  const marks = areas.map(([x, y, size]): QrMark => {
    const ring = gradientAt(MARK_FROM + (1 - MARK_FROM) * ((y + size / 2) / count))
    return { x: x + QR_MARGIN, y: y + QR_MARGIN, size, ring, eye: deeper(ring) }
  })
  return {
    count,
    side,
    dots,
    marks,
    patch: { x: p0 + QR_MARGIN, y: p0 + QR_MARGIN, size: PATCH },
    coverage: (PATCH * PATCH) / (count * count),
  }
}

/** Ring (stroked 1 module wide, on the centre line) and centre square. */
function markGeometry(m: QrMark) {
  return {
    ring: { x: m.x + 0.5, y: m.y + 0.5, w: m.size - 1, r: m.size === 7 ? 1.7 : 1.2 },
    eye: { x: m.x + 2, y: m.y + 2, w: m.size - 4, r: m.size === 7 ? 0.9 : 0.5 },
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Icon box inside the patch: 6 of its 11 modules, so a stroke is half a
 * module. Bolder icons (strokes near a module wide) start to look like
 * modules to zbar and lose some codes; the scan test covers this.
 */
function iconBox(l: StyledQrLayout) {
  const size = l.patch.size * (6 / 11)
  return { x: l.patch.x + (l.patch.size - size) / 2, y: l.patch.y + (l.patch.size - size) / 2, scale: size / 24 }
}

/**
 * The styled QR as an SVG string. `id` must be unique on the page (it names
 * the gradient). The SVG has a transparent outside and the card colour inside
 * the quiet zone, so it sits on a card of the same colour.
 */
export function styledQrSvg(payload: string, { id, title }: { id: string; title?: string }): string {
  const l = styledQrLayout(payload)
  const gid = `qrg-${id.replace(/[^\w-]/g, '')}`
  const top = QR_MARGIN
  const bottom = QR_MARGIN + l.count
  const stops = QR_GRADIENT.map((c, i) => `<stop offset="${r2(i / (QR_GRADIENT.length - 1))}" stop-color="${c}"/>`).join('')
  // A zero-length segment with round caps is a dot: ~10 bytes per module.
  const dots = l.dots.map(([x, y]) => `M${x} ${y}h0`).join('')
  const marks = l.marks.map((m) => {
    const g = markGeometry(m)
    return `<rect x="${g.ring.x}" y="${g.ring.y}" width="${g.ring.w}" height="${g.ring.w}" rx="${g.ring.r}" fill="none" stroke="${m.ring}"/>` +
      `<rect x="${g.eye.x}" y="${g.eye.y}" width="${g.eye.w}" height="${g.eye.w}" rx="${g.eye.r}" fill="${m.eye}"/>`
  }).join('')
  const ib = iconBox(l)
  const icon =
    `<g transform="translate(${r2(ib.x)} ${r2(ib.y)}) scale(${r2(ib.scale * 1000) / 1000})" stroke="${ICON_BLUE}" stroke-width="${ICON_STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round" fill="none">` +
    ICON_STROKE.map((d) => `<path d="${d}"/>`).join('') +
    `<path d="${ICON_FILL}" fill="${ICON_BLUE}" stroke="none"/></g>`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${l.side} ${l.side}"${title ? ' role="img"' : ' aria-hidden="true"'}>`,
    title ? `<title>${escapeXml(title)}</title>` : '',
    `<defs><linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="0" y1="${top}" x2="0" y2="${bottom}">${stops}</linearGradient></defs>`,
    `<rect width="${l.side}" height="${l.side}" fill="${QR_BACKGROUND}"/>`,
    `<path d="${dots}" stroke="url(#${gid})" stroke-width="${DOT}" stroke-linecap="round" fill="none"/>`,
    marks,
    `<rect x="${l.patch.x + 0.25}" y="${l.patch.y + 0.25}" width="${l.patch.size - 0.5}" height="${l.patch.size - 0.5}" rx="2" fill="#ffffff"/>`,
    icon,
    '</svg>',
  ].join('')
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/**
 * Draw the styled QR card (quiet zone, code, caption below) onto a canvas
 * for "Save QR image". `scale` is pixels per module.
 */
export function drawStyledQrCard(canvas: HTMLCanvasElement, payload: string, scale = 12): boolean {
  const l = styledQrLayout(payload)
  const captionBand = 3.5
  canvas.width = l.side * scale
  canvas.height = (l.side + captionBand) * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  ctx.fillStyle = QR_BACKGROUND
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  ctx.save()
  ctx.scale(scale, scale)
  const g = ctx.createLinearGradient(0, QR_MARGIN, 0, QR_MARGIN + l.count)
  QR_GRADIENT.forEach((c, i) => g.addColorStop(i / (QR_GRADIENT.length - 1), c))
  ctx.fillStyle = g
  ctx.beginPath()
  for (const [x, y] of l.dots) {
    ctx.moveTo(x + DOT / 2, y)
    ctx.arc(x, y, DOT / 2, 0, Math.PI * 2)
  }
  ctx.fill()

  ctx.lineWidth = 1
  for (const m of l.marks) {
    const g = markGeometry(m)
    ctx.strokeStyle = m.ring
    roundRect(ctx, g.ring.x, g.ring.y, g.ring.w, g.ring.w, g.ring.r)
    ctx.stroke()
    ctx.fillStyle = m.eye
    roundRect(ctx, g.eye.x, g.eye.y, g.eye.w, g.eye.w, g.eye.r)
    ctx.fill()
  }

  ctx.fillStyle = '#ffffff'
  roundRect(ctx, l.patch.x + 0.25, l.patch.y + 0.25, l.patch.size - 0.5, l.patch.size - 0.5, 2)
  ctx.fill()
  const ib = iconBox(l)
  ctx.translate(ib.x, ib.y)
  ctx.scale(ib.scale, ib.scale)
  ctx.strokeStyle = ICON_BLUE
  ctx.fillStyle = ICON_BLUE
  ctx.lineWidth = ICON_STROKE_WIDTH
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const d of ICON_STROKE) ctx.stroke(new Path2D(d))
  ctx.fill(new Path2D(ICON_FILL))
  ctx.restore()

  ctx.fillStyle = '#0b5db8'
  ctx.font = `600 ${Math.round(scale * 1.9)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(QR_CAPTION, canvas.width / 2, (l.side + captionBand / 2 - 0.25) * scale)
  return true
}
