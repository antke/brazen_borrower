import { v } from "convex/values"
import { query } from "../_generated/server"
import { readState } from "./lib"

function authorize(secret: string) {
  if (!secret || secret !== process.env.TOURNAMENT_FEED_SECRET) throw new Error("Unauthorized")
}

export const manifest = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    authorize(secret)
    return {
      batches: (await ctx.db.query("events").collect()).map(e => e.batch),
      lastDiscovery: await readState(ctx, "lastDiscovery", 0),
      error: await readState<string | null>(ctx, "syncError", null),
    }
  },
})

export const chunk = query({
  args: { secret: v.string(), batch: v.string(), index: v.number() },
  handler: async (ctx, { secret, batch, index }) => {
    authorize(secret)
    const event = await ctx.db.query("events").withIndex("by_batch", q => q.eq("batch", batch)).unique()
    if (!event || index >= event.chunkCount) throw new Error("Snapshot expired")
    const row = await ctx.db.query("entryChunks").withIndex("by_batch", q => q.eq("batch", batch).eq("index", index)).unique()
    if (!row) throw new Error("Incomplete snapshot")
    return { payload: row.payload, count: event.chunkCount }
  },
})
