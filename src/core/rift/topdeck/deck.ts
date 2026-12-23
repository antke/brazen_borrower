import { z } from "zod";
import { normalizeDeck, normalizeCards, cardKey } from "../domain/normalize";
import type { Entry, ExclusionReason } from "../domain/types";
const section = z.record(
  z.string().min(1),
  z
    .object({ count: z.number().int().positive(), id: z.string().optional() })
    .passthrough(),
);
const names = [
  "Legend",
  "Champion",
  "Mainboard",
  "Sideboard",
  "Runes",
  "Battlefields",
] as const;
type Sections = Partial<Record<(typeof names)[number], unknown>>;
function cards(value: unknown) {
  return Object.entries(section.parse(value)).map(([name, card]) => ({
    name,
    quantity: card.count,
  }));
}
function single(value: unknown) {
  try {
    const c = cards(value);
    return c.length === 1 && c[0].quantity === 1 ? c[0].name : null;
  } catch {
    return null;
  }
}
function excluded(base: Entry, reason: ExclusionReason): Entry {
  return { ...base, mainEligible: false, exclusionReason: reason };
}
function fromSections(base: Entry, sections: Sections): Entry {
  const legend = single(sections.Legend);
  let champion = single(sections.Champion);
  let chosenCopy: "separate" | "included" = "separate";
  if (!legend) return excluded(base, "unknown_legend");
  if (base.legend && base.legend.key !== cardKey(legend))
    return excluded(base, "ambiguous_main_section");
  let main;
  try {
    main = cards(sections.Mainboard);
  } catch {
    return excluded(
      base,
      sections.Mainboard === undefined
        ? "ambiguous_main_section"
        : "invalid_main_quantities",
    );
  }
  if (!champion) {
    const legendName = cardKey(legend.split(",")[0]);
    const candidates = normalizeCards(main).filter(card =>
      card.name.includes(",") && cardKey(card.name.split(",")[0]) === legendName);
    const singletons = candidates.filter(card => card.quantity === 1);
    const inferred = candidates.length === 1 ? candidates[0] :
      candidates.length === 2 && singletons.length === 1 ? singletons[0] : null;
    champion = inferred?.name ?? null;
    chosenCopy = main.reduce((sum, card) => sum + card.quantity, 0) === 40 ? "included" : "separate";
    if (champion) base = { ...base, warnings: [...base.warnings,
      `Chosen champion inferred from matching Legend and champion names${candidates.length === 2 ? " and the unique single-copy variant" : ""}; ${chosenCopy === "included" ? "one copy removed from the 40-card mainboard" : "39-card mainboard preserved"}.`] };
  }
  const otherZones: Record<string, unknown> = {};
  for (const [source, target] of [
    ["Sideboard", "sideboard"],
    ["Runes", "runes"],
    ["Battlefields", "battlefields"],
  ])
    if (sections[source as keyof Sections] !== undefined) {
      try {
        otherZones[target] = cards(sections[source as keyof Sections]);
      } catch {
        otherZones[target] = null;
      }
    }
  return normalizeDeck(base, {
    legend,
    chosenChampion: champion,
    main,
    chosenCopy,
    otherZones,
  });
}
function structured(base: Entry, value: unknown): Entry {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return excluded(base, "unsupported_format");
  const obj = value as Record<string, unknown>;
  const metadata = z
    .object({ game: z.literal("Riftbound"), format: z.literal("Constructed") })
    .passthrough()
    .safeParse(obj.metadata);
  if (!metadata.success) return excluded(base, "unsupported_format");
  if (
    Object.keys(obj).some(
      (key) =>
        key !== "metadata" && !names.includes(key as (typeof names)[number]),
    )
  )
    return excluded(base, "ambiguous_main_section");
  return fromSections(base, obj);
}
function textDeck(base: Entry, text: string): Entry {
  // Observed TopDeck export uses literal escaped newlines and apostrophes.
  const decoded = text.replace(/\\r\\n|\\n/g, "\n").replace(/\\'/g, "'");
  const sections: Record<string, Record<string, { count: number }>> = {};
  let current = "";
  for (const raw of decoded.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^~~([^~]+)~~$/.exec(line);
    if (heading) {
      current = heading[1];
      if (
        !names.includes(current as (typeof names)[number]) ||
        sections[current]
      )
        return excluded(base, "ambiguous_main_section");
      sections[current] = {};
      continue;
    }
    const card = /^(\d+) (.+)$/.exec(line);
    if (!current) return excluded(base, "ambiguous_main_section");
    if (!card) {
      if (["Sideboard", "Runes", "Battlefields"].includes(current)) {
        sections[current]["__invalid_optional_line__"] = { count: 0 };
        continue;
      }
      return excluded(base, "invalid_main_quantities");
    }
    const name = card[2];
    sections[current][name] = {
      count: (sections[current][name]?.count ?? 0) + Number(card[1]),
    };
  }
  return fromSections(base, sections);
}
function signature(entry: Entry) {
  return JSON.stringify([
    entry.legend?.key,
    entry.chosenChampion?.key,
    [...entry.main]
      .sort((a, b) => a.cardKey.localeCompare(b.cardKey))
      .map((c) => [c.cardKey, c.quantity]),
  ]);
}
export function parseObservedDeck(
  base: Entry,
  row: Record<string, unknown>,
): Entry {
  const a = row.deckObj ? structured(base, row.deckObj) : null;
  const text = typeof row.decklist === "string" ? row.decklist.trim() : "";
  const b = text && !/^https?:\/\//i.test(text) ? textDeck(base, text) : null;
  if (a?.mainEligible && b?.mainEligible && signature(a) !== signature(b))
    return excluded(
      { ...base, warnings: ["Structured and text main decks conflict."] },
      "ambiguous_main_section",
    );
  if (a?.mainEligible)
    return {
      ...a,
      warnings: [
        ...a.warnings,
        ...(b && !b.mainEligible
          ? ["Text representation is unusable; complete structured deck used."]
          : []),
      ],
    };
  if (b?.mainEligible)
    return {
      ...b,
      warnings: [
        ...b.warnings,
        ...(a
          ? ["Structured representation is unusable; complete text deck used."]
          : []),
      ],
    };
  return a ?? b ?? base;
}
