import { expect, test } from "vitest"
import { comparisonRows, tournamentUsage } from "./deck-comparison"
import type { TournamentField } from "./tournament-field"

const filler: [number, number][] = Array.from({ length: 12 }, (_, i) => [i + 2, 3])
const field: Pick<TournamentField, "names" | "legends"> = {
  names: ["Kai’Sa, Survivor", "Defy", ...filler.map(([i]) => `Unit ${i}`)],
  legends: {
    Riven: {
      bqo: null,
      lists: [
        { main: [[0, 3], ...filler], side: [[1, 1]] },
        { main: [[0, 1], [1, 2], ...filler], side: [] },
        { main: [[1, 3], ...filler], side: [[0, 1]] },
        { main: [[0, 39]], side: [] },
        { main: [[1, 3], ...filler], side: [[1, 1]] },
        { main: [[0, 1], [1, 3], ...filler], side: [] },
      ],
    },
  },
}

test("a sample counts lists per zone, skips invalid submissions and only compares reported sideboards", () => {
  const main = tournamentUsage(field, "riven (Promo)", "main")
  expect(main).toMatchObject({ total: 3, excluded: 3 })
  expect(main.usage.get("defy")).toEqual({ included: 2, copies: 5, distribution: [1, 0, 1, 1] })
  const side = tournamentUsage(field, "Riven", "side")
  expect(side).toMatchObject({ total: 2, excluded: 4 })
  expect(side.usage.get("defy")?.distribution).toEqual([1, 1, 0, 0])
  expect(tournamentUsage(field, "Missing", "main").total).toBe(0)
})

test("choosing a card narrows the sample, catalogue filters only narrow the visible rows", () => {
  const sample = tournamentUsage(field, "Riven", "main", "Kai'Sa, Survivor")
  expect(sample.total).toBe(2)
  expect(comparisonRows(sample, [{ name: "Defy" }], [], "main")).toMatchObject([
    { yours: 0, included: 1, distribution: [1, 0, 1, 0] },
  ])
})

test("draft counts combine split lines, preserve the selected printing and keep cards absent from the sample", () => {
  const sample = tournamentUsage(field, "Riven", "main")
  const card = { name: "Kai'Sa, Survivor (Promo)" }
  const cards = [{ name: "Other" }, { name: "Kai'Sa, Survivor" }, { name: "Defy" }, { name: "Unused" }]
  const rows = comparisonRows(sample, cards, [
    { card, zone: "main", quantity: 1 },
    { card, zone: "main", quantity: 1 },
    { card, zone: "champion", quantity: 1 },
    { card: cards[2], zone: "side", quantity: 1 },
    { card: cards[0], zone: "main", quantity: 2 },
  ], "main")
  expect(rows).toMatchObject([
    { card: cards[2], yours: 0 },
    { card, yours: 2 },
    { card: cards[0], yours: 2, included: 0, distribution: [3, 0, 0, 0] },
  ])
})
