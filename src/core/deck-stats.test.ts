import { expect, test } from "vitest"
import { deckStats } from "./deck-stats"

test("deckStats counts copies into cost columns, types, colours and might", () => {
  const s = deckStats([
    { card: { type: "Unit", domains: ["Fury"], energy: 2, power: 0, might: 3 }, quantity: 3 },
    { card: { type: "Spell", domains: ["Fury", "Calm"], energy: 9, power: 4 }, quantity: 2 },
    { card: { type: "Gear", domains: ["Colorless"], energy: 0 }, quantity: 1 },
  ])
  expect(s.copies).toBe(6)
  expect(s.energy[2]).toMatchObject({ cost: "2", Unit: 3, Spell: 0 })
  expect(s.energy[7]).toMatchObject({ cost: "7+", Spell: 2 })
  expect(s.energy[0]).toMatchObject({ Gear: 1 })
  expect(s.power.map((p) => p.copies)).toEqual([4, 0, 0, 2])
  expect(s.might[3].copies).toBe(3)
  // Each column keeps its lines, for listing the cards on hover.
  expect(s.energy[7].cards.map((l) => l.card.type)).toEqual(["Spell"])
  expect(s.power[0].cards).toHaveLength(2)
  expect(s.types).toEqual([{ type: "Unit", copies: 3 }, { type: "Spell", copies: 2 }, { type: "Gear", copies: 1 }])
  expect(s.domains).toEqual([{ domain: "Fury", copies: 5 }, { domain: "Calm", copies: 2 }, { domain: "Colorless", copies: 1 }])
  expect(s.averageEnergy).toBeCloseTo((6 + 18) / 6)
  expect(s.unsynced).toBe(false)
})

test("deckStats flags cards synced before costs were, and handles an empty zone", () => {
  expect(deckStats([{ card: { type: "Unit" }, quantity: 1 }]).unsynced).toBe(true)
  expect(deckStats([{ card: { type: "Legend" }, quantity: 1 }, { card: { type: "Battlefield" }, quantity: 1 }]).unsynced).toBe(false)
  expect(deckStats([])).toMatchObject({ copies: 0, averageEnergy: 0, unsynced: false })
})
