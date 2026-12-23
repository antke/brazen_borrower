import { expect, it } from "vitest";
import { deckTextExport } from "@/core/rift/domain/deck-export";
import { syntheticEntry } from "./fixtures/synthetic";

it("exports each section without duplicating or subtracting the chosen copy", () => {
  const entry = syntheticEntry();
  entry.legend = { key: "rengar", name: "Rengar, Pridestalker" };
  entry.chosenChampion = { key: "champion", name: "Rengar, Trophy Hunter" };
  entry.main = [{ cardKey: "champion", name: "Rengar, Trophy Hunter", quantity: 2 }, { cardKey: "dais", name: "Emperor's Dais", quantity: 1 }];
  entry.otherZones = { battlefields: [], runes: [{ cardKey: "body", name: "Body Rune", quantity: 12 }], sideboard: [] };
  const before = structuredClone(entry);
  expect(deckTextExport(entry)).toEqual({
    text: "Legend:\n1 Rengar, Pridestalker\n\nChampion:\n1 Rengar, Trophy Hunter\n\nMainDeck:\n1 Emperor's Dais\n2 Rengar, Trophy Hunter\n\nBattlefields:\n\nRune Pool:\n12 Body Rune\n\nSideboard:\n",
    missing: [],
  });
  expect(entry).toEqual(before);
});

it("distinguishes unavailable sections from explicitly empty ones", () => {
  const entry = syntheticEntry();
  entry.otherZones = { sideboard: [] };
  const result = deckTextExport(entry);
  expect(result.missing).toEqual(["Battlefields", "Rune Pool"]);
  expect(result.text).not.toContain("Battlefields:");
  expect(result.text).toContain("Sideboard:\n");
  entry.mainEligible = false;
  expect(deckTextExport(entry).text).not.toContain("MainDeck:");
});

it("exports all submitted quantities without inventing an unassigned champion", () => {
  const entry = { ...syntheticEntry(), chosenChampion: null };
  entry.main = [...entry.main, { cardKey: "unresolved", name: "Unresolved chosen copy", quantity: 1 }];
  const result = deckTextExport(entry);
  expect(result.missing).toContain("Champion");
  expect(result.text).not.toContain("\nChampion:");
  expect(result.text).toContain("1 Unresolved chosen copy");
  expect(entry.main.reduce((sum, card) => sum + card.quantity, 0)).toBe(40);
});
