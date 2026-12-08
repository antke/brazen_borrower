import { expect, test } from "vitest"
import type { DraftLine } from "@/core/decks"
import { MAT, SLEEVED, THICK, pileLayout, spreadLayout } from "./layout"

const line = (zone: string, name: string, quantity: number, type = "Unit", energy = 2) =>
  ({ zone, quantity, status: "available", card: { _id: name, name, type, energy, domains: [] } }) as unknown as DraftLine

/** A full deck: legend, champion, 3 battlefields, 40 main (14 runs), 12 runes, 8 sideboard. */
const deck = [
  line("legend", "Lead", 1, "Legend"),
  line("champion", "Champ", 1),
  ...["A", "B", "C"].map((n) => line("battlefield", `Field ${n}`, 1, "Battlefield")),
  ...Array.from({ length: 14 }, (_, i) => line("main", `Main ${i}`, i < 12 ? 3 : 2, i % 3 ? "Spell" : "Unit", i % 7)),
  line("rune", "Rune A", 6, "Rune"),
  line("rune", "Rune B", 6, "Rune"),
  ...Array.from({ length: 4 }, (_, i) => line("side", `Side ${i}`, 2)),
]
const copies = deck.reduce((n, l) => n + l.quantity, 0)

test("spreadLayout lays every copy once, all of them on the mat", () => {
  const { cards, scale } = spreadLayout(deck)
  expect(cards).toHaveLength(copies)
  expect(new Set(cards.map((c) => c.key)).size).toBe(copies)
  expect(scale).toBeGreaterThan(0.5)
  for (const c of cards) {
    const [w, h] = c.landscape ? [SLEEVED.h, SLEEVED.w] : [SLEEVED.w, SLEEVED.h]
    // Centre plus half the card (scaled), with a couple of mm for the hand's jitter.
    expect(Math.abs(c.x) + (w * scale) / 2).toBeLessThanOrEqual(MAT.w / 2 + 2)
    expect(Math.abs(c.y) + (h * scale) / 2).toBeLessThanOrEqual(MAT.h / 2 + 2)
  }
})

test("pileLayout stacks each zone's copies, keyed as in the spread so cards move rather than swap", () => {
  const piles = pileLayout(deck, { x: 0, y: 0 })
  expect(piles.map((c) => c.key).sort()).toEqual(spreadLayout(deck).cards.map((c) => c.key).sort())
  const main = piles.filter((c) => c.zone === "main")
  expect(main).toHaveLength(40)
  // One on top of the other: the top copy stands 40 cards high.
  expect(Math.max(...main.map((c) => c.z))).toBeCloseTo(THICK * 40)
  expect(new Set(piles.filter((c) => c.zone === "rune").map((c) => Math.round(c.x / 10))).size).toBe(1)
})
