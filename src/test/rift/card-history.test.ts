import { describe, expect, it } from "vitest";
import { cardHistory, weekStart } from "@/core/rift/domain/card-history";
import { syntheticEntry, syntheticEvent } from "./fixtures/synthetic";

const key = "synthetic flex a";
const event = (id: string, date: string) => ({ ...syntheticEvent(id), startAt: `${date}T12:00:00Z` });
describe("card history", () => {
  it("weights deck observations, excludes invalid lists, and preserves empty weeks", () => {
    const events = [event("a", "2026-10-05"), event("b", "2026-10-06"), event("c", "2026-10-19")];
    const entries = [syntheticEntry("alice", "a"), ...Array.from({ length: 3 }, (_, i) => syntheticEntry(`bob${i}`, "b")),
      syntheticEntry("bob", "c"), { ...syntheticEntry("alice", "c"), mainEligible: false }, syntheticEntry("alice", "unknown")];
    const result = cardHistory(events, entries, key, "main");
    expect(result).toMatchObject({ total: 5, included: 1, notIncluded: 4, averageCopies: 2, events: 3, histogram: { 0: 4, 2: 1 } });
    expect(result.timeline).toEqual([
      { date: "2026-10-05", total: 4, included: 1, events: 2, fraction: 0.25 },
      { date: "2026-10-12", total: 0, included: 0, events: 0, fraction: null },
      { date: "2026-10-19", total: 1, included: 0, events: 1, fraction: 0 },
    ]);
  });
  it.each(["sideboard", "battlefields"] as const)("counts empty %s sections but excludes missing sections", (zone) => {
    const a = syntheticEntry("alice"), b = syntheticEntry("bob"), c = syntheticEntry("carol");
    a.otherZones[zone] = [{ cardKey: key, name: "Synthetic Flex A", quantity: 1 }];
    b.otherZones[zone] = [];
    expect(cardHistory([syntheticEvent()], [a, b, c], key, zone)).toMatchObject({ total: 2, included: 1, notIncluded: 1, averageCopies: 1 });
  });
  it("uses Warsaw event dates and Monday weeks across year/DST boundaries", () => {
    expect(weekStart("2026-01-01")).toBe("2025-12-29");
    const result = cardHistory([{ ...syntheticEvent(), startAt: "2026-03-29T22:30:00Z" }], [syntheticEntry()], key, "main");
    expect(result.timeline[0].date).toBe("2026-03-30");
  });
  it("handles no observations and an unplayed card without dividing by zero", () => {
    expect(cardHistory([], [], key, "main")).toMatchObject({ total: 0, averageCopies: null, timeline: [] });
    expect(cardHistory([syntheticEvent()], [syntheticEntry()], "absent", "main")).toMatchObject({ included: 0, total: 1, averageCopies: null, histogram: { 0: 1 } });
  });
});

it('excludes events before release, including earlier in release week, from every statistic', () => {
  const events = [event('old', '2025-12-01'), event('before', '2026-10-22'), event('release', '2026-10-23'), event('later', '2026-11-02')];
  const entries = events.map(e => syntheticEntry('alice', e.id));
  const expected = cardHistory(events.slice(2), entries, key, 'main');
  expected.timeline[0].date = '2026-10-23';
  expect(cardHistory(events, entries, key, 'main', '2026-10-23')).toEqual(expected);
});

it('uses the earliest known printing release and preserves unknown or mixed-set references', async () => {
  const { cardReleaseDate } = await import('@/core/rift/domain/set-releases');
  expect(cardReleaseDate(['RAD-001'])).toBe('2026-10-23');
  expect(cardReleaseDate(['SFD-001', 'OGN-185'])).toBe('2025-10-31');
  expect(cardReleaseDate(['FUTURE-001'])).toBeNull();
  expect(cardReleaseDate(['RAD-001', 'FUTURE-001'])).toBeNull();
  expect(cardReleaseDate([])).toBeNull();
});
