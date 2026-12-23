import type { AnalysisEntry as Entry } from "./types";
export type Usage = {
  cardKey: string;
  name: string;
  included: number;
  total: number;
  inclusionFraction: number;
  averageCopiesWhenIncluded: number;
  averageCopiesAcrossAll: number;
  histogram: Record<number, number>;
};
export function aggregate(source: Entry[], zone: "main" | "sideboard" | "battlefields" = "main"): Usage[] {
  const entries = zone !== "main"
    ? source.filter((entry) => entry.otherZones[zone] !== undefined)
    : source;
  if (!entries.length) return [];
  const union = new Map<
    string,
    {
      name: string;
      quantities: Map<number, number>;
      sum: number;
      included: number;
    }
  >();
  for (const entry of entries)
    for (const card of (zone === "main" ? entry.main : entry.otherZones[zone]!)) {
      const row = union.get(card.cardKey) ?? {
        name: card.name,
        quantities: new Map(),
        sum: 0,
        included: 0,
      };
      row.sum += card.quantity;
      row.included++;
      row.quantities.set(
        card.quantity,
        (row.quantities.get(card.quantity) ?? 0) + 1,
      );
      union.set(card.cardKey, row);
    }
  return [...union]
    .map(([cardKey, row]) => ({
      cardKey,
      name: row.name,
      included: row.included,
      total: entries.length,
      inclusionFraction: row.included / entries.length,
      averageCopiesWhenIncluded: row.sum / row.included,
      averageCopiesAcrossAll: row.sum / entries.length,
      histogram: {
        0: entries.length - row.included,
        ...Object.fromEntries(row.quantities),
      },
    }))
    .sort(
      (a, b) =>
        b.inclusionFraction - a.inclusionFraction ||
        b.averageCopiesWhenIncluded - a.averageCopiesWhenIncluded ||
        a.name.localeCompare(b.name, "en"),
    );
}
