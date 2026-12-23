import { auth } from "@clerk/nextjs/server"
import { fetchQuery } from "convex/nextjs"
import { cacheLife } from "next/cache"
import { readFile, stat } from "node:fs/promises"
import { api } from "../../../../convex/_generated/api"
import { retryAfter } from "./read-limit"

const headers = { "Cache-Control": "private, no-store", "Content-Type": "application/json" }

async function manifest() {
  "use cache"
  cacheLife({ revalidate: 900, expire: 3600 })
  return fetchQuery(api.tournaments.feed.manifest, { secret: process.env.TOURNAMENT_FEED_SECRET! })
}

// Imports assign a new batch ID whenever a list changes. Cache the source, then redact for each request.
async function savedBatch(batch: string) {
  "use cache"
  cacheLife("days")
  let raw = ""
  for (let index = 0, count = 1; index < count; index++) {
    const chunk = await fetchQuery(api.tournaments.feed.chunk, { secret: process.env.TOURNAMENT_FEED_SECRET!, batch, index })
    raw += chunk.payload
    count = chunk.count
  }
  return raw
}

export async function GET(request: Request) {
  const { userId } = await auth()
  if (!userId) return new Response(null, { status: 401, headers })

  const limit = (resource: string) => {
    const seconds = retryAfter(userId, resource)
    if (seconds) return new Response(null, { status: 429, headers: { ...headers, "Retry-After": String(seconds) } })
  }

  const params = new URL(request.url).searchParams
  if (params.has("snapshot")) {
    const limited = limit("snapshot")
    if (limited) return limited
    const path = "scripts/replay-data/tournament-field.json"
    const file = await stat(path)
    const etag = `W/"${file.size}-${file.mtimeMs}"`
    const snapshotHeaders = { ...headers, "Cache-Control": "private, no-cache", ETag: etag }
    if (request.headers.get("If-None-Match") === etag) {
      return new Response(null, { status: 304, headers: snapshotHeaders })
    }
    return new Response(await readFile(path, "utf8"), { headers: snapshotHeaders })
  }

  const allowed = !!process.env.TOURNAMENT_PLAYER_VIEWERS?.split(",").map(id => id.trim()).includes(userId)
  if (params.has("players")) {
    if (!allowed) return new Response(null, { status: 403, headers })
    const limited = limit("players")
    if (limited) return limited
    const players = await readFile(".tournament-players.json", "utf8").catch(() => "{}")
    return new Response(players, { headers })
  }

  const batch = params.get("batch")
  if (batch === null) {
    const limited = limit("manifest")
    if (limited) return limited
  }
  const live = !!process.env.TOURNAMENT_FEED_SECRET
  const feed = live ? await manifest() : { batches: [] as string[] }
  if (batch === null) return Response.json({ ...feed, allowed, live }, { headers })
  if (!feed.batches.includes(batch)) return new Response(null, { status: 404, headers })

  const limited = limit(batch)
  if (limited) return limited
  const { details, lists, names, players } = JSON.parse(await savedBatch(batch))
  return Response.json({ details, lists, names, players: allowed ? players : {} }, { headers })
}
