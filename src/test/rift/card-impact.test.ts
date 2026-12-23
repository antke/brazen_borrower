import { describe, expect, it } from "vitest";
import { cardImpact, sortByImpact, type CardImpact } from "@/core/rift/domain/card-impact";
import type { Entry } from "@/core/rift/domain/types";

const entry = (wins: number | null, losses: number, copies: number, sideboard?: number) => ({
  record: { wins, losses, draws: 0, byes: null, scope: "overall" },
  main: copies ? [{ cardKey: "x", name: "X", quantity: copies }] : [{ cardKey: "filler", name: "Filler", quantity: 3 }],
  otherZones: sideboard === undefined ? {} : { sideboard: [{ cardKey: "x", name: "X", quantity: sideboard }] },
}) as unknown as Entry;

describe("card win-rate impact", () => {
  it("pools games by copy count against decks without the card", () => {
    const x = cardImpact([entry(6, 4, 0), entry(2, 8, 0), entry(9, 1, 3), entry(5, 5, 1), entry(null, 0, 3)]).get("x")!;
    expect(x.copies.map(b => b.decks)).toEqual([2, 1, 0, 1]);
    expect(x.copies[0].rate).toBe(.4);
    expect(x.copies[2].rate).toBeNull();
    expect(x.included).toMatchObject({ decks: 2, wins: 14, games: 20, rate: .7 });
    expect(x.delta).toBeCloseTo(.3);
  });
  it("sorts one continuous list by delta in either direction, with cards without a delta last", () => {
    const card = (delta: number | null, decks = 10) =>
      ({ delta, included: { decks }, copies: [{ decks: 10 }] }) as unknown as CardImpact;
    const impact = new Map([["low", card(.5, 2)], ["none", card(null)], ["up", card(.1)], ["down", card(-.2)], ["flat", card(0)]]);
    const rows = ["none", "low", "flat", "down", "up", "missing"].map(cardKey => ({ cardKey }));
    const keys = (direction: "asc" | "desc") => sortByImpact(rows, impact, direction).map(row => row.cardKey);
    // "low" is a low-sample card: it is faded on screen but sorts by its value like any other.
    expect(keys("desc")).toEqual(["low", "up", "flat", "down", "none", "missing"]);
    expect(keys("asc")).toEqual(["down", "flat", "up", "low", "none", "missing"]);
  });
  it("has no delta when every recorded deck plays the card, and skips unknown sections", () => {
    const x = cardImpact([entry(3, 1, 2, 1), entry(1, 3, 3)], "sideboard").get("x")!;
    expect(x.copies[0].decks).toBe(0);
    expect(x.delta).toBeNull();
    expect(x.included.decks).toBe(1);
  });
});
