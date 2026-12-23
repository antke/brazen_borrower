import type { AnalysisEntry as Entry, Tournament } from "./types";

export type DeckSort = `${"date" | "winrate"}-${"asc" | "desc"}`;

/** Unknown results and unplayed records have no measurable win rate. */
export function deckWinRate({ record }: Pick<Entry, "record">): number | null {
  const { wins, losses, draws } = record;
  if (wins === null || losses === null || draws === null) return null;
  const played = wins + losses + draws;
  return played > 0 ? wins / played : null;
}

export function sortDeckEntries<T extends Entry>(entries: T[], events: Pick<Tournament, "id" | "startAt">[], sort: DeckSort): T[] {
  const dates = new Map(events.map(event => [event.id, event.startAt]));
  return [...entries].sort((a, b) => {
    const date = (dates.get(a.tournamentId) ?? "").localeCompare(dates.get(b.tournamentId) ?? "");
    const rank = a.rank === null ? (b.rank === null ? 0 : 1) : b.rank === null ? -1 : a.rank - b.rank;
    if (sort.startsWith("winrate")) {
      const left = deckWinRate(a), right = deckWinRate(b);
      const rate = left === null ? (right === null ? 0 : 1) : right === null ? -1
        : (sort === "winrate-desc" ? right - left : left - right);
      return rate || -date || rank || a.id.localeCompare(b.id);
    }
    return (sort === "date-desc" ? -date : date) || rank || a.id.localeCompare(b.id);
  });
}
