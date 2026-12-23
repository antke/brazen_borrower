import { describe, expect, it } from "vitest";
import { deckWinRate, sortDeckEntries } from "@/core/rift/domain/deck-sort";
import type { Entry, Tournament } from "@/core/rift/domain/types";

const entry = (id: string, wins: number | null, losses: number | null, draws: number | null, tournamentId = "new") =>
  ({ id, tournamentId, rank: null, record: { wins, losses, draws, byes: null, scope: "overall" } }) as Entry;
const events = [{ id: "old", startAt: "2026-09-01" }, { id: "new", startAt: "2026-10-01" }] as Tournament[];
const entries = [entry("unknown", null, null, null), entry("high", 8, 1, 1, "old"), entry("low", 2, 6, 2), entry("unplayed", 0, 0, 0)];
const ids = (items: Entry[]) => items.map(item => item.id);

describe("deck sorting", () => {
  it("counts draws as matches and preserves unknown rates", () => {
    expect(deckWinRate(entries[1])).toBe(.8);
    expect(deckWinRate(entries[0])).toBeNull();
    expect(deckWinRate(entries[3])).toBeNull();
    expect(deckWinRate(entry("partial", 3, 1, null))).toBeNull();
  });
  it("keeps unknown rates last in either direction without mutating input", () => {
    expect(ids(sortDeckEntries(entries, events, "winrate-desc"))).toEqual(["high", "low", "unknown", "unplayed"]);
    expect(ids(sortDeckEntries(entries, events, "winrate-asc"))).toEqual(["low", "high", "unknown", "unplayed"]);
    expect(entries[0].id).toBe("unknown");
  });
  it("sorts dates in both directions and breaks rate ties by newest event", () => {
    expect(sortDeckEntries(entries, events, "date-asc")[0].id).toBe("high");
    expect(sortDeckEntries(entries, events, "date-desc").at(-1)?.id).toBe("high");
    const tied = [entry("old", 1, 1, 0, "old"), entry("new", 1, 1, 0)];
    expect(ids(sortDeckEntries(tied, events, "winrate-desc"))).toEqual(["new", "old"]);
  });
});
