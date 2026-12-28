import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { labels } from "@/core/labels"
import { catalogue, mutations, queries } from "@/test/convex-mock"
import { kitCases } from "./kits"

vi.mock("convex/react", async () => (await import("@/test/convex-mock")).convexReactMock())
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }))

const agent = createAgent()
const legend = { ...catalogue[0], name: "Riven, The Exile", type: "Legend", domains: ["Calm"] }
const card = { ...catalogue[1], name: "Defy", type: "Spell", domains: ["Calm"] }
const filler = Array.from({ length: 12 }, (_, i) => [i + 2, 3])
const file = {
  latestEvent: "2026-10-26T23:00:00Z",
  names: ["Defy", "Other", ...filler.map(([i]) => `Unit ${i}`)],
  legends: { [legend.name]: { lists: [
    { main: [[0, 2], [1, 1], ...filler], side: [] },
    { main: [[1, 3], ...filler], side: [[0, 1]] },
  ] } },
}

beforeEach(() => {
  queries["catalog:list"] = [legend, card]
  queries["decks:mine"] = [{
    _id: "d1", ownerId: "u1", name: "Test", updatedAt: 1, mine: true,
    cards: [{ cardId: legend._id, card: legend, zone: "legend", status: "available", quantity: 1 }],
  }]
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(file)))
})

afterEach(() => {
  vi.unstubAllGlobals()
  queries["catalog:list"] = catalogue
  queries["decks:mine"] = []
})

test.each(kitCases)("%s builder compares lazily, filters, and adds through the draft without saving", async (_, { DeckBuilderPage }) => {
  const user = userEvent.setup()
  render(<DeckBuilderPage id="d1" />)
  await user.click(screen.getByRole("button", { name: labels.browseStep("Champions") }))
  await user.click(screen.getByRole("button", { name: /^Cards/ }))
  expect(fetch).not.toHaveBeenCalled()
  async function press(ref: string) {
    await act(async () => {
      const result = await agent.act({ steps: [{ ref, action: "press" }] })
      expect(result.ok, result.error?.message).toBe(true)
    })
  }
  await press(labels.compareTournaments)
  expect(await screen.findByText(/The Exile · 2 lists/)).toBeTruthy()
  expect(screen.getByText(/27 Oct 2026/)).toBeTruthy()
  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
  expect(entries.map((entry) => entry.label)).toEqual(expect.arrayContaining([
    labels.compareTournaments, labels.comparisonZone, labels.tournamentUsage("Defy", "50%"), labels.addToDeck("Defy", "main deck"),
  ]))
  await press(labels.tournamentUsage("Defy", "50%"))
  expect(screen.getByText("2× · 1 list")).toBeTruthy()
  await press(labels.onlyListsWith("Defy"))
  expect(screen.getByText(/The Exile · 1 list/)).toBeTruthy()
  await press(labels.clearListFilter)
  await press(labels.addToDeck("Defy", "main deck"))
  expect(screen.getByText("Yours 1×")).toBeTruthy()
  await user.click(screen.getByRole("radio", { name: "Sideboard" }))
  expect(screen.getByText(/The Exile · 1 list/)).toBeTruthy()
  expect(screen.getByText("Yours 0×")).toBeTruthy()
  const add = screen.getByRole("button", { name: labels.addToDeck("Defy", "sideboard") })
  await user.click(add)
  await user.click(add)
  expect(screen.getByText("Yours 2×")).toBeTruthy()
  expect(add.hasAttribute("disabled")).toBe(true)
  expect(mutations["decks:save"]).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})

test.each(kitCases)("%s builder recovers from a failed snapshot and leaves the catalogue available for an unknown legend", async (_, { DeckBuilderPage }) => {
  const user = userEvent.setup()
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(Response.json({ ...file, legends: {} }))
  render(<DeckBuilderPage id="d1" />)
  await user.click(screen.getByRole("button", { name: labels.browseStep("Champions") }))
  await user.click(screen.getByRole("button", { name: /^Cards/ }))
  const compare = screen.getByRole("button", { name: labels.compareTournaments })
  compare.focus()
  await user.keyboard(" ")
  await user.click(await screen.findByRole("button", { name: labels.retryTournamentLists }))
  expect(await screen.findByText("No comparable main deck lists for this legend.")).toBeTruthy()
  await user.click(compare)
  expect(screen.getByRole("button", { name: labels.addToDeck("Defy", "main deck") })).toBeTruthy()
})
