import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import { importSettingsSchema } from "../../src/core/rift/domain/import-settings";
import { emptySummary, assertLease, budget, readState, writeState, scheduleEvent, BACKFILL_KEY, type HistoricalBackfill, type Discovery } from "./lib";

import type { Tournament } from "../../src/core/rift/domain/types";

// Evidence is independent of snapshot cleanup and never exposed by dataset APIs.
export const archiveSource = internalMutation({
  args: { token: v.string(), hash: v.string(), eventId: v.string(), resource: v.string(),
    index: v.number(), chunks: v.number(), payload: v.string() },
  handler: async (ctx, { token, ...evidence }) => {
    await assertLease(ctx, token);
    if (await ctx.db.query("sourceKeys").withIndex("by_hash", q => q.eq("hash", evidence.hash).eq("index", evidence.index)).unique()) return;
    const previous = await ctx.db.query("sourceEvidence").withIndex("by_hash",
      q => q.eq("hash", evidence.hash).eq("index", evidence.index)).unique();
    if (!previous) await ctx.db.insert("sourceEvidence", { ...evidence, capturedAt: Date.now() });
    await ctx.db.insert("sourceKeys", { hash: evidence.hash, index: evidence.index });
  },
});

export const sourcePage = internalQuery({
  args: { hash: v.string(), index: v.number() },
  handler: async (ctx, { hash, index }) => ctx.db.query("sourceEvidence")
    .withIndex("by_hash", q => q.eq("hash", hash).gte("index", index)).take(4),
});

export const state = internalQuery({
  args: {},
  handler: async ctx => ({
    enabled: await readState(ctx, "enabled", true),
    discovery: await readState<Discovery>(ctx, "discovery", { at: 0, ids: [] }),
    discoveryRetryAt: await readState(ctx, "discoveryRetryAt", 0),
    events: (await ctx.db.query("eventSchedule").collect()).map(e => ({ id: e.eventId, importedAt: e.importedAt, nextRefresh: e.nextRefresh, settlesAt: e.settlesAt })),
    attempts: await readState<Record<string, number>>(ctx, "attempts", {}),
    budget: await budget(ctx),
  }),
});
export const backfillState = internalQuery({
  args: {},
  handler: async (ctx): Promise<HistoricalBackfill | null> => readState(ctx, BACKFILL_KEY, null),
});
export const checkpointBackfill = internalMutation({
  args: { token: v.string(), value: v.string(), delay: v.number() },
  handler: async (ctx, { token, value, delay }) => {
    await assertLease(ctx, token);
    const job = JSON.parse(value) as HistoricalBackfill;
    await writeState(ctx, BACKFILL_KEY, job);
    if (job.status === "running") await ctx.scheduler.runAfter(delay, internal.tournaments.imports.backfill, {});
  },
});
export const acquire = internalMutation({
  args: {},
  handler: async ctx => {
    const current = await readState(ctx, "lease", { token: "", until: 0 });
    if (current.until > Date.now()) return null;
    const token = crypto.randomUUID();
    await writeState(ctx, "lease", { token, until: Date.now() + 180000 });
    return token;
  },
});
export const release = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const current = await readState(ctx, "lease", { token: "", until: 0 });
    if (current.token === token) await writeState(ctx, "lease", { token: "", until: 0 });
  },
});
export const reserve = internalMutation({
  args: { automatic: v.boolean() },
  handler: async (ctx, { automatic }) => {
    const b = await budget(ctx);
    if (b.total >= 100 || (automatic && b.automatic >= 40)) return false;
    const expired = await ctx.db.query("requests").withIndex("by_time", q => q.lte("at", Date.now() - 3600000)).collect();
    for (const row of expired) await ctx.db.delete(row._id);
    await ctx.db.insert("requests", { at: Date.now(), automatic });
    return true;
  },
});
export const setState = internalMutation({
  args: { token: v.string(), key: v.string(), value: v.string() },
  handler: async (ctx, args) => {
    await assertLease(ctx, args.token);
    await writeState(ctx, args.key, JSON.parse(args.value));
    if (args.key === "discovery") await writeState(ctx, "lastDiscovery", (JSON.parse(args.value) as Discovery).at);
  },
});
export const unchanged = internalMutation({
  args: { token: v.string(), eventId: v.string(), contentHash: v.string(), nextRefresh: v.number() },
  handler: async (ctx, args) => {
    await assertLease(ctx, args.token);
    const event = await ctx.db.query("events").withIndex("by_event", q => q.eq("eventId", args.eventId)).unique();
    if (!event || event.contentHash !== args.contentHash) return false;
    await scheduleEvent(ctx, JSON.parse(event.metadata), event.endDate ?? null, args.nextRefresh);
    return true;
  },
});
export const addChunk = internalMutation({
  args: { token: v.string(), batch: v.string(), index: v.number(), payload: v.string() },
  handler: async (ctx, { token, ...chunk }) => {
    await assertLease(ctx, token);
    await ctx.db.insert("entryChunks", chunk);
    // Cleans up abandoned staging data as well as replaced snapshots.
    if (chunk.index === 0) await ctx.scheduler.runAfter(48 * 3600000, internal.tournaments.store.cleanup, { batch: chunk.batch });
  },
});
export const commit = internalMutation({
  args: {
    token: v.string(), eventId: v.string(), metadata: v.string(), batch: v.string(),
    chunkCount: v.number(), entryCount: v.number(), nextRefresh: v.number(),
    endDate: v.optional(v.union(v.number(), v.null())),
    contentHash: v.optional(v.string()),
  },
  handler: async (ctx, { token, ...event }) => {
    await assertLease(ctx, token);
    const chunks = await ctx.db.query("entryChunks").withIndex("by_batch", q => q.eq("batch", event.batch)).collect();
    if (chunks.length !== event.chunkCount || chunks.some((c, i) => c.index !== i)) throw new Error("Incomplete snapshot");
    const previous = await ctx.db.query("events").withIndex("by_event", q => q.eq("eventId", event.eventId)).unique();
    if (previous) {
      await ctx.db.patch(previous._id, event);
      await ctx.db.insert("snapshotExpiry", { batch: previous.batch, deleteAfter: Date.now() + 48 * 3600000 });
      await ctx.scheduler.runAfter(48 * 3600000, internal.tournaments.store.cleanup, { batch: previous.batch });
    } else await ctx.db.insert("events", event);
    await scheduleEvent(ctx, JSON.parse(event.metadata), event.endDate ?? null, event.nextRefresh);
    await writeState(ctx, "datasetRevision", crypto.randomUUID());
  },
});
export const cleanup = internalMutation({
  args: { batch: v.string() },
  handler: async (ctx, { batch }) => {
    // Keep committed batches, including ones whose staging cleanup fires later.
    if (await ctx.db.query("events").withIndex("by_batch", q => q.eq("batch", batch)).first()) return;
    // A staging cleanup may fire shortly after replacement. Respect the actual
    // retirement time, including for cleanup jobs scheduled before this policy.
    const expiry = await ctx.db.query("snapshotExpiry").withIndex("by_batch", q => q.eq("batch", batch)).unique();
    if (expiry && expiry.deleteAfter > Date.now()) {
      await ctx.scheduler.runAfter(expiry.deleteAfter - Date.now(), internal.tournaments.store.cleanup, { batch });
      return;
    }
    const chunks = await ctx.db.query("entryChunks").withIndex("by_batch", q => q.eq("batch", batch)).take(20);
    for (const chunk of chunks) await ctx.db.delete(chunk._id);
    if (chunks.length === 20) await ctx.scheduler.runAfter(0, internal.tournaments.store.cleanup, { batch });
    else if (expiry) await ctx.db.delete(expiry._id);
  },
});
export const tournaments = internalQuery({
  args: {},
  handler: async ctx => (await ctx.db.query("events").collect()).map(e => JSON.parse(e.metadata) as Tournament),
});
export const stateValue = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, { key }) => readState<unknown>(ctx, key, null),
});

export const indexCards = internalMutation({
  args: { keys: v.array(v.string()) },
  handler: async (ctx, { keys }) => {
    for (const key of keys) {
      if (!await ctx.db.query("tournamentCards").withIndex("by_key", q => q.eq("key", key)).first())
        await ctx.db.insert("tournamentCards", { key })
    }
  },
})
export const unknownKeys = internalQuery({
  args: { keys: v.array(v.string()) },
  handler: async (ctx, { keys }) => (await Promise.all(keys.map(async key =>
    await ctx.db.query("tournamentCards").withIndex("by_key", q => q.eq("key", key)).unique() ? null : key))).filter(key => key !== null),
});

export const startBackfill = internalMutation({
  args: {},
  handler: async (ctx): Promise<HistoricalBackfill> => {

    if (!process.env.TOPDECK_API_KEY?.trim()) throw new Error("TopDeck key is not configured");
    const existing = await readState<HistoricalBackfill | null>(ctx, BACKFILL_KEY, null);
    if (existing) {
      if (existing.status === "failed") {
        existing.status = "running";
        existing.endedAt = null;
        existing.lastError = null;
        await writeState(ctx, BACKFILL_KEY, existing);
      }
      if (existing.status === "running") await ctx.scheduler.runAfter(0, internal.tournaments.imports.backfill, {});
      return existing;
    }
    const job: HistoricalBackfill = {
      status: "running", startedAt: new Date().toISOString(), endedAt: null,
      pending: null, total: 0, completed: 0, failures: [], lastError: null,
    };
    await writeState(ctx, BACKFILL_KEY, job);
    await ctx.scheduler.runAfter(0, internal.tournaments.imports.backfill, {});
    return job;
  },
});
export const setEnabled = internalMutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, { enabled }) => {

    await writeState(ctx, "enabled", enabled);
  },
});
export const startImport = internalMutation({
  args: { settings: v.string() },
  handler: async (ctx, { settings: input }) => {

    if (!process.env.TOPDECK_API_KEY?.trim()) throw new Error("TopDeck key is not configured");
    const settings = importSettingsSchema.parse(JSON.parse(input));
    const lease = await readState(ctx, "lease", { token: "", until: 0 });
    if (lease.until > Date.now()) throw new Error("Another import is running. Wait for it to finish.");
    const token = crypto.randomUUID(), summary = emptySummary(settings);
    await writeState(ctx, "lease", { token, until: Date.now() + 180000 });
    await writeState(ctx, "latestImport", summary);
    await ctx.scheduler.runAfter(0, internal.tournaments.imports.run, { token, settings: JSON.stringify(settings), automatic: false });
    return summary;
  },
});
