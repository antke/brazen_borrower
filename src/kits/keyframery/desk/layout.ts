/* Where every card lies on the desk, in millimetres on the table: x to the right, y away from the player, the mat's
   centre at 0,0. Pure, so the scene (desk.tsx) only moves cards to where this says. The same rules the flat table
   (globals.css [data-mat-zone], table-motion.ts fitMat) lays a deck out by, measured on a real 24 × 14 in mat. */
import { baseName, type DeckZone, type DraftLine } from "@/core/decks"
import type { Card } from "@/core/cards"

/** A standard playmat, a card, and a sleeved card's margins (fractions of the card's width), as on the flat table. */
export const MAT = { w: 610, h: 356 }
export const CARD = { w: 63, h: 88 }
const SLEEVE = { side: 0.012, top: 0.016, bottom: 0.008 }
export const SLEEVED = { w: CARD.w * (1 + 2 * SLEEVE.side), h: CARD.h + CARD.w * (SLEEVE.top + SLEEVE.bottom) }
/** Pockets on a binder page. */
export const PER_PAGE = 9
/** How thick a sleeved card is: what a pile of them stands. */
export const THICK = 0.42

/** One copy of a card on the table. `key` stays with the copy wherever it goes, so it's moved rather than replaced. */
export type Placed = { key: string; card: Card; zone: DeckZone; x: number; y: number; z: number; rot: number; landscape: boolean }

/** A number in -1..1 from `seed` and `salt`, the same every time: a card stays where it was set down (table.tsx). */
export function wobble(seed: string, salt: number) {
  let h = 2166136261 ^ salt
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return ((h >>> 0) % 2001) / 1000 - 1
}

const isLandscape = (card: Card) => card.type === "Battlefield"
const TYPE_ORDER = ["Unit", "Spell", "Gear"]

/** A deck's cards by zone as runs: each card's copies together (every status and printing of a name), in deck order. */
function runsIn(lines: DraftLine[], zones: DeckZone[]) {
  const runs = Map.groupBy(
    lines.filter((l) => zones.includes(l.zone)),
    (l) => l.zone + baseName(l.card.name)
  )
  return [...runs.values()].map((group) => ({ card: group[0].card, zone: group[0].zone, copies: group.reduce((n, l) => n + l.quantity, 0) }))
}
type Run = ReturnType<typeof runsIn>[number]
const keyOf = (run: Run, i: number) => `${run.zone}:${baseName(run.card.name)}:${i}`

/** The main deck as players sort it: units, spells, gear, each by cost, then name. */
const byTypeAndCost = (a: Run, b: Run) =>
  TYPE_ORDER.indexOf(a.card.type ?? "") - TYPE_ORDER.indexOf(b.card.type ?? "") ||
  (a.card.energy ?? 99) - (b.card.energy ?? 99) ||
  a.card.name.localeCompare(b.card.name)

/** How a zone's chain lies (globals.css [data-mat-zone]): how far along the next card's run and the next copy go, in
    card widths, from loose (squeeze 0) to as tight as still reads (1). */
const LIES = {
  apart: { step: [1.12, 1.12], copy: [0.3, 0.16] },
  grouped: { step: [0.52, 0.34], copy: [0.14, 0.09] },
  chain: { step: [0.44, 0.24], copy: [0.3, 0.16] },
  tight: { step: [0.3, 0.2], copy: [0.16, 0.1] },
  field: { step: [0.4, 0.25], copy: [0.3, 0.16] },
} as const
type Lie = keyof typeof LIES
const at = ([loose, tight]: readonly [number, number], squeeze: number) => loose + (tight - loose) * squeeze

/** Lays runs in a chain from the top left corner `x`, `y` (y down the mat here), each card over the one before,
    wrapping before `maxWidth` or after `perRow` runs. Returns the cards with their size, and how far down it went. */
function chain(runs: Run[], lie: Lie, x: number, y: number, maxWidth: number, squeeze: number, perRow = Infinity) {
  const pile = lie === "field" ? SLEEVED.h : SLEEVED.w
  const tall = lie === "field" ? SLEEVED.w : SLEEVED.h
  const step = at(LIES[lie].step, squeeze) * SLEEVED.w * (lie === "field" ? SLEEVED.h / SLEEVED.w : 1)
  const copyStep = at(LIES[lie].copy, squeeze) * SLEEVED.w
  const out: { run: Run; i: number; x: number; y: number }[] = []
  let [cx, cy, inRow, width] = [x, y, 0, 0]
  for (const run of runs) {
    const runWidth = (run.copies - 1) * copyStep + pile
    if (inRow > 0 && (inRow >= perRow || cx - x + runWidth > maxWidth)) {
      cx = x
      cy += tall + SLEEVED.w * 0.12
      inRow = 0
    }
    for (let i = 0; i < run.copies; i++) out.push({ run, i, x: cx + i * copyStep + pile / 2, y: cy + tall / 2 })
    width = Math.max(width, cx - x + runWidth)
    cx += (run.copies - 1) * copyStep + step
    inRow++
  }
  return { cards: out, bottom: runs.length ? cy + tall : y, width }
}

/** The deck as a player photographs it on the mat (the flat table's arrangement): legend, champion and battlefields
    along the top, the main deck under them, the sideboard in rows of five on the right and the runes under it. As loose
    as still fits the whole deck on the mat at true size; past the tightest, everything shrinks (`scale`). */
export function spreadLayout(lines: DraftLine[]): { cards: Placed[]; scale: number } {
  const pad = SLEEVED.w * 0.2 + 6
  const [innerW, innerH] = [MAT.w - 2 * pad, MAT.h - 2 * pad]
  const gap = SLEEVED.w * 0.2
  const lead = runsIn(lines, ["legend", "champion"])
  const fields = runsIn(lines, ["battlefield"])
  const main = runsIn(lines, ["main"]).sort(byTypeAndCost)
  const side = runsIn(lines, ["side"])
  const runes = runsIn(lines, ["rune"])

  const tryAt = (squeeze: number) => {
    const placed: { run: Run; i: number; x: number; y: number; lie: Lie }[] = []
    const add = (r: ReturnType<typeof chain>, lie: Lie) => placed.push(...r.cards.map((c) => ({ ...c, lie })))
    // The right column first: its width decides the main deck's.
    const sideRow = side.length ? chain(side, "chain", 0, 0, Infinity, squeeze, 5).width : 0
    const runeRow = runes.length ? chain(runes, "tight", 0, 0, Infinity, squeeze).width : 0
    const rightW = Math.max(sideRow, runeRow)
    const leftW = innerW - (rightW ? rightW + gap : 0)
    const top = chain(lead, "apart", 0, 0, leftW, squeeze)
    add(top, "apart")
    const field = chain(fields, "field", top.width + (lead.length ? gap : 0), 0, Infinity, squeeze)
    add(field, "field")
    const mainY = Math.max(top.bottom, field.bottom) + (lead.length || fields.length ? gap * 0.8 : 0)
    const deck = chain(main, "grouped", 0, mainY, leftW, squeeze)
    add(deck, "grouped")
    const sb = chain(side, "chain", innerW - rightW, 0, rightW, squeeze, 5)
    add(sb, "chain")
    const rn = chain(runes, "tight", innerW - rightW, sb.bottom + (side.length ? gap * 0.8 : 0), rightW, squeeze)
    add(rn, "tight")
    const bottom = Math.max(deck.bottom, rn.bottom)
    const right = Math.max(top.width + (fields.length ? gap + field.width : 0), deck.width + (rightW ? rightW + gap : 0))
    return { placed, bottom, right }
  }
  let squeeze = 0
  let laid = tryAt(0)
  while (laid.bottom > innerH && squeeze < 1) laid = tryAt((squeeze = Math.min(1, squeeze + 0.1)))
  const scale = Math.min(1, innerH / laid.bottom, innerW / laid.right)

  const cards = laid.placed.map(({ run, i, x, y, lie }, order) => {
    const key = keyOf(run, i)
    const landscape = isLandscape(run.card)
    // Each copy turned and shifted its own way, as a hand sets them down (table.tsx), a little less for a mat photo.
    const jitter = (salt: number, by: number) => wobble(key, salt) * by
    return {
      key,
      card: run.card,
      zone: run.zone,
      landscape,
      // From the mat's top left corner (y down) to the table's (y up, centred).
      x: -MAT.w / 2 + pad + x * scale + jitter(20, 0.9),
      y: MAT.h / 2 - pad - y * scale + jitter(30, 0.35),
      // Each card lies over the ones before it in its chain; only the order matters, so a hair apart.
      z: THICK + order * 0.02,
      rot: jitter(10, lie === "apart" ? 1.4 : 1.1),
    }
  })
  return { cards, scale }
}

/** Where the piles go when the deck is scooped up to make room for the binder: the main deck, the runes, the sideboard
    and the battlefields as squared-up piles side by side, the legend and chosen champion face up in front of them. */
export const PILES = {
  main: { x: 0, y: 40 },
  rune: { x: 78, y: 40 },
  side: { x: 156, y: 40 },
  battlefield: { x: 66, y: -66 },
  legend: { x: -12, y: -70 },
  champion: { x: 156, y: -70 },
} as const

/** The deck scooped into piles around `origin`: each zone's copies squared up on each other (only roughly, as by hand),
    one card's thickness apart, the last added on top. The chosen champion lies with the main deck's top. */
export function pileLayout(lines: DraftLine[], origin: { x: number; y: number }): Placed[] {
  const zoneOf = (zone: DeckZone): keyof typeof PILES => (zone === "champion" ? "champion" : zone)
  const heights = new Map<string, number>()
  return (["legend", "champion", "battlefield", "rune", "main", "side"] as DeckZone[]).flatMap((zone) =>
    runsIn(lines, [zone]).flatMap((run) =>
      Array.from({ length: run.copies }, (_, i) => {
        const key = keyOf(run, i)
        const spot = PILES[zoneOf(zone)]
        const n = heights.get(zone) ?? 0
        heights.set(zone, n + 1)
        const jitter = (salt: number, by: number) => wobble(key, salt) * by
        return {
          key,
          card: run.card,
          zone,
          landscape: isLandscape(run.card),
          // Squared up by hand: near enough, each a mm or so off and a degree or two turned.
          x: origin.x + spot.x + jitter(41, 1.3),
          y: origin.y + spot.y + jitter(42, 1.3),
          z: THICK * (n + 1),
          rot: jitter(43, 2.2),
        }
      })
    )
  )
}
