import type { QueryCtx, MutationCtx } from "../_generated/server";
import type { ImportSettings, ImportSummary, Tournament } from "../../src/core/rift/domain/types";
import { EVENT_REFRESH_WINDOW } from "../../src/core/rift/domain/refresh-policy";

export async function readState<T>(ctx: QueryCtx, key: string, fallback: T): Promise<T> {
  const row = await ctx.db.query("state").withIndex("by_key", q => q.eq("key", key)).unique();
  return row ? JSON.parse(row.value) as T : fallback;
}
export async function writeState(ctx: MutationCtx, key: string, value: unknown) {
  const row = await ctx.db.query("state").withIndex("by_key", q => q.eq("key", key)).unique();
  const data = { key, value: JSON.stringify(value) };
  if (row) {
    if (row.value !== data.value) await ctx.db.patch(row._id, data);
  }
  else await ctx.db.insert("state", data);
}
export function emptySummary(settings: ImportSettings): ImportSummary {
  return {
    id: crypto.randomUUID(), settings, startedAt: new Date().toISOString(), endedAt: null,
    discovered: 0, alreadyImported: 0, remainingEvents: 0, eventResults: [],
    selectedIds: [], importedIds: [], sourceRows: 0, eligible: 0, exclusions: {}, errors: [],
  };
}
export async function budget(ctx: QueryCtx) {
  const rows = await ctx.db.query("requests").withIndex("by_time", q => q.gt("at", Date.now() - 3600000)).collect();
  return { total: rows.length, automatic: rows.filter(r => r.automatic).length, totalLimit: 100, automaticLimit: 40 };
}
export async function assertLease(ctx: QueryCtx, token: string) {
  const lease = await readState(ctx, "lease", { token: "", until: 0 });
  if (lease.token !== token || lease.until <= Date.now()) throw new Error("Import lease expired");
}
export type Discovery = { at: number; ids: string[] };
export const BACKFILL_KEY = "historicalBackfillV3";
export type HistoricalBackfill = {
  status: "running" | "complete" | "failed";
  startedAt: string;
  endedAt: string | null;
  pending: string[] | null;
  total: number;
  completed: number;
  failures: { eventId: string | null; message: string }[];
  lastError: string | null;
};

export async function scheduleEvent(ctx: MutationCtx, event: Tournament, endDate: number | null, nextRefresh: number) {
  const row = await ctx.db.query("eventSchedule").withIndex("by_event", q => q.eq("eventId", event.id)).unique();
  const data = { eventId: event.id, importedAt: event.importedAt, nextRefresh,
    settlesAt: (endDate ? endDate * 1000 : Date.parse(event.startAt)) + EVENT_REFRESH_WINDOW };
  if (row) await ctx.db.patch(row._id, data);
  else await ctx.db.insert("eventSchedule", data);
}
