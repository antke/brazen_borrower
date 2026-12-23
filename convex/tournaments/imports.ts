"use node";
import { DISCOVERY_INTERVAL, refreshInterval } from "../../src/core/rift/domain/refresh-policy";
import { createHash } from "node:crypto";
import { snapshotContent } from "../../src/core/rift/domain/snapshot-content";
import { v } from "convex/values";
import { internalAction, type ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { createClient, safeError, ProviderError } from "../../src/core/rift/topdeck/network";
import { BudgetError } from "../../src/core/rift/domain/import-errors";
import { importSettingsSchema } from "../../src/core/rift/domain/import-settings";
import { discoveryBody, detailBody, newest, parseEvents, supportedEvent } from "../../src/core/rift/topdeck/envelope";
import { normalizeEvent } from "../../src/core/rift/topdeck/snapshot";
import { projectEvent } from "../../src/core/rift/project.mjs";
import { entryId } from "../../src/core/rift/domain/normalize";
import type { ImportSummary, Entry } from "../../src/core/rift/domain/types";
import type { Snapshot } from "../../src/core/rift/domain/types";
import { captureResponses, evidenceChunks, sourceEvidence, type SourceEvidence } from "../../src/core/rift/topdeck/evidence";
import type { HistoricalBackfill } from "./lib";
import { isRiotEvent } from "../../src/core/rift/domain/types";
import { RIOT_SITEMAP, duplicateTopDeckEvent, organizedPlayArticles, parseArticle, riotSnapshot } from "../../src/core/rift/riot/articles";

async function archiveSource(ctx: ActionCtx, token: string, evidence: SourceEvidence) {
  // At most 240 KB of UTF-8 per chunk, including non-ASCII card/player names.
  const chunks = evidenceChunks(evidence.payload);
  for (const [index, payload] of chunks.entries()) {
    await ctx.runMutation(internal.tournaments.store.archiveSource, {
      token, ...evidence, index, chunks: chunks.length, payload,
    });
  }
}

function client(ctx: ActionCtx, automatic: boolean) {
  return createClient({ automatic, reserve: async () => {
    if (!await ctx.runMutation(internal.tournaments.store.reserve, { automatic })) throw new BudgetError(
      "Hourly request budget reached. Pending events will resume as requests expire from the rolling hour.");
  } });
}
async function setState(ctx: ActionCtx, token: string, key: string, value: unknown) {
  await ctx.runMutation(internal.tournaments.store.setState, { token, key, value: JSON.stringify(value) });
}
async function saveSnapshot(ctx: ActionCtx, token: string, snapshot: Snapshot) {
  const { event, entries } = snapshot;
  if (!snapshot.complete || new Set(entries.map(e => e.playerId)).size !== entries.length ||
      entries.some(e => e.tournamentId !== event.id || e.id !== entryId(event.id, e.playerId)) ||
      entries.length + (event.exclusions.missing_player_id ?? 0) !== event.sourceRows) {
    throw new ProviderError("Snapshot failed completeness validation; previous data retained.");
  }
  const contentHash = createHash("sha256").update(snapshotContent(event, entries)).digest("hex");
  const endDate = (snapshot.raw as { info?: { endDate?: number } }).info?.endDate ?? null;
  // Riot articles are never refreshed through TopDeck.
  const interval = isRiotEvent(event.id) ? Infinity : refreshInterval(event, endDate, Date.now());
  const nextRefresh = Number.isFinite(interval) ? Date.now() + interval : Number.MAX_SAFE_INTEGER;
  if (await ctx.runMutation(internal.tournaments.store.unchanged, { token, eventId: event.id, contentHash, nextRefresh })) return;
  const batch = crypto.randomUUID();
  const names: string[] = [];
  const ids = new Map<string, number>();
  const projection = projectEvent(event, entries, (name: string) => {
    if (!ids.has(name)) ids.set(name, names.push(name) - 1);
    return ids.get(name)!;
  });
  const payload = JSON.stringify({ names, ...projection });
  const chunks = evidenceChunks(payload);
  for (const [index, part] of chunks.entries()) {
    await ctx.runMutation(internal.tournaments.store.addChunk, { token, batch, index, payload: part });
  }
  if (!isRiotEvent(event.id)) {
    const keys = [...new Set(entries.flatMap(e => [...e.main, ...Object.values(e.otherZones).flat()].map(c => c.cardKey)))];
    for (let i = 0; i < keys.length; i += 100)
      await ctx.runMutation(internal.tournaments.store.indexCards, { keys: keys.slice(i, i + 100) });
  }
  await ctx.runMutation(internal.tournaments.store.commit, {
    token, eventId: event.id, metadata: JSON.stringify(event), batch, chunkCount: chunks.length,
    entryCount: entries.length, nextRefresh, contentHash, endDate,
  });
}
async function importRun(ctx: ActionCtx, token: string, input: string, automatic: boolean) {
  const settings = importSettingsSchema.parse(JSON.parse(input));
  const summary: ImportSummary = {
    id: crypto.randomUUID(), settings, startedAt: new Date().toISOString(), endedAt: null,
    discovered: 0, alreadyImported: 0, remainingEvents: 0, eventResults: [], selectedIds: [],
    importedIds: [], sourceRows: 0, eligible: 0, exclusions: {}, errors: [],
  };
  try {
    await setState(ctx, token, "latestImport", summary);
    const request = client(ctx, automatic), deadline = Date.now() + 120000;
    const discovered = parseEvents(await request(
      settings.eventIds ? { TID: settings.eventIds, columns: ["id"], rounds: false } :
        discoveryBody(settings.days, settings.minPlayers), deadline));
    if (new Set(discovered.map(e => e.TID)).size !== discovered.length) throw new ProviderError("Discovery contains duplicate events.");
    const candidates = newest(discovered.filter(supportedEvent));
    summary.discovered = candidates.length;
    if (settings.eventIds?.some(id => !candidates.some(e => e.TID === id))) throw new ProviderError("An explicit event is outside the supported discovery sample.");
    const state = await ctx.runQuery(internal.tournaments.store.state, {});
    const saved = new Map(state.events.map(e => [e.id, e.importedAt]));
    summary.alreadyImported = candidates.filter(e => saved.has(e.TID)).length;
    const pending = candidates.filter(e => settings.eventIds ? settings.eventIds.includes(e.TID) :
      settings.mode === "expand" ? !saved.has(e.TID) : saved.has(e.TID));
    if (settings.mode === "refresh") pending.sort((a, b) => (saved.get(a.TID) ?? "").localeCompare(saved.get(b.TID) ?? "") ||
      b.startDate - a.startDate || a.TID.localeCompare(b.TID));
    summary.remainingEvents = pending.length;
    const selected = pending.slice(0, settings.maxEvents);
    summary.selectedIds = selected.map(e => e.TID);
    for (const event of selected) {
      try {
        await archiveSource(ctx, token, sourceEvidence(event.TID, "discovery", event));
        const eventRequest = captureResponses(request, event.TID, evidence => archiveSource(ctx, token, evidence));
        const full = parseEvents(await eventRequest(detailBody([event.TID]), deadline));
        if (full.length !== 1 || full[0].TID !== event.TID || !supportedEvent(full[0])) throw new ProviderError("Event identity or scope changed.");
        const snapshot = await normalizeEvent(full[0], { request: eventRequest, deadline, discovery: event });
        await saveSnapshot(ctx, token, snapshot);
        summary.importedIds.push(event.TID); summary.remainingEvents!--;
        const eligible = snapshot.entries.filter(e => e.mainEligible).length;
        summary.eventResults!.push({ id: event.TID, name: snapshot.event.name, sourceRows: snapshot.event.sourceRows, eligible });
        summary.sourceRows += snapshot.event.sourceRows; summary.eligible += eligible;
        for (const [reason, count] of Object.entries(snapshot.event.exclusions)) {
          const key = reason as keyof typeof summary.exclusions;
          summary.exclusions[key] = (summary.exclusions[key] ?? 0) + (count ?? 0);
        }
      } catch (error) {
        summary.errors.push({ eventId: event.TID, message: safeError(error) });
        if (error instanceof BudgetError || Date.now() >= deadline) break;
      } finally {
        // Only recent failures need to survive in the retry map.
        const attempts = Object.fromEntries(Object.entries(state.attempts).filter(([, at]) => at > Date.now() - 3600000));
        attempts[event.TID] = Date.now();
        state.attempts = attempts;
        await setState(ctx, token, "attempts", attempts);
      }
      await setState(ctx, token, "latestImport", summary);
    }
  } catch (error) {
    summary.errors.push({ eventId: null, message: safeError(error) });
  } finally {
    summary.endedAt = new Date().toISOString();
    await setState(ctx, token, "latestImport", summary);
    if (automatic) await setState(ctx, token, "syncError", summary.errors.map(e => e.message).join(" ") || null);
  }
  return summary;
}
export const backfill = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const current = await ctx.runQuery(internal.tournaments.store.backfillState, {});
    if (!current || current.status !== "running") return;
    const token = await ctx.runMutation(internal.tournaments.store.acquire, {});
    if (!token) {
      await ctx.scheduler.runAfter(60000, internal.tournaments.imports.backfill, {});
      return;
    }
    let job: HistoricalBackfill | null = null;
    let delay = 1000;
    try {
      job = await ctx.runQuery(internal.tournaments.store.backfillState, {});
      if (!job || job.status !== "running") return;
      const state = await ctx.runQuery(internal.tournaments.store.state, {});
      if (state.budget.total >= 96) {
        delay = 3600000;
        job.lastError = "Waiting for the shared hourly request budget.";
      } else if (job.pending === null) {
        const discovered = newest(parseEvents(await client(ctx, false)(discoveryBody(730, 16), Date.now() + 25000)).filter(supportedEvent));
        const saved = state.events.filter(event => !isRiotEvent(event.id))
          .sort((a, b) => a.importedAt.localeCompare(b.importedAt)).map(event => event.id);
        job.pending = [...new Set([...saved, ...discovered.map(event => event.TID)])];
        job.total = job.pending.length;
        job.lastError = null;
      } else if (job.pending.length) {
        const eventId = job.pending[0];
        const summary = await importRun(ctx, token, JSON.stringify({ eventIds: [eventId], maxEvents: 1 }), false);
        const budgetError = summary.errors.find(error => error.message.startsWith("Hourly request budget reached."));
        if (budgetError) {
          delay = 3600000;
          job.lastError = budgetError.message;
        } else {
          job.pending.shift();
          job.completed += summary.importedIds.length;
          job.failures.push(...summary.errors.map(error => ({ ...error, eventId: error.eventId ?? eventId })));
          job.lastError = null;
        }
      }
      if (job.pending?.length === 0) {
        job.status = "complete";
        job.endedAt = new Date().toISOString();
      }
    } catch (error) {
      if (job) {
        if (error instanceof BudgetError) {
          delay = 3600000;
          job.lastError = safeError(error);
        } else {
          job.status = "failed";
          job.endedAt = new Date().toISOString();
          job.lastError = safeError(error);
        }
      }
    } finally {
      try {
        if (job) {
          await ctx.runMutation(internal.tournaments.store.checkpointBackfill, { token, value: JSON.stringify(job), delay });
        }
      } finally {
        await ctx.runMutation(internal.tournaments.store.release, { token });
      }
    }
  },
});
export const run = internalAction({
  args: { token: v.string(), settings: v.string(), automatic: v.boolean() },
  handler: async (ctx, { token, settings, automatic }): Promise<void> => {
    try { await importRun(ctx, token, settings, automatic); }
    finally { await ctx.runMutation(internal.tournaments.store.release, { token }); }
  },
});
export const tick = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    if (!process.env.TOPDECK_API_KEY?.trim()) return;
    let state = await ctx.runQuery(internal.tournaments.store.state, {});
    if (!state.enabled) return;
    const token = await ctx.runMutation(internal.tournaments.store.acquire, {});
    if (!token) return;
    try {
      if (state.discovery.at + DISCOVERY_INTERVAL <= Date.now() && state.discoveryRetryAt <= Date.now()) {
        await setState(ctx, token, "discoveryRetryAt", Date.now() + DISCOVERY_INTERVAL);
        const events = parseEvents(await client(ctx, true)(discoveryBody(365, 16), Date.now() + 25000)).filter(supportedEvent);
        await setState(ctx, token, "discovery", { at: Date.now(), ids: newest(events).map(e => e.TID) });
      }
      state = await ctx.runQuery(internal.tournaments.store.state, {});
      const saved = new Set(state.events.map(e => e.id));
      const due = state.events.filter(e => e.nextRefresh <= Date.now() && e.settlesAt > Date.now()).sort((a, b) => a.nextRefresh - b.nextRefresh);
      const pending = [...state.discovery.ids.filter(id => !saved.has(id)), ...due.map(e => e.id)];
      const id = pending.find(id => (state.attempts[id] ?? 0) + 3600000 <= Date.now());
      if (id && state.budget.automatic <= 36 && state.budget.total <= 96) {
        await importRun(ctx, token, JSON.stringify({ eventIds: [id], maxEvents: 1 }), true);
      } else if (!id) await setState(ctx, token, "syncError", null);
    } catch (error) {
      await setState(ctx, token, "syncError", safeError(error));
    } finally {
      await ctx.runMutation(internal.tournaments.store.release, { token });
    }
  },
});

type RiotSync = { at: string; imported: string[]; errors: { url: string; message: string }[] };
async function fetchText(url: string) {
  const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new ProviderError(`Riot returned HTTP ${response.status}.`);
  return response.text();
}
/**
 * Imports decklists from Riot organized-play articles. Each article's final outcome is kept in
 * "riotChecked" (URL -> outcome) and never fetched again; only network failures are retried.
 */
export const riotSync = internalAction({
  args: {},
  handler: async (ctx): Promise<RiotSync | null> => {
    if (process.env.RIOT_TOURNAMENT_SYNC !== "1") return null;
    const token = await ctx.runMutation(internal.tournaments.store.acquire, {});
    if (!token) return null;
    const result: RiotSync = { at: new Date().toISOString(), imported: [], errors: [] };
    try {
      const checked = (await ctx.runQuery(internal.tournaments.store.stateValue, { key: "riotChecked" }) ?? {}) as Record<string, string>;
      const pending = organizedPlayArticles(await fetchText(RIOT_SITEMAP)).filter(url => !(url in checked));
      const events = await ctx.runQuery(internal.tournaments.store.tournaments, {});
      // Bounded so one run stays well inside the 180-second import lease.
      for (const url of pending.slice(0, 6)) {
        let html: string;
        try { html = await fetchText(url); }
        catch (error) { result.errors.push({ url, message: safeError(error) }); continue; }
        let outcome: string;
        try {
          const article = parseArticle(url, html);
          const duplicate = article && duplicateTopDeckEvent(article, events);
          const snapshot = article && !duplicate ? riotSnapshot(article) : null;
          if (!article) outcome = "No decklists";
          else if (duplicate) outcome = `Skipped: likely the same event as TopDeck "${duplicate.name}"`;
          else if (!snapshot!.entries.some(entry => entry.mainEligible))
            outcome = `Rejected: none of ${snapshot!.entries.length} lists passed validation; the layout may have changed`;
          else {
            const cards = (entry: Entry) => [...entry.main, ...Object.values(entry.otherZones).flat()];
            const keys = [...new Set(snapshot!.entries.flatMap(entry => cards(entry).map(card => card.cardKey)))];
            const unknown = new Set(await ctx.runQuery(internal.tournaments.store.unknownKeys, { keys }));
            for (const entry of snapshot!.entries) {
              const names = cards(entry).filter(card => unknown.has(card.cardKey)).map(card => card.name);
              if (names.length) entry.warnings.push(`Not seen in TopDeck data, check spelling: ${names.join(", ")}.`);
            }
            try { await saveSnapshot(ctx, token, snapshot!); }
            catch (error) { result.errors.push({ url, message: safeError(error) }); continue; }
            const eligible = snapshot!.entries.filter(entry => entry.mainEligible).length;
            outcome = `Imported ${eligible} of ${snapshot!.entries.length} lists`;
            result.imported.push(url);
          }
        } catch (error) {
          outcome = `Rejected: ${safeError(error)}`;
        }
        checked[url] = outcome;
        await setState(ctx, token, "riotChecked", checked);
      }
    } catch (error) {
      result.errors.push({ url: RIOT_SITEMAP, message: safeError(error) });
    } finally {
      try { await setState(ctx, token, "riotSync", result); }
      finally { await ctx.runMutation(internal.tournaments.store.release, { token }); }
    }
    return result;
  },
});
