import type { AnalysisEntry as Entry } from "./types";

export function deckRecord(entry: Pick<Entry, "record">) {
  const r = entry.record;
  if (r.wins === null && r.losses === null && r.draws === null)
    return "Record unavailable";
  return `${r.wins ?? "–"} W / ${r.losses ?? "–"} L / ${r.draws ?? "–"} D${r.byes !== null ? ` · ${r.byes} ${r.byes === 1 ? "bye" : "byes"}` : ""}${r.scope !== "unknown" ? ` · ${r.scope === "swiss" ? "Swiss record" : "Overall record"}` : ""}`;
}
