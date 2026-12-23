import { z } from "zod";
import type {
  CardCount,
  Entry,
  ExclusionReason,
  Identity,
  Zone,
} from "./types";
export function cardKey(name: string) {
  return name
    .normalize("NFC")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[‘’]/gu, "'")
    .toLocaleLowerCase("en");
}
export function identity(name: string | undefined | null): Identity | null {
  return name?.trim() ? { key: cardKey(name), name: name.trim() } : null;
}
const cardsSchema = z.array(
  z.object({
    name: z.string().trim().min(1),
    quantity: z.number().finite().int().positive(),
  }),
);
export function normalizeCards(value: unknown): CardCount[] {
  const cards = cardsSchema.parse(value);
  const merged = new Map<string, CardCount>();
  for (const card of cards) {
    const key = cardKey(card.name);
    const old = merged.get(key);
    merged.set(key, {
      cardKey: key,
      name: old?.name ?? card.name,
      quantity: (old?.quantity ?? 0) + card.quantity,
    });
  }
  return [...merged.values()];
}
/** Provider-independent contract. Only a verified adapter may supply these fields. */
export type DeckContract = {
  legend: string | null;
  chosenChampion: string | null;
  main: unknown;
  chosenCopy: "included" | "separate";
  otherZones?: Partial<Record<Exclude<Zone, "main">, unknown>>;
};
export function normalizeDeck(base: Entry, contract: DeckContract): Entry {
  const result: Entry = {
    ...base,
    legend: identity(contract.legend),
    chosenChampion: identity(contract.chosenChampion),
    main: [],
    otherZones: {},
    warnings: [...base.warnings],
    mainEligible: false,
    exclusionReason: null,
  };
  const exclude = (reason: ExclusionReason) => ({
    ...result,
    exclusionReason: reason,
  });
  if (!result.legend) return exclude("unknown_legend");
  try {
    result.main = normalizeCards(contract.main);
  } catch {
    return exclude("invalid_main_quantities");
  }
  if (contract.chosenCopy === "included" && result.chosenChampion) {
    const card = result.main.find(
      (c) => c.cardKey === result.chosenChampion!.key,
    );
    if (!card) return exclude("ambiguous_main_section");
    card.quantity--;
    result.main = result.main.filter((c) => c.quantity > 0);
  }
  const unassignedIncludedCopy = !result.chosenChampion && contract.chosenCopy === "included";
  if (result.main.reduce((sum, c) => sum + c.quantity, 0) !== (unassignedIncludedCopy ? 40 : 39))
    return exclude("invalid_main_quantities");
  if (!result.chosenChampion) result.warnings.push(unassignedIncludedCopy
    ? "Chosen champion not assigned. All 40 submitted mainboard cards are retained, including the unassigned chosen copy."
    : "Chosen champion not assigned. The 39-card mainboard is preserved.");
  for (const [zone, cards] of Object.entries(contract.otherZones ?? {})) {
    try {
      result.otherZones[zone as Exclude<Zone, "main">] = normalizeCards(cards);
    } catch {
      result.warnings.push(
        `${zone}: invalid or incomplete; zone remains unknown`,
      );
    }
  }
  result.mainEligible = true;
  return result;
}
export function entryId(tournamentId: string, playerId: string) {
  return JSON.stringify(["topdeck", tournamentId, playerId]);
}
