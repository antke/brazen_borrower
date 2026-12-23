import { describe, it, expect } from "vitest";
import observed from "./fixtures/topdeck-observed.json";
import legacy from "./fixtures/topdeck-legacy-sivir.json";
import { normalizeSourceRow } from "@/core/rift/topdeck/normalize";
import { normalizeEvent } from "@/core/rift/topdeck/snapshot";
import { aggregate } from "@/core/rift/domain/aggregate";
const row = observed.rows[0];
describe("observed TopDeck adapters", () => {
  it("recovers the observed legacy Sivir deck from structured and text exports", () => {
    for (const source of [{ ...legacy, decklist: null }, { ...legacy, deckObj: null }]) {
      const entry = normalizeSourceRow("legacy", source).entry!;
      expect(entry.mainEligible).toBe(true);
      expect(entry.chosenChampion?.name).toBe("Sivir, Mercenary");
      expect(entry.main.reduce((sum, card) => sum + card.quantity, 0)).toBe(39);
      expect(entry.main.find(card => card.name === "Sivir, Mercenary")).toBeUndefined();
      expect(entry.warnings.join(" ")).toContain("inferred");
      expect(entry.parserVersion).toBe(3);
    }
  });
  it("subtracts just one inferred copy and normalizes champion-name matching", () => {
    const deckObj = structuredClone(legacy.deckObj);
    deckObj.Mainboard["Sivir, Mercenary"].count = 3;
    deckObj.Mainboard["Catalyst of Aeons"].count = 1;
    const entry = normalizeSourceRow("legacy", { id: "test", deckObj: {
      ...deckObj, Legend: { "  SIVIR , Battle Mistress": { count: 1 } },
    } }).entry!;
    expect(entry.mainEligible).toBe(true);
    expect(entry.main.find(card => card.name === "Sivir, Mercenary")?.quantity).toBe(2);
  });
  it("keeps uncertain champions unassigned and rejects unexplained totals", () => {
    const run = (deckObj: unknown) => normalizeSourceRow("legacy", { id: "test", deckObj });
    const wrongTotal = structuredClone(legacy.deckObj);
    wrongTotal.Mainboard["Catalyst of Aeons"].count++;
    expect(run(wrongTotal).reason).toBe("invalid_main_quantities");
    const unmatched = run({ ...legacy.deckObj, Legend: { "Vi, Example": { count: 1 } } }).entry!;
    expect(unmatched).toMatchObject({ mainEligible: true, chosenChampion: null });
    expect(unmatched.main.reduce((sum, card) => sum + card.quantity, 0)).toBe(40);
    const ambiguous = structuredClone(legacy.deckObj);
    ambiguous.Mainboard["Catalyst of Aeons"].count--;
    const unresolved = run({ ...ambiguous, Mainboard: { ...ambiguous.Mainboard,
      "Sivir, Another Variant": { count: 1 } } }).entry!;
    expect(unresolved).toMatchObject({ mainEligible: true, chosenChampion: null, exclusionReason: null });
    expect(unresolved.main.reduce((sum, card) => sum + card.quantity, 0)).toBe(40);
    expect(unresolved.warnings.join(" ")).toContain("not assigned");
    expect(run({ ...legacy.deckObj, Champion: {} }).entry?.chosenChampion?.name).toBe("Sivir, Mercenary");
  });
  it("chooses the unique singleton among two matching champion variants in either export", () => {
    const deckObj = structuredClone(legacy.deckObj);
    delete (deckObj.Mainboard as Record<string, unknown>)["Catalyst of Aeons"];
    const main = { ...deckObj.Mainboard, "Sivir, Another Variant": { count: 3 } };
    const sections = { ...deckObj, Mainboard: main };
    const text = Object.entries(sections).filter(([key]) => key !== "metadata").map(([key, cards]) =>
      `~~${key}~~\n${Object.entries(cards).map(([name, card]) => `${(card as {count: number}).count} ${name}`).join("\n")}`).join("\n");
    for (const source of [{ deckObj: sections }, { decklist: text }]) {
      const entry = normalizeSourceRow("legacy", { id: "test", ...source }).entry!;
      expect(entry.mainEligible).toBe(true);
      expect(entry.chosenChampion?.name).toBe("Sivir, Mercenary");
      expect(entry.main.find(c => c.name === "Sivir, Mercenary")).toBeUndefined();
      expect(entry.main.find(c => c.name === "Sivir, Another Variant")?.quantity).toBe(3);
      expect(entry.main.reduce((sum, card) => sum + card.quantity, 0)).toBe(39);
    }
  });
  it("retains every card when neither of two matching variants is a singleton", () => {
    const deckObj = structuredClone(legacy.deckObj);
    deckObj.Mainboard["Sivir, Mercenary"].count = 2;
    delete (deckObj.Mainboard as Record<string, unknown>)["Catalyst of Aeons"];
    const entry = normalizeSourceRow("legacy", { id: "test", deckObj: { ...deckObj,
      Mainboard: { ...deckObj.Mainboard, "Sivir, Another Variant": { count: 2 } },
    } }).entry!;
    expect(entry).toMatchObject({ mainEligible: true, chosenChampion: null });
    expect(entry.main.filter(c => c.name.startsWith("Sivir,")).map(c => c.quantity)).toEqual([2, 2]);
  });
  it("prefers the explicit champion and does not subtract it from a separate mainboard", () => {
    const deckObj = structuredClone(legacy.deckObj);
    deckObj.Mainboard["Catalyst of Aeons"].count--;
    const entry = normalizeSourceRow("legacy", { id: "test", deckObj: {
      ...deckObj, Champion: { "Sivir, Mercenary": { count: 1 } },
    } }).entry!;
    expect(entry.mainEligible).toBe(true);
    expect(entry.main.find(card => card.name === "Sivir, Mercenary")?.quantity).toBe(1);
    expect(entry.warnings).toEqual([]);
  });
  it("reconciles full real structured and escaped-text lists independently", () => {
    for (const source of observed.rows) {
      const structured = normalizeSourceRow("event", {
        ...source,
        decklist: null,
      }).entry!;
      const text = normalizeSourceRow("event", {
        ...source,
        deckObj: null,
      }).entry!;
      expect(structured.mainEligible).toBe(true);
      expect(text.mainEligible).toBe(true);
      expect(text.main).toEqual(structured.main);
      expect(text.otherZones).toEqual(structured.otherZones);
      expect(structured.main.reduce((n, c) => n + c.quantity, 0)).toBe(39);
      expect(structured.chosenChampion?.name).toBe(
        Object.keys(source.deckObj.Champion)[0],
      );
    }
  });
  it("provides differing lists for the same Legend and registered champion", () => {
    const entries = observed.rows
      .map((r) => normalizeSourceRow("event", r).entry!)
      .filter((e) => e.legend?.name === "Kai'Sa, Daughter of the Void");
    expect(entries).toHaveLength(3);
    expect(aggregate(entries).some((r) => r.included < 3)).toBe(true);
  });
  it("rejects conflicting complete representations and incomplete main sections", () => {
    const conflicting = structuredClone(row);
    const main = conflicting.deckObj.Mainboard as unknown as Record<
      string,
      { count: number; id?: string }
    >;
    const keys = Object.keys(main);
    main[keys[0]].count++;
    main[keys[1]].count--;
    expect(normalizeSourceRow("event", conflicting).reason).toBe(
      "ambiguous_main_section",
    );
    expect(
      normalizeSourceRow("event", {
        ...row,
        deckObj: null,
        decklist: row.decklist + "\\nthis is not a card",
      }).entry?.mainEligible,
    ).toBe(true); // malformed optional sideboard only
    expect(
      normalizeSourceRow("event", {
        ...row,
        deckObj: null,
        decklist: row.decklist.replace("2 Baron Nashor", "bad Baron Nashor"),
      }).entry?.mainEligible,
    ).toBe(false);
  });
  it("uses complete text fallback without splicing and keeps malformed optional zones unknown", () => {
    const broken = {
      ...row.deckObj,
      Mainboard: { unresolved: { id: "ONLY-ID" } },
    };
    expect(
      normalizeSourceRow("event", { ...row, deckObj: broken }).entry
        ?.mainEligible,
    ).toBe(true);
    const e = normalizeSourceRow("event", {
      ...row,
      decklist: null,
      deckObj: { ...row.deckObj, Sideboard: { bad: { count: 0 } } },
    }).entry!;
    expect(e.mainEligible).toBe(true);
    expect(e.otherZones.sideboard).toBeUndefined();
    expect(e.warnings).toHaveLength(1);
  });
  it("requires completed metadata and matching identity sets, joins explicit rank", async () => {
    const event = {
      TID: "event",
      tournamentName: "Sanitized event",
      startDate: 1,
      game: "Riftbound",
      format: "Constructed",
      standings: observed.rows,
    };
    const info = {
      tid: "event",
      startDate: 1,
      game: "Riftbound",
      format: "Constructed",
      status: "Complete",
    };
    const request = async (
      _body: unknown,
      _deadline?: number,
      resource?: { resource: string },
    ) =>
      resource?.resource === "info"
        ? info
        : observed.rows.map((r, i) => ({ id: r.id, standing: i + 1 }));
    const context = { request, deadline: Date.now() + 10000, discovery: event };
    const result = await normalizeEvent(event, context);
    expect(result.entries[0].rank).toBe(1);
    expect(result.event.fieldSize).toBe(5);
    expect(result.event.fieldSizeProvenance).toBe("verified_complete_standings");
    expect(result.entries).toHaveLength(5);
    await expect(
      normalizeEvent({ ...event, standings: observed.rows.slice(1) }, context),
    ).rejects.toThrow("completeness");
    info.status = "Running";
    await expect(normalizeEvent(event, context)).rejects.toThrow();
  });
});
