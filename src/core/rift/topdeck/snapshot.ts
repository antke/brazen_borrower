import { verifiedFieldSize } from "./field-size";
import { z } from "zod";
import { ProviderError } from "./network";
import { normalizeSourceRow } from "./normalize";
import type { SourceEvent } from "./envelope";
import type { Snapshot } from "../domain/types";
import type { createClient } from "./network";
type ImportContext = { request: ReturnType<typeof createClient>; deadline: number; discovery: SourceEvent };
import type { ExclusionReason } from "../domain/types";
const infoSchema = z
  .object({
    tid: z.string(),
    game: z.literal("Riftbound"),
    format: z.literal("Constructed"),
    status: z.literal("Complete"),
    startDate: z.number(),
  })
  .passthrough();
const standingsSchema = z.array(
  z
    .object({
      id: z.string().min(1).nullish(),
      standing: z.number().int().positive().optional(),
    })
    .passthrough(),
);
function ids(rows: Record<string, unknown>[]) {
  return rows.map((r) =>
    typeof r.id === "string" && r.id.trim() ? r.id : null,
  );
}
export async function normalizeEvent(
  event: SourceEvent,
  context: ImportContext,
): Promise<Snapshot> {
  const infoRaw = await context.request(null, context.deadline, {
    tid: event.TID,
    resource: "info",
  });
  const info = infoSchema.parse(infoRaw);
  if (info.tid !== event.TID || info.startDate !== event.startDate)
    throw new ProviderError(
      "Event metadata changed during import; retry the event.",
    );
  const standingsRaw = await context.request(null, context.deadline, {
    tid: event.TID,
    resource: "standings",
  });
  const standings = standingsSchema.parse(standingsRaw);
  const arrays = [
    ids(context.discovery.standings),
    ids(event.standings),
    ids(standings),
  ];
  const reference = JSON.stringify([...arrays[0]].sort());
  if (
    arrays.some(
      (a) =>
        a.length !== arrays[0].length ||
        JSON.stringify([...a].sort()) !== reference ||
        new Set(a.filter(Boolean)).size !== a.filter(Boolean).length,
    )
  )
    throw new ProviderError(
      "Event row identities or completeness differ between discovery, bulk and standings. Previous snapshot retained.",
    );
  for (const key of ["hasMore", "nextPage", "nextCursor", "truncated"])
    if (event[key])
      throw new ProviderError(
        "Event response indicates truncation or pagination.",
      );
  const ranks = new Map(
    standings.filter((r) => r.id).map((r) => [r.id!, r.standing ?? null]),
  );
  const exclusions: Partial<Record<ExclusionReason, number>> = {};
  const entries = event.standings.flatMap((row) => {
    const normalized = normalizeSourceRow(event.TID, row);
    if (normalized.reason)
      exclusions[normalized.reason] = (exclusions[normalized.reason] ?? 0) + 1;
    if (!normalized.entry) return [];
    const entry = normalized.entry;
    entry.rank = ranks.get(entry.playerId) ?? null;
    for (const key of ["wins", "losses", "draws", "byes"] as const) {
      const value = row[key];
      entry.record[key] =
        typeof value === "number" && Number.isInteger(value) && value >= 0
          ? value
          : null;
    }
    // Bulk counts are preserved; scope is not inferred from rank or points.
    entry.record.scope = "unknown";
    return [entry];
  });
  const fieldSize = verifiedFieldSize(event, info, standings);
  return {
    complete: true,
    raw: { bulk: event, info: infoRaw, standings: standingsRaw },
    entries,
    event: {
      id: event.TID,
      name: event.tournamentName,
      startAt: new Date(event.startDate * 1000).toISOString(),
      sourceUrl: null,
      game: event.game,
      format: event.format,
      importedAt: new Date().toISOString(),
      sourceRows: event.standings.length,
      fieldSize,
      fieldSizeProvenance: fieldSize === null ? "unknown" : "verified_complete_standings",
      exclusions,
    },
  };
}
