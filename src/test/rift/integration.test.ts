import { afterEach, expect, test, vi } from "vitest"
import { GET } from "@/app/api/tournaments/route"
import { projectEvent } from "@/core/rift/project.mjs"
import { comparisonLink, coverage, explorerSearch, readExplorer, reported, browseDecks } from "@/core/tournament-explorer"
import { mergeField, type TournamentField } from "@/core/tournament-field"
import { filterTournaments, initialFilters, tournamentData } from "@/core/tournaments"
import { syntheticSnapshot } from "./fixtures/synthetic"

const { auth, query } = vi.hoisted(() => ({ auth: vi.fn(), query: vi.fn() }))
vi.mock("@clerk/nextjs/server", () => ({ auth }))
vi.mock("convex/nextjs", () => ({ fetchQuery: query }))
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

function batch(id: string) {
  const snapshot = syntheticSnapshot(id)
  snapshot.entries[0].otherZones.sideboard = []
  snapshot.entries[1].otherZones.battlefields = [{ cardKey: "arena", name: "Arena", quantity: 1 }]
  const names: string[] = []
  return { ...projectEvent(snapshot.event, snapshot.entries, (name: string) => names.push(name) - 1), names }
}

test("event refresh replaces old lists, translates indices and separates unreported from empty sideboards", () => {
  const base: TournamentField = { latestEvent: "", events: [], legends: {}, names: ["Unrelated"] }
  const first = batch("a")
  const field = mergeField(base, [first], {})
  const next = mergeField(field, [batch("a"), batch("riot:other")], {})
  const data = tournamentData(next)
  expect(data.all).toHaveLength(4)
  const decks = filterTournaments(data.all, initialFilters)
  expect(decks).toHaveLength(2)
  expect(decks[0].main.get("synthetic flex a")).toBe(2)
  expect(decks[1].field.has("arena")).toBe(true)
  expect(reported(decks[0], "side")).toBe(true)
  expect(reported(decks[1], "side")).toBe(false)
  expect(browseDecks(decks, "side", "", ["defy"])).toEqual([decks[0]])
  expect(coverage(data, initialFilters)).toMatchObject({ rows: 2, lists: 2, events: 1 })
  const custom = { ...initialFilters, selection: "custom", events: data.events.map(e => e.id) }
  expect(filterTournaments(data.all, custom)).toHaveLength(4)
  expect(filterTournaments(data.all, { ...custom, minimum: "128" })).toHaveLength(0)
  expect(filterTournaments(data.all, { ...custom, from: "2200-01-01" })).toHaveLength(0)
  expect(field.names[0]).toBe("Unrelated")
})

const endpoint = "https://example.test/api/tournaments"
const batchId = "a".repeat(36)

test("anonymous tournament requests stop before any feed queries or file access", async () => {
  vi.stubEnv("TOURNAMENT_FEED_SECRET", "test-feed")
  auth.mockResolvedValue({ userId: null })
  for (const suffix of ["", "?snapshot", "?players", "?batch=" + batchId]) {
    const response = await GET(new Request(endpoint + suffix))
    expect(response.status).toBe(401)
    expect(await response.text()).toBe("")
    expect(response.headers.get("Cache-Control")).toContain("no-store")
  }
  expect(query).not.toHaveBeenCalled()
})

test("only published batches are available, and player names require an allowed member", async () => {
  vi.stubEnv("TOURNAMENT_FEED_SECRET", "test-feed")
  vi.stubEnv("TOURNAMENT_PLAYER_VIEWERS", "allowed")
  const data = batch("private-id")
  query.mockImplementation((_, args) => args.batch
    ? { payload: JSON.stringify(data), count: 1 }
    : { batches: [batchId] })
  auth.mockResolvedValue({ userId: "other" })
  expect((await GET(new Request(endpoint + "?batch=" + "b".repeat(36)))).status).toBe(404)
  expect(query).toHaveBeenCalledTimes(1)
  expect((await GET(new Request(endpoint + "?players"))).status).toBe(403)
  const url = endpoint + "?batch=" + batchId
  const restricted = await GET(new Request(url))
  expect(restricted.headers.get("Cache-Control")).toContain("no-store")
  expect((await restricted.json()).players).toEqual({})
  auth.mockResolvedValue({ userId: "allowed" })
  expect((await (await GET(new Request(url))).json()).players).toEqual(data.players)
})

test("builder and explorer links retain sample, zone, selected deck and display choices", () => {
  const link = comparisonLink("Riven, The Exile", "side", "Defy")
  const state = readExplorer(link.split("?")[1])
  expect(state.filters.required).toEqual([{ key: "defy", zone: "side" }])
  expect(state.zone).toBe("side")
  expect(state.picked).toBe("")
  expect(readExplorer("?picked=-&group=true&view=usage")).toMatchObject({ picked: "", group: false, view: "usage" })
  state.picked = "abcd"
  state.exclude = ["test"]
  state.filters.events = ["one", "two"]
  state.filters.selection = "custom"
  state.grid = true
  state.impact = "asc"
  expect(readExplorer(explorerSearch(state))).toEqual(state)
  expect(readExplorer("?zone=invalid&filters=!?")).toEqual(readExplorer(""))
})

test("repeat refreshes are throttled before querying Convex and recover after a minute", async () => {
  vi.stubEnv("TOURNAMENT_FEED_SECRET", "test-feed")
  auth.mockResolvedValue({ userId: "reloading" })
  query.mockResolvedValue({ batches: [] })
  vi.useFakeTimers()
  try {
    for (let i = 0; i < 12; i++) expect((await GET(new Request(endpoint))).status).toBe(200)
    const blocked = await GET(new Request(endpoint + "?refresh=true"))
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get("Retry-After")).toBe("60")
    expect(query).toHaveBeenCalledTimes(12)
    auth.mockResolvedValueOnce({ userId: "independent" })
    expect((await GET(new Request(endpoint))).status).toBe(200)
    vi.advanceTimersByTime(60000)
    expect((await GET(new Request(endpoint))).status).toBe(200)
  } finally {
    vi.useRealTimers()
  }
})

test("reusing an unchanged snapshot still requires a session", async () => {
  const url = endpoint + "?snapshot"
  auth.mockResolvedValue({ userId: "reader" })
  const response = await GET(new Request(url))
  expect(response.status).toBe(200)
  const headers = { "If-None-Match": response.headers.get("ETag")! }
  expect((await GET(new Request(url, { headers }))).status).toBe(304)
  auth.mockResolvedValue({ userId: null })
  expect((await GET(new Request(url, { headers }))).status).toBe(401)
  expect(query).not.toHaveBeenCalled()
})
