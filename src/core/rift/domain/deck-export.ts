import type { CardCount, AnalysisEntry as Entry } from "./types";

/** Preserve submitted quantities, including an included chosen copy if unassigned. */
export function deckTextExport(entry: Entry) {
  const sections: [string, Pick<CardCount, "name" | "quantity">[] | undefined][] = [
    ["Legend", entry.legend ? [{ name: entry.legend.name, quantity: 1 }] : undefined],
    ["Champion", entry.chosenChampion ? [{ name: entry.chosenChampion.name, quantity: 1 }] : undefined],
    ["MainDeck", entry.mainEligible ? entry.main : undefined],
    ["Battlefields", entry.otherZones.battlefields],
    ["Rune Pool", entry.otherZones.runes],
    ["Sideboard", entry.otherZones.sideboard],
  ];
  return {
    text: sections.filter(([, cards]) => cards !== undefined)
      .map(([heading, cards]) => [
        `${heading}:`,
        ...[...cards!].sort((a, b) => a.name.localeCompare(b.name, "en"))
          .map(card => `${card.quantity} ${card.name}`),
      ].join("\n")).join("\n\n") + "\n",
    missing: sections.filter(([, cards]) => cards === undefined).map(([heading]) => heading),
  };
}
