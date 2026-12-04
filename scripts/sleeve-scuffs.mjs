// Writes scripts/textures/sleeve-scuffs.svg (then `node scripts/textures.mjs` makes the PNG the CSS uses): the scuffs a card sleeve picks up from being handled, for the table view's
// sleeves (globals.css [data-copy]::before). Run `node scripts/sleeve-scuffs.mjs [seed]` to make another.
//
// Each scuff is a random walk: a random start, heading and length, the heading drifting a little each step with a bias
// of its own, so some run nearly straight, some curve and a few hook back. Most gather loosely round a few friction
// spots, the rest fall anywhere. Nothing shares a centre, so no pattern forms. The tile wraps, so it repeats seamlessly.
import { mkdirSync, writeFileSync } from "node:fs"

const SIZE = 300
const seed = Number(process.argv[2] ?? 17)

// mulberry32: a small seeded generator, so a seed always makes the same texture.
let state = seed >>> 0
const random = () => {
  state = (state + 0x6d2b79f5) >>> 0
  let t = state
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (a, b) => a + random() * (b - a)
const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())

const spots = Array.from({ length: 4 }, () => ({ x: between(0, SIZE), y: between(0, SIZE), spread: between(25, 60) }))
const scuffs = []
for (let n = 0; n < 150; n++) {
  const spot = random() < 0.65 && spots[Math.floor(random() * spots.length)]
  let x = spot ? spot.x + gauss() * spot.spread : between(0, SIZE)
  let y = spot ? spot.y + gauss() * spot.spread : between(0, SIZE)
  let heading = between(0, 2 * Math.PI)
  const bias = gauss() * 0.06
  // Mostly short nicks, now and then a long drag.
  const length = Math.min(60, Math.exp(between(Math.log(3), Math.log(28))) * (random() < 0.08 ? 2 : 1))
  const points = [[x, y]]
  for (let step = 0; step < length / 2; step++) {
    heading += bias + gauss() * 0.12
    x += Math.cos(heading) * 2
    y += Math.sin(heading) * 2
    points.push([x, y])
  }
  const d = points.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join("")
  scuffs.push(`<path d="${d}" stroke-width="${between(1.1, 2.6).toFixed(2)}" stroke-opacity="${between(0.3, 0.9).toFixed(2)}"/>`)
}

// The scuffs, and again shifted a tile each way, so any that run off one edge come back in at the other.
const shifts = [-SIZE, 0, SIZE].flatMap((dx) => [-SIZE, 0, SIZE].map((dy) => [dx, dy]))
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${SIZE}" height="${SIZE}">
<defs><g id="s" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">${scuffs.join("")}</g></defs>
${shifts.map(([dx, dy]) => `<use href="#s" xlink:href="#s" x="${dx}" y="${dy}"/>`).join("")}
</svg>
`
mkdirSync("scripts/textures", { recursive: true })
writeFileSync("scripts/textures/sleeve-scuffs.svg", svg)
console.log(`scripts/textures/sleeve-scuffs.svg: ${scuffs.length} scuffs, seed ${seed}, ${svg.length} bytes`)
