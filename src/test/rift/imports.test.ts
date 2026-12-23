import { convexTest } from "convex-test"
import { afterEach, expect, test, vi } from "vitest"
import schema from "../../../convex/schema"
import { api, internal } from "../../../convex/_generated/api"
import { mergeField } from "@/core/tournament-field"
import { tournamentData } from "@/core/tournaments"
import observed from "./fixtures/topdeck-observed.json"

declare global {
  interface ImportMeta { glob(pattern: string): Record<string, () => Promise<unknown>> }
}

const modules = import.meta.glob("../../../convex/**/*.ts")
const { feed } = api.tournaments
const { imports, store } = internal.tournaments

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

test("Convex publishes a complete event, retains it on a failed refresh and resumes backfill", async () => {
  vi.useFakeTimers()
  const t = convexTest(schema, modules)
  const secret = "synthetic-feed"
  vi.stubEnv("TOURNAMENT_FEED_SECRET", secret)
  vi.stubEnv("TOPDECK_API_KEY", "synthetic-provider")
  const event = {
    TID: "test-cup", tournamentName: "Test Cup", startDate: Math.floor(Date.now() / 1000) - 86400,
    game: "Riftbound", format: "Constructed", standings: observed.rows,
  }
  let complete = true
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/info")) return Response.json({
      tid: event.TID, startDate: event.startDate, game: event.game, format: event.format, status: "Complete",
    })
    if (url.endsWith("/standings")) return Response.json(complete ? event.standings.map((row, i) => ({ id: row.id, standing: i + 1 })) : [])
    return Response.json([event])
  }))
  await expect(t.query(feed.manifest, { secret: "wrong" })).rejects.toThrow("Unauthorized")
  await t.action(imports.tick, {})
  const first = await t.query(feed.manifest, { secret })
  expect(first.error).toBeNull()
  expect(first.batches).toHaveLength(1)
  const batch = first.batches[0]
  await expect(t.query(feed.chunk, { secret: "", batch, index: 0 })).rejects.toThrow("Unauthorized")
  const chunk = await t.query(feed.chunk, { secret, batch, index: 0 })
  const field = mergeField({ names: [], legends: {}, latestEvent: "" }, [JSON.parse(chunk.payload)], {})
  const data = tournamentData(field)
  expect(data.all.length).toBeGreaterThan(0)
  expect(data.all[0].event.name).toBe("Test Cup")
  expect(data.all[0].player).toBe("Sanitized player 1")
  complete = false
  await t.mutation(store.startImport, { settings: JSON.stringify({ eventIds: [event.TID] }) })
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000))
  expect(await t.query(store.stateValue, { key: "latestImport" })).toMatchObject({ errors: [{ eventId: event.TID }] })
  expect((await t.query(feed.manifest, { secret })).batches).toEqual([batch])
  complete = true
  await t.mutation(store.startBackfill, {})
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000))
  expect(await t.query(store.backfillState, {})).toMatchObject({ status: "complete", completed: 1, failures: [] })
  expect((await t.query(feed.manifest, { secret })).batches).toEqual([batch])
})
