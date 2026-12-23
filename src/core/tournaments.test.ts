import { expect, test } from "vitest"
import { readFileSync } from "node:fs"
import { aggregateUsage, keyOf, tournamentUsage } from "./deck-comparison"
import { deckText, NO_HOLDING } from "./decks"
import { filterTournaments, initialFilters, tournamentData, tournamentDraft, tournamentLines } from "./tournaments"
import type { TournamentField } from "./tournament-field"
import type { Card } from "./cards"

const field: TournamentField = JSON.parse(readFileSync("scripts/replay-data/tournament-field.json", "utf8"))
const data = tournamentData(field)

test("snapshot has stable unique draft links, has no player fields and preserves builder counts", () => {
  expect(data.entries.length).toBeGreaterThan(0)
  expect(new Set(data.entries.map((entry) => entry.key)).size).toBe(data.entries.length)
  expect(JSON.stringify(field)).not.toMatch(/"(player(Name|Id)?|sourceDeckUrl|entryId|tokenIdentifier)":/i)
  for (const [legend, entries] of Map.groupBy(data.entries, (entry) => entry.legend)) {
    for (const zone of ["main", "side"] as const) {
      const usage = aggregateUsage(entries.map((entry) => entry[zone]).filter((counts) => counts.size))
      const builder = tournamentUsage(field, legend, zone)
      expect(usage.total).toBe(builder.total)
      expect(usage.usage).toEqual(builder.usage)
    }
  }
})

test("filters intersect in Warsaw time, retain unknowns only when appropriate and distinguish main from side", () => {
  const example = data.entries[0]
  const a = { ...example, main: new Map([["defy", 1]]), side: new Map<string, number>(), rank: 2 }
  const b = { ...example, main: new Map<string, number>(), side: new Map([["defy", 2]]), champion: null, rank: null }
  const entries = [a, b]
  expect(filterTournaments(entries, { ...initialFilters, query: " DEfy " })).toEqual(entries)
  expect(filterTournaments(entries, { ...initialFilters, top: "8" })).toEqual([a])
  expect(filterTournaments(entries, { ...initialFilters, required: [{ key: "defy", zone: "side" }] })).toEqual([b])
  expect(filterTournaments(entries, { ...initialFilters, event: a.event.id, month: a.event.month, legend: a.legend, champion: a.champion!, top: "1" })).toEqual([])
  const shifted = tournamentData({ ...field, events: field.events?.map((e) => ({ ...e, start: "2026-09-30T23:00:00Z" })) })
  expect(shifted.entries[0].event.month).toBe("October 2026")
})

test("a draft uses the selected printing, shares copies across zones and reports unmatched cards", () => {
  const entry = data.entries.find((row) => row.side.size && row.champion)!
  const lines = tournamentLines(entry, data)
  expect(new Set(lines.map((line) => line.zone))).toEqual(new Set(["legend", "champion", "main", "side", "rune", "battlefield"]))
  expect(deckText(lines)).toContain(`Champion:\n1 ${entry.champion}`)
  const card = { name: "Defy (Promo)" } as Card
  const draft = tournamentDraft([
    { zone: "main", quantity: 2, card: { name: "Defy" } },
    { zone: "side", quantity: 1, card: { name: "Defy" } },
    { zone: "main", quantity: 1, card: { name: "Unlisted" } },
  ], new Map([[keyOf(card.name), card]]), new Map([["Defy", { ...NO_HOLDING, free: 1, borrowed: 1 }]]))
  expect(draft.unknown).toEqual(["Unlisted"])
  expect(draft.inHand).toBe(2)
  expect(draft.remaining).toEqual([{ card: { name: "Defy" }, zone: "side", quantity: 1 }])
  expect(draft.draft.map((line) => [line.card.name, line.status])).toEqual([[card.name, "available"], [card.name, "borrowed"], [card.name, "missing"]])
})
