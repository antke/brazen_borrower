import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { createElement } from "react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { labels } from "@/core/labels"
import { DeckBuilderPage } from "@/kits/keyframery/decks"
import { TournamentsPage } from "@/kits/keyframery/tournaments-page"
import { catalogue, members, mutations, queries, session } from "@/test/convex-mock"

vi.mock("convex/react", async () => (await import("@/test/convex-mock")).convexReactMock())
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }))
vi.mock("next/link", () => ({ default: ({ href, ...props }: { href: string }) => createElement("a", { href, ...props }) }))

const agent = createAgent()
const legend = "Riven, The Exile"
const champion = "Riven, Broken Blade"
const names = ["Defy", "Discipline", ...Array.from({ length: 12 }, (_, i) => `Unit ${i}`), "Calm Rune", "Battlefield"]
const cards = [...names, legend, champion].map((name, i) => ({
  ...catalogue[0], _id: `card${i}`, name, type: name === legend ? "Legend" : name === "Calm Rune" ? "Rune" : name === "Battlefield" ? "Battlefield" : "Unit",
  domains: ["Calm"], tags: ["Riven"], supertype: name === champion ? "Champion" : undefined,
}))
const file = {
  names,
  events: [{ name: "Test Cup", start: "2026-10-10T12:00:00Z", size: 32 }],
  legends: { [legend]: { lists: Array.from({ length: 13 }, (_, i) => ({
    main: [[i ? 1 : 0, 3], ...Array.from({ length: 12 }, (_, j) => [j + 2, 3])],
    side: i ? [[0, 2]] : [],
    tournament: { event: 0, champion, key: `list${i}`, rank: i + 1, runes: [[14, 12]], battlefields: [[15, 1]] },
  })) } },
}

beforeEach(() => {
  queries["catalog:list"] = cards
  queries["pool:mine"] = [{ card: cards[0], cardId: cards[0]._id, available: 2, lent: 0 }]
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(file)))
})

afterEach(() => {
  session.me = members[0]
  vi.unstubAllGlobals()
  queries["catalog:list"] = catalogue
  queries["pool:mine"] = []
})

test("the explorer filters through the agent and opens a matching list as a new, unsaved deck", async () => {
  const user = userEvent.setup()
  const view = render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: labels.nextDecks }))
  expect(screen.getByText("2 / 2")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: labels.tournamentFilters }))
  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
  expect(entries.map((entry) => entry.label)).toEqual(expect.arrayContaining([
    labels.tournamentLegend, labels.tournamentChampion, labels.tournamentMonth, labels.tournamentFinish, labels.tournamentCard, labels.tournamentEvent,
  ]))
  const result = await agent.act({ steps: [{ ref: labels.tournamentFinish, action: "setValue", args: ["Winners"] }] })
  expect(result.ok, result.error?.message).toBe(true)
  await user.click(screen.getByRole("button", { name: "Show 1 deck" }))
  await user.click(screen.getByRole("button", { name: /^View Riven/ }))
  expect(screen.getByText("2 of 54 in hand")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: labels.tournamentNeeded }))
  expect(screen.getByRole("heading", { name: /Main deck.*37/ })).toBeTruthy()
  const link = screen.getByRole("link", { name: labels.buildTournamentDeck })
  expect(link.getAttribute("href")).toBe("/decks/new?tournament=list0")
  await user.click(screen.getByRole("button", { name: labels.copyTournamentList }))
  expect(await navigator.clipboard.readText()).toContain("3 Defy")
  view.unmount()
  render(<DeckBuilderPage id="new" tournament="list0" />)
  expect(await screen.findByRole("button", { name: labels.showDeck(54) })).toBeTruthy()
  expect(screen.getByRole("button", { name: labels.addToDeck("Defy", "main deck") }).hasAttribute("disabled")).toBe(true)
  expect(mutations["decks:save"]).not.toHaveBeenCalled()
})

test("usage compares the selected list with all pages and can narrow the results", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: /^View Riven.*#1 at/ }))
  await user.click(screen.getByRole("tab", { name: "Card usage" }))
  expect(screen.getByText("7.7%")).toBeTruthy()
  await user.click(screen.getByRole("radio", { name: "Sideboard" }))
  expect(screen.getByText(/12 recorded sideboards/)).toBeTruthy()
  expect(screen.getByText("Unreported")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: labels.onlyListsWith("Defy") }))
  expect(screen.getByText("12 decks in sample")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Deselect deck" })).toBeNull()
  expect(screen.queryByText("Selected 2×")).toBeNull()
  await user.click(screen.getByRole("button", { name: labels.resetTournaments }))
  expect(screen.queryByText("Unreported")).toBeNull()
  expect(screen.getByRole("button", { name: labels.tournamentGroup }).hasAttribute("disabled")).toBe(true)
})

test("card usage shows plain figures and a reversible sample filter without picking the only result", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: "Card usage" }))
  const figures = () => screen.getByText("7.7%").closest("dl")!
  expect(figures().querySelector("button")?.getAttribute("aria-label")).toBe(labels.tournamentCopies("Defy"))
  expect(screen.getByText("7.7%").closest("button")).toBeNull()
  expect(figures().textContent).toContain("3.0")
  await user.click(screen.getByRole("button", { name: labels.deckAsGrid }))
  expect(figures().closest("[data-card-tile]")).toBeTruthy()
  const filter = labels.onlyListsWith("Defy")
  const result = await agent.act({ steps: [{ ref: filter, action: "press" }] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(await screen.findByText("1 deck in sample")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Deselect deck" })).toBeNull()
  const toggle = screen.getByRole("button", { name: filter })
  expect(toggle.getAttribute("aria-pressed")).toBe("true")
  await user.click(toggle)
  expect(screen.getByText("13 decks in sample")).toBeTruthy()
  expect(screen.getByRole("button", { name: filter }).getAttribute("aria-pressed")).toBe("false")
  expect(screen.queryByRole("button", { name: "Deselect deck" })).toBeNull()
})

test("sample and results filters keep a matching choice, and removing an exclusion never restores a dropped choice", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: /^View Riven.*#1 at/ }))
  await user.click(screen.getByRole("tab", { name: "Card usage" }))
  const requireDefy = () => screen.getByRole("button", { name: labels.onlyListsWith("Defy") })
  await user.click(screen.getByRole("button", { name: labels.tournamentWithout("Discipline") }))
  await user.click(requireDefy())
  expect(screen.getByText("1 deck in sample")).toBeTruthy()
  expect(screen.getByText("Without Discipline")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Deselect deck" })).toBeTruthy()
  await user.click(requireDefy())
  expect(screen.getByText("Without Discipline")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Deselect deck" })).toBeTruthy()
  await user.click(screen.getByRole("button", { name: labels.tournamentWithout("Defy") }))
  expect(screen.queryByRole("button", { name: "Deselect deck" })).toBeNull()
  await user.click(screen.getByText("Clear exclusions"))
  expect(screen.queryByRole("button", { name: "Deselect deck" })).toBeNull()
})

test("the wide explorer never selects a result on paging, filtering or clearing a comparison", async () => {
  const media = window.matchMedia
  vi.stubGlobal("matchMedia", (query: string) => ({ ...media(query), matches: query.startsWith("(min-width:") }))
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: labels.nextDecks }))
  expect(screen.getByRole("button", { name: /^View Riven/ }).getAttribute("aria-pressed")).toBe("false")
  await user.click(screen.getByRole("button", { name: labels.tournamentWith("Defy") }))
  const result = () => screen.getByRole("button", { name: /^View Riven/ })
  expect(result().getAttribute("aria-pressed")).toBe("false")
  await user.click(result())
  expect(result().getAttribute("aria-pressed")).toBe("true")
  await user.click(screen.getByRole("button", { name: labels.tournamentGroup }))
  await user.click(screen.getByRole("button", { name: "Deselect deck" }))
  expect(result().getAttribute("aria-pressed")).toBe("false")
  await user.click(screen.getByRole("button", { name: labels.resetTournaments }))
  expect(screen.queryByRole("button", { name: "Deselect deck" })).toBeNull()
  expect(screen.queryByText("With Defy")).toBeNull()
  await user.click(screen.getByRole("button", { name: /^View Riven.*#2 at/ }))
  expect(screen.getByRole("button", { name: labels.tournamentGroup }).getAttribute("aria-pressed")).toBe("false")
})

test("an unmatched printing or expired link cannot silently open a partial deck", async () => {
  queries["catalog:list"] = cards.slice(1)
  const { rerender } = render(<DeckBuilderPage id="new" tournament="list0" />)
  expect(await screen.findByText("Some cards are missing from the catalogue.")).toBeTruthy()
  rerender(<DeckBuilderPage id="new" tournament="expired" />)
  expect(await screen.findByText(/no longer in the tournament snapshot/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: labels.saveDeck })).toBeNull()
})

test("deck browsing preserves usage, exclusions can be cleared, and a battlefield opens historical analysis", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: "Card usage" }))
  await user.click(screen.getByRole("button", { name: "View decks using Defy" }))
  expect(screen.getByText("1 deck · 1 event")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Card usage" }))
  expect(screen.getByText("7.7%")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Exclude Defy from results" }))
  expect(screen.getByText("Without Defy")).toBeTruthy()
  await user.click(screen.getByText("Without Defy"))
  await user.click(screen.getByRole("radio", { name: "Battlefields" }))
  expect(screen.getByText(/13 recorded battlefield sections/)).toBeTruthy()
  await user.click(screen.getByRole("button", { name: labels.deckAsGrid }))
  await user.click(screen.getByRole("button", { name: "History for Battlefield" }))
  expect(await screen.findByText(/Weekly inclusion/)).toBeTruthy()
  await user.keyboard("{Escape}")
})

test("sample settings, coverage and an independent deck preview open with the kit", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: "Coverage" }))
  expect(screen.getByText("Coverage & exclusions")).toBeTruthy()
  expect(screen.queryByRole("button", { name: /Refresh tournament/ })).toBeNull()
  await user.keyboard("{Escape}")
  await user.click(screen.getByRole("button", { name: labels.tournamentFilters }))
  await user.click(screen.getByRole("button", { name: "Sample settings" }))
  await user.click(screen.getByRole("button", { name: "Clear events" }))
  await user.click(screen.getByRole("button", { name: "Apply sample" }))
  expect(screen.getByText("No decks match these filters.")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: labels.resetTournaments }))
  await user.click(screen.getByRole("button", { name: /^Preview Riven.*#2 at/ }))
  await user.click(screen.getByRole("button", { name: labels.deckAsList }))
  expect(screen.getByRole("heading", { name: /Main deck.*39/ })).toBeTruthy()
  for (const name of ["Stats", "Sample hand", "Deck"]) {
    const tab = screen.getByRole("tab", { name })
    await user.click(tab)
    expect(tab.getAttribute("aria-selected")).toBe("true")
  }
  expect(mutations["decks:save"]).not.toHaveBeenCalled()
  await user.keyboard("{Escape}")
  expect(screen.getByRole("button", { name: /^View Riven.*#1 at/ }).getAttribute("aria-pressed")).toBe("false")
})

test("the agent can change impact sorting and deck grouping without changing the source sample", async () => {
  const user = userEvent.setup()
  const records = file.legends[legend].lists.map((list, i) => ({
    ...list, tournament: { ...list.tournament, record: { wins: i ? 1 : 3, losses: i ? 3 : 1, draws: 0, byes: 0, scope: "unknown" } },
  }))
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...file, legends: { [legend]: { lists: records } } })))
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: /^View Riven.*#1 at/ }))
  await user.click(screen.getByRole("tab", { name: "Card usage" }))
  const result = await agent.act({ steps: [
    { ref: "Performance", action: "setValue", args: ["Highest impact"] },
    { ref: "Group by deck", action: "press" },
  ] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(await screen.findByText("+50.0 pp")).toBeTruthy()
  expect(screen.getByText("Outside selected deck")).toBeTruthy()
  expect(screen.getByText("13 decks in sample")).toBeTruthy()
})

test("keyboard users can inspect runes and copy distributions without leaving the comparison", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: /^View Riven.*#1 at/ }))
  await user.click(screen.getByRole("tab", { name: "Card usage" }))
  const identities = screen.getByRole("button", { name: labels.tournamentIdentity })
  identities.focus()
  await user.keyboard("{Enter}")
  expect(await screen.findByText("Calm Rune")).toBeTruthy()
  await user.keyboard("{Escape}")
  expect(document.activeElement).toBe(identities)
  const copies = screen.getByRole("button", { name: labels.tournamentCopies("Defy") })
  copies.focus()
  await user.keyboard("{Enter}")
  expect(screen.getByText("Copy distribution · Defy")).toBeTruthy()
  await user.keyboard("{Escape}")
  expect(document.activeElement).toBe(copies)
})

test("the compact deck pane shares viewer filters and keeps the selected deck intact", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: /^View Riven.*#1 at/ }))
  await user.click(screen.getByRole("button", { name: labels.deckAsList }))
  await user.click(screen.getByRole("button", { name: labels.deckFilters(0) }))
  const result = await agent.act({ steps: [{ ref: labels.tournamentSection, action: "setValue", args: ["Battlefields"] }] })
  expect(result.ok, result.error?.message).toBe(true)
  await user.keyboard("{Escape}")
  expect(screen.getByRole("heading", { name: "Battlefields" })).toBeTruthy()
  expect(screen.queryByRole("heading", { name: /Main deck/ })).toBeNull()
  expect(screen.getByRole("button", { name: labels.deckFilters(1) })).toBeTruthy()
  await user.click(screen.getByRole("button", { name: labels.copyTournamentList }))
  expect(await navigator.clipboard.readText()).toContain("3 Defy")
  expect(mutations["decks:save"]).not.toHaveBeenCalled()
})

test("resetting the sample restores all imported dates while keeping the finish filter", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: labels.tournamentFilters }))
  const result = await agent.act({ steps: [{ ref: labels.tournamentFinish, action: "setValue", args: ["Winners"] }] })
  expect(result.ok, result.error?.message).toBe(true)
  await user.click(screen.getByRole("button", { name: labels.tournamentSample }))
  await user.click(screen.getByRole("button", { name: "Last 7 days" }))
  await user.click(screen.getByRole("button", { name: "Reset sample settings" }))
  expect(screen.getByText("Events · 1 of 1")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Apply sample" }))
  expect(screen.getByText("1 deck · 1 event")).toBeTruthy()
})

test("the event menu identifies a tournament by name, date and attendance", async () => {
  const user = userEvent.setup()
  render(<TournamentsPage />)
  await user.click(await screen.findByRole("button", { name: labels.tournamentFilters }))
  await user.click(screen.getByRole("combobox", { name: labels.tournamentEvent }))
  expect(screen.getByText("10 Oct 2026 · 32 players")).toBeTruthy()
  await user.click(screen.getByText("Test Cup"))
  expect(screen.getByRole("combobox", { name: labels.tournamentEvent }).textContent).toContain("Test Cup")
})

test("the snapshot and allowed player names load when empty query values are dropped", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const params = new URL(url, "https://example.test").searchParams
    if (params.get("snapshot")) return Response.json({ ...file, events: [{ ...file.events[0], id: "cup" }] })
    if (params.get("players")) return Response.json({ list0: "Test Player" })
    return Response.json({ allowed: true, batches: [], live: false })
  }))
  render(<TournamentsPage />)
  expect(await screen.findByText(/Test Player/)).toBeTruthy()
})

test("a feed response in place of the snapshot offers a retry without crashing", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ allowed: false, batches: [], live: false }))
  render(<TournamentsPage />)
  await userEvent.click(await screen.findByRole("button", { name: labels.retryTournamentLists }))
  expect(await screen.findByRole("button", { name: labels.nextDecks })).toBeTruthy()
})

test("a visitor opening a tournament link never requests a snapshot or feed", () => {
  session.me = null
  render(<TournamentsPage />)
  expect(screen.getByRole("button", { name: labels.signIn })).toBeTruthy()
  expect(fetch).not.toHaveBeenCalled()
})

test("selecting a result moves the whole-row highlight and sign-out clears the inspector", async () => {
  const { rerender } = render(<TournamentsPage />)
  const first = await screen.findByRole("button", { name: /^View Riven.*#1 at/ })
  const second = screen.getByRole("button", { name: /^View Riven.*#2 at/ })
  const row = (button: HTMLElement) => button.closest('[data-slot="item"]')!
  expect(row(first).hasAttribute("data-picked")).toBe(false)
  const ref = second.getAttribute("aria-label")!
  const result = await agent.act({ steps: [{ ref, action: "press" }] })
  expect(result.ok, result.error?.message).toBe(true)
  await userEvent.click(await screen.findByRole("button", { name: labels.tournamentResults }))
  const selected = screen.getByRole("button", { name: ref })
  expect(row(screen.getByRole("button", { name: /^View Riven.*#1 at/ })).hasAttribute("data-picked")).toBe(false)
  expect(row(selected).hasAttribute("data-picked")).toBe(true)
  expect(selected.getAttribute("aria-pressed")).toBe("true")
  expect(fetch).toHaveBeenCalledTimes(1)
  session.me = null
  rerender(<TournamentsPage />)
  expect(screen.queryByRole("button", { name: /^View Riven/ })).toBeNull()
})
