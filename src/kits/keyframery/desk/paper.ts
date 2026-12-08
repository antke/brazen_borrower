/* Writing by hand on paper for the desk: notes, post-its and labels drawn into a canvas that becomes a texture. Pen
   strokes, not type: every letter a little off its line and turned its own way, the ink pooling a touch at random, so
   no two words come out quite alike. */
import { invalidate } from "@react-three/fiber"
import { Kalam, Permanent_Marker } from "next/font/google"
import { CanvasTexture, NoColorSpace } from "three"
import { wobble } from "./layout"

/** A ballpoint hand for notes, and a marker for labels written on boxes. */
const kalam = Kalam({ weight: ["400", "700"], subsets: ["latin"] })
const marker = Permanent_Marker({ weight: "400", subsets: ["latin"] })
export const HAND = kalam.style.fontFamily
export const MARKER = marker.style.fontFamily

/** Inks: a blue ballpoint, a red pen for what's wrong, pencil grey, a black marker. */
export const INK = { blue: "#1d2b6b", red: "#a3201c", pencil: "#4a4a4a", black: "#141414", green: "#1f5a2c" }

let fontsReady: Promise<unknown> | null = null
/** The fonts load only when something asks for them; a canvas doesn't, so they're asked for here before drawing. */
export function loadFonts() {
  fontsReady ??= Promise.all([`400 40px ${HAND}`, `700 40px ${HAND}`, `400 40px ${MARKER}`].map((f) => document.fonts.load(f)))
  return fontsReady
}

/** A canvas texture `w` × `h` mm at `ppm` pixels a millimetre, drawn by `draw` (in mm) once the fonts are in and
    again whenever it's redrawn. */
export function paperTexture(w: number, h: number, ppm = 6) {
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(w * ppm)
  canvas.height = Math.round(h * ppm)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = NoColorSpace
  texture.anisotropy = 8
  const ctx = canvas.getContext("2d")!
  return {
    texture,
    draw(paint: (ctx: CanvasRenderingContext2D) => void) {
      void loadFonts().then(() => {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.setTransform(ppm, 0, 0, ppm, 0, 0)
        paint(ctx)
        texture.needsUpdate = true
        invalidate()
      })
    },
  }
}

/** Writes `text` by hand at `x`, `y` (mm, the baseline's start), `size` mm tall: letter by letter, each nudged and
    turned a little its own way (seeded by the text, so a redraw writes it the same), the ink a touch uneven. Returns
    where the pen ended up. `font`: the hand (default) or the marker. */
export function write(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  { size = 5, ink = INK.blue, font = HAND, weight = 400, slant = -0.04 }: { size?: number; ink?: string; font?: string; weight?: number; slant?: number } = {}
) {
  ctx.save()
  ctx.font = `${weight} ${size}px ${font}`
  ctx.fillStyle = ink
  ctx.textBaseline = "alphabetic"
  let at = x
  // The line drifts a little as a hand does across a page.
  const drift = wobble(text, 3) * size * 0.08
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const w = ctx.measureText(ch).width
    const j = (salt: number) => wobble(text + i, salt)
    ctx.save()
    ctx.globalAlpha = 0.82 + 0.18 * Math.abs(j(1))
    ctx.translate(at, y + j(2) * size * 0.05 + (drift * (at - x)) / Math.max(1, size * 10))
    ctx.rotate(slant + j(3) * 0.06)
    ctx.fillText(ch, 0, 0)
    ctx.restore()
    at += w * (0.97 + j(4) * 0.04)
  }
  ctx.restore()
  return at
}

/** A hand-drawn line from one point to another: never quite straight, a little heavier in the middle. */
export function stroke(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, { ink = INK.blue, width = 0.35, seed = "" } = {}) {
  ctx.save()
  ctx.strokeStyle = ink
  ctx.lineCap = "round"
  ctx.lineWidth = width
  ctx.globalAlpha = 0.85
  const bend = wobble(seed + x1 + y1, 5) * Math.hypot(x2 - x1, y2 - y1) * 0.025
  const [mx, my] = [(x1 + x2) / 2 - ((y2 - y1) / Math.hypot(x2 - x1, y2 - y1 || 1)) * bend, (y1 + y2) / 2 + ((x2 - x1) / Math.hypot(x2 - x1 || 1, y2 - y1)) * bend]
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.quadraticCurveTo(mx, my, x2, y2)
  ctx.stroke()
  ctx.restore()
}

/** A ring drawn round something by hand: an ellipse that doesn't quite close, overshooting its start. */
export function ring(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, { ink = INK.blue, width = 0.35, seed = "" } = {}) {
  ctx.save()
  ctx.strokeStyle = ink
  ctx.lineWidth = width
  ctx.globalAlpha = 0.85
  ctx.beginPath()
  const start = wobble(seed, 7) * Math.PI
  for (let i = 0; i <= 40; i++) {
    const a = start + (i / 40) * Math.PI * 2.15
    const r = 1 + wobble(seed, 8 + (i % 7)) * 0.04
    ctx.lineTo(cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r)
  }
  ctx.stroke()
  ctx.restore()
}
